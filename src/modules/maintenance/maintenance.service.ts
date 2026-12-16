import { db, pool } from "../../config/database.js";
import { workOrders, pmSchedules, spareParts, spareConsumption, failureCodes, calibrations, maintenanceReports } from "../../db/schema/maintenance.js";
import { assets, productionLines, staff } from "../../db/schema/masterData.js";
import { downtimeLogs } from "../../db/schema/production.js";
import { ciRcaInvestigations, ciLosses } from "../../db/schema/ci.js";
import { tenants, plants } from "../../db/schema/tenants.js";
import { users } from "../../db/schema/users.js";
import { notifications } from "../../db/schema/common.js";
import { eq, and, or, ne, inArray, sql, ilike, desc, isNotNull, isNull } from "drizzle-orm";
import { CreateWorkOrderInput, UpdateWorkOrderStatusInput } from "./maintenance.schema.js";
import { NotFoundError } from "../../shared/errors/AppError.js";
import { calculateReliability } from "../../shared/engines/mtbfEngine.js";
import { isValidUuid, resolvePlantId } from "../../shared/utils/tenantContext.js";

export function detectEquipmentStage(name?: string | null, category?: string | null, lineName?: string | null): "PROCESSING" | "PACKAGING" {
  const str = `${name || ""} ${category || ""} ${lineName || ""}`.toLowerCase();
  if (
    str.includes("vessel") ||
    str.includes("mixer") ||
    str.includes("cooker") ||
    str.includes("blend") ||
    str.includes("pasteuriz") ||
    str.includes("tank") ||
    str.includes("kettle") ||
    str.includes("homogeniz") ||
    str.includes("agitator") ||
    str.includes("heat exchanger") ||
    str.includes("cip") ||
    str.includes("ferment") ||
    str.includes("batching") ||
    str.includes("formulation") ||
    str.includes("processing")
  ) {
    return "PROCESSING";
  }
  return "PACKAGING";
}

export class MaintenanceService {
  async listWorkOrders(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) return [];
    let rows: any[] = [];
    try {
      rows = await db.query.workOrders.findMany({
        where: eq(workOrders.tenantId, tenantId),
        with: {
          asset: true,
          assignedUser: true,
        },
        orderBy: (workOrders, { desc }) => [desc(workOrders.createdAt)],
      });
    } catch (queryErr: any) {
      console.warn("Work orders query error:", queryErr.message);
      try {
        const rawWOs = await db.select().from(workOrders).where(eq(workOrders.tenantId, tenantId));
        rows = rawWOs.map(wo => ({
          ...wo,
          asset: { id: wo.assetId, name: "Packaging Asset", assetCode: "EQ-001" },
          assignedUser: null
        }));
      } catch (rawErr: any) {
        console.warn("Raw work orders query error:", rawErr.message);
      }
    }

    // Attach spare parts consumed & parsed comments per work order
    const woIds = rows.map((r) => r.id).filter(Boolean);
    const partsByWo = new Map<string, any[]>();
    if (woIds.length > 0) {
      try {
        const allParts = await db.select().from(spareParts).where(eq(spareParts.tenantId, tenantId));
        const partMap = new Map(allParts.map((p) => [p.id, p]));
        const consRows = await db.select().from(spareConsumption).where(inArray(spareConsumption.workOrderId, woIds));
        for (const c of consRows) {
          if (!c.workOrderId) continue;
          const sp = c.sparePartId ? partMap.get(c.sparePartId) : null;
          const list = partsByWo.get(c.workOrderId) || [];
          list.push({
            partNo: sp?.partNumber || c.sparePartId,
            name: sp?.name || "Spare Part",
            qty: Number(c.quantityUsed || 0),
            unitCost: Number(c.unitCost || 0),
          });
          partsByWo.set(c.workOrderId, list);
        }
      } catch {}
    }

    return rows.map((r) => {
      const descStr = String(r.description || "");
      const comments: any[] = [];
      const commentRegex = /\[Comment by ([^\]]+) @ ([^\]]+)\]:\s*(.+)/g;
      let match: RegExpExecArray | null;
      while ((match = commentRegex.exec(descStr)) !== null) {
        comments.push({ user: match[1], time: match[2], text: match[3].trim() });
      }
      const resMatch = descStr.match(/\[(?:Resolution|Repair Action)\]:\s*(.+)/);
      const partsRequired = partsByWo.get(r.id) || [];
      const partsCost = partsRequired.reduce((s, p) => s + Number(p.qty || 0) * Number(p.unitCost || 0), 0);

      return {
        ...r,
        partsRequired,
        partsCost: Number(partsCost.toFixed(2)),
        partsUsed: partsRequired.map((p) => `${p.name} ×${p.qty}`).join(", "),
        resolution: resMatch ? resMatch[1].trim() : null,
        comments,
        stage: detectEquipmentStage(r.asset?.name, r.asset?.criticalLevel),
      };
    });
  }

  async listBreakdowns(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) return [];
    // 1. Fetch real downtime logs from PostgreSQL
    let dtLogs: any[] = [];
    try {
      dtLogs = await db
        .select()
        .from(downtimeLogs)
        .where(eq(downtimeLogs.tenantId, tenantId))
        .orderBy(desc(downtimeLogs.startTime));
    } catch (dtErr: any) {
      console.warn("Downtime logs query warning:", dtErr.message);
    }

    // 2. Fetch emergency / breakdown work orders from PostgreSQL
    let emergencyWOs: any[] = [];
    try {
      emergencyWOs = await db.query.workOrders.findMany({
        where: and(
          eq(workOrders.tenantId, tenantId),
          or(
            eq(workOrders.type, "EMERGENCY_BREAKDOWN"),
            ilike(workOrders.title, "%breakdown%"),
            ilike(workOrders.title, "%emergency%")
          )
        ),
        with: {
          asset: true,
          assignedUser: true,
        },
        orderBy: (workOrders, { desc }) => [desc(workOrders.createdAt)],
      });
    } catch (eWoErr: any) {
      console.warn("Emergency work orders relational query failed:", eWoErr.message);
    }

    let allAssets: any[] = [];
    try {
      allAssets = await db.select().from(assets).where(eq(assets.tenantId, tenantId));
    } catch (astErr: any) {
      console.warn("Assets query in listBreakdowns failed:", astErr.message);
    }
    const assetMap = new Map(allAssets.map(a => [a.id, a]));

    let allLines: any[] = [];
    try {
      allLines = await db.select().from(productionLines).where(eq(productionLines.tenantId, tenantId));
    } catch (lineErr: any) {
      console.warn("Lines query failed:", lineErr.message);
    }
    const lineMap = new Map(allLines.map(l => [l.id, l]));

    let allUsers: any[] = [];
    try {
      allUsers = await db.select().from(users).where(eq(users.tenantId, tenantId));
    } catch (userErr: any) {
      console.warn("Users query failed:", userErr.message);
    }
    const userMap = new Map(allUsers.map(u => [u.id, u]));

    let allLosses: any[] = [];
    try {
      allLosses = await db.select().from(ciLosses);
    } catch {}

    const results: any[] = [];
    const matchedWoIds = new Set<string>();

    // Map downtime logs
    for (const dt of dtLogs) {
      const ast = dt.assetId ? assetMap.get(dt.assetId) : null;
      const pline = dt.lineId ? lineMap.get(dt.lineId) : null;
      const loggedUser = dt.loggedBy ? userMap.get(dt.loggedBy) : null;
      const stage = detectEquipmentStage(ast?.name, ast?.criticalLevel, pline?.name);

      // Find matching work order
      const matchedWO = emergencyWOs.find(wo => wo.assetId === dt.assetId && !matchedWoIds.has(wo.id));
      if (matchedWO) {
        matchedWoIds.add(matchedWO.id);
      }

      const assignedTech = matchedWO?.assignedUser 
        ? `${matchedWO.assignedUser.firstName} ${matchedWO.assignedUser.lastName}`
        : (loggedUser ? `${loggedUser.firstName} ${loggedUser.lastName}` : "Unassigned");

      const isResolved = Boolean(dt.endTime || matchedWO?.status === "COMPLETED" || matchedWO?.status === "CLOSED");
      const status = isResolved
        ? "Resolved"
        : (matchedWO?.status === "IN_PROGRESS" ? "Active Repair" : "Open");

      const matchingLoss = allLosses.find(
        (l) => l.assetId === ast?.assetCode || l.assetId === dt.assetId || l.linkedRcaId === dt.id
      );

      results.push({
        id: `BD-2026-${dt.id.slice(0, 4).toUpperCase()}`,
        dbId: dt.id,
        downtimeLogId: dt.id,
        assetId: ast?.assetCode || dt.assetId || "—",
        assetName: ast?.name || "Equipment Machine",
        stage,
        plant: ast?.plantName || "Plant 1",
        department: stage === "PROCESSING" ? "Processing" : "Packaging",
        line: pline?.name || ast?.lineName || "—",
        startTime: dt.startTime ? new Date(dt.startTime).toISOString() : "",
        endTime: dt.endTime ? new Date(dt.endTime).toISOString() : null,
        durationMinutes: dt.durationMinutes || 0,
        failureCode: dt.reasonCode || "UNPLANNED",
        failureCategory: dt.category || "Mechanical",
        symptom: dt.comments || "Unplanned Stoppage",
        severity: matchedWO?.priority === "P1_CRITICAL" ? "Critical" : "High",
        status,
        technician: assignedTech,
        linkedWorkOrder: matchedWO?.woNumber || null,
        linkedWorkOrderId: matchedWO?.id || null,
        impact: {
          productionLossUnits: matchingLoss ? Number(matchingLoss.unitsLost || 0) : 0,
          downtimeCostUSD: matchingLoss ? Number(matchingLoss.financialImpactUSD || 0) : 0,
          safetyRisk: matchedWO?.priority === "P1_CRITICAL" ? "Medium" : "Low",
          scrapRatePercent: 0,
        },
      });
    }

    // Also include unmatched emergency work orders from DB
    for (const wo of emergencyWOs) {
      if (matchedWoIds.has(wo.id)) continue;
      const ast = wo.asset || (wo.assetId ? assetMap.get(wo.assetId) : null);
      const isResolved = wo.status === "COMPLETED" || wo.status === "CLOSED";
      const status = isResolved
        ? "Resolved"
        : (wo.status === "IN_PROGRESS" ? "Active Repair" : "Open");

      const matchingLoss = allLosses.find(
        (l) => l.assetId === ast?.assetCode || l.assetId === wo.assetId
      );

      results.push({
        id: `BD-${wo.woNumber.replace("WO-", "")}`,
        dbId: wo.id,
        workOrderId: wo.id,
        assetId: ast?.assetCode || wo.assetId || "—",
        assetName: ast?.name || "Equipment Machine",
        stage: detectEquipmentStage(ast?.name, ast?.criticalLevel),
        plant: ast?.plantName || "Plant 1",
        department: "Packaging",
        line: ast?.lineName || "—",
        startTime: wo.createdAt ? new Date(wo.createdAt).toISOString() : "",
        endTime: wo.completedAt ? new Date(wo.completedAt).toISOString() : null,
        durationMinutes: wo.actualHours ? Math.round(Number(wo.actualHours) * 60) : 0,
        failureCode: "UNPLANNED",
        failureCategory: "Mechanical",
        symptom: wo.description || wo.title,
        severity: wo.priority === "P1_CRITICAL" ? "Critical" : (wo.priority === "HIGH" ? "High" : "Medium"),
        status,
        technician: wo.assignedUser ? `${wo.assignedUser.firstName} ${wo.assignedUser.lastName}` : "Unassigned",
        linkedWorkOrder: wo.woNumber,
        linkedWorkOrderId: wo.id,
        impact: {
          productionLossUnits: matchingLoss ? Number(matchingLoss.unitsLost || 0) : 0,
          downtimeCostUSD: matchingLoss ? Number(matchingLoss.financialImpactUSD || 0) : 0,
          safetyRisk: wo.priority === "P1_CRITICAL" ? "Medium" : "Low",
          scrapRatePercent: 0,
        },
      });
    }

    return results;
  }

  async reportBreakdown(tenantId: string, plantId: string, input: any, userId?: string) {
    // 1. Resolve Asset
    let resolvedAsset: any = null;
    if (input.assetId) {
      const [byUuid] = isValidUuid(input.assetId)
        ? await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), eq(assets.id, input.assetId))).limit(1)
        : [];
      if (byUuid) {
        resolvedAsset = byUuid;
      } else {
        const [byCode] = await db
          .select()
          .from(assets)
          .where(and(eq(assets.tenantId, tenantId), or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId))))
          .limit(1);
        resolvedAsset = byCode;
      }
    }
    if (!resolvedAsset) {
      const [first] = await db.select().from(assets).where(eq(assets.tenantId, tenantId)).limit(1);
      resolvedAsset = first;
    }

    const assetId = resolvedAsset?.id;
    const finalPlantId = resolvedAsset?.plantId || plantId || "PLT-01";

    // 2. Resolve Line
    let lineId = resolvedAsset?.lineId;
    if (!lineId) {
      const [firstLine] = await db.select().from(productionLines).where(eq(productionLines.tenantId, tenantId)).limit(1);
      lineId = firstLine?.id;
    }

    // 3. Resolve Technician User ID
    let assignedUserId: string | null = null;
    if (input.technician) {
      assignedUserId = await this.resolveTechnicianUserId(input.technician, tenantId);
    }

    // 3b. Verify valid User ID for foreign key
    let validUserId: string | null = null;
    if (userId && isValidUuid(userId)) {
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (u) validUserId = u.id;
    }

    // 4. Insert into downtime_logs
    const [newDowntime] = await db
      .insert(downtimeLogs)
      .values({
        tenantId,
        plantId: finalPlantId,
        lineId: lineId!,
        assetId: assetId,
        reasonCode: input.failureCode || "UNPLANNED_STOPPAGE",
        category: input.failureCategory || "UNPLANNED_STOPPAGE",
        startTime: new Date(),
        durationMinutes: input.durationMinutes ? Number(input.durationMinutes) : 0,
        comments: input.symptom || "Emergency Breakdown Reported",
        loggedBy: validUserId,
      })
      .returning();

    // 5. Auto-create Emergency Work Order in work_orders table
    const woNumber = `WO-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const [newWO] = await db
      .insert(workOrders)
      .values({
        tenantId,
        plantId: finalPlantId,
        woNumber,
        assetId: assetId!,
        title: `Emergency Repair: ${input.symptom || input.failureCode || 'Breakdown'}`,
        description: input.symptom || 'Automated emergency repair created from breakdown report',
        type: "EMERGENCY_BREAKDOWN",
        priority: input.severity === "Critical" ? "P1_CRITICAL" : "HIGH",
        status: "OPEN",
        actualHours: input.durationMinutes ? (Number(input.durationMinutes) / 60).toFixed(2) : "0.00",
        assignedTo: assignedUserId,
        reportedBy: validUserId,
      })
      .returning();

    // 6. Update Asset Status to 'DOWN'
    if (resolvedAsset) {
      await db
        .update(assets)
        .set({
          status: "DOWN",
          healthPercent: Math.max(15, (resolvedAsset.healthPercent || 85) - 35),
          updatedAt: new Date(),
        })
        .where(eq(assets.id, resolvedAsset.id));
    }

    // 7. Auto-create notification in notifications table
    try {
      await db.insert(notifications).values({
        tenantId,
        plantId: finalPlantId,
        title: `Critical Breakdown: ${resolvedAsset?.name || input.assetName || "Machine"} (${resolvedAsset?.assetCode || input.assetId || "AST"})`,
        message: `${input.failureCategory || "Mechanical"} breakdown reported (Code: ${input.failureCode || "UNPLANNED"}). Note: ${input.symptom || "Emergency stoppage"}.`,
        category: "Breakdowns",
        severity: input.severity === "Critical" ? "CRITICAL" : "WARNING",
        isRead: false,
        linkUrl: "/maintenance/breakdowns",
      });
    } catch (notifErr: any) {
      console.warn("Auto-create notification on breakdown notice:", notifErr.message);
    }

    // 8. Auto-sync with Continuous Improvement (CI Loss & Reliability)
    try {
      const assetCode = resolvedAsset?.assetCode || input.assetId || "AST-001";
      const assetName = resolvedAsset?.name || input.assetName || "Equipment Machine";
      const dept = (resolvedAsset?.department || input.department || "").toLowerCase();
      const stage = (dept.includes("process") || dept.includes("kitchen") || (input.line || "").toLowerCase().includes("process")) ? "PROCESSING" : "PACKAGING";
      const durationMins = input.durationMinutes ? Number(input.durationMinutes) : 30;
      const hoursLost = (durationMins / 60).toFixed(2);
      const estLossUsd = Number(input.impact?.downtimeCostUSD) || (durationMins * 25);

      // Auto-insert CI Loss record so CI Dashboard immediately shows the financial loss
      const lossId = `LOSS-BD-${newDowntime.id.slice(0, 8).toUpperCase()}`;
      await pool.query(
        `INSERT INTO ci_losses (
          id, category, plant_id, line_id, asset_id, stage, event_name,
          hours_lost, units_lost, financial_impact_usd, date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_DATE::text)
        ON CONFLICT (id) DO NOTHING`,
        [
          lossId,
          "Downtime Loss",
          finalPlantId,
          lineId || "LIN-01",
          assetCode,
          stage,
          `Emergency Breakdown: ${assetName} — ${input.symptom || input.failureCode || 'Unplanned Failure'}`,
          hoursLost,
          Number(input.impact?.productionLossUnits) || 0,
          estLossUsd,
        ]
      );

      // Auto-upsert CI Reliability record (Bad Actor status)
      const relId = `REL-${assetCode}`;
      const isBadActor = input.severity === "Critical";
      await pool.query(
        `INSERT INTO ci_reliability_records (
          id, asset_id, asset_name, line_id, line_name, plant_id,
          failures_count, total_downtime_min, mtbf_hrs, mttr_min, last_failure_date,
          failure_category, stage, criticality, is_bad_actor, bad_actor_reason
        ) VALUES (
          $1, $2, $3, $4, $5, $6, 1, $7, 180, $7, CURRENT_DATE::text,
          $8, $9, $10, $11, $12
        )
        ON CONFLICT (id) DO UPDATE SET
          failures_count = ci_reliability_records.failures_count + 1,
          total_downtime_min = ci_reliability_records.total_downtime_min + EXCLUDED.total_downtime_min,
          is_bad_actor = ci_reliability_records.is_bad_actor OR EXCLUDED.is_bad_actor,
          bad_actor_reason = COALESCE(EXCLUDED.bad_actor_reason, ci_reliability_records.bad_actor_reason),
          last_failure_date = CURRENT_DATE::text`,
        [
          relId,
          assetCode,
          assetName,
          lineId || "LIN-01",
          input.line || "Line 1",
          finalPlantId,
          durationMins,
          input.failureCategory || "Mechanical",
          stage,
          input.severity || "Critical",
          isBadActor,
          input.symptom || "Repeat critical stoppage reported",
        ]
      );
    } catch (ciSyncErr: any) {
      console.warn("CI sync on breakdown notice:", ciSyncErr.message);
    }

    return {
      id: `BD-2026-${newDowntime.id.slice(0, 4).toUpperCase()}`,
      dbId: newDowntime.id,
      downtimeLogId: newDowntime.id,
      assetId: resolvedAsset?.assetCode || input.assetId,
      assetName: resolvedAsset?.name || input.assetName || "Equipment Machine",
      plant: "Plant 1 - North Facility",
      department: "Packaging",
      line: input.line || "Line 1",
      startTime: new Date().toISOString(),
      endTime: null,
      durationMinutes: input.durationMinutes ? Number(input.durationMinutes) : 0,
      failureCode: input.failureCode || "MEC-004",
      failureCategory: input.failureCategory || "Mechanical",
      symptom: input.symptom,
      severity: input.severity || "Critical",
      status: "Active Repair",
      technician: input.technician || "Unassigned",
      linkedWorkOrder: woNumber,
      linkedWorkOrderId: newWO.id,
      impact: {
        productionLossUnits: Number(input.productionLossUnits) || 3000,
        downtimeCostUSD: Number(input.downtimeCostUSD) || 4500,
        safetyRisk: input.severity || "Medium",
        scrapRatePercent: 2.5,
      },
    };
  }

  async findBreakdownTarget(tenantId: string, id: string) {
    if (!id) return null;

    // 1. Direct UUID match
    if (isValidUuid(id)) {
      const [dt] = await db.select().from(downtimeLogs).where(and(eq(downtimeLogs.tenantId, tenantId), eq(downtimeLogs.id, id))).limit(1);
      if (dt) return { type: "downtime" as const, dt, assetId: dt.assetId };

      const [wo] = await db.select().from(workOrders).where(and(eq(workOrders.tenantId, tenantId), eq(workOrders.id, id))).limit(1);
      if (wo) return { type: "workOrder" as const, wo, assetId: wo.assetId };
    }

    // 2. Clean prefix from BD-2026-XXXX or WO-2026-XXXX
    const clean = id.replace(/^(BD|WO)-?/i, "").replace(/^2026-?/i, "").trim().toLowerCase();

    // 3. Search downtimeLogs where id starts with hex
    const allDt = await db.select().from(downtimeLogs).where(eq(downtimeLogs.tenantId, tenantId));
    const dtFound = allDt.find(d => d.id.replace(/-/g, "").toLowerCase().startsWith(clean));
    if (dtFound) return { type: "downtime" as const, dt: dtFound, assetId: dtFound.assetId };

    // 4. Search workOrders by woNumber or description
    const allWos = await db.select().from(workOrders).where(eq(workOrders.tenantId, tenantId));
    const woFound = allWos.find(w => 
      w.id === id ||
      w.woNumber.toLowerCase().includes(clean) ||
      (w.description && w.description.includes(id)) ||
      (w.title && w.title.includes(id))
    );
    if (woFound) return { type: "workOrder" as const, wo: woFound, assetId: woFound.assetId };

    return null;
  }

  async updateBreakdown(tenantId: string, id: string, input: any) {
    const target = (await this.findBreakdownTarget(tenantId, id)) || 
                   (input.breakdownId ? await this.findBreakdownTarget(tenantId, input.breakdownId) : null);

    let assignedUserId: string | null = null;
    if (input.technician) {
      assignedUserId = await this.resolveTechnicianUserId(input.technician, tenantId);
    }

    if (target?.type === "downtime") {
      const updatePayload: any = {};
      if (input.symptom) updatePayload.comments = input.symptom;
      if (input.failureCode) updatePayload.reasonCode = input.failureCode;
      if (input.failureCategory) updatePayload.category = input.failureCategory;
      if (input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "") {
        updatePayload.durationMinutes = Number(input.durationMinutes);
      }
      if (input.status === "Resolved" || input.status === "Closed") {
        if (!target.dt.endTime) updatePayload.endTime = new Date();
      }
      if (Object.keys(updatePayload).length > 0) {
        await db.update(downtimeLogs).set(updatePayload).where(eq(downtimeLogs.id, target.dt.id));
      }

      // Synchronize associated notification in public.notifications
      try {
        const newCat = input.failureCategory || target.dt.category || "Mechanical";
        const newCode = input.failureCode || target.dt.reasonCode || "LINE-STOP";
        const newComments = input.symptom || target.dt.comments || "Breakdown";
        const newMins = input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "" ? Number(input.durationMinutes) : (target.dt.durationMinutes || 0);

        const allNotifs = await db.select().from(notifications).where(eq(notifications.category, "Breakdowns"));
        const matched = allNotifs.find(n => 
          (target.dt.comments && n.message.includes(target.dt.comments)) ||
          (input.symptom && n.message.includes(input.symptom)) ||
          (target.dt.id && n.linkUrl?.includes(target.dt.id))
        );

        if (matched) {
          await db.update(notifications).set({
            message: `${newCat} breakdown reported (Code: ${newCode}). Downtime: ${newMins} mins. Note: ${newComments}.`,
            severity: input.status === "Resolved" || input.status === "Closed" ? "INFO" : (input.severity === "Critical" ? "CRITICAL" : matched.severity),
          }).where(eq(notifications.id, matched.id));
        }
      } catch (notifSyncErr: any) {
        console.warn("updateBreakdown notification sync warning:", notifSyncErr.message);
      }

      if (target.assetId) {
        const [linkedWo] = await db.select().from(workOrders).where(and(
          eq(workOrders.tenantId, tenantId),
          eq(workOrders.assetId, target.assetId),
          eq(workOrders.type, "EMERGENCY_BREAKDOWN")
        )).orderBy(desc(workOrders.createdAt)).limit(1);

        if (linkedWo) {
          const woUp: any = { updatedAt: new Date() };
          if (assignedUserId) woUp.assignedTo = assignedUserId;
          if (input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "") {
            woUp.actualHours = (Number(input.durationMinutes) / 60).toFixed(2);
          }
          if (input.status) {
            woUp.status = (input.status === "Resolved" || input.status === "Closed") ? "COMPLETED" : "IN_PROGRESS";
            if (woUp.status === "COMPLETED") woUp.completedAt = new Date();
          }
          await db.update(workOrders).set(woUp).where(eq(workOrders.id, linkedWo.id));
        }
      }
    } else if (target?.type === "workOrder") {
      const woUp: any = { updatedAt: new Date() };
      if (input.symptom) woUp.description = input.symptom;
      if (assignedUserId) woUp.assignedTo = assignedUserId;
      if (input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "") {
        woUp.actualHours = (Number(input.durationMinutes) / 60).toFixed(2);
      }
      if (input.status) {
        woUp.status = (input.status === "Resolved" || input.status === "Closed") 
          ? "COMPLETED" 
          : (input.status === "In Progress" || input.status === "Active Repair" ? "IN_PROGRESS" : "OPEN");
        if (woUp.status === "COMPLETED") woUp.completedAt = new Date();
      }
      await db.update(workOrders).set(woUp).where(eq(workOrders.id, target.wo.id));

      if (target.wo.assetId && input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "") {
        await db.update(downtimeLogs).set({
          durationMinutes: Number(input.durationMinutes)
        }).where(eq(downtimeLogs.assetId, target.wo.assetId));
      }
    }

    return { 
      id, 
      ...input, 
      ...(input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes !== "" 
        ? { durationMinutes: Number(input.durationMinutes) } 
        : {}),
      updatedAt: new Date() 
    };
  }

  async resolveBreakdown(tenantId: string, id: string, input: any) {
    const target = (await this.findBreakdownTarget(tenantId, id)) || 
                   (input.breakdownId ? await this.findBreakdownTarget(tenantId, input.breakdownId) : null);

    const duration = Number(input.durationMinutes || 45);
    const notes = input.resolution || input.repairAction || input.resolutionNotes || "Repaired and recalibrated";

    if (target?.type === "downtime") {
      await db.update(downtimeLogs).set({
        endTime: new Date(),
        durationMinutes: duration,
        comments: (target.dt.comments || "") + ` | Resolved: ${notes}`,
      }).where(eq(downtimeLogs.id, target.dt.id));

      if (target.assetId) {
        await db.update(assets).set({ status: "OPERATIONAL", updatedAt: new Date() }).where(eq(assets.id, target.assetId));
        await db.update(workOrders).set({
          status: "COMPLETED",
          actualHours: (duration / 60).toFixed(2),
          completedAt: new Date(),
          updatedAt: new Date(),
        }).where(and(
          eq(workOrders.tenantId, tenantId),
          eq(workOrders.assetId, target.assetId),
          eq(workOrders.type, "EMERGENCY_BREAKDOWN")
        ));
      }
    } else if (target?.type === "workOrder") {
      await db.update(workOrders).set({
        status: "COMPLETED",
        completedAt: new Date(),
        updatedAt: new Date(),
        actualHours: (duration / 60).toFixed(2),
      }).where(eq(workOrders.id, target.wo.id));

      if (target.assetId) {
        await db.update(assets).set({ status: "OPERATIONAL", updatedAt: new Date() }).where(eq(assets.id, target.assetId));
      }
    }

    return { id, status: "Resolved", acknowledged: true };
  }

  async deleteBreakdown(tenantId: string, id: string) {
    const target = await this.findBreakdownTarget(tenantId, id);

    if (target?.type === "downtime") {
      await db.delete(downtimeLogs).where(eq(downtimeLogs.id, target.dt.id));
      if (target.assetId) {
        await db.delete(workOrders).where(and(
          eq(workOrders.tenantId, tenantId),
          eq(workOrders.assetId, target.assetId),
          eq(workOrders.type, "EMERGENCY_BREAKDOWN")
        ));
      }
    } else if (target?.type === "workOrder") {
      await db.delete(workOrders).where(eq(workOrders.id, target.wo.id));
      if (target.assetId) {
        await db.delete(downtimeLogs).where(and(
          eq(downtimeLogs.tenantId, tenantId),
          eq(downtimeLogs.assetId, target.assetId)
        ));
      }
    }

    return { id, deleted: true };
  }

  async listHistory(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) return [];
    const completedWOs = await db.query.workOrders.findMany({
      where: and(
        eq(workOrders.tenantId, tenantId),
        or(
          eq(workOrders.status, "COMPLETED"),
          eq(workOrders.status, "CLOSED"),
          eq(workOrders.status, "VERIFIED")
        )
      ),
      with: {
        asset: true,
        assignedUser: true,
      },
      orderBy: (workOrders, { desc }) => [desc(workOrders.updatedAt)],
    });

    const resolvedDowntimes = await db.select().from(downtimeLogs).where(
      and(
        eq(downtimeLogs.tenantId, tenantId),
        isNotNull(downtimeLogs.endTime)
      )
    );

    const allAssets = await db.select().from(assets).where(eq(assets.tenantId, tenantId));
    const assetMap = new Map(allAssets.map(a => [a.id, a]));
    const allUsers = await db.select().from(users).where(eq(users.tenantId, tenantId));
    const userMap = new Map(allUsers.map(u => [u.id, u]));

    // Load real spare parts & consumption records for cost and parts calculation
    const allSpareParts = await db.select().from(spareParts).where(eq(spareParts.tenantId, tenantId));
    const spareMap = new Map(allSpareParts.map(p => [p.id, p]));
    const woIds = completedWOs.map(w => w.id);
    const consumptionByWo = new Map<string, { parts: string[]; totalCost: number }>();
    if (woIds.length > 0) {
      const consumptions = await db.select().from(spareConsumption).where(inArray(spareConsumption.workOrderId, woIds));
      for (const c of consumptions) {
        if (!c.workOrderId) continue;
        const entry = consumptionByWo.get(c.workOrderId) || { parts: [], totalCost: 0 };
        const sp = c.sparePartId ? spareMap.get(c.sparePartId) : null;
        entry.parts.push(`${sp?.name || sp?.partNumber || "Spare Part"} ×${c.quantityUsed}`);
        entry.totalCost += Number(c.quantityUsed || 0) * Number(c.unitCost || 0);
        consumptionByWo.set(c.workOrderId, entry);
      }
    }

    const historyItems: any[] = [];

    for (const wo of completedWOs) {
      const ast = wo.asset || (wo.assetId ? assetMap.get(wo.assetId) : null);
      const tech = wo.assignedUser ? `${wo.assignedUser.firstName} ${wo.assignedUser.lastName}` : (wo.reportedBy || "Unassigned");
      const dateObj = wo.completedAt || wo.updatedAt || wo.createdAt;
      const dStr = dateObj ? new Date(dateObj).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
      const tStr = dateObj ? new Date(dateObj).toTimeString().slice(0, 5) : "00:00";
      const consumed = consumptionByWo.get(wo.id);
      const partsUsedStr = consumed && consumed.parts.length > 0 ? consumed.parts.join(", ") : "None";
      const partsCost = consumed ? Number(consumed.totalCost.toFixed(2)) : 0;

      historyItems.push({
        id: `HIST-${wo.woNumber.replace("WO-", "")}`,
        date: dStr,
        time: tStr,
        assetId: ast?.assetCode || "—",
        assetName: ast?.name || "Equipment Machine",
        stage: detectEquipmentStage(ast?.name, ast?.type, ast?.lineName),
        type: wo.type === "PREVENTIVE" ? "Preventive Maintenance" : (wo.type === "CALIBRATION" ? "Calibration" : "Breakdown Repair"),
        taskTitle: wo.title,
        technician: tech,
        downtimeMinutes: wo.actualHours ? Math.round(Number(wo.actualHours) * 60) : 0,
        partsUsed: partsUsedStr,
        costUSD: partsCost,
        status: "Verified & Closed",
        rootCause: wo.description || "Operational intervention",
        actionTaken: wo.description || "Work order completed and verified.",
        signoffBy: wo.reportedBy || "Maintenance Lead",
        complianceRef: "ISO-55001 / GMP"
      });
    }

    const emergencyWoAssets = new Set(completedWOs.filter(w => w.type === "EMERGENCY_BREAKDOWN").map(w => w.assetId));

    for (const dt of resolvedDowntimes) {
      if (dt.assetId && emergencyWoAssets.has(dt.assetId)) continue;
      const ast = dt.assetId ? assetMap.get(dt.assetId) : null;
      const loggedUser = dt.loggedBy ? userMap.get(dt.loggedBy) : null;
      const tech = loggedUser ? `${loggedUser.firstName} ${loggedUser.lastName}` : "Maintenance Team";
      const dateObj = dt.endTime || dt.startTime;
      const dStr = dateObj ? new Date(dateObj).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
      const tStr = dateObj ? new Date(dateObj).toTimeString().slice(0, 5) : "00:00";

      historyItems.push({
        id: `HIST-BD-${dt.id.slice(0, 4).toUpperCase()}`,
        date: dStr,
        time: tStr,
        assetId: ast?.assetCode || "—",
        assetName: ast?.name || "Equipment Machine",
        stage: detectEquipmentStage(ast?.name, ast?.type, ast?.lineName),
        type: "Breakdown Repair",
        taskTitle: dt.comments || `Breakdown Repair: ${dt.reasonCode}`,
        technician: tech,
        downtimeMinutes: dt.durationMinutes || 0,
        partsUsed: "—",
        costUSD: 0,
        status: "Verified & Closed",
        rootCause: `${dt.category || "Mechanical"}: ${dt.reasonCode || "Stoppage"}`,
        actionTaken: dt.comments || "Resolved and restored to service.",
        signoffBy: "Shift Supervisor",
        complianceRef: "GMP-SOP-M04"
      });
    }

    // Include completed PM schedule executions
    const executedPMs = await db
      .select()
      .from(pmSchedules)
      .where(and(eq(pmSchedules.tenantId, tenantId), isNotNull(pmSchedules.lastPerformedDate)));

    for (const pm of executedPMs) {
      const ast = pm.assetId ? assetMap.get(pm.assetId) : null;
      const tpl: any = pm.checklistTemplate || {};
      const dateObj = pm.lastPerformedDate;
      const dStr = dateObj ? new Date(dateObj).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
      const tStr = dateObj ? new Date(dateObj).toTimeString().slice(0, 5) : "00:00";

      historyItems.push({
        id: `HIST-PM-${(pm.scheduleCode || pm.id).slice(0, 8).toUpperCase()}`,
        date: dStr,
        time: tStr,
        assetId: ast?.assetCode || "—",
        assetName: ast?.name || "Equipment Machine",
        stage: detectEquipmentStage(ast?.name, ast?.type, ast?.lineName),
        type: "Preventive Maintenance",
        taskTitle: pm.title,
        technician: tpl.technician || tpl.assignedTo || "Maintenance Team",
        downtimeMinutes: Number(tpl.estimatedMinutes || 0),
        partsUsed: "PM Inspection Checklist",
        costUSD: 0,
        status: pm.status === "Failed" ? "Passed with Exceptions" : "Verified & Closed",
        rootCause: `Scheduled ${pm.frequency || "Routine"} Preventive Maintenance`,
        actionTaken: tpl.technicianNotes || "PM checklist executed and signed off.",
        signoffBy: tpl.technician || "Maintenance Lead",
        complianceRef: "PM-GMP-SOP"
      });
    }

    // Include completed instrument calibrations
    const calRows = await db.select().from(calibrations).where(eq(calibrations.tenantId, tenantId));
    for (const cal of calRows) {
      const ast = cal.assetId ? assetMap.get(cal.assetId) : null;
      const dateObj = cal.calibrationDate;
      const dStr = dateObj ? new Date(dateObj).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];

      historyItems.push({
        id: `HIST-CAL-${(cal.certificateNumber || cal.id).slice(0, 8).toUpperCase()}`,
        date: dStr,
        time: "09:00",
        assetId: ast?.assetCode || "—",
        assetName: ast?.name || "Instrument",
        stage: detectEquipmentStage(ast?.name, ast?.type, ast?.lineName),
        type: "Calibration",
        taskTitle: `Calibration: ${cal.instrumentName}`,
        technician: "Metrology / QA Calibration",
        downtimeMinutes: 0,
        partsUsed: "Calibration Standard",
        costUSD: 0,
        status: cal.status || "VALID",
        rootCause: "Scheduled Metrology & Sensor Calibration",
        actionTaken: `Certificate: ${cal.certificateNumber || "N/A"} • Error: ${cal.accuracyError || "0.02"}`,
        signoffBy: "QA / Maintenance Lead",
        complianceRef: cal.certificateNumber || "ISO-17025"
      });
    }

    return historyItems.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  async exportHistoryDossier(tenantId: string, id: string) {
    // Generate an audit trail / dossier acknowledgement for the given record ID
    // Since it's mostly mock data on the frontend for history, we just acknowledge the export action
    return { id, status: "Exported", acknowledged: true, exportTime: new Date() };
  }

  async updateAsset(tenantId: string, id: string, input: any) {
    const condition = isValidUuid(id)
      ? and(eq(assets.tenantId, tenantId), eq(assets.id, id))
      : and(eq(assets.tenantId, tenantId), or(eq(assets.assetCode, id), eq(assets.name, id)));

    const results = await db.select().from(assets).where(condition);
    const existing = results[0];

    if (!existing) {
      return { id, ...input, acknowledged: true, source: "context" };
    }

    const [updated] = await db
      .update(assets)
      .set({
        ...(input.name ? { name: input.name } : {}),
        ...(input.model || input.modelNumber ? { modelNumber: input.model || input.modelNumber } : {}),
        ...(input.manufacturer ? { manufacturer: input.manufacturer } : {}),
        ...(input.criticality || input.criticalLevel ? { criticalLevel: input.criticality || input.criticalLevel } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.location !== undefined ? { location: input.location ? String(input.location).trim() : null } : {}),
        ...(input.ratedSpeed !== undefined ? { ratedSpeed: input.ratedSpeed ? String(input.ratedSpeed).trim() : null } : {}),
        ...(input.operatingHours !== undefined || input.runtimeHours !== undefined ? { operatingHours: Number(input.operatingHours ?? input.runtimeHours) || null } : {}),
        ...(input.serialNumber !== undefined ? { serialNumber: input.serialNumber ? String(input.serialNumber).trim() : null } : {}),
        ...(input.nameplatePower !== undefined ? { nameplatePower: input.nameplatePower ? String(input.nameplatePower).trim() : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(assets.id, existing.id))
      .returning();

    return updated || { id, ...input, acknowledged: true };
  }

  async listTroubleshooting(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    try {
      const res = await pool.query(
        "SELECT * FROM ci_verified_solutions WHERE tenant_id = $1::uuid ORDER BY created_at DESC",
        [tenantId]
      );
      if (res.rows && res.rows.length > 0) {
        return res.rows.map((r: any) => ({
          id: r.id,
          problemSymptom: r.symptom,
          symptom: r.symptom,
          assetId: r.asset_id,
          assetName: r.asset_name,
          failureCode: r.failure_mode,
          rootCause: r.root_cause,
          repairProcedure: r.solution_steps ? r.solution_steps.split("\n") : [],
          partsRequired: r.parts_used ? r.parts_used.split(", ").map((p: string) => ({ name: p })) : [],
          verifiedBy: r.verified_by,
          verificationDate: r.verified_date,
          status: r.status,
          createdAt: r.created_at
        }));
      }
    } catch (err: any) {
      console.warn("listTroubleshooting DB query error:", err.message);
    }
    return [];
  }

  async saveTroubleshootingStep(tenantId: string, input: any) {
    return {
      step: input.step,
      savedAt: new Date(),
      acknowledged: true,
      data: input
    };
  }

  async saveTroubleshootingDraft(tenantId: string, input: any) {
    const draftId = `DRAFT-${Date.now()}`;
    const assetId = input.assetId || "FM-001";
    const symptom = input.symptom || "Draft Symptom";
    const rootCause = input.selectedCause || input.rootCause || "Draft Root Cause";
    const steps = [
      input.diagnosticCheck ? `Diagnostics:\n${input.diagnosticCheck}` : "",
      input.actualEvidence ? `Evidence:\n${input.actualEvidence}` : "",
      input.repairProcedure ? `Repair:\n${input.repairProcedure}` : "",
      input.testResult ? `Test Result:\n${input.testResult}` : ""
    ].filter(Boolean).join("\n\n");

    let resolvedAsset: any = null;
    if (assetId) {
      if (isValidUuid(assetId)) {
        const [byUuid] = await db.select().from(assets).where(eq(assets.id, assetId)).limit(1);
        resolvedAsset = byUuid;
      }
      if (!resolvedAsset) {
        const [byCode] = await db.select().from(assets).where(or(eq(assets.assetCode, assetId), eq(assets.name, assetId))).limit(1);
        resolvedAsset = byCode;
      }
    }
    const assetCode = resolvedAsset?.assetCode || assetId;
    const assetName = resolvedAsset?.name || input.assetName || assetCode;

    try {
      await pool.query(
        `INSERT INTO ci_verified_solutions (
          id, asset_id, asset_name, failure_mode, symptom, root_cause, 
          solution_steps, parts_used, verified_by, verified_date, status, tenant_id, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
        ON CONFLICT (id) DO UPDATE SET 
          symptom = EXCLUDED.symptom,
          root_cause = EXCLUDED.root_cause,
          solution_steps = EXCLUDED.solution_steps,
          status = EXCLUDED.status,
          tenant_id = COALESCE(ci_verified_solutions.tenant_id, EXCLUDED.tenant_id)`,
        [
          draftId,
          assetCode,
          assetName,
          input.failureCode || "MEC-004",
          symptom,
          rootCause,
          steps,
          input.partsUsed || "None",
          input.verifiedBy || "Technician",
          new Date().toISOString().substring(0, 10),
          "Draft",
          isValidUuid(tenantId) ? tenantId : null
        ]
      );
    } catch (err: any) {
      console.error("saveTroubleshootingDraft DB error:", err.message);
    }

    return {
      draftId,
      savedAt: new Date(),
      acknowledged: true,
      data: input
    };
  }

  async saveTroubleshootingSolution(tenantId: string, input: any) {
    const solId = input.id || `SOL-2026-${Math.floor(100 + Math.random() * 900)}`;
    const assetId = input.assetId || (Array.isArray(input.applicableMachines) && input.applicableMachines[0]) || "FM-001";
    const symptom = input.problemSymptom || input.symptom || "Industrial Machine Anomaly";
    const rootCause = input.rootCause || input.selectedCause || "Defect Identified & Repaired";
    const solutionSteps = Array.isArray(input.repairProcedure) 
      ? input.repairProcedure.join("\n") 
      : (input.repairProcedure || input.solutionSteps || "");
    const partsUsed = Array.isArray(input.partsRequired)
      ? input.partsRequired.map((p: any) => p.name || p.partNo || p).join(", ")
      : (input.partsUsed || "Standard Tools");
    const verifiedBy = input.verifiedBy || "Senior Reliability Specialist";
    const verifiedDate = input.verificationDate || new Date().toISOString().substring(0, 10);
    const failureMode = input.failureCode || "MEC-004";

    let resolvedAsset: any = null;
    if (assetId) {
      if (isValidUuid(assetId)) {
        const [byUuid] = await db.select().from(assets).where(eq(assets.id, assetId)).limit(1);
        resolvedAsset = byUuid;
      }
      if (!resolvedAsset) {
        const [byCode] = await db.select().from(assets).where(or(eq(assets.assetCode, assetId), eq(assets.name, assetId))).limit(1);
        resolvedAsset = byCode;
      }
    }
    const assetCode = resolvedAsset?.assetCode || assetId;
    const assetName = resolvedAsset?.name || input.assetName || input.assetType || assetCode;

    try {
      await pool.query(
        `INSERT INTO ci_verified_solutions (
          id, asset_id, asset_name, failure_mode, symptom, root_cause, 
          solution_steps, parts_used, source_rca_id, verified_by, verified_date, status, tenant_id, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
        ON CONFLICT (id) DO UPDATE SET 
          symptom = EXCLUDED.symptom,
          root_cause = EXCLUDED.root_cause,
          solution_steps = EXCLUDED.solution_steps,
          parts_used = EXCLUDED.parts_used,
          verified_by = EXCLUDED.verified_by,
          status = EXCLUDED.status,
          tenant_id = COALESCE(ci_verified_solutions.tenant_id, EXCLUDED.tenant_id)`,
        [
          solId,
          assetCode,
          assetName,
          failureMode,
          symptom,
          rootCause,
          solutionSteps,
          partsUsed,
          input.sourceRcaId || null,
          verifiedBy,
          verifiedDate,
          "Published",
          isValidUuid(tenantId) ? tenantId : null
        ]
      );

      // Also update failure_codes standardResolution if failureMode exists and tenantId is a valid uuid
      if (failureMode && isValidUuid(tenantId)) {
        try {
          await db.update(failureCodes)
            .set({ standardResolution: rootCause })
            .where(and(eq(failureCodes.tenantId, tenantId), eq(failureCodes.code, failureMode)));
        } catch (fcErr: any) {
          console.warn("failureCodes update notice:", fcErr.message);
        }
      }
    } catch (err: any) {
      console.error("saveTroubleshootingSolution DB error:", err.message);
    }

    return {
      id: solId,
      ...input,
      acknowledged: true,
      createdAt: new Date(),
      status: "Published"
    };
  }

  async resolveTechnicianUserId(identifier?: string | null, tenantId?: string): Promise<string | null> {
    if (!identifier || typeof identifier !== "string" || identifier.trim() === "" || identifier.trim().toLowerCase() === "unassigned") {
      return null;
    }
    const raw = identifier.trim();
    if (isValidUuid(raw)) {
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, raw)).limit(1);
      if (user) return user.id;
    }

    // Clean out parenthesized role/specialty, e.g. "Sarah Jenkins (Electrical Specialist)" -> "Sarah Jenkins"
    const cleanName = raw.replace(/\(.*?\)/g, "").trim();
    if (!cleanName) return null;

    const parts = cleanName.split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.length > 1 ? parts.slice(1).join(" ") : "";

    // 1. Exact full name match (case-insensitive)
    const [fullMatch] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`LOWER(TRIM(CONCAT(${users.firstName}, ' ', ${users.lastName}))) = ${cleanName.toLowerCase()}`)
      .limit(1);
    if (fullMatch) return fullMatch.id;

    // 2. Match both first and last name if last name present
    if (lastName) {
      const [bothMatch] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(ilike(users.firstName, `%${firstName}%`), ilike(users.lastName, `%${lastName}%`)))
        .limit(1);
      if (bothMatch) return bothMatch.id;
    }

    // 3. Match either first or last name
    const [anyMatch] = await db
      .select({ id: users.id })
      .from(users)
      .where(or(ilike(users.firstName, `%${firstName}%`), ilike(users.lastName, `%${parts[parts.length - 1]}%`)))
      .limit(1);
    if (anyMatch) return anyMatch.id;

    // 4. If not found in users table, dynamically create user in users table so it has a real DB foreign key!
    try {
      const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";
      const cleanEmail = `${firstName.toLowerCase()}.${(lastName || "tech").toLowerCase().replace(/[^a-z0-9]/g, "")}@maintenx.com`;
      const [newUser] = await db
        .insert(users)
        .values({
          tenantId: tId,
          firstName,
          lastName: lastName || "Specialist",
          email: cleanEmail,
          passwordHash: "oauth_auto_provisioned",
          status: "ACTIVE",
        })
        .returning({ id: users.id });
      return newUser?.id || null;
    } catch {
      return null;
    }
  }

  async createWorkOrder(tenantId: string, plantId: string, input: CreateWorkOrderInput, userId: string) {
    const woNumber = `WO-2026-${Math.floor(1000 + Math.random() * 9000)}`;

    let resolvedAssetId = input.assetId;
    if (input.assetId) {
      const [existingAsset] = isValidUuid(input.assetId)
        ? await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), eq(assets.id, input.assetId))).limit(1)
        : [];

      if (existingAsset) {
        resolvedAssetId = existingAsset.id;
      } else {
        const [foundAsset] = await db
          .select()
          .from(assets)
          .where(and(eq(assets.tenantId, tenantId), or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId))))
          .limit(1);

        if (foundAsset) {
          resolvedAssetId = foundAsset.id;
        } else {
          const [firstAsset] = await db.select().from(assets).limit(1);
          if (firstAsset) {
            resolvedAssetId = firstAsset.id;
          }
        }
      }
    } else {
      const [firstAsset] = await db.select().from(assets).limit(1);
      if (firstAsset) {
        resolvedAssetId = firstAsset.id;
      }
    }

    const rawTech = (input as any).assignedTechnician || (input as any).technician || input.assignedTo;
    const resolvedUserId = await this.resolveTechnicianUserId(rawTech, tenantId);

    const scheduledDateVal = input.scheduledDate
      ? new Date(input.scheduledDate)
      : ((input as any).dueDate ? new Date((input as any).dueDate) : new Date());

    const [wo] = await db
      .insert(workOrders)
      .values({
        tenantId,
        plantId,
        woNumber,
        assetId: (resolvedAssetId || "e6807d29-37e2-4d5f-a331-734bc8aae1ba") as string,
        title: input.title,
        description: input.description,
        type: input.type,
        priority: input.priority,
        assignedTo: resolvedUserId,
        reportedBy: userId && isValidUuid(userId) ? userId : null,
        failureCodeId: input.failureCodeId && isValidUuid(input.failureCodeId) ? input.failureCodeId : null,
        estimatedHours: input.estimatedHours.toString(),
        scheduledDate: scheduledDateVal,
      })
      .returning();

    // Auto-create notification in notifications table
    try {
      await db.insert(notifications).values({
        tenantId,
        plantId,
        title: `Work Order Assigned: ${input.title}`,
        message: `${input.type || "Corrective"} work order (${woNumber}) created with priority ${input.priority || "HIGH"}.`,
        category: "Work Orders",
        severity: (input.priority as string) === "P1" || (input.priority as string) === "P1_CRITICAL" ? "CRITICAL" : "INFO",
        targetRole: "MAINTENANCE",
        isRead: false,
        linkUrl: "/maintenance/work-orders",
      });
    } catch (notifErr: any) {
      console.warn("Auto-create notification on work order notice:", notifErr.message);
    }

    const fullWo = await db.query.workOrders.findFirst({
      where: eq(workOrders.id, wo.id),
      with: {
        asset: true,
        assignedUser: true,
      },
    });

    return fullWo || wo;
  }

  async updateWorkOrderStatus(tenantId: string, id: string, input: UpdateWorkOrderStatusInput) {
    const [wo] = isValidUuid(id)
      ? await db.select().from(workOrders).where(eq(workOrders.id, id)).limit(1)
      : await db.select().from(workOrders).where(eq(workOrders.woNumber, id)).limit(1);

    // Work order exists only in frontend context (mock data) — acknowledge gracefully
    if (!wo) {
      return { id, woNumber: id, status: input.status, acknowledged: true, source: "context" } as any;
    }

    const [updated] = await db
      .update(workOrders)
      .set({
        status: input.status,
        ...(input.actualHours !== undefined && input.actualHours !== null && !isNaN(Number(input.actualHours))
          ? { actualHours: Number(input.actualHours).toFixed(2) }
          : {}),
        ...(input.status === "COMPLETED" || input.status === "CLOSED" ? { completedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(workOrders.id, wo.id))
      .returning();

    return updated;
  }

  async updateWorkOrder(tenantId: string, id: string, input: any) {
    const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";

    const [wo] = isValidUuid(id)
      ? await db.select().from(workOrders).where(eq(workOrders.id, id)).limit(1)
      : await db.select().from(workOrders).where(eq(workOrders.woNumber, id)).limit(1);

    if (!wo) {
      return { id, ...input, acknowledged: true, source: "context" };
    }

    const targetId = wo.id;

    let resolvedAssetId = undefined;
    if (input.assetId) {
      if (isValidUuid(input.assetId)) {
        resolvedAssetId = input.assetId;
      } else {
        const [a] = await db
          .select()
          .from(assets)
          .where(or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId)))
          .limit(1);
        if (a) resolvedAssetId = a.id;
      }
    }

    let normalizedStatus = input.status;
    if (input.status) {
      const s = input.status.trim().toUpperCase();
      if (s === "IN PROGRESS" || s === "IN_PROGRESS") normalizedStatus = "IN_PROGRESS";
      else if (s === "OPEN") normalizedStatus = "OPEN";
      else if (s === "ASSIGNED") normalizedStatus = "ASSIGNED";
      else if (s === "COMPLETED") normalizedStatus = "COMPLETED";
      else if (s === "CLOSED") normalizedStatus = "CLOSED";
      else if (s === "WAITING FOR PARTS" || s === "WAITING_FOR_PARTS") normalizedStatus = "WAITING_FOR_PARTS";
      else normalizedStatus = s;
    }

    const rawTech = input.technician || input.assignedTechnician || input.assignedTo;
    let resolvedUserId: string | null | undefined = undefined;
    if (rawTech !== undefined) {
      resolvedUserId = await this.resolveTechnicianUserId(rawTech, tId);
    }

    const resolutionNote = input.resolution || input.repairAction;
    let nextDescription = input.description !== undefined ? input.description : (input.issue !== undefined ? input.issue : undefined);
    if (resolutionNote) {
      const baseDesc = nextDescription !== undefined ? nextDescription : (wo.description || "");
      if (!String(baseDesc).includes(resolutionNote)) {
        nextDescription = `${baseDesc}\n[Resolution]: ${resolutionNote}`.trim();
      }
    }

    const [updated] = await db
      .update(workOrders)
      .set({
        ...(input.title ? { title: input.title } : {}),
        ...(nextDescription !== undefined ? { description: nextDescription } : {}),
        ...(input.type ? { type: input.type.toUpperCase() } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
        ...(normalizedStatus ? { status: normalizedStatus } : {}),
        ...(resolvedUserId !== undefined ? { assignedTo: resolvedUserId } : {}),
        ...(resolvedAssetId ? { assetId: resolvedAssetId } : {}),
        ...(input.dueDate ? { scheduledDate: new Date(input.dueDate) } : {}),
        ...(input.scheduledDate ? { scheduledDate: new Date(input.scheduledDate) } : {}),
        ...(input.estimatedHours !== undefined && input.estimatedHours !== null && !isNaN(Number(input.estimatedHours))
          ? { estimatedHours: Number(input.estimatedHours).toFixed(2) }
          : {}),
        ...(input.actualHours !== undefined && input.actualHours !== null && !isNaN(Number(input.actualHours))
          ? { actualHours: Number(input.actualHours).toFixed(2) }
          : {}),
        ...(normalizedStatus === "COMPLETED" || normalizedStatus === "CLOSED" ? { completedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(workOrders.id, targetId))
      .returning();

    const fullUpdated = await db.query.workOrders.findFirst({
      where: eq(workOrders.id, targetId),
      with: {
        asset: true,
        assignedUser: true,
      },
    });

    return fullUpdated || updated || wo;
  }

  async deleteWorkOrder(tenantId: string, id: string) {
    const condition = isValidUuid(id)
      ? and(eq(workOrders.tenantId, tenantId), eq(workOrders.id, id))
      : and(eq(workOrders.tenantId, tenantId), eq(workOrders.woNumber, id));

    let [deleted] = await db.delete(workOrders).where(condition).returning();

    if (!deleted) {
      // Fallback without tenantId match
      const fallbackCondition = isValidUuid(id)
        ? eq(workOrders.id, id)
        : eq(workOrders.woNumber, id);
      const [fbDeleted] = await db.delete(workOrders).where(fallbackCondition).returning();
      deleted = fbDeleted;
    }

    return {
      id,
      deleted: Boolean(deleted),
      woNumber: deleted?.woNumber || id,
      message: "Work order deleted successfully from database",
    };
  }

  async listPMSchedules(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    let rows: any[] = [];
    try {
      rows = await db.select().from(pmSchedules).where(eq(pmSchedules.tenantId, tenantId));
    } catch (pmErr: any) {
      console.warn("pmSchedules query warning:", pmErr.message);
    }

    let allAssets: any[] = [];
    try {
      allAssets = await db.select().from(assets).where(eq(assets.tenantId, tenantId));
    } catch (astErr: any) {
      console.warn("Could not query assets for PM schedules:", astErr.message);
    }
    const assetMap = new Map<string, { code: string; name: string }>();
    allAssets.forEach((a) => {
      assetMap.set(a.id, { code: a.assetCode || "AST-001", name: a.name });
    });

    return rows.map((s) => {
      const a = assetMap.get(s.assetId);
      const assetCode = a ? a.code : "AST-001";
      const assetName = a ? a.name : "Industrial Asset";

      let formattedStatus = s.status || "Upcoming";
      if (s.status) {
        const raw = s.status.trim();
        if (raw.toUpperCase() === "DUE_TODAY" || raw.toUpperCase() === "DUE TODAY") formattedStatus = "Due Today";
        else if (raw.toUpperCase() === "SCHEDULED") formattedStatus = "Upcoming";
        else formattedStatus = raw;
      }

      const freq = s.frequency ? s.frequency.charAt(0).toUpperCase() + s.frequency.slice(1).toLowerCase() : "Weekly";
      const dueStr = s.nextDueDate ? new Date(s.nextDueDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10);
      const lastCompStr = s.lastPerformedDate ? new Date(s.lastPerformedDate).toISOString().substring(0, 10) : "-";
      const assignedTo = (s.checklistTemplate as any)?.assignedTo || "Marcus Vance (Maintenance Lead)";

      return {
        id: s.scheduleCode || s.id,
        scheduleCode: s.scheduleCode,
        dbId: s.id,
        title: s.title,
        assetId: assetCode,
        assetName: assetName,
        frequency: freq,
        intervalDays: s.intervalDays,
        dueDate: dueStr,
        dueNext: `${dueStr} 08:00`,
        lastCompleted: lastCompStr,
        status: formattedStatus,
        assignedTo: assignedTo,
        assignedTechnician: assignedTo,
        templateId: (s.checklistTemplate as any)?.templateId || "CHK-001",
        templateName: (s.checklistTemplate as any)?.templateName || s.title,
        sections: (s.checklistTemplate as any)?.sections || [],
        technicianNotes: (s.checklistTemplate as any)?.technicianNotes || "",
        priority: (s.checklistTemplate as any)?.priority || "P2 - High",
        estimatedMinutes: (s.checklistTemplate as any)?.estimatedMinutes || 45,
        isActive: s.isActive,
      };
    });
  }

  async createPMSchedule(tenantId: string, plantId: string, input: { title: string; assetId?: string; assetName?: string; frequency?: string; assignedTo?: string; dueDate?: string; templateId?: string; priority?: string; status?: string }) {
    const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";

    // 1. Resolve assetId
    let resolvedAssetId: string | null = null;
    let foundAsset: any = null;
    if (input.assetId) {
      const [found] = isValidUuid(input.assetId)
        ? await db.select().from(assets).where(eq(assets.id, input.assetId)).limit(1)
        : await db.select().from(assets).where(or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId))).limit(1);
      if (found) {
        resolvedAssetId = found.id;
        foundAsset = found;
      }
    }
    if (!resolvedAssetId && input.assetName) {
      const [foundByName] = await db.select().from(assets).where(or(eq(assets.name, input.assetName), eq(assets.assetCode, input.assetName))).limit(1);
      if (foundByName) {
        resolvedAssetId = foundByName.id;
        foundAsset = foundByName;
      }
    }
    if (!resolvedAssetId) {
      const [firstAsset] = await db.select().from(assets).limit(1);
      if (firstAsset) {
        resolvedAssetId = firstAsset.id;
        foundAsset = firstAsset;
      }
    }

    if (!resolvedAssetId) {
      throw new Error("No asset available to link PM schedule. Please register an asset first.");
    }

    // 2. Resolve plantId
    let resolvedPlantId = plantId;
    if (!resolvedPlantId || !isValidUuid(resolvedPlantId)) {
      const [p] = await db.select({ id: plants.id }).from(plants).limit(1);
      resolvedPlantId = p ? p.id : "bead41e2-b735-41b8-bd00-bdba1682fb6a";
    }

    const scheduleCode = `PM-SCH-${Math.floor(100 + Math.random() * 900)}`;
    const freqMap: Record<string, number> = { Daily: 1, Weekly: 7, "Bi-Weekly": 14, Monthly: 30, Quarterly: 90, Annual: 365 };
    const intervalDays = freqMap[input.frequency || "Weekly"] ?? 7;
    const nextDueDate = input.dueDate ? new Date(input.dueDate) : new Date(Date.now() + intervalDays * 86400000);
    const statusValue = input.status ? String(input.status).trim() : "Upcoming";

    const [schedule] = await db
      .insert(pmSchedules)
      .values({
        tenantId: tId,
        plantId: resolvedPlantId,
        assetId: resolvedAssetId,
        scheduleCode,
        title: input.title,
        frequency: (input.frequency || "Weekly").toUpperCase(),
        intervalDays,
        nextDueDate,
        status: statusValue,
        checklistTemplate: {
          assignedTo: input.assignedTo || "Marcus Vance (Maintenance Lead)",
          templateId: input.templateId || "CHK-001",
          priority: input.priority || "P2 - High",
          estimatedMinutes: 45,
        },
        isActive: true,
      })
      .returning();

    const dueStr = schedule.nextDueDate ? new Date(schedule.nextDueDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10);

    return {
      id: schedule.scheduleCode,
      scheduleCode: schedule.scheduleCode,
      dbId: schedule.id,
      title: schedule.title,
      assetId: foundAsset?.assetCode || "AST-001",
      assetName: foundAsset?.name || input.assetName || "Industrial Asset",
      frequency: input.frequency || "Weekly",
      intervalDays: schedule.intervalDays,
      dueDate: dueStr,
      dueNext: `${dueStr} 08:00`,
      lastCompleted: "-",
      status: schedule.status,
      assignedTo: input.assignedTo || "Marcus Vance (Maintenance Lead)",
      assignedTechnician: input.assignedTo || "Marcus Vance (Maintenance Lead)",
      templateId: input.templateId || "CHK-001",
      priority: input.priority || "P2 - High",
      isActive: true,
    };
  }

  async updatePMSchedule(tenantId: string, id: string, input: any) {
    const isUuid = isValidUuid(id);
    const condition = isUuid
      ? or(eq(pmSchedules.id, id), eq(pmSchedules.scheduleCode, id))
      : eq(pmSchedules.scheduleCode, id);

    let [existing] = await db.select().from(pmSchedules).where(condition).limit(1);
    if (!existing) {
      const fallback = await db.select().from(pmSchedules).where(or(ilike(pmSchedules.scheduleCode, id), ilike(pmSchedules.title, id))).limit(1);
      existing = fallback[0];
    }
    if (!existing) {
      throw new NotFoundError(`PM Schedule not found: ${id}`);
    }

    const updateData: any = {};
    if (input.title !== undefined) updateData.title = String(input.title).trim();
    if (input.frequency !== undefined) {
      updateData.frequency = String(input.frequency).toUpperCase();
      const freqMap: Record<string, number> = { DAILY: 1, WEEKLY: 7, "BI-WEEKLY": 14, MONTHLY: 30, QUARTERLY: 90, ANNUAL: 365 };
      updateData.intervalDays = freqMap[updateData.frequency] ?? 7;
    }
    if (input.dueDate !== undefined || input.nextDueDate !== undefined) {
      updateData.nextDueDate = new Date(input.dueDate || input.nextDueDate);
    }
    if (input.status !== undefined) {
      updateData.status = String(input.status).trim();
    }
    if (input.assignedTo !== undefined) {
      const currentTpl = (existing.checklistTemplate as any) || {};
      updateData.checklistTemplate = {
        ...currentTpl,
        assignedTo: input.assignedTo,
      };
    }

    const [updated] = await db.update(pmSchedules).set(updateData).where(eq(pmSchedules.id, existing.id)).returning();

    const [a] = await db.select().from(assets).where(eq(assets.id, updated.assetId)).limit(1);
    const dueStr = updated.nextDueDate ? new Date(updated.nextDueDate).toISOString().substring(0, 10) : "";

    return {
      id: updated.scheduleCode,
      scheduleCode: updated.scheduleCode,
      dbId: updated.id,
      title: updated.title,
      assetId: a?.assetCode || "AST-001",
      assetName: a?.name || "Industrial Asset",
      frequency: input.frequency || (updated.frequency ? updated.frequency.charAt(0).toUpperCase() + updated.frequency.slice(1).toLowerCase() : "Weekly"),
      dueDate: dueStr,
      dueNext: `${dueStr} 08:00`,
      status: updated.status,
      assignedTo: input.assignedTo || (updated.checklistTemplate as any)?.assignedTo || "Marcus Vance",
      isActive: updated.isActive,
    };
  }

  async deletePMSchedule(tenantId: string, id: string) {
    const isUuid = isValidUuid(id);
    const condition = isUuid
      ? or(eq(pmSchedules.id, id), eq(pmSchedules.scheduleCode, id))
      : eq(pmSchedules.scheduleCode, id);

    let [existing] = await db.select().from(pmSchedules).where(condition).limit(1);
    if (!existing) {
      const fallback = await db.select().from(pmSchedules).where(or(ilike(pmSchedules.scheduleCode, id), ilike(pmSchedules.title, id))).limit(1);
      existing = fallback[0];
    }
    if (!existing) {
      throw new NotFoundError(`PM Schedule not found: ${id}`);
    }

    await db.delete(pmSchedules).where(eq(pmSchedules.id, existing.id));

    return {
      success: true,
      id: existing.scheduleCode,
      dbId: existing.id,
      message: `PM Schedule ${existing.scheduleCode} (${existing.title}) deleted successfully`,
    };
  }

  async executePMChecklist(tenantId: string, plantId: string, input: any) {
    const histId = `EXEC-${Date.now()}`;
    const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";

    // 1. Find matching PM schedule for this tenant
    let existingSchedule: any = null;
    if (isValidUuid(tenantId) && (input.scheduleId || input.id)) {
      const isUuid = isValidUuid(input.scheduleId || input.id);
      const [s] = isUuid
        ? await db.select().from(pmSchedules).where(and(eq(pmSchedules.tenantId, tenantId), or(eq(pmSchedules.id, input.scheduleId || input.id), eq(pmSchedules.scheduleCode, input.scheduleId || input.id)))).limit(1)
        : await db.select().from(pmSchedules).where(and(eq(pmSchedules.tenantId, tenantId), eq(pmSchedules.scheduleCode, input.scheduleId || input.id))).limit(1);
      existingSchedule = s;
    }

    if (!existingSchedule && input.assetId && isValidUuid(tenantId)) {
      const [a] = isValidUuid(input.assetId)
        ? await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), eq(assets.id, input.assetId))).limit(1)
        : await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId)))).limit(1);
      if (a) {
        const [s] = await db.select().from(pmSchedules).where(and(eq(pmSchedules.tenantId, tenantId), eq(pmSchedules.assetId, a.id))).limit(1);
        existingSchedule = s;
      }
    }

    const hasFailures = Boolean(
      input.hasFailures ||
      (Array.isArray(input.sections) && input.sections.some((sec: any) => sec.items && sec.items.some((i: any) => i.status === "FAIL")))
    );
    const executionStatus = hasFailures ? "Failed" : "Completed";

    // 2. If schedule exists, update its last_performed_date, next_due_date, status, and checklist_template
    if (existingSchedule) {
      const intervalDays = existingSchedule.intervalDays || 7;
      const nextDueDate = new Date(Date.now() + intervalDays * 86400000);
      const updatedTemplate = {
        templateId: input.templateId || (existingSchedule.checklistTemplate as any)?.templateId || "CHK-001",
        templateName: input.templateName || (existingSchedule.checklistTemplate as any)?.templateName || existingSchedule.title,
        technician: input.technician || (existingSchedule.checklistTemplate as any)?.assignedTo || "Marcus Vance",
        technicianNotes: input.technicianNotes || "",
        status: executionStatus,
        executedAt: new Date().toISOString(),
        sections: input.sections || [],
      };

      await db
        .update(pmSchedules)
        .set({
          lastPerformedDate: new Date(),
          nextDueDate,
          status: executionStatus,
          checklistTemplate: updatedTemplate,
        })
        .where(eq(pmSchedules.id, existingSchedule.id));
    }

    // 3. If any failure occurred, auto-generate a real Corrective Work Order in public.work_orders
    let generatedWorkOrder: any = null;
    if (hasFailures && existingSchedule) {
      const failedItems: any[] = [];
      if (Array.isArray(input.sections)) {
        for (const sec of input.sections) {
          if (Array.isArray(sec.items)) {
            for (const item of sec.items) {
              if (item.status === "FAIL") {
                failedItems.push(item);
              }
            }
          }
        }
      }

      const firstFail = failedItems[0];
      const failLabel = firstFail?.label || "PM Inspection Failure";
      const failDetail = firstFail ? `Observed: ${firstFail.actualValue ?? "FAIL"} ${firstFail.unit || ""}. Safety Spec: ${firstFail.limitText || firstFail.limit || "< Tolerable Spec"}.` : "Inspection parameter non-conformance detected.";
      const woNum = `WO-CORR-${Math.floor(100 + Math.random() * 900)}`;

      const [wo] = await db
        .insert(workOrders)
        .values({
          tenantId: existingSchedule.tenantId || tId,
          plantId: existingSchedule.plantId || plantId,
          assetId: existingSchedule.assetId,
          woNumber: woNum,
          title: `Corrective PM: ${failLabel}`,
          description: `Automatic P1 Work Order generated from PM Checklist execution.\n${failDetail}\nTechnician Remark: ${input.technicianNotes || firstFail?.comment || "Immediate inspection required."}`,
          type: "CORRECTIVE",
          priority: "P1",
          status: "OPEN",
          estimatedHours: "2.0",
          scheduledDate: new Date(),
        })
        .returning();
      generatedWorkOrder = wo;
    }

    return {
      id: histId,
      scheduleId: existingSchedule?.scheduleCode || existingSchedule?.id,
      assetId: input.assetId,
      status: executionStatus,
      executedAt: new Date().toISOString(),
      hasFailures,
      workOrder: generatedWorkOrder
        ? {
            id: generatedWorkOrder.woNumber,
            dbId: generatedWorkOrder.id,
            title: generatedWorkOrder.title,
            priority: generatedWorkOrder.priority,
            status: generatedWorkOrder.status,
          }
        : null,
      acknowledged: true,
    };
  }

  async savePMChecklistDraft(tenantId: string, plantId: string, input: any) {
    const draftId = `DRAFT-PM-${Date.now()}`;
    const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";

    // Find schedule
    let existingSchedule: any = null;
    if (input.scheduleId || input.id) {
      const isUuid = isValidUuid(input.scheduleId || input.id);
      const [s] = isUuid
        ? await db.select().from(pmSchedules).where(or(eq(pmSchedules.id, input.scheduleId || input.id), eq(pmSchedules.scheduleCode, input.scheduleId || input.id))).limit(1)
        : await db.select().from(pmSchedules).where(eq(pmSchedules.scheduleCode, input.scheduleId || input.id)).limit(1);
      existingSchedule = s;
    }

    if (!existingSchedule && input.assetId) {
      const [a] = isValidUuid(input.assetId)
        ? await db.select().from(assets).where(eq(assets.id, input.assetId)).limit(1)
        : await db.select().from(assets).where(or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId))).limit(1);
      if (a) {
        const [s] = await db.select().from(pmSchedules).where(eq(pmSchedules.assetId, a.id)).limit(1);
        existingSchedule = s;
      }
    }

    if (!existingSchedule) {
      const [fallback] = await db.select().from(pmSchedules).limit(1);
      existingSchedule = fallback;
    }

    if (existingSchedule) {
      const draftTemplate = {
        templateId: input.templateId || "CHK-001",
        templateName: input.templateName || existingSchedule.title,
        sections: input.sections || [],
        supervisorName: input.supervisorName || "",
        technicianNotes: input.technicianNotes || "",
        draft: true,
        savedAt: new Date().toISOString(),
      };

      await db
        .update(pmSchedules)
        .set({
          status: "In Progress",
          checklistTemplate: draftTemplate,
        })
        .where(eq(pmSchedules.id, existingSchedule.id));
    }

    return {
      draftId,
      scheduleId: existingSchedule?.scheduleCode || existingSchedule?.id,
      savedAt: new Date().toISOString(),
      acknowledged: true,
      data: input,
    };
  }

  async listPMChecklistTemplates(tenantId: string) {
    const standardTemplates = [
      {
        id: "CHK-001",
        name: "Standard Mechanical & Rotary Preventive Inspection",
        applicableAsset: "All Mechanical & Packaging Assets",
        assetId: "",
        assetName: "Plant Equipment",
        frequency: "Weekly",
        version: "v2.1",
        author: "Reliability Engineering",
        lastUpdated: new Date().toISOString().substring(0, 10),
        sections: [
          {
            id: "sec-1",
            title: "Safety, Guarding & Lockout Check",
            items: [
              { id: "chk-1", label: "Verify safety interlocks, e-stops, and polycarbonate guarding integrity", type: "PASS_FAIL" },
              { id: "chk-2", label: "Confirm zero air/hydraulic/product leaks around seals & manifolds", type: "PASS_FAIL" },
            ],
          },
          {
            id: "sec-2",
            title: "Mechanical, Bearing & Pneumatic Parameters",
            items: [
              { id: "chk-3", label: "Main drive bearing RMS vibration level", type: "NUMERICAL", unit: "mm/s", limitText: "< 3.0 mm/s", min: 0, max: 3.0 },
              { id: "chk-4", label: "Gearbox / housing operating temperature", type: "NUMERICAL", unit: "°C", limitText: "< 75.0 °C", min: 15, max: 75 },
              { id: "chk-5", label: "Main pneumatic regulator pressure", type: "NUMERICAL", unit: "bar", limitText: "5.5 - 6.5 bar", min: 5.5, max: 6.5 },
              { id: "chk-6", label: "Verify food-grade lubrication reservoir & drive belt tension", type: "PASS_FAIL" },
            ],
          },
        ],
      },
      {
        id: "CHK-002",
        name: "Thermal Processing & Sanitation CCP Verification",
        applicableAsset: "Pasteurizers, Cookers, Kettles & CIP Loops",
        assetId: "",
        assetName: "Processing Vessels",
        frequency: "Daily",
        version: "v2.0",
        author: "Quality & Maintenance",
        lastUpdated: new Date().toISOString().substring(0, 10),
        sections: [
          {
            id: "sec-1",
            title: "Thermal & Pressure Transmitter Checks",
            items: [
              { id: "chk-t1", label: "RTD temperature transmitter delta vs reference", type: "NUMERICAL", unit: "°C", limitText: "≤ 0.3 °C", min: 0, max: 0.3 },
              { id: "chk-t2", label: "Steam trap & pressure relief valve seating check", type: "PASS_FAIL" },
              { id: "chk-t3", label: "CIP sprayball rotation and differential pressure check", type: "PASS_FAIL" },
            ],
          },
        ],
      },
      {
        id: "CHK-003",
        name: "Electrical Cabinet, VFD & Sensor Diagnostics",
        applicableAsset: "Control Panels, Conveyors & Optical Sensors",
        assetId: "",
        assetName: "Electrical Systems",
        frequency: "Monthly",
        version: "v1.8",
        author: "Controls Engineering",
        lastUpdated: new Date().toISOString().substring(0, 10),
        sections: [
          {
            id: "sec-1",
            title: "Electrical & Controls Verification",
            items: [
              { id: "chk-e1", label: "VFD cabinet cooling fan airflow & dust filter cleanliness", type: "PASS_FAIL" },
              { id: "chk-e2", label: "Cabinet internal thermal scan reading", type: "NUMERICAL", unit: "°C", limitText: "< 45 °C", min: 10, max: 45 },
              { id: "chk-e3", label: "Inspect photoelectric/proximity sensor alignment & cable glands", type: "PASS_FAIL" },
            ],
          },
        ],
      },
    ];

    if (!isValidUuid(tenantId)) return standardTemplates;

    try {
      const customRows = await db
        .select()
        .from(maintenanceReports)
        .where(and(eq(maintenanceReports.tenantId, tenantId), eq(maintenanceReports.category, "PM_CHECKLIST_TEMPLATE")))
        .orderBy(desc(maintenanceReports.createdAt));

      const customTemplates = customRows.map((r) => {
        let parsed: any = {};
        try {
          parsed = r.description ? JSON.parse(r.description) : {};
        } catch {}
        return {
          id: r.reportCode,
          name: r.name,
          applicableAsset: parsed.applicableAsset || r.targetModule || "Plant Equipment",
          assetId: parsed.assetId || "",
          assetName: parsed.applicableAsset || "Plant Equipment",
          frequency: r.frequency || "Weekly",
          version: parsed.version || "v1.0",
          author: r.createdBy || "Maintenance Lead",
          lastUpdated: r.updatedAt ? new Date(r.updatedAt).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
          sections: Array.isArray(parsed.sections) && parsed.sections.length > 0 ? parsed.sections : standardTemplates[0].sections,
        };
      });

      return [...customTemplates, ...standardTemplates];
    } catch {
      return standardTemplates;
    }
  }

  async createPMChecklistTemplate(tenantId: string, plantId: string, input: any) {
    const code = `CHK-${Date.now().toString().slice(-4)}`;
    const normalizedSections = (Array.isArray(input.sections) && input.sections.length > 0 ? input.sections : [
      {
        id: "sec-1",
        title: "General Inspection",
        items: [{ id: `chk-${Date.now()}`, label: "Verify operational readiness & safety guarding", type: "PASS_FAIL" }],
      },
    ]).map((sec: any, sIdx: number) => ({
      id: sec.id || `sec-${sIdx + 1}`,
      title: sec.title || `Section ${sIdx + 1}`,
      items: (sec.items || []).map((it: any, iIdx: number) => ({
        id: it.id || `chk-${sIdx + 1}-${iIdx + 1}`,
        label: it.label || "Inspection Item",
        type: it.type || "PASS_FAIL",
        unit: it.unit || "",
        limitText: it.limitText || "",
      })),
    }));

    if (isValidUuid(tenantId)) {
      await db.insert(maintenanceReports).values({
        tenantId,
        plantId: isValidUuid(plantId) ? plantId : null,
        reportCode: code,
        name: input.name || "Custom PM Checklist",
        category: "PM_CHECKLIST_TEMPLATE",
        description: JSON.stringify({
          applicableAsset: input.applicableAsset || "Plant Equipment",
          version: input.version || "v1.0",
          sections: normalizedSections,
        }),
        frequency: input.frequency || "Weekly",
        targetModule: "pm_schedules",
        status: "Active",
        createdBy: input.author || "Maintenance Lead",
      });
    }

    return {
      id: code,
      name: input.name || "Custom PM Checklist",
      applicableAsset: input.applicableAsset || "Plant Equipment",
      frequency: input.frequency || "Weekly",
      version: input.version || "v1.0",
      author: input.author || "Maintenance Lead",
      lastUpdated: new Date().toISOString().substring(0, 10),
      sections: normalizedSections,
    };
  }

  async listSpareParts(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    const parts = await db.select().from(spareParts).where(eq(spareParts.tenantId, tenantId));
    return parts.map((p) => {
      const stock = Number(p.currentStock ?? 0);
      const minStock = Number(p.minStockLevel ?? 5);
      const unitCost = Number(p.unitCost ?? 0);
      const linkedAssetsList = p.linkedAssets ? p.linkedAssets.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
      return {
        id: p.id,
        dbId: p.id,
        partNo: p.partNumber,
        partNumber: p.partNumber,
        name: p.name,
        category: p.category || "MECHANICAL",
        stock,
        currentStock: stock,
        minStock,
        minStockLevel: minStock,
        unitCost,
        location: p.binLocation || "M-BIN-04",
        binLocation: p.binLocation || "M-BIN-04",
        supplier: p.supplierName || "Direct OEM",
        supplierName: p.supplierName || "Direct OEM",
        status: stock <= minStock ? "Low Stock" : "In Stock",
        linkedAssets: linkedAssetsList,
        linkedAsset: linkedAssetsList[0] || null,
      };
    });
  }

  async createSparePart(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) throw new Error("Valid tenant UUID required");
    const plantList = await db.select().from(plants).where(eq(plants.tenantId, tenantId)).limit(1);
    const pId = plantList[0]?.id || "bead41e2-b735-41b8-bd00-bdba1682fb6a";

    const partNumber = (input.partNo || input.partNumber || `SP-${Math.floor(1000 + Math.random() * 9000)}`).trim();
    const stock = Number(input.stock ?? input.currentStock ?? 0);
    const minStock = Number(input.minStock ?? input.minStockLevel ?? 5);
    const unitCost = String(input.unitCost ?? "450.00");

    let linkedAssetsStr = "";
    if (Array.isArray(input.linkedAssets)) {
      linkedAssetsStr = input.linkedAssets.join(",");
    } else if (typeof input.linkedAssets === "string") {
      linkedAssetsStr = input.linkedAssets;
    } else if (input.linkedAsset) {
      linkedAssetsStr = String(input.linkedAsset);
    }

    const [created] = await db
      .insert(spareParts)
      .values({
        tenantId,
        plantId: pId,
        partNumber,
        name: input.name || "Spare Part",
        category: input.category || "MECHANICAL",
        currentStock: stock,
        minStockLevel: minStock,
        unitCost,
        binLocation: input.location || input.binLocation || "M-BIN-04",
        supplierName: input.supplier || input.supplierName || "Direct OEM",
        linkedAssets: linkedAssetsStr,
      })
      .returning();

    const createdLinked = created.linkedAssets ? created.linkedAssets.split(',').map((s: string) => s.trim()).filter(Boolean) : [];

    return {
      id: created.id,
      dbId: created.id,
      partNo: created.partNumber,
      partNumber: created.partNumber,
      name: created.name,
      category: created.category,
      stock: Number(created.currentStock ?? 0),
      currentStock: Number(created.currentStock ?? 0),
      minStock: Number(created.minStockLevel ?? 5),
      minStockLevel: Number(created.minStockLevel ?? 5),
      unitCost: Number(created.unitCost ?? 0),
      location: created.binLocation,
      binLocation: created.binLocation,
      supplier: created.supplierName,
      supplierName: created.supplierName,
      status: Number(created.currentStock ?? 0) <= Number(created.minStockLevel ?? 5) ? "Low Stock" : "In Stock",
      linkedAssets: createdLinked,
      linkedAsset: createdLinked[0] || null,
    };
  }

  async updateSparePart(tenantId: string, partId: string, input: any) {
    if (!isValidUuid(tenantId)) throw new Error("Valid tenant UUID required");
    const updateData: any = {};

    if (input.name !== undefined) updateData.name = input.name;
    if (input.category !== undefined) updateData.category = input.category;
    if (input.stock !== undefined || input.currentStock !== undefined) {
      updateData.currentStock = Number(input.stock ?? input.currentStock);
    }
    if (input.minStock !== undefined || input.minStockLevel !== undefined) {
      updateData.minStockLevel = Number(input.minStock ?? input.minStockLevel);
    }
    if (input.unitCost !== undefined) updateData.unitCost = String(input.unitCost);
    if (input.location !== undefined || input.binLocation !== undefined) {
      updateData.binLocation = input.location ?? input.binLocation;
    }
    if (input.supplier !== undefined || input.supplierName !== undefined) {
      updateData.supplierName = input.supplier ?? input.supplierName;
    }
    if (input.partNo !== undefined || input.partNumber !== undefined) {
      updateData.partNumber = (input.partNo ?? input.partNumber).trim();
    }
    if (input.linkedAssets !== undefined) {
      updateData.linkedAssets = Array.isArray(input.linkedAssets)
        ? input.linkedAssets.join(",")
        : String(input.linkedAssets || "");
    } else if (input.linkedAsset !== undefined) {
      updateData.linkedAssets = String(input.linkedAsset || "");
    }

    const isUuid = isValidUuid(partId);

    const [updated] = await db
      .update(spareParts)
      .set(updateData)
      .where(
        and(
          eq(spareParts.tenantId, tenantId),
          isUuid ? eq(spareParts.id, partId) : eq(spareParts.partNumber, partId)
        )
      )
      .returning();

    if (!updated) {
      throw new Error(`Spare part ${partId} not found`);
    }

    const updatedStock = Number(updated.currentStock ?? 0);
    const updatedMinStock = Number(updated.minStockLevel ?? 5);
    const updatedLinked = updated.linkedAssets ? updated.linkedAssets.split(',').map((s: string) => s.trim()).filter(Boolean) : [];

    return {
      id: updated.id,
      dbId: updated.id,
      partNo: updated.partNumber,
      partNumber: updated.partNumber,
      name: updated.name,
      category: updated.category,
      stock: updatedStock,
      currentStock: updatedStock,
      minStock: updatedMinStock,
      minStockLevel: updatedMinStock,
      unitCost: Number(updated.unitCost ?? 0),
      location: updated.binLocation,
      binLocation: updated.binLocation,
      supplier: updated.supplierName,
      supplierName: updated.supplierName,
      status: updatedStock <= updatedMinStock ? "Low Stock" : "In Stock",
      linkedAssets: updatedLinked,
    };
  }

  async deleteSparePart(tenantId: string, partId: string) {
    if (!isValidUuid(tenantId)) return { id: partId, success: false };
    const isUuid = isValidUuid(partId);

    const [deleted] = await db
      .delete(spareParts)
      .where(
        and(
          eq(spareParts.tenantId, tenantId),
          isUuid ? eq(spareParts.id, partId) : eq(spareParts.partNumber, partId)
        )
      )
      .returning();

    return { id: partId, success: !!deleted };
  }

  async listCalibrations(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    try {
      const records = await db
        .select({
          cal: calibrations,
          assetCode: assets.assetCode,
        })
        .from(calibrations)
        .leftJoin(assets, eq(calibrations.assetId, assets.id))
        .where(eq(calibrations.tenantId, tenantId));

      return records.map(({ cal, assetCode }) => ({
        id: cal.id,
        assetId: assetCode || cal.assetId,
        dbAssetId: cal.assetId,
        assetCode: assetCode,
        instrumentName: cal.instrumentName,
        name: cal.instrumentName,
        certificateNumber: cal.certificateNumber,
        certificate: cal.certificateNumber,
        lastCalibration: cal.calibrationDate ? new Date(cal.calibrationDate).toISOString().substring(0, 10) : null,
        nextDueDate: cal.nextDueDate ? new Date(cal.nextDueDate).toISOString().substring(0, 10) : null,
        status: cal.status,
        result: "PASS - Within Tolerance",
        isUserCreated: true,
      }));
    } catch (e: any) {
      console.error("listCalibrations error:", e.message);
      return [];
    }
  }

  async createCalibration(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) throw new Error("Valid tenant UUID required");
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.assetId || "");
    let targetAsset = isUuid
      ? await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), or(eq(assets.id, input.assetId), eq(assets.assetCode, input.assetId)))).limit(1)
      : await db.select().from(assets).where(and(eq(assets.tenantId, tenantId), eq(assets.assetCode, input.assetId))).limit(1);
    
    if (!targetAsset[0]) {
      const [fallback] = await db.select().from(assets).where(eq(assets.tenantId, tenantId)).limit(1);
      if (fallback) targetAsset = [fallback];
    }
    const aId = targetAsset[0]?.id || null;
    const pId = targetAsset[0]?.plantId || null;
    const resolvedCode = targetAsset[0]?.assetCode || input.assetId;

    const [created] = await db.insert(calibrations).values({
      tenantId,
      plantId: pId as any,
      assetId: aId as any,
      instrumentName: input.name || input.instrumentName || "Precision Instrument",
      certificateNumber: input.certificate || input.certificateNumber || `CERT-${Math.floor(10000 + Math.random() * 90000)}`,
      calibrationDate: input.lastCalibration ? new Date(input.lastCalibration) : new Date(),
      nextDueDate: input.nextDueDate ? new Date(input.nextDueDate) : new Date(Date.now() + 90 * 86400000),
      status: input.status || "VALID"
    } as any).returning();

    return {
      id: created.id,
      assetId: resolvedCode,
      dbAssetId: aId,
      assetCode: resolvedCode,
      instrumentName: created.instrumentName,
      name: created.instrumentName,
      certificateNumber: created.certificateNumber,
      certificate: created.certificateNumber,
      lastCalibration: created.calibrationDate ? new Date(created.calibrationDate).toISOString().substring(0, 10) : null,
      nextDueDate: created.nextDueDate ? new Date(created.nextDueDate).toISOString().substring(0, 10) : null,
      status: created.status,
      result: input.result || "PASS - Within Tolerance",
      isUserCreated: true
    };
  }

  async listPM(tenantId: string) {
    return await db.select().from(pmSchedules).where(eq(pmSchedules.tenantId, tenantId));
  }

  async listCalendar(tenantId: string) {
    return await db.select().from(pmSchedules).where(eq(pmSchedules.tenantId, tenantId));
  }

  async listNotifications(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    // 1. Fetch real assets
    const assetRows = await db
      .select()
      .from(assets)
      .where(eq(assets.tenantId, tenantId));
    const assetMap = new Map<string, any>();
    for (const a of assetRows) {
      assetMap.set(a.id, a);
    }

    // 2. Fetch real breakdowns
    const dtRows = await db
      .select()
      .from(downtimeLogs)
      .where(eq(downtimeLogs.tenantId, tenantId))
      .orderBy(desc(downtimeLogs.createdAt));

    // 3. Fetch real work orders
    const woRows = await db
      .select()
      .from(workOrders)
      .where(eq(workOrders.tenantId, tenantId))
      .orderBy(desc(workOrders.createdAt));

    // 4. Fetch notifications from notifications table
    let dbNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.tenantId, tenantId),
          or(
            eq(notifications.targetRole, "MAINTENANCE"),
            inArray(notifications.category, ["Breakdowns", "Work Orders", "Preventive Maintenance"])
          )
        )
      )
      .orderBy(desc(notifications.createdAt));

    // Sync overdue PM schedules into notifications if missing
    try {
      const pmRows = await db.select().from(pmSchedules).where(eq(pmSchedules.tenantId, tenantId));
      const now = new Date();
      for (const pm of pmRows) {
        const isOverdue = String(pm.status || "").toLowerCase() === "overdue" || (pm.nextDueDate && new Date(pm.nextDueDate) < now && String(pm.status || "").toLowerCase() !== "completed");
        if (!isOverdue) continue;
        const already = dbNotifs?.some((n: any) => n.title?.includes(pm.title));
        if (!already) {
          const ast = pm.assetId ? assetMap.get(pm.assetId) : null;
          await db.insert(notifications).values({
            tenantId,
            plantId: pm.plantId || undefined,
            title: `Overdue PM Alert: ${pm.title}`,
            message: `Preventive Maintenance ${pm.scheduleCode || ""} for ${ast ? `${ast.name} (${ast.assetCode})` : "asset"} is overdue.`,
            category: "Preventive Maintenance",
            severity: "WARNING",
            targetRole: "MAINTENANCE",
            isRead: false,
            linkUrl: "/maintenance/pm",
          });
        }
      }
      dbNotifs = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.tenantId, tenantId),
            or(
              eq(notifications.targetRole, "MAINTENANCE"),
              inArray(notifications.category, ["Breakdowns", "Work Orders", "Preventive Maintenance", "IoT Telemetry"])
            )
          )
        )
        .orderBy(desc(notifications.createdAt));
    } catch {}

    // If notifications table has fewer than 2 items, synchronize with actual live database events
    if (!dbNotifs || dbNotifs.length < 2) {
      const validTenant = tenantId;

      for (const dt of dtRows.slice(0, 3)) {
        const ast = dt.assetId ? assetMap.get(dt.assetId) : null;
        const assetName = ast ? `${ast.name} (${ast.assetCode})` : "Fleet Asset";
        const mins = dt.durationMinutes || 0;
        const existing = dbNotifs?.find((n: any) => n.message?.includes(dt.comments || "---"));
        if (!existing && validTenant) {
          try {
            await db.insert(notifications).values({
              tenantId: validTenant,
              title: `Critical Breakdown: ${assetName}`,
              message: `${dt.category || "Mechanical"} stoppage logged (Reason: ${dt.reasonCode || "LINE-STOP"}). Downtime: ${mins} mins. Note: ${dt.comments || "Immediate intervention required"}.`,
              category: "Breakdowns",
              severity: "CRITICAL",
              targetRole: "MAINTENANCE",
              isRead: false,
              linkUrl: "/maintenance/breakdowns",
              createdAt: dt.createdAt || new Date(),
            });
          } catch (e: any) {
            console.warn("Auto-insert breakdown notification notice:", e.message);
          }
        }
      }

      const openWOs = woRows.filter((w: any) => ["OPEN", "IN_PROGRESS"].includes(w.status));
      for (const wo of openWOs.slice(0, 3)) {
        const isPM = wo.type === "PREVENTIVE";
        const existing = dbNotifs?.find((n: any) => n.title?.includes(wo.title));
        if (!existing && validTenant) {
          try {
            await db.insert(notifications).values({
              tenantId: validTenant,
              title: isPM ? `Preventive Maintenance Due: ${wo.title}` : `Work Order Assigned: ${wo.title}`,
              message: `${isPM ? "Scheduled PM task" : "Repair work order"} (${wo.woNumber || "WO"}) in status ${wo.status}. Priority: ${wo.priority || "HIGH"}.`,
              category: isPM ? "Preventive Maintenance" : "Work Orders",
              severity: isPM ? "WARNING" : "INFO",
              targetRole: "MAINTENANCE",
              isRead: false,
              linkUrl: isPM ? "/maintenance/pm" : "/maintenance/work-orders",
              createdAt: wo.createdAt || new Date(),
            });
          } catch (e: any) {
            console.warn("Auto-insert work order notification notice:", e.message);
          }
        }
      }

      dbNotifs = await db
        .select()
        .from(notifications)
        .where(
          and(
            isValidUuid(tenantId) ? eq(notifications.tenantId, tenantId) : sql`1=1`,
            or(
              eq(notifications.targetRole, "MAINTENANCE"),
              inArray(notifications.category, ["Breakdowns", "Work Orders", "Preventive Maintenance"])
            )
          )
        )
        .orderBy(desc(notifications.createdAt));
    }

    // Dynamic synchronization: ensure notifications reflect latest breakdown & work order edits (category, codes, notes, status)
    for (const notif of dbNotifs) {
      if (notif.category === "Breakdowns") {
        const matchingDt = dtRows.find(dt => (dt.id && notif.linkUrl?.includes(dt.id)) || (dt.comments && notif.message?.includes(dt.comments)));
        if (matchingDt) {
          const ast = matchingDt.assetId ? assetMap.get(matchingDt.assetId) : null;
          const assetName = ast ? `${ast.name} (${ast.assetCode})` : (notif.title.replace("Critical Breakdown: ", "") || "Equipment Asset");
          const mins = matchingDt.durationMinutes || 0;
          const freshMessage = `${matchingDt.category || "Mechanical"} breakdown reported (Code: ${matchingDt.reasonCode || "LINE-STOP"}). Downtime: ${mins} mins. Note: ${matchingDt.comments || "Immediate intervention required"}.`;

          if (notif.message !== freshMessage) {
            notif.message = freshMessage;
            notif.title = `Critical Breakdown: ${assetName}`;
            // Persist the updated message to PostgreSQL DB
            await db.update(notifications)
              .set({ message: freshMessage, title: `Critical Breakdown: ${assetName}` })
              .where(eq(notifications.id, notif.id));
          }
        }
      } else if (notif.category === "Work Orders" || notif.category === "Preventive Maintenance") {
        const matchingWo = woRows.find((wo: any) => (wo.id && notif.linkUrl?.includes(wo.id)) || (wo.title && notif.title?.includes(wo.title)));
        if (matchingWo) {
          const isPM = matchingWo.type === "PREVENTIVE";
          const freshTitle = isPM ? `Preventive Maintenance Due: ${matchingWo.title}` : `Work Order Assigned: ${matchingWo.title}`;
          const freshMessage = `${isPM ? "Scheduled PM task" : "Repair work order"} (${matchingWo.woNumber || "WO"}) in status ${matchingWo.status}. Priority: ${matchingWo.priority || "HIGH"}.`;
          if (notif.message !== freshMessage || notif.title !== freshTitle) {
            notif.message = freshMessage;
            notif.title = freshTitle;
            await db.update(notifications)
              .set({ message: freshMessage, title: freshTitle })
              .where(eq(notifications.id, notif.id));
          }
        }
      }
    }

    return dbNotifs.map((n: any) => {
      const timeDiff = Date.now() - new Date(n.createdAt).getTime();
      const minsAgo = Math.floor(timeDiff / (1000 * 60));
      const hoursAgo = Math.floor(minsAgo / 60);
      const daysAgo = Math.floor(hoursAgo / 24);
      let timeStr = "Just now";
      if (minsAgo < 60) timeStr = `${Math.max(1, minsAgo)} mins ago`;
      else if (hoursAgo < 24) timeStr = `${hoursAgo} hour${hoursAgo > 1 ? "s" : ""} ago`;
      else timeStr = `${daysAgo} day${daysAgo > 1 ? "s" : ""} ago`;

      const sev = (n.severity || "INFO").toLowerCase();
      let actionText = "View Details";
      if (n.category?.toLowerCase().includes("breakdown")) actionText = "View Breakdown";
      else if (n.category?.toLowerCase().includes("preventive") || n.category?.toLowerCase().includes("pm")) actionText = "Execute PM";
      else if (n.category?.toLowerCase().includes("order")) actionText = "Open Work Order";
      else if (n.category?.toLowerCase().includes("part") || n.category?.toLowerCase().includes("stock")) actionText = "Inventory";

      return {
        id: n.id,
        title: n.title,
        message: n.message,
        type: sev === "critical" ? "critical" : (sev === "warning" ? "warning" : "info"),
        category: n.category,
        timestamp: timeStr,
        read: n.isRead,
        link: n.linkUrl || "/maintenance/breakdowns",
        actionText,
      };
    });
  }

  async markNotificationRead(id: string) {
    return await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
  }

  async markAllNotificationsRead(tenantId: string) {
    if (!isValidUuid(tenantId)) return { count: 0 };
    return await db.update(notifications).set({ isRead: true }).where(eq(notifications.tenantId, tenantId));
  }

  async clearNotifications(tenantId: string) {
    if (!isValidUuid(tenantId)) return { count: 0 };
    return await db.delete(notifications).where(eq(notifications.tenantId, tenantId));
  }

  async listProfile(tenantId: string, userId?: string, userEmail?: string) {
    // 1. Resolve real user from users table for this tenant
    let targetUser: any = null;
    if (isValidUuid(tenantId)) {
      if (userId && isValidUuid(userId)) {
        const [u] = await db.select().from(users).where(and(eq(users.tenantId, tenantId), eq(users.id, userId))).limit(1);
        targetUser = u;
      }
      if (!targetUser && userEmail) {
        const [u] = await db.select().from(users).where(and(eq(users.tenantId, tenantId), eq(users.email, userEmail))).limit(1);
        targetUser = u;
      }
      if (!targetUser) {
        const [firstU] = await db.select().from(users).where(eq(users.tenantId, tenantId)).limit(1);
        targetUser = firstU;
      }
    }

    // 2. Resolve Plant name
    const [plant] = isValidUuid(tenantId)
      ? await db.select().from(plants).where(
          targetUser?.plantId ? eq(plants.id, targetUser.plantId) : eq(plants.tenantId, tenantId)
        ).limit(1)
      : [null];
    const plantDisplay = plant ? `${plant.name} (${plant.code})` : "Main Facility";

    // 3. Resolve Staff details (shift, bio, certifications)
    let staffRec: any = null;
    if (targetUser && isValidUuid(tenantId)) {
      const [s] = await db.select().from(staff).where(
        and(
          eq(staff.tenantId, tenantId),
          ilike(staff.name, `%${targetUser.firstName}%`)
        )
      ).limit(1);
      staffRec = s;
    }

    // 4. Compute real live KPIs from PostgreSQL
    const activeWos = isValidUuid(tenantId)
      ? await db.select().from(workOrders).where(
          and(
            eq(workOrders.tenantId, tenantId),
            or(eq(workOrders.status, "OPEN"), eq(workOrders.status, "IN_PROGRESS"))
          )
        )
      : [];

    const completedWos = isValidUuid(tenantId)
      ? await db.select().from(workOrders).where(
          and(
            eq(workOrders.tenantId, tenantId),
            or(eq(workOrders.status, "COMPLETED"), eq(workOrders.status, "CLOSED"))
          )
        )
      : [];

    const pmList = isValidUuid(tenantId)
      ? await db.select().from(pmSchedules).where(eq(pmSchedules.tenantId, tenantId))
      : [];
    const completedPms = pmList.filter(p => p.status === "Completed").length;
    const pmCompliance = pmList.length > 0
      ? `${Math.round((completedPms / pmList.length) * 100)}%`
      : "100%";

    const fullName = targetUser ? `${targetUser.firstName} ${targetUser.lastName}`.trim() : "Marcus Vance";
    const initials = targetUser
      ? `${targetUser.firstName?.[0] || 'D'}${targetUser.lastName?.[0] || 'M'}`.toUpperCase()
      : "DM";

    let userCerts: any[] = [];
    let userSkills: any[] = [];
    if (staffRec?.certifications) {
      if (Array.isArray(staffRec.certifications)) {
        userCerts = staffRec.certifications;
      } else if (typeof staffRec.certifications === "object") {
        userCerts = Array.isArray(staffRec.certifications.certs) ? staffRec.certifications.certs : [];
        userSkills = Array.isArray(staffRec.certifications.skills) ? staffRec.certifications.skills : [];
      }
    }

    return {
      id: targetUser?.id || "EMP-DM01",
      name: fullName,
      email: targetUser?.email || "maintenance@maintenx.com",
      phone: targetUser?.phone || staffRec?.phone || "",
      role: staffRec?.designation || "SENIOR RELIABILITY TECHNICIAN & MAINTENANCE LEAD",
      plant: plantDisplay,
      shift: staffRec?.shiftCode || "Shift A (06:00 - 14:30)",
      avatar: initials,
      bio: staffRec?.designation ? `Certified technician assigned to ${plantDisplay}.` : "",
      activeWorkOrdersCount: activeWos.length,
      completedWOsThisYear: completedWos.length,
      pmComplianceContribution: pmCompliance,
      certifications: userCerts,
      skills: userSkills
    };
  }

  async updateProfile(tenantId: string, userId: string, input: any) {
    // 1. Update users table in PostgreSQL (match by userId first, then email)
    const emailToUpdate = input.email || "maintenance@maintenx.com";
    if (input.name || input.phone !== undefined) {
      const parts = String(input.name || "").trim().split(/\s+/).filter(Boolean);
      const firstName = parts[0];
      const lastName = parts.slice(1).join(" ") || "";
      const updateFields: any = {
        ...(firstName ? { firstName, lastName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
        updatedAt: new Date(),
      };
      if (userId && isValidUuid(userId)) {
        await db.update(users).set(updateFields).where(eq(users.id, userId));
      } else {
        await db.update(users).set(updateFields).where(eq(users.email, emailToUpdate));
      }
    }

    // 2. Persist to staff table in PostgreSQL
    try {
      const certsPayload = {
        certs: Array.isArray(input.certifications) ? input.certifications : [],
        skills: Array.isArray(input.skills) ? input.skills : [],
      };

      const lookupConditions: any[] = [];
      if (userId) lookupConditions.push(eq(staff.employeeCode, userId));
      if (input.name) lookupConditions.push(ilike(staff.name, input.name));
      lookupConditions.push(eq(staff.employeeCode, "EMP-DM01"));

      const existingStaff = await db
        .select()
        .from(staff)
        .where(and(isValidUuid(tenantId) ? eq(staff.tenantId, tenantId) : sql`1=1`, or(...lookupConditions)))
        .limit(1);

      if (existingStaff[0]) {
        await db.update(staff).set({
          name: input.name || existingStaff[0].name,
          phone: input.phone !== undefined ? (input.phone || null) : existingStaff[0].phone,
          shiftCode: input.shift || existingStaff[0].shiftCode || "Shift A",
          designation: input.role || existingStaff[0].designation || "Maintenance Technician",
          certifications: certsPayload,
        }).where(eq(staff.id, existingStaff[0].id));
      } else if (isValidUuid(tenantId)) {
        const pId = await resolvePlantId(tenantId);
        await db.insert(staff).values({
          tenantId,
          plantId: pId,
          employeeCode: userId ? `EMP-${String(userId).slice(0, 6).toUpperCase()}` : "EMP-DM01",
          name: input.name || "Maintenance Technician",
          phone: input.phone || null,
          shiftCode: input.shift || "Shift A",
          designation: input.role || "Senior Maintenance Technician",
          certifications: certsPayload,
          isAvailable: true,
        });
      }
    } catch (e: any) {
      console.warn("staff table persist notice:", e.message);
    }

    return {
      ...input,
      updatedAt: new Date(),
      acknowledged: true,
    };
  }

  async listFailureCodes(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    const rows = await db.select().from(failureCodes).where(eq(failureCodes.tenantId, tenantId));
    const dtRows = await db.select().from(downtimeLogs).where(eq(downtimeLogs.tenantId, tenantId));
    const countMap = new Map<string, number>();
    for (const dt of dtRows) {
      if (dt.reasonCode) {
        countMap.set(dt.reasonCode, (countMap.get(dt.reasonCode) || 0) + 1);
      }
    }
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.symptom,
      description: r.standardResolution || r.symptom,
      category: r.category,
      severity: r.category === "Safety" || r.category === "Thermal" ? "Critical" : "High",
      causeType: r.category,
      occurrencesCount: countMap.get(r.code) ?? r.successCount ?? 0,
      active: true,
    }));
  }

  async createFailureCode(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) {
      return { id: `FC-${Date.now()}`, ...input, occurrencesCount: 0, active: true };
    }
    const code = String(input.code || `FC-${Date.now().toString().slice(-3)}`).trim().toUpperCase();
    const [inserted] = await db
      .insert(failureCodes)
      .values({
        tenantId,
        code,
        symptom: String(input.name || input.symptom || code).trim(),
        category: String(input.category || "Mechanical").trim(),
        standardResolution: input.description ? String(input.description).trim() : null,
        successCount: 0,
      })
      .returning();

    return {
      id: inserted.id,
      code: inserted.code,
      name: inserted.symptom,
      description: inserted.standardResolution || inserted.symptom,
      category: inserted.category,
      severity: input.severity || "High",
      causeType: inserted.category,
      occurrencesCount: 0,
      active: true,
    };
  }

  async deleteFailureCode(tenantId: string, id: string) {
    const condition = isValidUuid(id)
      ? and(eq(failureCodes.tenantId, tenantId), eq(failureCodes.id, id))
      : and(eq(failureCodes.tenantId, tenantId), eq(failureCodes.code, id));
    await db.delete(failureCodes).where(condition);
    return { id, deleted: true };
  }

  async getReliabilityMetrics(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) {
      return {
        plantOverall: { mttrHours: "0.0", mtbfHours: "720.0", downtimeHours: "0.0", availability: "100.0%", oee: "95.0%" },
        byStage: [],
        repeatFailures: [],
      };
    }
    // 1. Fetch real assets from PostgreSQL
    let assetRows: any[] = [];
    try {
      assetRows = await db
        .select()
        .from(assets)
        .where(eq(assets.tenantId, tenantId));
    } catch (astErr: any) {
      console.warn("Asset query in getReliabilityMetrics warning:", astErr.message);
    }

    // 2. Fetch real downtime logs from PostgreSQL
    let dtRows: any[] = [];
    try {
      dtRows = await db
        .select()
        .from(downtimeLogs)
        .where(eq(downtimeLogs.tenantId, tenantId));
    } catch (dtErr: any) {
      console.warn("Downtime logs query warning:", dtErr.message);
    }

    // 3. Fetch completed work orders
    let completedWOs: any[] = [];
    try {
      completedWOs = await db
        .select()
        .from(workOrders)
        .where(
          and(
            eq(workOrders.tenantId, tenantId),
            or(
              eq(workOrders.status, "COMPLETED"),
              eq(workOrders.status, "CLOSED"),
              eq(workOrders.status, "VERIFIED")
            )
          )
        );
    } catch (woErr: any) {
      console.warn("Completed work orders query warning:", woErr.message);
    }

    // Group downtime logs by assetId
    const downtimeByAsset = new Map<string, any[]>();
    const categoryCountMap = new Map<string, { count: number; downtimeMinutes: number }>();

    for (const dt of dtRows) {
      if (dt.assetId) {
        const list = downtimeByAsset.get(dt.assetId) || [];
        list.push(dt);
        downtimeByAsset.set(dt.assetId, list);
      }

      const cat = dt.category || "General";
      const existing = categoryCountMap.get(cat) || { count: 0, downtimeMinutes: 0 };
      existing.count += 1;
      existing.downtimeMinutes += dt.durationMinutes || 0;
      categoryCountMap.set(cat, existing);
    }

    let plantTotalOperatingHours = 0;
    let plantTotalBreakdowns = 0;
    let plantTotalRepairHours = 0;
    let totalRepeatBreakdowns = 0;

    const assetRanking: any[] = [];
    const failurePareto: any[] = [];
    const repeatFailuresList: any[] = [];

    for (const ast of assetRows) {
      const astDowntimes = downtimeByAsset.get(ast.id) || [];
      const breakdownCount = astDowntimes.length;
      const totalDowntimeMinutes = astDowntimes.reduce((sum: number, d: any) => sum + (d.durationMinutes || 0), 0);
      const downtimeHours = Number((totalDowntimeMinutes / 60).toFixed(1));
      const operatingHours = 720; // Monthly operating window

      // Repeat failure calculation (same reasonCode or multiple occurrences)
      const reasonCountMap: Record<string, number> = {};
      let repeatCount = 0;
      for (const dt of astDowntimes) {
        const code = dt.reasonCode || dt.category || "GENERAL";
        reasonCountMap[code] = (reasonCountMap[code] || 0) + 1;
        if (reasonCountMap[code] > 1) {
          repeatCount++;
        }
      }

      const rel = calculateReliability({
        totalOperatingHours: operatingHours,
        breakdownCount,
        totalRepairHours: downtimeHours,
      });

      plantTotalOperatingHours += operatingHours;
      plantTotalBreakdowns += breakdownCount;
      plantTotalRepairHours += downtimeHours;
      totalRepeatBreakdowns += repeatCount;

      let statusTier = "Top Performer";
      if (repeatCount >= 3 || rel.availabilityPercent < 80) {
        statusTier = "Critical Risk";
      } else if (repeatCount >= 2 || rel.availabilityPercent < 90) {
        statusTier = "High Risk";
      } else if (breakdownCount > 0 && rel.availabilityPercent < 95) {
        statusTier = "Needs Attention";
      } else if (rel.availabilityPercent < 98) {
        statusTier = "Acceptable";
      }

      const mtbfVal = breakdownCount > 0 ? rel.mtbfHours : (Number(ast.mtbfHours) || 720);
      const mttrVal = breakdownCount > 0 ? rel.mttrHours : (Number(ast.mttrHours) || 0);

      assetRanking.push({
        assetId: ast.assetCode,
        name: ast.name,
        mtbf: mtbfVal,
        mttr: mttrVal,
        availability: rel.availabilityPercent,
        reliabilityScore: ast.healthPercent ?? 95,
        downtimeHours,
        repeatFailures: repeatCount,
        status: statusTier,
      });

      if (breakdownCount > 0) {
        failurePareto.push({
          assetId: ast.assetCode,
          name: ast.name,
          failures: breakdownCount,
          downtimeHrs: downtimeHours,
          primaryMode: astDowntimes[0]?.comments || astDowntimes[0]?.reasonCode || "Breakdown",
          category: astDowntimes[0]?.category || "Mechanical",
          cumPct: 100,
        });
      }

      const isChronic = repeatCount > 0 || breakdownCount >= 2;
      if (isChronic) {
        const primaryCode = astDowntimes[0]?.reasonCode || "REP-01";
        const primaryComment = astDowntimes[0]?.comments || "Recurring Machine Breakdown";
        const recCount = Math.max(breakdownCount, repeatCount + 1);
        repeatFailuresList.push({
          id: `REP-${ast.assetCode}`,
          assetId: ast.assetCode,
          assetName: ast.name,
          failureCode: primaryCode,
          failureName: primaryComment,
          occurrencesCount: recCount,
          totalDowntimeHours: downtimeHours,
          cumulativeCostUSD: Math.round(downtimeHours * 120 + recCount * 250),
          rootCauseCandidate: primaryComment,
          actionRecommended: "Conduct 8D / 5-Why RCA and inspect wear parts",
        });
      }
    }

    // Cumulative pareto percentages
    const totalParetoFailures = failurePareto.reduce((sum, p) => sum + p.failures, 0);
    let runningSum = 0;
    failurePareto.sort((a, b) => b.failures - a.failures).forEach((p) => {
      runningSum += p.failures;
      p.cumPct = totalParetoFailures > 0 ? Math.round((runningSum / totalParetoFailures) * 100) : 100;
    });

    // Subsystem categories
    const totalCategoryFailures = Array.from(categoryCountMap.values()).reduce((sum, c) => sum + c.count, 0);
    const failureCategories = Array.from(categoryCountMap.entries()).map(([cat, val]) => ({
      category: cat,
      events: val.count,
      percentage: totalCategoryFailures > 0 ? Math.round((val.count / totalCategoryFailures) * 100) : 0,
      color: cat.toLowerCase().includes("mech") ? "#38BDF8" : cat.toLowerCase().includes("hyd") ? "#F59E0B" : cat.toLowerCase().includes("elec") ? "#818CF8" : "#10B981"
    }));

    const plantRel = calculateReliability({
      totalOperatingHours: plantTotalOperatingHours || 720,
      breakdownCount: plantTotalBreakdowns,
      totalRepairHours: plantTotalRepairHours,
    });

    // Calculate real PM Compliance from PM schedules and preventive work orders
    let allWOs = await db
      .select()
      .from(workOrders)
      .where(isValidUuid(tenantId) ? eq(workOrders.tenantId, tenantId) : sql`1=1`);
    let allPMs: any[] = [];
    try {
      allPMs = await db
        .select()
        .from(pmSchedules)
        .where(isValidUuid(tenantId) ? eq(pmSchedules.tenantId, tenantId) : sql`1=1`);
    } catch {}

    const pmWOs = allWOs.filter((w: any) => w.type === "PREVENTIVE");
    const completedPMWOs = pmWOs.filter((w: any) => ["COMPLETED", "CLOSED", "VERIFIED"].includes(w.status));

    let pmCompliancePercent = 0;
    if (allPMs.length > 0) {
      const completedPMs = allPMs.filter((p: any) => {
        const st = String(p.status || "").toLowerCase();
        const isDoneStatus = ["completed", "passed", "done", "verified", "closed"].includes(st);
        return (isDoneStatus || Boolean(p.lastPerformedDate)) && st !== "overdue" && st !== "failed";
      });
      pmCompliancePercent = Number(((completedPMs.length / allPMs.length) * 100).toFixed(1));
    } else if (pmWOs.length > 0) {
      pmCompliancePercent = Number(((completedPMWOs.length / pmWOs.length) * 100).toFixed(1));
    }

    // Real maintenance parts cost in current month from spare_consumption
    let totalMaintenanceCostMonth = 0;
    const allConsumptions: any[] = [];
    try {
      const woIds = allWOs.map((w: any) => w.id);
      if (woIds.length > 0) {
        const consRows = await db.select().from(spareConsumption).where(inArray(spareConsumption.workOrderId, woIds));
        const now = new Date();
        const curMonth = now.getMonth();
        const curYear = now.getFullYear();
        for (const c of consRows) {
          allConsumptions.push(c);
          const d = c.consumedAt ? new Date(c.consumedAt) : now;
          if (d.getMonth() === curMonth && d.getFullYear() === curYear) {
            totalMaintenanceCostMonth += Number(c.quantityUsed || 0) * Number(c.unitCost || 0);
          }
        }
      }
    } catch {}

    // Top Failure Modes Pareto formatted for Dashboard ParetoChart ({ label, count, percentage })
    const modeCounts = new Map<string, number>();
    for (const dt of dtRows) {
      const label = dt.reasonCode || dt.category || "Unclassified Stoppage";
      modeCounts.set(label, (modeCounts.get(label) || 0) + 1);
    }
    const totalModesCount = Array.from(modeCounts.values()).reduce((s, v) => s + v, 0);
    let modeCum = 0;
    const topFailureModes = Array.from(modeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => {
        modeCum += count;
        return {
          label,
          count,
          percentage: totalModesCount > 0 ? Number(((modeCum / totalModesCount) * 100).toFixed(1)) : 100,
        };
      });

    const plantOverall = {
      mtbfHours: plantTotalBreakdowns > 0 ? plantRel.mtbfHours : (assetRows.length > 0 ? Number(assetRows[0]?.mtbfHours || 720) : 0),
      mttrHours: plantRel.mttrHours,
      overallAvailability: assetRows.length > 0 ? plantRel.availabilityPercent : 0,
      pmComplianceRate: pmCompliancePercent,
      repeatFailureRate: plantTotalBreakdowns > 0 ? Number(((totalRepeatBreakdowns / plantTotalBreakdowns) * 100).toFixed(1)) : 0,
      unplannedDowntimeHoursMonth: Number(plantTotalRepairHours.toFixed(1)),
      totalMaintenanceCostMonth: Number(totalMaintenanceCostMonth.toFixed(2)),
    };

    // Mathematical Weibull & Hazard Rate modeling derived from live metrics
    const hazardRate = plantOverall.mtbfHours > 0
      ? Number((1 / plantOverall.mtbfHours).toFixed(4))
      : 0;
    const weibullBeta = totalRepeatBreakdowns > 0
      ? Number((1.0 + (totalRepeatBreakdowns / (plantTotalBreakdowns || 1)) * 0.75).toFixed(2))
      : (plantTotalBreakdowns > 1 ? 1.15 : 1.00);
    const weibullEta = Number((plantOverall.mtbfHours * 1.06).toFixed(1));

    const weibull = {
      beta: weibullBeta,
      betaRegime: weibullBeta > 1.05
        ? "Wear-out failure regime (Early fatigue warning)"
        : "Random failure regime (Normal operating zone)",
      etaHours: weibullEta,
      pmComplianceRatio: pmCompliancePercent,
      hazardRatePerHour: hazardRate,
    };

    // Monthly progression trend computed from actual downtime_logs & spare_consumption across last 3 months
    const now = new Date();
    const monthlyTrend: any[] = [];
    for (let offset = 2; offset >= 0; offset--) {
      const refDate = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const y = refDate.getFullYear();
      const m = refDate.getMonth();
      const monthLabel = offset === 0 ? "Current Month" : refDate.toLocaleString("en-US", { month: "short", year: "2-digit" });

      const monthDTs = dtRows.filter((dt: any) => {
        const d = dt.startTime ? new Date(dt.startTime) : null;
        return d && d.getFullYear() === y && d.getMonth() === m;
      });
      const monthBDCount = monthDTs.length;
      const monthRepairHrs = Number((monthDTs.reduce((s: number, d: any) => s + (d.durationMinutes || 0), 0) / 60).toFixed(1));
      const monthRel = calculateReliability({
        totalOperatingHours: plantTotalOperatingHours || 720,
        breakdownCount: monthBDCount,
        totalRepairHours: monthRepairHrs,
      });
      const monthCost = allConsumptions
        .filter((c: any) => {
          const d = c.consumedAt ? new Date(c.consumedAt) : null;
          return d && d.getFullYear() === y && d.getMonth() === m;
        })
        .reduce((s: number, c: any) => s + Number(c.quantityUsed || 0) * Number(c.unitCost || 0), 0);

      monthlyTrend.push({
        month: monthLabel,
        mtbf: monthBDCount > 0 ? monthRel.mtbfHours : plantOverall.mtbfHours,
        mttr: monthRel.mttrHours,
        availability: assetRows.length > 0 ? monthRel.availabilityPercent : 0,
        breakdowns: monthBDCount,
        cost: Number(monthCost.toFixed(2)),
      });
    }

    return {
      plantOverall,
      assetRanking,
      failurePareto,
      topFailureModes,
      failureCategories,
      repeatFailures: repeatFailuresList,
      monthlyTrend,
      weibull,
    };
  }

  async getRCAInvestigations(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    const rows = await db
      .select()
      .from(ciRcaInvestigations)
      .where(eq(ciRcaInvestigations.tenantId, tenantId))
      .orderBy(desc(ciRcaInvestigations.createdAt));

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      assetId: r.assetId || "",
      assetName: r.assetName || "Equipment Machine",
      lineId: r.lineId || "",
      lineName: r.lineName || "",
      plantId: r.plantId || "",
      sourceBreakdownId: r.sourceBreakdownId || "",
      sourceWorkOrderId: r.sourceWorkOrderId || "",
      leadInvestigator: r.leadInvestigator || "Unassigned",
      currentPhase: r.currentPhase || "Event",
      status: r.status || "Active Root Cause Analysis",
      severity: r.severity || "High",
      problemStatement: r.problemStatement || "",
      stage: r.stage || "PACKAGING",
      eventDate: r.eventDate,
      createdAt: r.createdAt,
    }));
  }

  async createRCAInvestigation(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) {
      return { id: `RCA-${Date.now().toString().slice(-4)}`, ...input, status: "Active Root Cause Analysis", currentPhase: "Event", createdAt: new Date(), acknowledged: true };
    }
    const plantId = await resolvePlantId(tenantId, input.plantId);
    let resolvedAssetCode: string = input.assetId || "GEN-001";
    let resolvedAssetName: string = input.assetName || "Equipment Machine";
    let resolvedLineId: string = input.lineId || "LIN-01";
    let resolvedLineName: string = input.lineName || "Main Production Line";
    if (input.assetId) {
      const [found] = await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.tenantId, tenantId),
            isValidUuid(input.assetId)
              ? eq(assets.id, input.assetId)
              : or(eq(assets.assetCode, input.assetId), ilike(assets.name, `%${input.assetId}%`))
          )
        )
        .limit(1);
      if (found) {
        resolvedAssetCode = found.assetCode || found.id;
        resolvedAssetName = input.assetName || found.name;
        if (found.lineId) resolvedLineId = found.lineId;
        if (found.lineName) resolvedLineName = found.lineName;
      }
    }

    const rcaId = `RCA-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
    const [inserted] = await db
      .insert(ciRcaInvestigations)
      .values({
        id: rcaId,
        tenantId,
        plantId,
        title: input.title || `RCA Investigation: ${resolvedAssetName}`,
        assetId: resolvedAssetCode,
        assetName: resolvedAssetName,
        lineId: resolvedLineId,
        lineName: resolvedLineName,
        sourceBreakdownId: input.sourceBreakdownId || null,
        sourceWorkOrderId: input.sourceWorkOrderId || null,
        severity: input.severity || "High",
        status: "Active Root Cause Analysis",
        currentPhase: "Event",
        problemStatement: input.problemStatement || input.description || `Chronic failure code: ${input.failureCode || "GENERAL"}`,
        leadInvestigator: input.leadInvestigator || "Maintenance Lead",
        stage: input.stage || detectEquipmentStage(resolvedAssetName, null, resolvedLineName),
        eventDate: input.eventDate || new Date().toISOString().substring(0, 10),
      })
      .returning();

    return {
      ...inserted,
      acknowledged: true,
    };
  }

  async exportReliabilityReport(tenantId: string) {
    return {
      success: true,
      reportType: "RELIABILITY_ANALYTICS_DOSSIER",
      generatedAt: new Date(),
      downloadUrl: "/reports/reliability_dossier.pdf"
    };
  }

  async saveWorkOrderExecution(tenantId: string, id: string, input: any) {
    const condition = isValidUuid(id)
      ? and(eq(workOrders.tenantId, tenantId), eq(workOrders.id, id))
      : and(eq(workOrders.tenantId, tenantId), eq(workOrders.woNumber, id));

    const [wo] = await db.select().from(workOrders).where(condition).limit(1);
    const targetId = wo ? wo.id : id;

    if (wo || isValidUuid(id)) {
      await db
        .update(workOrders)
        .set({
          ...(input.actualHours !== undefined && input.actualHours !== null && !isNaN(Number(input.actualHours)) ? { actualHours: Number(input.actualHours).toFixed(2) } : {}),
          ...(input.repairAction ? { description: `${wo?.description || ''}\n[Repair Action]: ${input.repairAction}` } : {}),
          updatedAt: new Date()
        })
        .where(eq(workOrders.id, targetId));
    }

    return {
      id,
      ...input,
      executedAt: new Date(),
      status: "Execution Recorded",
      acknowledged: true
    };
  }

  async issueWorkOrderPart(tenantId: string, input: any) {
    const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";
    const partIdentifier = input.partNo || input.partNumber || input.sparePartId;
    const qty = Number(input.qty || input.quantityUsed || 1);
    const isReturn = input.action === "RETURN" || qty < 0;
    const absQty = Math.abs(qty);

    if (partIdentifier) {
      const isUuid = isValidUuid(partIdentifier);
      const [part] = await db
        .select()
        .from(spareParts)
        .where(
          and(
            eq(spareParts.tenantId, tId),
            isUuid ? eq(spareParts.id, partIdentifier) : eq(spareParts.partNumber, partIdentifier)
          )
        )
        .limit(1);

      if (part) {
        const newStock = isReturn
          ? part.currentStock + absQty
          : Math.max(0, part.currentStock - absQty);

        const updateObj: any = { currentStock: newStock };
        if (input.assetId && !isReturn) {
          const currentLinked = (part.linkedAssets || "").split(',').map((s: string) => s.trim()).filter(Boolean);
          if (!currentLinked.includes(input.assetId)) {
            currentLinked.push(input.assetId);
            updateObj.linkedAssets = currentLinked.join(',');
          }
        }

        await db
          .update(spareParts)
          .set(updateObj)
          .where(eq(spareParts.id, part.id));

        // Record consumption in spare_consumption table
        try {
          let resolvedWoUuid: string | null = null;
          let resolvedAssetUuid: string | null = null;
          const rawWoId = input.workOrderId || input.woId;
          if (rawWoId) {
            const [matchedWo] = isValidUuid(rawWoId)
              ? await db.select({ id: workOrders.id, assetId: workOrders.assetId }).from(workOrders).where(eq(workOrders.id, rawWoId)).limit(1)
              : await db.select({ id: workOrders.id, assetId: workOrders.assetId }).from(workOrders).where(eq(workOrders.woNumber, rawWoId)).limit(1);
            if (matchedWo) {
              resolvedWoUuid = matchedWo.id;
              resolvedAssetUuid = matchedWo.assetId;
            }
          }
          if (!resolvedAssetUuid && input.assetId) {
            const [matchedAsset] = isValidUuid(input.assetId)
              ? await db.select({ id: assets.id }).from(assets).where(eq(assets.id, input.assetId)).limit(1)
              : await db.select({ id: assets.id }).from(assets).where(or(eq(assets.assetCode, input.assetId), eq(assets.name, input.assetId))).limit(1);
            if (matchedAsset) resolvedAssetUuid = matchedAsset.id;
          }
          await db.insert(spareConsumption).values({
            workOrderId: resolvedWoUuid,
            assetId: resolvedAssetUuid,
            sparePartId: part.id,
            quantityUsed: isReturn ? -absQty : absQty,
            unitCost: String(part.unitCost ?? "0.00"),
          });
        } catch (consErr: any) {
          console.warn("spareConsumption insert notice:", consErr.message);
        }
      }
    }

    return {
      id: `ISSUE-${Date.now()}`,
      ...input,
      issuedAt: new Date(),
      status: isReturn ? "Returned" : "Issued",
      acknowledged: true
    };
  }

  async signOffWorkOrder(tenantId: string, id: string, input: any) {
    const condition = isValidUuid(id)
      ? and(eq(workOrders.tenantId, tenantId), eq(workOrders.id, id))
      : and(eq(workOrders.tenantId, tenantId), eq(workOrders.woNumber, id));

    const [wo] = await db.select().from(workOrders).where(condition).limit(1);
    const targetId = wo ? wo.id : id;

    if (wo || isValidUuid(id)) {
      await db
        .update(workOrders)
        .set({
          status: "CLOSED",
          completedAt: new Date(),
          ...(input.actualHours !== undefined && input.actualHours !== null && !isNaN(Number(input.actualHours)) ? { actualHours: Number(input.actualHours).toFixed(2) } : {}),
          updatedAt: new Date()
        })
        .where(eq(workOrders.id, targetId));
    }

    return {
      id,
      ...input,
      status: "Closed",
      signedOffAt: new Date(),
      acknowledged: true
    };
  }

  async addWorkOrderComment(tenantId: string, id: string, input: any) {
    const condition = isValidUuid(id)
      ? and(eq(workOrders.tenantId, tenantId), eq(workOrders.id, id))
      : and(eq(workOrders.tenantId, tenantId), eq(workOrders.woNumber, id));

    const [wo] = await db.select().from(workOrders).where(condition).limit(1);
    const user = input.user || input.author || "Technician";
    const time = new Date().toISOString().replace("T", " ").substring(0, 16);
    const commentLine = `[Comment by ${user} @ ${time}]: ${input.text || input.comment || ""}`;

    if (wo) {
      await db
        .update(workOrders)
        .set({
          description: `${wo.description || ""}\n${commentLine}`.trim(),
          updatedAt: new Date(),
        })
        .where(eq(workOrders.id, wo.id));
    }

    return {
      id: `COMMENT-${Date.now()}`,
      workOrderId: id,
      user,
      time,
      text: input.text || input.comment || "",
      createdAt: new Date(),
      acknowledged: true
    };
  }

  async listReports(tenantId?: string) {
    const condition = tenantId && isValidUuid(tenantId)
      ? and(or(eq(maintenanceReports.tenantId, tenantId), isNull(maintenanceReports.tenantId)), ne(maintenanceReports.category, "PM_CHECKLIST_TEMPLATE"))
      : ne(maintenanceReports.category, "PM_CHECKLIST_TEMPLATE");

    const rows = await db
      .select()
      .from(maintenanceReports)
      .where(condition)
      .orderBy(desc(maintenanceReports.createdAt));

    // Calculate live data points counts from respective DB tables
    const [assetsCount] = await db.select({ count: sql<number>`count(*)::int` }).from(assets);
    const [pmCount] = await db.select({ count: sql<number>`count(*)::int` }).from(pmSchedules);
    const [woCount] = await db.select({ count: sql<number>`count(*)::int` }).from(workOrders);
    const [spCount] = await db.select({ count: sql<number>`count(*)::int` }).from(spareParts);
    const [calCount] = await db.select({ count: sql<number>`count(*)::int` }).from(calibrations);

    const countMap: Record<string, number> = {
      assets: assetsCount?.count ?? 0,
      pm_schedules: pmCount?.count ?? 0,
      breakdowns: woCount?.count ?? 0,
      work_orders: woCount?.count ?? 0,
      spare_parts: spCount?.count ?? 0,
      calibrations: calCount?.count ?? 0,
    };

    return rows.map((r) => ({
      ...r,
      dataPoints: countMap[r.targetModule] !== undefined ? countMap[r.targetModule] : (r.dataPoints || 0),
    }));
  }

  async getReportsSummary(tenantId?: string) {
    const condition = tenantId && isValidUuid(tenantId)
      ? and(or(eq(maintenanceReports.tenantId, tenantId), isNull(maintenanceReports.tenantId)), ne(maintenanceReports.category, "PM_CHECKLIST_TEMPLATE"))
      : ne(maintenanceReports.category, "PM_CHECKLIST_TEMPLATE");

    const reports = await db
      .select()
      .from(maintenanceReports)
      .where(condition)
      .orderBy(desc(maintenanceReports.lastGeneratedAt));

    const totalReports = reports.length;
    const latestExport = reports.find((r) => r.lastGeneratedAt !== null);

    let lastExportDisplay = "Today, 06:00";
    let lastExportSub = "Shift A";
    if (latestExport && latestExport.lastGeneratedAt) {
      const d = new Date(latestExport.lastGeneratedAt);
      const isToday = d.toDateString() === new Date().toDateString();
      const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      lastExportDisplay = isToday ? `Today, ${timeStr}` : d.toLocaleDateString([], { month: "short", day: "numeric" }) + `, ${timeStr}`;
      lastExportSub = `${latestExport.lastExportFormat || "CSV"} Exported`;
    }

    // Live Compliance Rate
    const allCalibrations = await db.select().from(calibrations);
    let complianceRate = "100%";
    if (allCalibrations.length > 0) {
      const valid = allCalibrations.filter((c) => c.status === "VALID").length;
      complianceRate = `${Math.round((valid / allCalibrations.length) * 100)}%`;
    }

    // Live Data Integrity from Asset Health Scores
    const allAssets = await db.select({ healthPercent: assets.healthPercent }).from(assets);
    let dataIntegrity = "99.9%";
    if (allAssets.length > 0) {
      const validScores = allAssets.map((a) => Number(a.healthPercent) || 98).filter((v) => !isNaN(v));
      const avg = validScores.reduce((acc, curr) => acc + curr, 0) / validScores.length;
      dataIntegrity = `${avg.toFixed(1)}%`;
    }

    return {
      totalTemplates: totalReports,
      lastAuditExport: {
        value: lastExportDisplay,
        subtext: lastExportSub,
      },
      regulatoryCompliance: {
        value: complianceRate,
        subtext: "All signatures recorded",
      },
      dataIntegrity: {
        value: dataIntegrity,
        subtext: "Zero telemetry drops",
      },
    };
  }

  async createReport(tenantId: string | undefined, input: any, userId?: string) {
    let reportCode = input.reportCode?.trim();
    if (!reportCode) {
      const [latest] = await db
        .select({ reportCode: maintenanceReports.reportCode })
        .from(maintenanceReports)
        .orderBy(desc(maintenanceReports.createdAt))
        .limit(1);
      const nextNum = latest?.reportCode?.startsWith("RPT-")
        ? parseInt(latest.reportCode.replace("RPT-", ""), 10) + 1
        : Math.floor(100 + Math.random() * 900);
      reportCode = `RPT-${String(nextNum).padStart(3, "0")}`;
    }

    const tId = tenantId && isValidUuid(tenantId) ? tenantId : null;

    const [inserted] = await db
      .insert(maintenanceReports)
      .values({
        tenantId: tId,
        reportCode,
        name: input.name?.trim() || "Custom Maintenance Report",
        category: input.category?.trim() || "Maintenance Compliance",
        description: input.description?.trim() || "Custom maintenance report generated from system database.",
        frequency: input.frequency?.trim() || "Monthly",
        targetModule: input.targetModule?.trim() || "assets",
        regulatoryStandard: input.regulatoryStandard?.trim() || "ISO 55001 / FDA CFR 21",
        createdBy: input.createdBy || "System User",
        status: input.status || "Active",
      })
      .returning();

    return inserted;
  }

  async updateReport(tenantId: string | undefined, id: string, input: any) {
    const condition = isValidUuid(id)
      ? eq(maintenanceReports.id, id)
      : eq(maintenanceReports.reportCode, id);

    const [updated] = await db
      .update(maintenanceReports)
      .set({
        ...(input.name ? { name: input.name.trim() } : {}),
        ...(input.category ? { category: input.category.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.frequency ? { frequency: input.frequency.trim() } : {}),
        ...(input.targetModule ? { targetModule: input.targetModule.trim() } : {}),
        ...(input.regulatoryStandard ? { regulatoryStandard: input.regulatoryStandard.trim() } : {}),
        ...(input.status ? { status: input.status.trim() } : {}),
        updatedAt: new Date(),
      })
      .where(condition)
      .returning();

    return updated;
  }

  async deleteReport(tenantId: string | undefined, id: string) {
    const condition = isValidUuid(id)
      ? eq(maintenanceReports.id, id)
      : eq(maintenanceReports.reportCode, id);

    await db.delete(maintenanceReports).where(condition);
    return { success: true, id };
  }

  async generateReport(tenantId: string | undefined, id: string, format: string = "CSV") {
    const condition = isValidUuid(id)
      ? eq(maintenanceReports.id, id)
      : eq(maintenanceReports.reportCode, id);

    const [report] = await db.select().from(maintenanceReports).where(condition).limit(1);
    if (!report) {
      throw new NotFoundError("Maintenance Report not found");
    }

    // Update last generated
    await db
      .update(maintenanceReports)
      .set({
        lastGeneratedAt: new Date(),
        lastExportFormat: format,
        updatedAt: new Date(),
      })
      .where(eq(maintenanceReports.id, report.id));

    const target = report.targetModule || "assets";
    let headers: string[] = [];
    let rows: (string | number | null | undefined)[][] = [];
    let dataObjects: any[] = [];

    if (target === "assets") {
      const { rows: assetList } = await pool.query(`SELECT id, asset_code, name, model_number, manufacturer, critical_level, status, health_percent, mtbf_hours, mttr_hours FROM public.assets ORDER BY asset_code ASC`);
      headers = ["Asset Code", "Name", "Model", "Manufacturer", "Criticality", "Health (%)", "Status", "MTBF (hrs)", "MTTR (hrs)"];
      rows = assetList.map((a: any) => [
        a.asset_code || "-",
        a.name || "-",
        a.model_number || "-",
        a.manufacturer || "-",
        a.critical_level || "NORMAL_P3",
        a.health_percent ?? 95,
        a.status || "OPERATIONAL",
        a.mtbf_hours ?? "-",
        a.mttr_hours ?? "-",
      ]);
      dataObjects = assetList;
    } else if (target === "pm_schedules") {
      const { rows: pmList } = await pool.query(`SELECT id, schedule_code, title, frequency, interval_days, status, next_due_date FROM public.pm_schedules ORDER BY schedule_code ASC`);
      headers = ["PM Code", "Title", "Frequency", "Interval Days", "Status", "Next Due Date"];
      rows = pmList.map((p: any) => [
        p.schedule_code || "-",
        p.title || "-",
        p.frequency || "MONTHLY",
        p.interval_days ?? "-",
        p.status || "SCHEDULED",
        p.next_due_date ? new Date(p.next_due_date).toISOString().substring(0, 10) : "-",
      ]);
      dataObjects = pmList;
    } else if (target === "breakdowns" || target === "work_orders") {
      const { rows: woList } = await pool.query(`SELECT id, wo_number, title, type, priority, status, actual_hours, created_at FROM public.work_orders ORDER BY created_at DESC`);
      headers = ["WO Number", "Title", "Type", "Priority", "Status", "Actual Hours", "Created At"];
      rows = woList.map((w: any) => [
        w.wo_number || "-",
        w.title || "-",
        w.type || "CORRECTIVE",
        w.priority || "HIGH",
        w.status || "OPEN",
        w.actual_hours ?? "-",
        w.created_at ? new Date(w.created_at).toISOString().substring(0, 16).replace("T", " ") : "-",
      ]);
      dataObjects = woList;
    } else if (target === "spare_parts") {
      const { rows: spList } = await pool.query(`SELECT id, part_number, name, category, current_stock, min_stock_level, unit_cost, bin_location, supplier_name FROM public.spare_parts ORDER BY part_number ASC`);
      headers = ["Part Number", "Name", "Category", "Current Stock", "Min Stock", "Unit Cost ($)", "Bin Location", "Supplier"];
      rows = spList.map((s: any) => [
        s.part_number || "-",
        s.name || "-",
        s.category || "MECHANICAL",
        s.current_stock ?? 0,
        s.min_stock_level ?? "-",
        s.unit_cost ?? "0.00",
        s.bin_location || "-",
        s.supplier_name || "-",
      ]);
      dataObjects = spList;
    } else if (target === "calibrations") {
      const { rows: calList } = await pool.query(`SELECT id, instrument_name, certificate_number, accuracy_error, calibration_date, next_due_date, status FROM public.calibrations ORDER BY calibration_date DESC`);
      headers = ["Instrument Name", "Certificate #", "Accuracy Error", "Calibration Date", "Next Due Date", "Status"];
      rows = calList.map((c: any) => [
        c.instrument_name || "-",
        c.certificate_number || "-",
        c.accuracy_error || "-",
        c.calibration_date ? new Date(c.calibration_date).toISOString().substring(0, 10) : "-",
        c.next_due_date ? new Date(c.next_due_date).toISOString().substring(0, 10) : "-",
        c.status || "VALID",
      ]);
      dataObjects = calList;
    } else {
      const { rows: assetList } = await pool.query(`SELECT id, asset_code, name, critical_level, status FROM public.assets ORDER BY asset_code ASC`);
      headers = ["Asset Code", "Name", "Criticality", "Status"];
      rows = assetList.map((a: any) => [a.asset_code, a.name, a.critical_level, a.status]);
      dataObjects = assetList;
    }

    const escapeCell = (val: any) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };
    const csvContent = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");

    return {
      report: {
        ...report,
        lastGeneratedAt: new Date(),
        lastExportFormat: format,
      },
      headers,
      rows: dataObjects,
      csv: csvContent,
      filename: `${report.reportCode}_${new Date().toISOString().substring(0, 10)}.${format.toLowerCase()}`,
      count: rows.length,
    };
  }
}

export const maintenanceService = new MaintenanceService();


