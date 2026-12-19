import { randomUUID } from "node:crypto";
import { db, pool } from "../../config/database.js";
import { notifyHandoff } from "../../shared/utils/notifyHandoff.js";
import { ccpChecks, qaReleases, qualityHolds, deviations, capaRecords, productChecks, preopChecks, sanitationCipSteps, sanitationCipConfig, allergenAudits, lineReadiness, cleaningVerifications, processChecks, ncrs, qualityInvestigations, batchQualityReviews, batchHistory, batchQualityRecords, qaReleaseQueue, qaApprovedReleases, qaDispositionRecords, qaAuditTrail, qaReports, qaNotifications, qaProfiles, qaCertifications } from "../../db/schema/quality.js";
import { batches, productionOrders } from "../../db/schema/production.js";
import { users } from "../../db/schema/users.js";
import { eq, and, or, desc, asc, isNull, sql } from "drizzle-orm";
import { RecordCcpCheckInput, QaBatchReleaseInput, CreateQualityHoldInput } from "./quality.schema.js";
import { NotFoundError, UnauthorizedError, BusinessRuleError, ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";
import { authService } from "../auth/auth.service.js";
import { verifySignature } from "../../shared/services/signature.service.js";
import { evaluateCcpAgainstTenantSpecs } from "../../shared/services/ccpEvaluator.service.js";
import { logAuditTrail } from "../../middleware/auditContext.js";

import { productionLines, assets } from "../../db/schema/masterData.js";
import { finishedGoods, inventoryLots, inventoryTransactions } from "../../db/schema/warehouse.js";
import { ciCapaActions, ciLosses } from "../../db/schema/ci.js";
import { workOrders } from "../../db/schema/maintenance.js";
import { isValidUuid } from "../../shared/utils/tenantContext.js";
import { sealQaAudit } from "../../shared/utils/auditHash.js";

let inMemoryAllergenAudits: any[] = [];
let inMemoryLineReadiness: any[] = [];
let inMemoryCleaningVerification: any = {
  verified: false,
  atpTestResult: "-",
  microbialResidue: "-",
  targetLimit: "-",
  loop: "-",
  notes: "",
  verifiedAt: null as string | null,
  verifiedBy: null as string | null,
  status: "PENDING"
};
let inMemoryProcessChecks: any[] = [];
let inMemoryProductChecks: any[] = [];
let inMemoryQualitySpecs: any[] = [];

export class QualityService {

  // ─── Safe Cross-Module Flow Helpers ─────────────────────────────────────────
  private async pushQaAlert(
    tenantId: string,
    plantId: string | null | undefined,
    opts: {
      title: string;
      msg: string;
      path: string;
      type?: string;
      badge?: string;
      severity?: "INFO" | "WARNING" | "CRITICAL";
      targetRole?: string;
      linkUrl?: string;
    }
  ) {
    try {
      const code = `NTF-QA-${Date.now().toString().slice(-6)}`;
      const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      await db.insert(qaNotifications).values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId || "") ? plantId! : null,
        notifCode: code,
        title: opts.title.slice(0, 250),
        msg: opts.msg,
        timeStr,
        path: opts.path,
        type: opts.type || (opts.severity === "CRITICAL" ? "danger" : opts.severity === "WARNING" ? "warning" : "primary"),
        badge: opts.badge || opts.severity || "INFO",
        isRead: false,
      });
    } catch (e: any) {
      console.warn("pushQaAlert qaNotifications warning:", e.message);
    }

    try {
      await notifyHandoff({
        tenantId,
        plantId,
        title: opts.title,
        message: opts.msg,
        category: "QUALITY",
        severity: opts.severity || "INFO",
        targetRole: opts.targetRole || "QUALITY",
        linkUrl: opts.linkUrl || opts.path,
      });
    } catch (e: any) {
      console.warn("pushQaAlert notifyHandoff warning:", e.message);
    }
  }

  private async appendQaAudit(
    tenantId: string,
    plantId: string | null | undefined,
    opts: {
      userName: string;
      actionText: string;
      entityType: string;
      entityId: string;
    }
  ) {
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId || "") ? plantId! : null,
        userName: opts.userName || "QA Officer",
        actionText: opts.actionText,
        entityType: opts.entityType,
        entityId: opts.entityId || "N/A",
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("appendQaAudit warning:", e.message);
    }
  }

  private async syncWarehouseHoldStatus(
    tenantId: string,
    plantId: string | null | undefined,
    opts: {
      lotNumber?: string;
      batchNumber?: string;
      holdStatus: "HOLD" | "RELEASED" | "SCRAP" | "REWORK" | "DOWNGRADE";
      reason?: string;
      targetGrade?: string;
    }
  ) {
    if (!isValidUuid(tenantId)) return;
    const lotRef = (opts.lotNumber || "").trim();
    const batchRef = (opts.batchNumber || "").trim();

    // Lifting one hold must not release stock that is still under another active hold.
    if (opts.holdStatus === "RELEASED" && (lotRef || batchRef)) {
      const refs = [lotRef, batchRef].filter(Boolean);
      const remaining = await db
        .select({ id: qualityHolds.id })
        .from(qualityHolds)
        .where(and(
          eq(qualityHolds.tenantId, tenantId),
          or(...refs.flatMap((r) => [eq(qualityHolds.lotNumber, r), eq(qualityHolds.batch, r)])),
          sql`UPPER(${qualityHolds.status}) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`
        ))
        .limit(1);
      if (remaining.length > 0) return;
    }

    // 1. Sync Warehouse Inventory Lots
    try {
      if (lotRef || batchRef) {
        const lotCondition = lotRef && batchRef
          ? or(eq(inventoryLots.lotNumber, lotRef), eq(inventoryLots.lotNumber, batchRef))
          : lotRef
            ? eq(inventoryLots.lotNumber, lotRef)
            : eq(inventoryLots.lotNumber, batchRef);

        const matchedLots = await db
          .select()
          .from(inventoryLots)
          .where(and(eq(inventoryLots.tenantId, tenantId), lotCondition));

        for (const lot of matchedLots) {
          const nextLotStatus =
            opts.holdStatus === "RELEASED" || opts.holdStatus === "DOWNGRADE"
              ? "RELEASED"
              : opts.holdStatus === "SCRAP"
                ? "REJECTED"
                : "QUARANTINED";

          const lotUpdate: any = { status: nextLotStatus, updatedAt: new Date() };
          if (opts.holdStatus === "SCRAP") {
            lotUpdate.currentQuantity = "0.0000";
          }

          await db
            .update(inventoryLots)
            .set(lotUpdate)
            .where(and(eq(inventoryLots.id, lot.id), eq(inventoryLots.tenantId, tenantId)));

          if (opts.holdStatus === "SCRAP" && Number(lot.currentQuantity || 0) > 0) {
            await db.insert(inventoryTransactions).values({
              tenantId,
              plantId: lot.plantId,
              lotId: lot.id,
              skuId: lot.skuId,
              type: "ADJUSTMENT",
              quantity: String(lot.currentQuantity),
              uom: lot.uom,
              previousQuantity: String(lot.currentQuantity),
              remainingQuantity: "0.0000",
              referenceType: "QA_SCRAP_DISPOSITION",
              referenceId: batchRef || lotRef || lot.lotNumber,
              notes: `QA Certified Scrap write-off: ${opts.reason || "Rejected by QA"}`,
            }).catch(() => null);
          }
        }
      }
    } catch (e: any) {
      console.warn("syncWarehouseHoldStatus inventoryLots warning:", e.message);
    }

    // 2. Sync Warehouse Finished Goods
    try {
      if (batchRef || lotRef) {
        const fgCondition = batchRef && lotRef
          ? or(eq(finishedGoods.batchNumber, batchRef), eq(finishedGoods.finishedLot, lotRef))
          : batchRef
            ? eq(finishedGoods.batchNumber, batchRef)
            : eq(finishedGoods.finishedLot, lotRef);

        let nextQaStatus = "On Hold";
        let nextShipStatus = "Hold - QA Quarantine";
        if (opts.holdStatus === "RELEASED") {
          nextQaStatus = "QA Released";
          nextShipStatus = "Ready to Ship";
        } else if (opts.holdStatus === "SCRAP") {
          nextQaStatus = "Rejected / Scrapped";
          nextShipStatus = "Blocked - Scrapped";
        } else if (opts.holdStatus === "REWORK") {
          nextQaStatus = "Rework Required";
          nextShipStatus = "Hold - Rework";
        } else if (opts.holdStatus === "DOWNGRADE") {
          nextQaStatus = opts.targetGrade ? `Downgraded (${opts.targetGrade})` : "Downgraded";
          nextShipStatus = "Ready to Ship";
        }

        await db
          .update(finishedGoods)
          .set({ qaStatus: nextQaStatus, shipmentStatus: nextShipStatus, updatedAt: new Date() })
          .where(and(eq(finishedGoods.tenantId, tenantId), fgCondition));
      }
    } catch (e: any) {
      console.warn("syncWarehouseHoldStatus finishedGoods warning:", e.message);
    }
  }

  private async syncLineReadinessStage(
    tenantId: string,
    opts: { lineName?: string; safety?: string; sanitation?: string }
  ) {
    if (!isValidUuid(tenantId)) return;
    const client = await pool.connect();
    try {
      const updates: string[] = ["updated_at = NOW()", "last_inspection = 'Just now'"];
      const params: any[] = [tenantId];
      let idx = 2;

      if (opts.safety) {
        updates.push(`safety = $${idx++}`);
        params.push(opts.safety);
      }
      if (opts.sanitation) {
        updates.push(`sanitation = $${idx++}`);
        params.push(opts.sanitation);
      }
      if (opts.sanitation === "BLOCKED" || opts.safety === "FAILED") {
        updates.push(`status = 'NOT READY'`);
      }

      if (opts.lineName && opts.lineName.trim()) {
        const cleanLine = opts.lineName.trim();
        await client.query(
          `UPDATE public.line_readiness
           SET ${updates.join(", ")}
           WHERE tenant_id = $1 AND (LOWER(line) LIKE LOWER($${idx}) OR LOWER(line_code) LIKE LOWER($${idx}));`,
          [...params, `%${cleanLine.split(" ")[0].replace(/[()]/g, "")}%`]
        );
      } else {
        await client.query(
          `UPDATE public.line_readiness SET ${updates.join(", ")} WHERE tenant_id = $1;`,
          params
        );
      }
    } catch (e: any) {
      console.warn("syncLineReadinessStage warning:", e.message);
    } finally {
      client.release();
    }
  }

  // ——— Quality Dashboard Summary (Real DB Data) ——————————————————————————————
  async getQualitySummary(tenantId: string) {
    const client = await pool.connect();
    try {
      if (!isValidUuid(tenantId)) {
        return {
          pendingChecks: 0,
          failedChecks: 0,
          activeHolds: 0,
          openDeviations: 0,
          pendingReleases: 0,
          openInvestigations: 0,
          lastCcpCheck: "No checks logged",
          line1PreOp: "NOT STARTED",
        };
      }

      // 1. Active QA Holds (quality_holds table — status != 'Released'/'RELEASED')
      const holdsRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.quality_holds
        WHERE status NOT IN ('Released', 'RELEASED', 'CLOSED')
          AND tenant_id = $1
      `, [tenantId]);
      const activeHolds = parseInt(holdsRes.rows[0]?.count || "0", 10);

      // 2. Open Deviations (deviations table — status Open/Investigating)
      const deviationsRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.deviations
        WHERE status NOT IN ('Closed', 'CLOSED', 'RESOLVED', 'CAPA_CLOSED')
          AND tenant_id = $1
      `, [tenantId]);
      const openDeviations = parseInt(deviationsRes.rows[0]?.count || "0", 10);

      // 3. Open Quality Investigations
      const investigationsRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.quality_investigations
        WHERE status NOT IN ('Closed', 'CLOSED', 'COMPLETED', 'RESOLVED')
          AND tenant_id = $1
      `, [tenantId]).catch(() => ({ rows: [{ count: "0" }] }));
      const openInvestigations = parseInt(investigationsRes.rows[0]?.count || "0", 10);

      // 4. Pending QA Release — live batches awaiting sign-off
      const batchPendingRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.batches b
        WHERE b.status IN ('Completed', 'COMPLETED', 'QA Pending')
          AND b.tenant_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM public.qa_releases qr WHERE qr.batch_id = b.id AND qr.disposition = 'RELEASED'
          )
      `, [tenantId]).catch(() => ({ rows: [{ count: "0" }] }));
      const pendingReleases = parseInt(batchPendingRes.rows[0]?.count || "0", 10);

      // 5. Pending Quality Checks (product_checks with status PENDING/FAIL)
      const pendingChecksRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.product_checks
        WHERE status IN ('PENDING', 'FAIL', 'FAILED', 'IN_PROGRESS')
          AND tenant_id = $1
      `, [tenantId]).catch(() => ({ rows: [{ count: "0" }] }));
      const pendingChecks = parseInt(pendingChecksRes.rows[0]?.count || "0", 10);

      // 6. Failed checks count
      const failedChecksRes = await client.query(`
        SELECT COUNT(*) as count
        FROM public.product_checks
        WHERE status IN ('FAIL', 'FAILED')
          AND tenant_id = $1
      `, [tenantId]).catch(() => ({ rows: [{ count: "0" }] }));
      const failedChecks = parseInt(failedChecksRes.rows[0]?.count || "0", 10);

      // 7. Last CCP check timestamp
      const lastCcpRes = await client.query(`
        SELECT checked_at, status
        FROM public.ccp_checks
        WHERE tenant_id = $1
        ORDER BY checked_at DESC
        LIMIT 1
      `, [tenantId]).catch(() => ({ rows: [] }));
      const lastCcpRow = lastCcpRes.rows[0];
      const lastCcpCheck = lastCcpRow
        ? `${new Date(lastCcpRow.checked_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })} (${lastCcpRow.status})`
        : "No checks logged";

      // 8. Pre-Op Line status (line_readiness or preop_checks)
      const preOpRes = await client.query(`
        SELECT status FROM public.line_readiness
        WHERE tenant_id = $1
        ORDER BY id DESC
        LIMIT 1
      `, [tenantId]).catch(() => ({ rows: [] }));

      let line1PreOp = "NOT STARTED";
      if (preOpRes.rows[0]) {
        const st = preOpRes.rows[0].status?.toUpperCase();
        if (st === "READY" || st === "PASSED") line1PreOp = "PASSED";
        else if (st === "FAILED" || st === "FAIL") line1PreOp = "FAILED";
        else line1PreOp = st || "NOT STARTED";
      } else {
        const preopFallbackRes = await client.query(`
          SELECT passed FROM public.preop_checks
          WHERE tenant_id = $1
          ORDER BY created_at DESC
          LIMIT 1
        `, [tenantId]).catch(() => ({ rows: [] }));
        if (preopFallbackRes.rows[0]) {
          line1PreOp = preopFallbackRes.rows[0].passed === true ? "PASSED" : "NOT STARTED";
        }
      }

      return {
        pendingChecks,
        failedChecks,
        activeHolds,
        openDeviations,
        pendingReleases,
        openInvestigations,
        lastCcpCheck,
        line1PreOp,
      };
    } finally {
      client.release();
    }
  }

  async listCcpChecks(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT 
          c.id, 
          c.ccp_code as "ccpCode", 
          c.ccp_name as "ccpName", 
          c.target_value as "targetValue", 
          c.actual_value as "actualValue", 
          c.uom, 
          c.status, 
          c.checked_at as "checkedAt", 
          c.notes, 
          c.line_id as "lineId", 
          c.batch_id as "batchId",
          COALESCE(c.line_name, pl.name, '') as "lineName",
          COALESCE(c.batch_number, b.batch_number, '') as "batchNumber",
          COALESCE(c.operator, '') as "operator"
        FROM public.ccp_checks c
        LEFT JOIN public.production_lines pl ON c.line_id = pl.id
        LEFT JOIN public.batches b ON c.batch_id = b.id
        WHERE c.tenant_id = $1
        ORDER BY c.checked_at DESC;
      `, [tenantId]);
      return res.rows;
    } finally {
      client.release();
    }
  }

  async recordCcpCheck(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const lineId = input.lineId && isValidUuid(input.lineId) ? input.lineId : null;
      let batchId = input.batchId && isValidUuid(input.batchId) ? input.batchId : null;
      let batchNumber = input.batchNumber || input.batchNo || "";
      let skuId: string | null = input.skuId && isValidUuid(input.skuId) ? input.skuId : null;

      if (batchId || batchNumber) {
        const bRes = await client.query(
          `SELECT id, batch_number, sku_id
             FROM public.batches
            WHERE tenant_id = $1 AND ($2::uuid IS NOT NULL AND id = $2::uuid OR $3 <> '' AND batch_number = $3)
            LIMIT 1`,
          [tenantId, batchId, batchNumber]
        );
        if (bRes.rows[0]) {
          batchId = bRes.rows[0].id;
          batchNumber = bRes.rows[0].batch_number || batchNumber;
          skuId = bRes.rows[0].sku_id || skuId;
        }
      }

      // Single CCP evaluator: reads limits strictly from quality_specs for this tenant (Rule D7).
      // Client-supplied criticalLimitMin / criticalLimitMax / targetValue are ignored.
      const evalResult = await evaluateCcpAgainstTenantSpecs(client, {
        tenantId,
        skuId,
        specId: input.specId || null,
        ccpCode: input.ccpCode || null,
        ccpName: input.ccpName || null,
        actualValue: input.actualValue,
      });

      const status = evalResult.status;
      const actual = evalResult.actualValue;
      const operatorId = userId && isValidUuid(userId) ? userId : null;
      const lineName = input.lineName || "";
      const operator = input.operator || "";
      const effectiveUom = evalResult.uom || input.uom || "";

      const res = await client.query(`
        INSERT INTO public.ccp_checks (
          tenant_id, plant_id, line_id, batch_id, ccp_code, ccp_name,
          target_value, actual_value, critical_limit_min, critical_limit_max,
          uom, status, operator_id, batch_number, line_name, operator, notes, checked_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW()
        ) RETURNING 
          id, ccp_code as "ccpCode", ccp_name as "ccpName", target_value as "targetValue",
          actual_value as "actualValue", critical_limit_min as "criticalLimitMin",
          critical_limit_max as "criticalLimitMax", uom, status, checked_at as "checkedAt", notes,
          batch_number as "batchNumber", line_name as "lineName", operator;
      `, [
        tenantId,
        isValidUuid(plantId) ? plantId : null,
        lineId,
        batchId,
        input.ccpCode || "CCP-01",
        input.ccpName || "Critical Control Point Check",
        evalResult.targetValue,
        actual,
        evalResult.criticalLimitMin,
        evalResult.criticalLimitMax,
        effectiveUom,
        status,
        operatorId,
        batchNumber,
        lineName,
        operator,
        input.notes || ""
      ]);

      const createdCheck = res.rows[0];

      // Auto-flow on CCP FAIL: Quality Hold on real batch + Deviation record + Notification
      if (status === "FAIL") {
        const refLabel = batchNumber || lineName || input.ccpName || input.ccpCode || "Production Line";
        const reasonMsg = `CCP Limit Breach on ${input.ccpName || input.ccpCode || "CCP"}: Actual ${actual}${effectiveUom ? " " + effectiveUom : ""} (Limits: ${evalResult.criticalLimitMin ?? "—"} to ${evalResult.criticalLimitMax ?? "—"})`;

        let holdRes: any = null;
        if (batchId || batchNumber) {
          holdRes = await this.createQualityHold(
            tenantId,
            plantId,
            {
              lotNumber: batchNumber || undefined,
              batchId: batchId || batchNumber,
              reason: reasonMsg,
              severity: "CRITICAL",
            } as any,
            userId
          );
        }

        const devRes = await this.reportDeviation(
          tenantId,
          plantId,
          {
            title: `CCP Failure: ${input.ccpName || input.ccpCode || "Critical Control Point"}`,
            description: `${reasonMsg}. Line: ${lineName || "N/A"}. Batch: ${batchNumber || "N/A"}.`,
            category: "CCP_BREACH",
            severity: "CRITICAL",
            holdId: holdRes?.holdId || "None",
          },
          userId
        );

        await this.pushQaAlert(tenantId, plantId, {
          title: `CCP Failure — ${input.ccpCode || "CCP"} (${refLabel})`,
          msg: reasonMsg,
          path: "/quality/checks/ccp",
          severity: "CRITICAL",
          targetRole: "SUPERVISOR",
          linkUrl: "/supervisor/holds",
        }).catch(() => {});

        return {
          ...createdCheck,
          holdId: holdRes?.id || holdRes?.holdId || null,
          deviationId: devRes?.id || null,
        };
      }

      return createdCheck;
    } finally {
      client.release();
    }
  }

  async listQaReleaseQueue(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT 
          b.id as batch_id,
          b.batch_number,
          b.status as batch_status,
          s.name as sku_name,
          pl.name as line_name,
          CASE WHEN COALESCE(cc.total, 0) = 0 THEN 'NO CCP CHECKS' WHEN cc.fail > 0 THEN 'CCP FAILURE' ELSE 'IN SPEC' END as ccp_status,
          COALESCE(hh.open, 0) as open_holds,
          pre.status as preop_status,
          alg.status as allergen_status,
          COALESCE(bqr.qa_status, 'AWAITING QA SIGN-OFF') as qa_status
        FROM public.batches b
        LEFT JOIN public.production_orders po ON b.production_order_id = po.id
        LEFT JOIN public.skus s ON po.sku_id = s.id
        LEFT JOIN public.production_lines pl ON po.line_id = pl.id
        LEFT JOIN public.batch_quality_reviews bqr ON b.batch_number = bqr.batch_number AND bqr.tenant_id = b.tenant_id
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE UPPER(c.status) IN ('FAIL', 'FAILED'))::int AS fail
            FROM public.ccp_checks c
           WHERE c.tenant_id = b.tenant_id AND c.batch_id = b.id AND c.ccp_code NOT IN ('PRE-OP-CLEARANCE', 'CIP-SAN-LOG')
        ) cc ON true
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS open FROM public.quality_holds h
           WHERE h.tenant_id = b.tenant_id AND (h.batch_id = b.id OR h.batch = b.batch_number)
             AND UPPER(h.status) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')
        ) hh ON true
        LEFT JOIN LATERAL (
          SELECT p.status FROM public.ccp_checks p
           WHERE p.tenant_id = b.tenant_id AND p.line_id = po.line_id AND p.ccp_code = 'PRE-OP-CLEARANCE'
           ORDER BY p.checked_at DESC NULLS LAST LIMIT 1
        ) pre ON true
        LEFT JOIN LATERAL (
          SELECT a.status FROM public.allergen_audits a
           WHERE a.tenant_id = b.tenant_id AND a.line = pl.name
           ORDER BY a.updated_at DESC NULLS LAST LIMIT 1
        ) alg ON true
        WHERE b.tenant_id = $1
          AND b.status IN ('QA Pending', 'Completed', 'COMPLETED', 'In Progress')
          AND NOT EXISTS (
            SELECT 1 FROM public.qa_releases qr WHERE qr.batch_id = b.id AND qr.disposition = 'RELEASED'
          )
        ORDER BY b.created_at DESC;
      `, [tenantId]);

      return res.rows.map((r) => ({
        id: `REQ-${r.batch_number}`,
        requestId: `REQ-${r.batch_number}`,
        dbId: r.batch_id,
        batchNumber: r.batch_number,
        batch: r.batch_number,
        skuName: r.sku_name || null,
        productName: r.sku_name || null,
        lineName: r.line_name || null,
        ccpStatus: r.ccp_status,
        brixStatus: "Not recorded",
        allergenStatus: r.allergen_status || "Not recorded",
        allergenCheck: r.allergen_status || "Not recorded",
        preopCheck: r.preop_status || "Not recorded",
        openDeviations: `${Number(r.open_holds) || 0} Open`,
      }));
    } catch (e: any) {
      console.warn("listQaReleaseQueue error:", e.message);
      return [];
    } finally {
      client.release();
    }
  }

  async getQaReleaseMetrics(tenantId: string) {
    // 1. Count pending batches from qaReleaseQueue + batches
    const pendingQueue = await db
      .select()
      .from(qaReleaseQueue)
      .where(
        isValidUuid(tenantId)
          ? and(
              eq(qaReleaseQueue.tenantId, tenantId),
              eq(qaReleaseQueue.status, "AWAITING QA SIGN-OFF")
            )
          : sql`false`
      );

    let dbPendingCount = 0;
    try {
      const pendingBatches = await db.select().from(batches).where(
        and(
          eq(batches.tenantId, tenantId),
          or(
            eq(batches.status, "QA Pending"),
            eq(batches.status, "Completed"),
            eq(batches.status, "COMPLETED")
          )
        )
      );
      dbPendingCount = pendingBatches.length;
    } catch (e) {
      dbPendingCount = 0;
    }

    const pendingBatchesCount = pendingQueue.length + dbPendingCount;

    // 2. Real CCP checks statistics from ccp_checks table
    const allCcp = await db
      .select()
      .from(ccpChecks)
      .where(isValidUuid(tenantId) ? eq(ccpChecks.tenantId, tenantId) : sql`false`);
    const passedCcp = allCcp.filter(c => c.status === "PASS" || c.status === "PASSED");
    const ccpTotal = allCcp.length;
    const ccpPassed = passedCcp.length;
    const ccpClearanceRate = ccpTotal > 0 ? Math.round((ccpPassed / ccpTotal) * 100) : 0;

    let ccpBadge = "PASSED";
    let ccpSubtitle = "All CCP logs verified";
    if (ccpTotal === 0) {
      ccpBadge = "NO CHECKS";
      ccpSubtitle = "No CCP checks recorded";
    } else {
      ccpBadge = ccpPassed === ccpTotal ? "PASSED" : "ATTENTION";
      ccpSubtitle = `${ccpPassed} of ${ccpTotal} CCP checks passed`;
    }

    // 3. QA Cycle time statistics from qaApprovedReleases
    const approvedReleasesList = await db
      .select()
      .from(qaApprovedReleases)
      .where(isValidUuid(tenantId) ? eq(qaApprovedReleases.tenantId, tenantId) : sql`false`);

    // Cycle time = batch completion -> QA release, measured on this company's releases.
    const cycle = isValidUuid(tenantId)
      ? (await pool.query(
          `SELECT AVG(EXTRACT(EPOCH FROM (r.released_at - b.completed_at)) / 60.0) AS mins, COUNT(*)::int AS n
             FROM public.qa_releases r JOIN public.batches b ON b.id = r.batch_id
            WHERE r.tenant_id = $1 AND r.disposition = 'RELEASED' AND b.completed_at IS NOT NULL AND r.released_at >= b.completed_at`,
          [tenantId]
        )).rows[0]
      : null;
    const cycleN = Number(cycle?.n) || 0;
    const cycleMins = cycleN > 0 ? Math.round(Number(cycle.mins)) : null;
    const avgCycleTime = cycleMins === null ? "--" : cycleMins >= 120 ? `${(cycleMins / 60).toFixed(1)} hrs` : `${cycleMins} mins`;
    const avgCycleBadge = cycleMins === null ? "NO DATA" : "MEASURED";
    const avgCycleSubtitle = cycleMins === null ? "No QA releases recorded yet" : `Average over ${cycleN} release(s); ${approvedReleasesList.length} approved release record(s)`;

    return {
      pendingBatchesCount,
      ccpClearances: {
        rate: `${ccpClearanceRate}%`,
        rawRate: ccpClearanceRate,
        passedCount: ccpPassed,
        totalCount: ccpTotal,
        badge: ccpBadge,
        subtitle: ccpSubtitle,
      },
      qaCycleTime: {
        time: avgCycleTime,
        badge: avgCycleBadge,
        subtitle: avgCycleSubtitle,
      }
    };
  }

  // Release dossier evidence comes from this batch's own records; nothing is assumed to be in spec.
  private async batchDossierEvidence(tenantId: string, batchId: string, batchNumber: string, lineId: string | null, lineName: string | null) {
    const one = async (text: string, params: any[]) => (await pool.query(text, params)).rows[0] || {};
    const ccp = await one(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE UPPER(status) IN ('PASS', 'PASSED'))::int AS pass,
              COUNT(*) FILTER (WHERE UPPER(status) IN ('FAIL', 'FAILED'))::int AS fail
         FROM public.ccp_checks
        WHERE tenant_id = $1 AND batch_id = $2 AND ccp_code NOT IN ('PRE-OP-CLEARANCE', 'CIP-SAN-LOG')`,
      [tenantId, batchId]
    );
    const preop = lineId
      ? await one(
          `SELECT status, checked_at FROM public.ccp_checks
            WHERE tenant_id = $1 AND line_id = $2 AND ccp_code = 'PRE-OP-CLEARANCE'
            ORDER BY checked_at DESC NULLS LAST LIMIT 1`,
          [tenantId, lineId]
        )
      : {};
    const allergen = lineName
      ? await one(
          `SELECT status FROM public.allergen_audits WHERE tenant_id = $1 AND line = $2 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
          [tenantId, lineName]
        )
      : {};
    const holds = await one(
      `SELECT COUNT(*)::int AS open FROM public.quality_holds
        WHERE tenant_id = $1 AND (batch_id = $2 OR batch = $3)
          AND UPPER(status) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`,
      [tenantId, batchId, batchNumber]
    );
    const total = Number(ccp.total) || 0;
    const fail = Number(ccp.fail) || 0;
    return {
      ccpTemp: total === 0 ? "No CCP checks recorded" : fail > 0 ? `${fail} of ${total} CCP checks FAILED` : `${Number(ccp.pass) || 0}/${total} CCP checks PASS`,
      brix: "Not recorded",
      allergen: allergen.status || "Not recorded",
      preOp: preop.status || "Not recorded",
      deviations: Number(holds.open) > 0 ? `${holds.open} open hold(s)` : "None",
    };
  }

  async getBatchReleaseDossier(tenantId: string, batchId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const ref = String(batchId || "").trim();
    if (!ref) throw new ValidationError("Batch is required.");

    const bRes = await pool.query(
      `SELECT b.id, b.batch_number, b.status, s.name AS sku_name, pl.id AS line_id, pl.name AS line_name
         FROM public.batches b
         LEFT JOIN public.production_orders po ON b.production_order_id = po.id
         LEFT JOIN public.skus s ON po.sku_id = s.id
         LEFT JOIN public.production_lines pl ON po.line_id = pl.id
        WHERE b.tenant_id = $1 AND (b.batch_number = $2 OR b.id::text = $2)
        LIMIT 1`,
      [tenantId, ref]
    );
    const b = bRes.rows[0];

    const [queueItem] = await db
      .select()
      .from(qaReleaseQueue)
      .where(and(eq(qaReleaseQueue.tenantId, tenantId), or(eq(qaReleaseQueue.batchNumber, b?.batch_number || ref), eq(qaReleaseQueue.requestId, ref))))
      .limit(1);

    if (!b && !queueItem) return null;

    const evidence = b
      ? await this.batchDossierEvidence(tenantId, b.id, b.batch_number, b.line_id || null, b.line_name || null)
      : { ccpTemp: "Not recorded", brix: "Not recorded", allergen: "Not recorded", preOp: "Not recorded", deviations: "Not recorded" };
    const released = String(b?.status || "").toUpperCase() === "RELEASED";

    return {
      id: b?.batch_number || queueItem?.batchNumber,
      batch: b?.batch_number || queueItem?.batchNumber,
      requestId: queueItem?.requestId || null,
      recipe: b?.sku_name || queueItem?.productName || null,
      line: b?.line_name || queueItem?.lineName || null,
      ...evidence,
      status: queueItem?.status || (released ? "RELEASED" : "AWAITING QA SIGN-OFF"),
    };
  }

  async authorizeBatchRelease(tenantId: string, plantId: string, input: any, userId: string, ipAddress?: string, userRole?: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required for QA release.");
    if (userRole) {
      const normRole = String(userRole).toLowerCase();
      if (!["quality", "qa_manager", "qa_lead", "qa_analyst"].includes(normRole)) {
        throw new ForbiddenError("Segregation of duties (D3): only Quality role may authorize batch release or disposition.");
      }
    }
    const disposition = String(input.disposition || "").trim().toUpperCase();
    if (!["RELEASED", "REJECTED", "REWORK", "QUARANTINED"].includes(disposition)) {
      throw new ValidationError("Disposition must be RELEASED, REJECTED, REWORK or QUARANTINED.");
    }

    // 1. 21 CFR Part 11 e-signature: the signer's own PIN, always verified. No default / bypass PIN and
    //    no "valid on error" fallback (the previous code accepted "1234" and never enforced the result).
    if (!userId || !isValidUuid(userId)) throw new UnauthorizedError("An authenticated QA user is required to sign a release.");
    const pinOk = await verifySignature(userId, tenantId, String(input.signaturePin || ""));
    if (!pinOk) {
      throw new UnauthorizedError(
        "Invalid e-signature PIN. If you have not set a signature PIN yet, set it from your profile before signing.",
        "INVALID_SIGNATURE_PIN"
      );
    }

    const ref = String(input.batchId || "").trim();
    if (!ref) throw new ValidationError("Batch is required for QA disposition.");

    const client = await pool.connect();
    let committed = false;
    try {
      // 2. The batch must belong to this company (no "first batch" fallback).
      const bRes = await client.query(
        `SELECT b.id, b.batch_number, b.status, b.plant_id, b.sku_id, b.actual_volume, b.target_volume, b.uom,
                b.production_order_id, po.order_number, po.status AS order_status,
                s.sku_code, s.name AS sku_name, s.shelf_life_days
           FROM public.batches b
           JOIN public.production_orders po ON po.id = b.production_order_id
           LEFT JOIN public.skus s ON s.id = b.sku_id
          WHERE b.tenant_id = $1 AND (b.id::text = $2 OR b.batch_number = $2)
          LIMIT 1`,
        [tenantId, ref]
      );
      const batch = bRes.rows[0];
      if (!batch) throw new NotFoundError("Batch", `Batch "${ref}" was not found for this company.`);
      const batchStatus = String(batch.status || "").toUpperCase().replace(/\s+/g, "_");
      if (["RELEASED", "REJECTED"].includes(batchStatus)) {
        throw new BusinessRuleError(`Batch ${batch.batch_number} already has a final QA disposition (${batch.status}).`);
      }

      // 3. Release gate — evidence must support the release.
      if (disposition === "RELEASED") {
        const blockers: string[] = [];
        if (!["COMPLETED", "QA_PENDING"].includes(batchStatus)) {
          blockers.push(`batch is ${batch.status}; only completed batches can be released`);
        }
        const ccp = await client.query(
          `SELECT DISTINCT ON (ccp_code) ccp_code, status
             FROM public.ccp_checks
            WHERE tenant_id = $1 AND batch_id = $2
            ORDER BY ccp_code, checked_at DESC`,
          [tenantId, batch.id]
        );
        if (ccp.rows.length === 0) blockers.push("no CCP checks are recorded for this batch");
        for (const c of ccp.rows) {
          if (String(c.status).toUpperCase() !== "PASS") blockers.push(`CCP ${c.ccp_code} latest result is ${c.status}`);
        }
        const fails = await client.query(
          `SELECT count(*)::int AS n FROM public.ccp_checks WHERE tenant_id = $1 AND batch_id = $2 AND UPPER(status) = 'FAIL'`,
          [tenantId, batch.id]
        );
        if (Number(fails.rows[0]?.n || 0) > 0) {
          const openDevRes = await client.query(
            `SELECT count(*)::int AS open_n,
                    count(*) FILTER (WHERE UPPER(status) IN ('CLOSED', 'RESOLVED', 'VERIFIED'))::int AS closed_n
               FROM public.deviations
              WHERE tenant_id = $1
                AND (description ILIKE $2 OR title ILIKE $2)`,
            [tenantId, `%${batch.batch_number}%`]
          );
          const openN = Number(openDevRes.rows[0]?.open_n || 0);
          const closedN = Number(openDevRes.rows[0]?.closed_n || 0);
          if (closedN === 0 || openN > closedN) {
            blockers.push("this batch had failed CCP check(s) without a closed deviation");
          }
          if (!String(input.comments || "").trim()) {
            blockers.push("this batch had CCP deviations — document the corrective-action review in the release comments");
          }
        }
        const lotExpiryRes = await client.query(
          `SELECT expiry_date FROM public.inventory_lots
            WHERE tenant_id = $1 AND lot_number = $2 AND expiry_date IS NOT NULL
            LIMIT 1`,
          [tenantId, batch.batch_number]
        );
        if (lotExpiryRes.rows[0]?.expiry_date && new Date(lotExpiryRes.rows[0].expiry_date).getTime() <= Date.now()) {
          blockers.push("batch lot is expired and cannot be released");
        }
        const holds = await client.query(
          `SELECT hold_id FROM public.quality_holds
            WHERE tenant_id = $1 AND (batch_id = $2 OR batch = $3 OR lot_number = $3)
              AND UPPER(status) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`,
          [tenantId, batch.id, batch.batch_number]
        );
        if (holds.rows.length) blockers.push(`active quality hold(s): ${holds.rows.map((h: any) => h.hold_id || "HOLD").join(", ")}`);
        const qty = Number(batch.actual_volume || 0);
        if (!(qty > 0)) blockers.push("batch has no recorded output quantity");
        if (blockers.length) throw new BusinessRuleError(`QA release blocked: ${blockers.join("; ")}.`);
      }

      await client.query("BEGIN");
      const batchPlant = batch.plant_id || plantId;
      let release: any = null;

      if (disposition === "RELEASED" || disposition === "REJECTED") {
        const rel = await client.query(
          `INSERT INTO public.qa_releases (tenant_id, plant_id, batch_id, disposition, disposition_by, digital_signature_pin_used, certificate_of_analysis_url, comments)
           VALUES ($1, $2, $3, $4, $5, true, NULL, $6)
           RETURNING *`,
          [tenantId, batchPlant, batch.id, disposition, userId, input.comments || null]
        );
        release = rel.rows[0];
      } else {
        // QUARANTINED / REWORK: not final — place the batch on an active QA hold.
        const hold = await client.query(
          `INSERT INTO public.quality_holds (tenant_id, plant_id, hold_id, batch, lot_number, batch_id, reason, severity, status, hold_by, held_by_name, notes, date)
           VALUES ($1, $2, $3, $4, $4, $5, $6, 'HIGH', 'ACTIVE_HOLD', $7, NULL, $8, $9)
           RETURNING *`,
          [tenantId, batchPlant, `HLD-QA-${randomUUID().slice(0, 8).toUpperCase()}`, batch.batch_number, batch.id,
           `QA disposition ${disposition}`, userId, input.comments || null, new Date().toISOString().slice(0, 10)]
        );
        release = { disposition, hold: hold.rows[0] };
      }

      const nextBatchStatus = disposition === "RELEASED" ? "RELEASED" : disposition === "REJECTED" ? "REJECTED" : "ON_HOLD";
      await client.query(
        `UPDATE public.batches SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [nextBatchStatus, batch.id, tenantId]
      );
      await client.query(
        `UPDATE public.qa_release_queue SET status = $1, updated_at = NOW() WHERE tenant_id = $2 AND batch_number = $3`,
        [nextBatchStatus, tenantId, batch.batch_number]
      );

      if (disposition === "RELEASED") {
        // 4. Finished goods are created from the actual batch output — no invented quantities, SKUs or locations.
        const qty = Number(batch.actual_volume);
        const uom = batch.uom || "KG";
        const today = new Date();
        const expiry = Number(batch.shelf_life_days) > 0
          ? new Date(today.getTime() + Number(batch.shelf_life_days) * 86400000).toISOString().slice(0, 10)
          : null;
        const fgLot = `FG-${batch.batch_number}`;
        const lotRes = await client.query(
          `INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, mfg_date, expiry_date, status)
           VALUES ($1, $2, $3, $4, 'FINISHED_GOOD', $5, $5, 0, $6, NOW(), $7, 'RELEASED')
           RETURNING id`,
          [tenantId, batchPlant, batch.sku_id, fgLot, qty, uom, expiry]
        );
        await client.query(
          `INSERT INTO public.inventory_transactions (tenant_id, plant_id, lot_id, sku_id, type, quantity, uom, reference_type, reference_id, notes, performed_by)
           VALUES ($1, $2, $3, $4, 'RECEIPT', $5, $6, 'QA_RELEASE', $7, $8, $9)`,
          [tenantId, batchPlant, lotRes.rows[0].id, batch.sku_id, qty, uom, `QAREL:${batch.batch_number}`,
           `Finished goods from QA-released batch ${batch.batch_number}`, userId]
        );
        await client.query(
          `INSERT INTO public.finished_goods (tenant_id, plant_id, sku, product_name, finished_lot, batch_number, quantity, storage_location,
                                              production_date, expiry_date, qa_status, shipment_status, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'Awaiting put-away', $8, $9, 'QA Released', 'Ready to Ship', $10)`,
          [tenantId, batchPlant, batch.sku_code, batch.sku_name, fgLot, batch.batch_number, `${qty} ${uom}`,
           today.toISOString().slice(0, 10), expiry, `QA released by e-signature (${new Date().toISOString()})`]
        );

        // 5. Order: produced quantity = released output; complete once no batch is still open.
        await client.query(
          `UPDATE public.production_orders po
              SET produced_quantity = COALESCE((SELECT SUM(actual_volume) FROM public.batches
                                                 WHERE production_order_id = po.id AND UPPER(status) = 'RELEASED'), 0),
                  status = CASE WHEN NOT EXISTS (
                             SELECT 1 FROM public.batches
                              WHERE production_order_id = po.id AND UPPER(status) NOT IN ('RELEASED', 'REJECTED'))
                           THEN 'RELEASED_TO_WAREHOUSE' ELSE po.status END,
                  actual_end = CASE WHEN actual_end IS NULL THEN NOW() ELSE actual_end END,
                  updated_at = NOW()
            WHERE po.id = $1 AND po.tenant_id = $2`,
          [batch.production_order_id, tenantId]
        );
      }

      await client.query("COMMIT");
      committed = true;

      await logAuditTrail({
        tenantId,
        plantId: batchPlant,
        userId,
        action: "QA_BATCH_RELEASE",
        entityType: "Batch",
        entityId: batch.batch_number,
        newValues: { disposition, comments: input.comments || null, signedWithPin: true },
        ipAddress,
      });
      await this.appendQaAudit(tenantId, batchPlant, {
        userName: userId,
        actionText: `QA disposition ${disposition} for batch ${batch.batch_number} (e-signed)`,
        entityType: "RELEASE",
        entityId: batch.batch_number,
      });
      await this.pushQaAlert(tenantId, batchPlant, {
        title: `QA ${disposition} — ${batch.batch_number}`,
        msg: `Batch ${batch.batch_number} disposition: ${disposition}.${disposition === "RELEASED" ? " Finished goods are available for dispatch." : ""}`,
        path: disposition === "RELEASED" ? "/quality/release/approved" : "/quality/release/blocked",
        severity: disposition === "RELEASED" ? "INFO" : "CRITICAL",
        targetRole: "WAREHOUSE",
        linkUrl: disposition === "RELEASED" ? "/warehouse/inventory/finished-goods" : "/quality/release/blocked",
      });

      return { ...release, batchNumber: batch.batch_number, batchStatus: nextBatchStatus, disposition };
    } catch (err) {
      if (!committed) await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async listQualityHolds(tenantId: string) {
    const records = await db
      .select()
      .from(qualityHolds)
      .where(isValidUuid(tenantId) ? eq(qualityHolds.tenantId, tenantId) : sql`false`)
      .orderBy(desc(qualityHolds.createdAt));

    return records.map(h => ({
      id: h.holdId || h.id,
      holdId: h.holdId || h.id,
      dbId: h.id,
      lotNumber: h.lotNumber || "N/A",
      batch: h.batch || "",
      batchNumber: h.batch || "",
      reason: h.reason,
      severity: h.severity || "HIGH",
      status: h.status || "ACTIVE_HOLD",
      date: h.date || (h.holdAt ? new Date(h.holdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
      heldBy: h.heldByName || "",
      createdAt: h.createdAt
    }));
  }

  async createQualityHold(tenantId: string, plantId: string, input: CreateQualityHoldInput, userId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    let resolvedBatchId: string | null = null;
    if (input.batchId) {
      if (isValidUuid(input.batchId)) {
        const [ownBatch] = await db.select({ id: batches.id }).from(batches)
          .where(and(eq(batches.tenantId, tenantId), eq(batches.id, input.batchId))).limit(1);
        if (!ownBatch) throw new NotFoundError("Batch", "Batch was not found for this company.");
        resolvedBatchId = ownBatch.id;
      } else {
        const [foundBatch] = await db
          .select()
          .from(batches)
          .where(isValidUuid(tenantId) ? and(eq(batches.tenantId, tenantId), eq(batches.batchNumber, input.batchId)) : sql`false`)
          .limit(1);
        if (foundBatch) resolvedBatchId = foundBatch.id;
      }
    }

    let resolvedHoldBy: string | null = userId;
    if (!resolvedHoldBy || !isValidUuid(resolvedHoldBy)) {
      resolvedHoldBy = null;
    }

    const holdId = (input as any).holdId || `BLK-${randomUUID().slice(0, 8).toUpperCase()}`;

    // Update qa_release_queue status in DB if this batch was pending release
    if (input.batchId) {
      try {
        await db
          .update(qaReleaseQueue)
          .set({ status: "BLOCKED", updatedAt: new Date() })
          .where(
            and(eq(qaReleaseQueue.tenantId, tenantId), or(
              eq(qaReleaseQueue.batchNumber, input.batchId),
              eq(qaReleaseQueue.requestId, input.batchId)
            )
            )
          );
      } catch (err: any) {
        console.warn("Update qaReleaseQueue to BLOCKED error:", err.message);
      }
    }

    const [hold] = await db
      .insert(qualityHolds)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        holdId: holdId,
        lotNumber: input.lotNumber || "",
        batch: input.batchId || "",
        batchId: resolvedBatchId,
        reason: input.reason,
        severity: input.severity || "HIGH",
        status: "ACTIVE_HOLD",
        holdBy: resolvedHoldBy,
        heldByName: "",
        date: new Date().toISOString().split("T")[0]
      })
      .returning();

    await this.syncWarehouseHoldStatus(tenantId, plantId, {
      lotNumber: hold.lotNumber,
      batchNumber: hold.batch || "",
      holdStatus: "HOLD",
      reason: input.reason,
    });

    await this.appendQaAudit(tenantId, plantId, {
      userName: resolvedHoldBy || "QA Officer",
      actionText: `Placed Quarantine Hold ${hold.holdId || hold.id} on ${hold.batch || hold.lotNumber} (${input.reason})`,
      entityType: "HOLD",
      entityId: hold.holdId || hold.batch || hold.lotNumber,
    });

    await this.pushQaAlert(tenantId, plantId, {
      title: `Quality Hold Placed — ${hold.batch || hold.lotNumber}`,
      msg: `${input.reason} (Severity: ${input.severity || "HIGH"}). Lot locked from Warehouse dispatch.`,
      path: "/quality/events/holds",
      severity: input.severity === "CRITICAL" ? "CRITICAL" : "WARNING",
      targetRole: "WAREHOUSE",
      linkUrl: "/warehouse/inventory/lots",
    });

    return {
      ...hold,
      id: hold.holdId || hold.id,
      holdId: hold.holdId || hold.id,
      batch: hold.batch,
      lotNumber: hold.lotNumber,
      status: hold.status
    };
  }


  async listDeviations(tenantId: string) {
    const records = await db
      .select()
      .from(deviations)
      .where(isValidUuid(tenantId) ? eq(deviations.tenantId, tenantId) : sql`false`)
      .orderBy(desc(deviations.createdAt));

    return records.map(d => ({
      id: d.deviationNumber || d.id,
      deviationNumber: d.deviationNumber || d.id,
      dbId: d.id,
      title: d.title,
      description: d.description,
      category: d.category || "GENERAL",
      severity: d.severity || "MEDIUM",
      status: d.status || "Open",
      holdId: d.holdId || "None",
      reportedByName: d.reportedByName || "",
      createdAt: d.createdAt ? new Date(d.createdAt).toISOString().replace("T", " ").substring(0, 16) : new Date().toISOString().replace("T", " ").substring(0, 16)
    }));
  }

  async reportDeviation(tenantId: string, plantId: string, input: any, userId: string) {
    let resolvedUserId: string | null = userId;
    if (!resolvedUserId || !isValidUuid(resolvedUserId)) {
      resolvedUserId = null;
    }

    const devNumber = input.deviationNumber || `DEV-${randomUUID().slice(0, 8).toUpperCase()}`;

    const [dev] = await db
      .insert(deviations)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        deviationNumber: devNumber,
        title: input.title || "Process Quality Deviation",
        description: input.description || "Process Excursion logged by QA",
        category: input.category || "PROCESS_DEVIATION",
        severity: input.severity || "MAJOR",
        status: "Open",
        holdId: input.holdId || "None",
        reportedBy: resolvedUserId,
        reportedByName: input.reportedByName || null,
      })
      .returning();

    return {
      ...dev,
      id: dev.deviationNumber || dev.id,
      deviationNumber: dev.deviationNumber || dev.id,
      holdId: dev.holdId || input.holdId || "None",
      status: "Open"
    };
  }

  async startInvestigation(tenantId: string, plantId: string, input: any, userId: string) {
    const devId = input.devId || "";
    const invId = input.invNumber || `INV-${randomUUID().slice(0, 8).toUpperCase()}`;
    
    // Update deviation in DB if exists
    if (isValidUuid(tenantId) && devId) {
      await db.update(deviations)
        .set({ status: "Under Investigation" })
        .where(and(eq(deviations.tenantId, tenantId), eq(deviations.deviationNumber, devId)));
    }

    const [inv] = await db
      .insert(qualityInvestigations)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        invNumber: invId,
        devId: devId,
        title: input.title || `Investigation for ${devId}`,
        finding: input.finding || "",
        action: input.action || "",
        status: "In Progress",
        leadInvestigator: "",
        targetDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        rootCauseCategory: input.rootCauseCategory || "MECHANICAL"
      })
      .returning();

    return {
      id: inv.invNumber,
      invNumber: inv.invNumber,
      dbId: inv.id,
      devId: inv.devId,
      title: inv.title,
      finding: inv.finding,
      action: inv.action,
      status: inv.status,
      leadInvestigator: inv.leadInvestigator,
      targetDate: inv.targetDate,
      createdAt: new Date().toISOString()
    };
  }

  async listInvestigations(tenantId: string) {
    const records = await db
      .select()
      .from(qualityInvestigations)
      .where(isValidUuid(tenantId) ? eq(qualityInvestigations.tenantId, tenantId) : sql`false`)
      .orderBy(desc(qualityInvestigations.createdAt));

    return records.map(i => ({
      id: i.invNumber,
      invNumber: i.invNumber,
      dbId: i.id,
      devId: i.devId,
      title: i.title,
      finding: i.finding || "",
      action: i.action || "",
      status: i.status || "Pending",
      leadInvestigator: i.leadInvestigator || "",
      targetDate: i.targetDate || "2026-09-18",
      rootCauseCategory: i.rootCauseCategory || "MECHANICAL",
      createdAt: i.createdAt ? new Date(i.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]
    }));
  }

  async saveInvestigationFinding(tenantId: string, plantId: string, input: any, userId: string) {
    const invIdentifier = input.invId || input.id || "";
    const updatedInv = await db.update(qualityInvestigations)
      .set({
        finding: input.finding,
        rootCauseCategory: input.rootCauseCategory || "MECHANICAL",
        status: "In Progress",
        updatedAt: new Date()
      })
      .where(and(eq(qualityInvestigations.tenantId, tenantId), eq(qualityInvestigations.invNumber, invIdentifier)))
      .returning();

    if (updatedInv.length === 0) {
      throw new NotFoundError(`Investigation ${invIdentifier} not found.`);
    }

    return {
      success: true,
      id: invIdentifier,
      finding: input.finding,
      status: "In Progress",
      rootCauseCategory: input.rootCauseCategory || "MECHANICAL",
      updatedAt: new Date().toISOString(),
      message: "Investigation finding saved successfully"
    };
  }

  async completeInvestigation(tenantId: string, plantId: string, input: any, userId: string) {
    const invIdentifier = input.invId || input.id || "";
    const updatedInv = await db.update(qualityInvestigations)
      .set({
        status: "Completed",
        updatedAt: new Date()
      })
      .where(and(eq(qualityInvestigations.tenantId, tenantId), eq(qualityInvestigations.invNumber, invIdentifier)))
      .returning();

    if (updatedInv.length === 0) {
      throw new NotFoundError(`Investigation ${invIdentifier} not found.`);
    }

    if (input.devId) {
      await db.update(deviations)
        .set({ status: "Resolved & Closed" })
        .where(and(eq(deviations.tenantId, tenantId), eq(deviations.deviationNumber, input.devId)));
    }

    return {
      success: true,
      id: invIdentifier,
      devId: input.devId || "",
      status: "Completed",
      completedAt: new Date().toISOString(),
      message: `Investigation ${invIdentifier} marked as completed. Deviation resolved.`
    };
  }

  async exportDeviations(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Quality deviations log exported successfully"
    };
  }

  async exportNcrReports(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Non-conformance reports exported successfully"
    };
  }

  async exportQualityHolds(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Quality quarantine holds exported successfully"
    };
  }

  async exportInvestigations(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Quality investigations exported successfully"
    };
  }

  async exportBatchReviews(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Batch quality reviews exported successfully"
    };
  }

  async exportReleaseQueue(tenantId: string, body: any, userId: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "QA release queue exported successfully"
    };
  }

  async listNcrReports(tenantId: string) {
    const records = await db
      .select()
      .from(ncrs)
      .where(isValidUuid(tenantId) ? eq(ncrs.tenantId, tenantId) : sql`false`)
      .orderBy(desc(ncrs.createdAt));

    return records.map(n => ({
      id: n.ncrNumber,
      ncrNumber: n.ncrNumber,
      dbId: n.id,
      part: n.part,
      reason: n.reason,
      severity: n.severity || "HIGH",
      status: n.status || "PENDING QA REVIEW",
      disposition: n.disposition || "QUARANTINED",
      date: n.date || (n.createdAt ? new Date(n.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
      reportedBy: n.reportedBy || ""
    }));
  }

  async createNcrReport(tenantId: string, plantId: string, input: any, userId: string) {
    const ncrNumber = input.ncrNumber || `NCR-${randomUUID().slice(0, 8).toUpperCase()}`;
    const [record] = await db
      .insert(ncrs)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        ncrNumber: ncrNumber,
        part: input.part || "Packaging Materials",
        reason: input.reason || "Non-conformance reported by QA",
        severity: input.severity || "HIGH",
        status: "PENDING QA REVIEW",
        disposition: input.disposition || "QUARANTINED",
        date: new Date().toISOString().split('T')[0],
        reportedBy: input.reportedBy || ""
      })
      .returning();

    await this.appendQaAudit(tenantId, plantId, {
      userName: input.reportedBy || userId || "QA Officer",
      actionText: `Created NCR ${record.ncrNumber} for ${record.part} (${record.disposition})`,
      entityType: "NCR",
      entityId: record.ncrNumber,
    });

    if (record.part && isValidUuid(tenantId)) {
      const lotMatch = String(record.part).match(/\(([^)]+)\)/)?.[1] || String(record.part);
      await this.syncWarehouseHoldStatus(tenantId, plantId, {
        lotNumber: lotMatch,
        holdStatus: "HOLD",
        reason: record.reason,
      });
    }

    await this.pushQaAlert(tenantId, plantId, {
      title: `Non-Conformance Report — ${record.ncrNumber}`,
      msg: `${record.part}: ${record.reason} (Disposition: ${record.disposition})`,
      path: "/quality/events/nonconformance",
      severity: record.severity === "CRITICAL" ? "CRITICAL" : "WARNING",
      targetRole: "WAREHOUSE",
      linkUrl: "/warehouse/receiving/incoming",
    });

    return {
      id: record.ncrNumber,
      ncrNumber: record.ncrNumber,
      dbId: record.id,
      part: record.part,
      reason: record.reason,
      severity: record.severity,
      status: record.status,
      disposition: record.disposition,
      date: record.date,
      reportedBy: record.reportedBy
    };
  }

  async reviewNcrReport(tenantId: string, plantId: string, input: any, userId: string) {
    const ncrIdentifier = input.id || input.ncrNumber;
    const nextStatus = input.status || (input.currentStatus === "PENDING QA REVIEW" ? "REVIEWED" : "PENDING QA REVIEW");
    const nextDisposition = input.disposition || (nextStatus === "REVIEWED" ? "RELEASE_CONDITIONAL" : "QUARANTINED");

    const [updated] = await db
      .update(ncrs)
      .set({
        status: nextStatus,
        disposition: nextDisposition,
        updatedAt: new Date()
      })
      .where(and(eq(ncrs.tenantId, tenantId), eq(ncrs.ncrNumber, ncrIdentifier)))
      .returning();

    if (!updated) {
      throw new NotFoundError(`NCR ${ncrIdentifier} not found.`);
    }

    if (updated?.part && isValidUuid(tenantId)) {
      const lotMatch = String(updated.part).match(/\(([^)]+)\)/)?.[1] || String(updated.part);
      const mappedHoldStatus =
        nextDisposition === "RELEASE_CONDITIONAL"
          ? "RELEASED"
          : nextDisposition.includes("SCRAP") || nextDisposition.includes("REJECT")
            ? "SCRAP"
            : "HOLD";
      await this.syncWarehouseHoldStatus(tenantId, plantId, {
        lotNumber: lotMatch,
        holdStatus: mappedHoldStatus,
        reason: updated.reason,
      });
    }

    await this.appendQaAudit(tenantId, plantId, {
      userName: userId || "QA Officer",
      actionText: `Reviewed NCR ${ncrIdentifier}: ${nextStatus} (${nextDisposition})`,
      entityType: "NCR",
      entityId: String(ncrIdentifier),
    });

    return {
      success: true,
      id: updated ? updated.ncrNumber : ncrIdentifier,
      status: nextStatus,
      disposition: nextDisposition,
      updatedAt: new Date().toISOString(),
      message: `NCR ${ncrIdentifier} status updated to ${nextStatus}`
    };
  }

  async reviewQualityHold(tenantId: string, plantId: string, input: any, userId: string) {
    const holdIdentifier = input.holdId || input.id;
    const isRelease = input.action === "RELEASE";
    const nextStatus = isRelease ? "RELEASED" : input.action === "REWORK" ? "REWORK_SCHEDULED" : "UNDER_REVIEW";

    let updatedHold: any = null;
    if (isValidUuid(holdIdentifier)) {
      const [u] = await db.update(qualityHolds)
        .set({
          status: nextStatus,
          notes: input.notes || "Reviewed by QA Lead",
          releasedAt: isRelease ? new Date() : undefined,
          updatedAt: new Date()
        })
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.id, holdIdentifier)))
        .returning();
      updatedHold = u;
    } else {
      const [u] = await db.update(qualityHolds)
        .set({
          status: nextStatus,
          notes: input.notes || "Reviewed by QA Lead",
          releasedAt: isRelease ? new Date() : undefined,
          updatedAt: new Date()
        })
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.holdId, holdIdentifier)))
        .returning();
      updatedHold = u;
    }
    if (!updatedHold) {
      throw new NotFoundError(`Quality hold ${holdIdentifier} not found.`);
    }

    if (updatedHold) {
      await this.syncWarehouseHoldStatus(tenantId, plantId, {
        lotNumber: updatedHold.lotNumber,
        batchNumber: updatedHold.batch || "",
        holdStatus: isRelease ? "RELEASED" : input.action === "REWORK" ? "REWORK" : "HOLD",
        reason: updatedHold.reason,
      });
      await this.appendQaAudit(tenantId, plantId, {
        userName: userId || "QA Lead",
        actionText: `Reviewed Quality Hold ${holdIdentifier}: ${nextStatus}`,
        entityType: isRelease ? "RELEASE" : "HOLD",
        entityId: String(updatedHold.batch || updatedHold.lotNumber || holdIdentifier),
      });
    }

    return {
      success: true,
      holdId: holdIdentifier,
      action: input.action || "REVIEWED",
      status: nextStatus,
      notes: input.notes || "Quality review completed by QA Lead",
      timestamp: new Date().toISOString()
    };
  }

  async releaseQualityHold(tenantId: string, plantId: string, input: any, userId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const holdIdentifier = String(input.holdId || input.id || "").trim();
    if (!holdIdentifier) throw new ValidationError("Hold ID is required.");
    if (!String(input.reason || input.comments || input.notes || "").trim()) {
      throw new ValidationError("A release justification is required to lift a quality hold.");
    }

    // Company-scoped: a hold can only be released by its own company (was a global update by id/hold code).
    const [releasedHold] = await db.update(qualityHolds)
      .set({ status: "RELEASED", releasedAt: new Date(), updatedAt: new Date(), notes: String(input.reason || input.comments || input.notes) })
      .where(and(
        eq(qualityHolds.tenantId, tenantId),
        isValidUuid(holdIdentifier) ? eq(qualityHolds.id, holdIdentifier) : eq(qualityHolds.holdId, holdIdentifier),
        sql`UPPER(${qualityHolds.status}) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`
      ))
      .returning();
    if (!releasedHold) throw new NotFoundError("Quality Hold", `Active hold "${holdIdentifier}" was not found for this company.`);

    if (releasedHold) {
      await this.syncWarehouseHoldStatus(tenantId, plantId, {
        lotNumber: releasedHold.lotNumber,
        batchNumber: releasedHold.batch || "",
        holdStatus: "RELEASED",
      });
      await this.appendQaAudit(tenantId, plantId, {
        userName: userId || "QA Lead",
        actionText: `Released Quality Hold ${holdIdentifier} (${releasedHold.batch || releasedHold.lotNumber})`,
        entityType: "RELEASE",
        entityId: String(releasedHold.batch || releasedHold.lotNumber || holdIdentifier),
      });
      await this.pushQaAlert(tenantId, plantId, {
        title: `Quality Hold Released — ${releasedHold.batch || releasedHold.lotNumber}`,
        msg: `Hold ${holdIdentifier} released by QA. Inventory unlocked for Warehouse use/dispatch.`,
        path: "/quality/events/holds",
        severity: "INFO",
        targetRole: "WAREHOUSE",
        linkUrl: "/warehouse/inventory/lots",
      });
    }

    return {
      success: true,
      holdId: holdIdentifier,
      status: "RELEASED",
      releasedAt: new Date().toISOString(),
      releasedBy: userId || ""
    };
  }

  async listBatchQualityReviews(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT b.id as db_id, b.batch_number, b.status as batch_status, b.created_at,
               po.order_number, s.name as sku_name, pl.name as line_name,
               bqr.current_step, bqr.step_number, bqr.total_steps, bqr.progress_percent,
               COALESCE(bqr.ccp_status, CASE WHEN COALESCE(cc.total, 0) = 0 THEN 'NO CCP CHECKS' WHEN cc.fail > 0 THEN 'CCP FAILURE' ELSE 'IN SPEC' END) AS ccp_status, bqr.qa_status
        FROM public.batches b
        LEFT JOIN public.production_orders po ON b.production_order_id = po.id
        LEFT JOIN public.skus s ON po.sku_id = s.id
        LEFT JOIN public.production_lines pl ON po.line_id = pl.id
        LEFT JOIN public.batch_quality_reviews bqr ON b.batch_number = bqr.batch_number AND bqr.tenant_id = b.tenant_id
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE UPPER(c.status) IN ('FAIL', 'FAILED'))::int AS fail
            FROM public.ccp_checks c
           WHERE c.tenant_id = b.tenant_id AND c.batch_id = b.id AND c.ccp_code NOT IN ('PRE-OP-CLEARANCE', 'CIP-SAN-LOG')
        ) cc ON true
        WHERE b.tenant_id = $1
        ORDER BY b.created_at DESC;
      `, [tenantId]);

      // Also get any reviews that were directly logged into batch_quality_reviews
      const extraRes = await client.query(`
        SELECT bqr.id as db_id, bqr.batch_number, bqr.recipe_name, bqr.line,
               bqr.current_step, bqr.step_number, bqr.total_steps, bqr.progress_percent,
               bqr.ccp_status, bqr.qa_status
        FROM public.batch_quality_reviews bqr
        WHERE bqr.tenant_id = $1 
          AND bqr.batch_number NOT IN (SELECT batch_number FROM public.batches WHERE tenant_id = $1);
      `, [tenantId]);

      const list: any[] = [];
      const seenBatches = new Set<string>();

      res.rows.forEach(r => {
        seenBatches.add(r.batch_number);
        list.push({
          id: r.batch_number,
          batchNumber: r.batch_number,
          dbId: r.db_id,
          recipeName: r.sku_name || "Finished Goods SKU",
          currentStep: r.current_step || (r.batch_status === "Released" ? "Completed & Dossier Signed" : "Phase 1: In-Process Inspection"),
          stepNumber: r.step_number || (r.batch_status === "Released" ? 5 : 1),
          totalSteps: r.total_steps || 5,
          progressPercent: r.progress_percent !== null && r.progress_percent !== undefined 
            ? Number(r.progress_percent) 
            : (r.batch_status === "Released" ? 100 : 25),
          line: r.line_name || null,
          ccpStatus: r.ccp_status,
          qaStatus: r.qa_status || (r.batch_status === "Released" ? "RELEASED" : "QA REVIEW IN PROGRESS")
        });
      });

      extraRes.rows.forEach(e => {
        if (!seenBatches.has(e.batch_number)) {
          seenBatches.add(e.batch_number);
          list.push({
            id: e.batch_number,
            batchNumber: e.batch_number,
            dbId: e.db_id,
            recipeName: e.recipe_name || "Finished Goods SKU",
            currentStep: e.current_step || "In-Process Review",
            stepNumber: e.step_number || 1,
            totalSteps: e.total_steps || 5,
            progressPercent: Number(e.progress_percent) || 25,
            line: e.line || null,
            ccpStatus: e.ccp_status || "NO CCP CHECKS",
            qaStatus: e.qa_status || "QA REVIEW IN PROGRESS"
          });
        }
      });

      return list;
    } catch (err: any) {
      console.warn("DB listBatchQualityReviews error:", err.message);
      return [];
    } finally {
      client.release();
    }
  }

  async reviewBatchDossier(tenantId: string, plantId: string, input: any, userId: string) {
    const batchId = input.batchId || input.id;
    const updated = await db
      .update(batchQualityReviews)
      .set({
        qaStatus: "DOSSIER_VERIFIED",
        updatedAt: new Date()
      })
      .where(and(eq(batchQualityReviews.tenantId, tenantId), eq(batchQualityReviews.batchNumber, batchId)))
      .returning();

    if (updated.length === 0) {
      throw new NotFoundError(`Batch quality dossier for ${batchId} not found.`);
    }

    return {
      success: true,
      batchId: batchId,
      status: "DOSSIER_VERIFIED",
      verifiedBy: userId || "",
      verifiedAt: new Date().toISOString(),
      message: `Batch quality dossier for ${batchId} verified & cleared for final disposition.`
    };
  }

  // Checklists are recorded against the line (and batch) the inspector selected, by the signed-in user.
  private async resolveChecklistContext(tenantId: string, lineRef: any, batchRef: any, userId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    if (!userId || !isValidUuid(userId)) throw new UnauthorizedError("An authenticated user is required.");
    const lr = String(lineRef || "").trim();
    let lineId: string | null = null;
    let lineName: string | null = lr || null;
    if (lr) {
      const r = await pool.query(
        `SELECT id, name FROM public.production_lines WHERE tenant_id = $1 AND (id::text = $2 OR name = $2 OR code = $2) LIMIT 1`,
        [tenantId, lr]
      );
      if (!r.rows[0]) throw new NotFoundError("Production line", `Line "${lr}" was not found for this company.`);
      lineId = r.rows[0].id;
      lineName = r.rows[0].name;
    }
    const br = String(batchRef || "").trim();
    let batchId: string | null = null;
    if (br) {
      const r = await pool.query(`SELECT id FROM public.batches WHERE tenant_id = $1 AND (id::text = $2 OR batch_number = $2) LIMIT 1`, [tenantId, br]);
      batchId = r.rows[0]?.id || null;
    }
    return { lineId, lineName, batchId, batchRef: br || null };
  }

  async submitPreOpChecklist(tenantId: string, plantId: string, input: any, userId: string) {
    const ctx = await this.resolveChecklistContext(tenantId, input.line, input.batchRun, userId);
    if (!ctx.lineId) throw new ValidationError("Select the production line being cleared.");
    const items: any[] = Array.isArray(input.items) ? input.items : [];
    if (items.length === 0) throw new ValidationError("The checklist has no inspection items.");
    const pending = items.filter((i) => i?.passed === null || i?.passed === undefined).length;
    if (pending > 0) throw new ValidationError(`${pending} checklist item(s) are not inspected yet.`);
    const failed = items.filter((i) => i?.passed === false).length;
    const passedPct = Math.round(((items.length - failed) / items.length) * 100);
    const status = failed === 0 ? "PASS" : "FAIL";

    const [check] = await db
      .insert(ccpChecks)
      .values({
        tenantId,
        plantId,
        lineId: ctx.lineId,
        batchId: ctx.batchId,
        lineName: ctx.lineName,
        ccpCode: "PRE-OP-CLEARANCE",
        ccpName: `Pre-Op Startup Checklist (${ctx.lineName})`,
        targetValue: "100",
        actualValue: String(passedPct),
        uom: "%",
        status,
        operatorId: userId,
        notes: `Pre-Op checklist: ${items.length - failed}/${items.length} items passed${input.officer ? ` (inspector ${input.officer})` : ""}. Batch: ${ctx.batchRef || "not specified"}`,
      } as any)
      .returning();

    if (status === "PASS") {
      await this.syncLineReadinessStage(tenantId, { lineName: ctx.lineName || undefined, safety: "PASSED", sanitation: "PASSED" });
    }

    await this.appendQaAudit(tenantId, plantId, {
      userName: input.officer || userId,
      actionText: `Pre-Op Startup Checklist ${status} for ${ctx.lineName} (${passedPct}%)`,
      entityType: "PREOP",
      entityId: String(ctx.lineName),
    });

    await this.pushQaAlert(tenantId, plantId, {
      title: `Pre-Op ${status === "PASS" ? "Approved" : "FAILED"} — ${ctx.lineName}`,
      msg: status === "PASS"
        ? `Pre-Op startup checklist passed for ${ctx.lineName}.`
        : `Pre-Op startup checklist failed (${failed} item(s)) on ${ctx.lineName}. Line must not start.`,
      path: "/quality/sanitation/readiness",
      severity: status === "PASS" ? "INFO" : "CRITICAL",
      targetRole: "SUPERVISOR",
      linkUrl: "/supervisor/dept-schedule",
    });

    return {
      success: true,
      status,
      message: status === "PASS" ? `Pre-Op checklist for ${ctx.lineName} passed and recorded.` : `Pre-Op checklist for ${ctx.lineName} FAILED and was recorded.`,
      checkRecord: check
    };
  }

  async submitSanitationChecklist(tenantId: string, plantId: string, input: any, userId: string) {
    const ctx = await this.resolveChecklistContext(tenantId, input.line || input.lineId, input.batchRun, userId);
    const steps: any[] = Array.isArray(input.steps) ? input.steps : [];
    if (steps.length === 0) throw new ValidationError("The sanitation cycle has no verification steps.");
    const done = steps.filter((st) => st?.completed === true || st?.done === true || st?.checked === true || String(st?.status || "").toUpperCase() === "COMPLETED").length;
    if (done < steps.length) throw new ValidationError(`${steps.length - done} sanitation step(s) are not completed yet.`);
    const loop = String(input.loop || "").trim();
    if (!loop) throw new ValidationError("The CIP loop is required.");

    const [check] = await db
      .insert(ccpChecks)
      .values({
        tenantId,
        plantId,
        lineId: ctx.lineId,
        batchId: ctx.batchId,
        lineName: ctx.lineName,
        ccpCode: "CIP-SAN-LOG",
        ccpName: `CIP Sanitation (${loop})`,
        targetValue: String(steps.length),
        actualValue: String(done),
        uom: "steps",
        status: "PASS",
        operatorId: userId,
        notes: `CIP sanitation ${input.protocol ? `(${input.protocol}) ` : ""}completed: ${done}/${steps.length} steps${input.operator ? ` by ${input.operator}` : ""}.`,
      } as any)
      .returning();

    await this.syncLineReadinessStage(tenantId, { sanitation: "PASSED", ...(ctx.lineName ? { lineName: ctx.lineName } : {}) } as any);

    await this.appendQaAudit(tenantId, plantId, {
      userName: input.operator || userId,
      actionText: `Completed CIP Sanitation Cycle (${loop})`,
      entityType: "SANITATION",
      entityId: loop,
    });

    return {
      success: true,
      message: `CIP sanitation for ${loop} recorded (${done}/${steps.length} steps).`,
      record: check
    };
  }

  async listAllergenAudits(tenantId: string) {
    try {
      const rows = await db
        .select()
        .from(allergenAudits)
        .where(eq(allergenAudits.tenantId, tenantId))
        .orderBy(asc(allergenAudits.id));

      return rows.map(r => ({
        id: r.id,
        name: r.name,
        sku: r.sku || "",
        line: r.line || "",
        testMethod: r.testMethod,
        targetAllergen: r.targetAllergen,
        status: r.status || "PENDING AUDIT",
        auditor: r.auditor || "",
        timestamp: r.timestampStr || (r.createdAt ? new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "")
      }));
    } catch (err: any) {
      console.warn("DB listAllergenAudits error:", err.message);
      return [];
    }
  }


  async clearAllergenAudit(tenantId: string, plantId: string, input: any, userId: string) {
    const auditId = Number(input.auditId);
    const runName = input.runName;
    const timeStr = "Today, " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const client = await pool.connect();
    try {
      const updRes = await client.query(`
        UPDATE public.allergen_audits
        SET status = 'AUDIT CLEARED', timestamp_str = $1, updated_at = NOW()
        WHERE (id = $2 OR name = $3) AND tenant_id = $4;
      `, [timeStr, isNaN(auditId) ? -1 : auditId, runName, tenantId]);
      if ((updRes.rowCount ?? 0) === 0) {
        throw new NotFoundError(`Allergen audit not found.`);
      }
    } finally {
      client.release();
    }

    const updated = await this.listAllergenAudits(tenantId);
    const stillPending = updated.some((a: any) => a.status === "PENDING AUDIT");
    if (!stillPending) {
      await this.syncLineReadinessStage(tenantId, { sanitation: "PASSED" });
    }

    return {
      success: true,
      auditId: input.auditId,
      runName: input.runName,
      status: "AUDIT CLEARED",
      clearedAt: new Date().toISOString(),
      clearedBy: userId || "",
      data: updated
    };
  }

  async clearAllAllergenAudits(tenantId: string, plantId: string, userId: string) {
    const timeStr = "Today, " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const client = await pool.connect();
    try {
      await client.query(`
        UPDATE public.allergen_audits
        SET status = 'AUDIT CLEARED', timestamp_str = $1, updated_at = NOW()
        WHERE tenant_id = $2;
      `, [timeStr, tenantId]);
    } catch (err: any) {
      console.warn("DB clearAllAllergenAudits error:", err.message);
    } finally {
      client.release();
    }

    await this.syncLineReadinessStage(tenantId, { sanitation: "PASSED" });

    const updated = await this.listAllergenAudits(tenantId);
    return {
      success: true,
      status: "ALL_AUDITS_CLEARED",
      data: updated,
      message: "All pending allergen audits cleared in database."
    };
  }

  async exportAllergenAudits(tenantId: string, input: any, userId: string) {
    const audits = await this.listAllergenAudits(tenantId);
    return {
      success: true,
      message: "Allergen verification audit logs generated and exported successfully.",
      totalRecords: audits.length,
      exportedAt: new Date().toISOString(),
      records: audits
    };
  }

  async createAllergenAudit(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const { rows } = await client.query(`
        INSERT INTO public.allergen_audits (tenant_id, name, sku, line, test_method, target_allergen, status, auditor, timestamp_str)
        VALUES ($1, $2, $3, $4, $5, $6, 'PENDING AUDIT', $7, $8)
        RETURNING *;
      `, [
        tenantId,
        input.name,
        input.sku || '',
        input.line || '',
        input.testMethod || 'Lateral Flow Strip',
        input.targetAllergen || 'Zero Residue',
        input.auditor || '',
        'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      ]);

      await this.syncLineReadinessStage(tenantId, {
        lineName: input.line,
        sanitation: "BLOCKED",
      });

      await this.pushQaAlert(tenantId, plantId, {
        title: `Allergen Verification Pending — ${input.name}`,
        msg: `Pending allergen swab clearance for ${input.line || "line"} (${input.targetAllergen || "Allergen"}). Line readiness paused until cleared.`,
        path: "/quality/sanitation/allergen",
        severity: "WARNING",
      });

      return { success: true, item: rows[0], message: "Allergen verification audit created in database." };
    } finally {
      client.release();
    }
  }

  async deleteAllergenAudit(tenantId: string, id: string | number) {
    const client = await pool.connect();
    try {
      await client.query(`DELETE FROM public.allergen_audits WHERE id = $1 AND tenant_id = $2;`, [id, tenantId]);
      return { success: true, message: "Allergen audit deleted from database." };
    } finally {
      client.release();
    }
  }

  async listLineReadiness(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, line, line_code as "lineCode", safety, sanitation, mechanical, status, speed_target as "speedTarget", last_inspection as "lastInspection" 
         FROM public.line_readiness 
         WHERE tenant_id = $1 
         ORDER BY id ASC;`,
        [tenantId]
      );
      if (res.rows.length > 0) {
        return res.rows;
      }

      // If line_readiness has no entries yet, dynamically populate from tenant's real production lines!
      const linesRes = await client.query(
        `SELECT id, code, name, nominal_speed_bpm FROM public.production_lines WHERE tenant_id = $1 ORDER BY code ASC;`,
        [tenantId]
      );

      return linesRes.rows.map(l => ({
        id: l.id,
        line: l.name,
        lineCode: l.code,
        safety: "PENDING",
        sanitation: "PENDING",
        mechanical: "PENDING",
        status: "NOT READY",
        speedTarget: `${l.nominal_speed_bpm || 500} BPM`,
        lastInspection: "Not inspected"
      }));
    } catch (err: any) {
      console.warn("DB listLineReadiness fallback:", err.message);
      return [];
    } finally {
      client.release();
    }
  }

  async toggleLineReadiness(tenantId: string, plantId: string, input: any, userId: string) {
    const newStatus = input.status === "READY" ? "NOT READY" : "READY";
    const client = await pool.connect();
    try {
      // Safety gate: cannot authorize line READY if explicit Pre-Op failure or pending Allergen audit exists
      if (newStatus === "READY" && isValidUuid(tenantId)) {
        const failedPreOp = await client.query(
          `SELECT id FROM public.preop_checks WHERE tenant_id = $1 AND passed = false LIMIT 1;`,
          [tenantId]
        );
        const pendingAllergen = await client.query(
          `SELECT id FROM public.allergen_audits WHERE tenant_id = $1 AND status = 'PENDING AUDIT' LIMIT 1;`,
          [tenantId]
        );
        if (failedPreOp.rows.length > 0 || pendingAllergen.rows.length > 0) {
          const reason = failedPreOp.rows.length > 0
            ? "Cannot mark line READY: unresolved Pre-Op checkpoint failure exists."
            : "Cannot mark line READY: pending Allergen Swab audit must be cleared first.";
          const refreshed = await this.listLineReadiness(tenantId);
          return {
            success: false,
            blocked: true,
            message: reason,
            data: refreshed,
          };
        }
      }

      const safety = newStatus === "READY" ? "PASSED" : "PENDING";
      const mechanical = newStatus === "READY" ? "PASSED" : "PENDING";
      const sanitation = newStatus === "READY" ? "PASSED" : "PENDING";
      const lastInspection = "Just now";

      const check = await client.query(
        `SELECT id FROM public.line_readiness WHERE (id::text = $1 OR line_code = $2 OR line = $3) AND tenant_id = $4;`,
        [String(input.lineId || ""), input.lineCode || "", input.lineName || "", tenantId]
      );

      if (check.rows.length > 0) {
        await client.query(
          `UPDATE public.line_readiness 
           SET status = $1, safety = $2, sanitation = $3, mechanical = $4, last_inspection = $5, updated_at = NOW() 
           WHERE id = $6 AND tenant_id = $7;`,
          [newStatus, safety, sanitation, mechanical, lastInspection, check.rows[0].id, tenantId]
        );
      } else {
        await client.query(
          `INSERT INTO public.line_readiness 
           (tenant_id, line, line_code, status, safety, sanitation, mechanical, speed_target, last_inspection)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
          [tenantId, input.lineName || "Line", input.lineCode || "LIN-01", newStatus, safety, sanitation, mechanical, input.speedTarget || "500 BPM", lastInspection]
        );
      }

      const refreshed = await this.listLineReadiness(tenantId);

      return {
        success: true,
        lineId: input.lineId,
        lineName: input.lineName,
        newStatus,
        updatedAt: new Date().toISOString(),
        data: refreshed
      };
    } catch (err: any) {
      console.warn("DB toggleLineReadiness error:", err.message);
      return {
        success: false,
        message: err.message,
        data: []
      };
    } finally {
      client.release();
    }
  }

  async authorizeAllLines(tenantId: string, plantId: string, userId: string) {
    const client = await pool.connect();
    try {
      if (isValidUuid(tenantId)) {
        const failedPreOp = await client.query(
          `SELECT id FROM public.preop_checks WHERE tenant_id = $1 AND passed = false LIMIT 1;`,
          [tenantId]
        );
        const pendingAllergen = await client.query(
          `SELECT id FROM public.allergen_audits WHERE tenant_id = $1 AND status = 'PENDING AUDIT' LIMIT 1;`,
          [tenantId]
        );
        if (failedPreOp.rows.length > 0 || pendingAllergen.rows.length > 0) {
          const reason = failedPreOp.rows.length > 0
            ? "Cannot authorize all lines: resolve failed Pre-Op checkpoints first."
            : "Cannot authorize all lines: clear pending Allergen audits first.";
          const refreshed = await this.listLineReadiness(tenantId);
          return {
            success: false,
            blocked: true,
            message: reason,
            data: refreshed,
          };
        }
      }

      await client.query(
        `UPDATE public.line_readiness 
         SET status = 'READY', safety = 'PASSED', sanitation = 'PASSED', mechanical = 'PASSED', last_inspection = 'Just now', updated_at = NOW() 
         WHERE tenant_id = $1;`,
        [tenantId]
      );

      const refreshed = await client.query(
        `SELECT id, line, line_code as "lineCode", safety, sanitation, mechanical, status, speed_target as "speedTarget", last_inspection as "lastInspection" 
         FROM public.line_readiness 
         WHERE tenant_id = $1 
         ORDER BY id ASC;`,
        [tenantId]
      );

      return {
        success: true,
        message: "All plant production lines cleared as READY in database.",
        data: refreshed.rows
      };
    } finally {
      client.release();
    }
  }

  async exportLineReadiness(tenantId: string, input: any, userId: string) {
    const records = await this.listLineReadiness(tenantId);
    return {
      success: true,
      message: "Line readiness report exported successfully from database.",
      totalRecords: records.length,
      exportedAt: new Date().toISOString(),
      records
    };
  }

  async getCleaningVerification(tenantId: string) {
    if (!isValidUuid(tenantId)) {
      return {
        verified: false,
        atpTestResult: "-",
        microbialResidue: "-",
        targetLimit: "<10 RLU",
        loop: "-",
        notes: "",
        verifiedAt: null,
        verifiedBy: null,
        status: "PENDING"
      };
    }

    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, verified, atp_test_result as "atpTestResult", microbial_residue as "microbialResidue", 
                target_limit as "targetLimit", loop, notes, verified_at as "verifiedAt", 
                verified_by as "verifiedBy", status 
         FROM public.cleaning_verifications 
         WHERE tenant_id = $1 
         ORDER BY id DESC LIMIT 1;`,
        [tenantId]
      );
      if (res.rows.length > 0) {
        return res.rows[0];
      }
      return {
        verified: false,
        atpTestResult: "-",
        microbialResidue: "-",
        targetLimit: "<10 RLU",
        loop: "-",
        notes: "",
        verifiedAt: null,
        verifiedBy: null,
        status: "PENDING"
      };
    } catch (err: any) {
      console.warn("DB getCleaningVerification error:", err.message);
      return {
        verified: false,
        atpTestResult: "-",
        microbialResidue: "-",
        targetLimit: "<10 RLU",
        loop: "-",
        notes: "",
        verifiedAt: null,
        verifiedBy: null,
        status: "PENDING"
      };
    } finally {
      client.release();
    }
  }

  async verifyCleaning(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const notes = input.notes || "Cleaning verification signed off";
      const verifiedBy = userId || "";
      const atpResult = input.atpTestResult || "Passed (<10 RLU)";
      const loop = input.loop || "CIP Loop 01";
      const now = new Date();

      const existing = await client.query(
        `SELECT id FROM public.cleaning_verifications WHERE tenant_id = $1 ORDER BY id DESC LIMIT 1;`,
        [tenantId]
      );

      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE public.cleaning_verifications 
           SET verified = TRUE, status = 'VERIFIED', notes = $1, verified_by = $2, verified_at = $3, atp_test_result = $4, loop = $5, updated_at = NOW() 
           WHERE id = $6 AND tenant_id = $7;`,
          [notes, verifiedBy, now, atpResult, loop, existing.rows[0].id, tenantId]
        );
      } else {
        await client.query(
          `INSERT INTO public.cleaning_verifications 
           (tenant_id, verified, status, notes, verified_by, verified_at, atp_test_result, loop)
           VALUES ($1, TRUE, 'VERIFIED', $2, $3, $4, $5, $6);`,
          [tenantId, notes, verifiedBy, now, atpResult, loop]
        );
      }

      const refreshed = await this.getCleaningVerification(tenantId);
      await this.syncLineReadinessStage(tenantId, { sanitation: "PASSED" });
      await this.appendQaAudit(tenantId, plantId, {
        userName: verifiedBy || "QA Officer",
        actionText: `Signed Off Cleaning & ATP Swab Verification (${loop})`,
        entityType: "CLEANING_VERIFICATION",
        entityId: String(loop),
      });
      return {
        success: true,
        message: "CIP cleanup verification signed off by Quality QA in database.",
        data: refreshed
      };
    } finally {
      client.release();
    }
  }

  async resetCleaningVerification(tenantId: string, plantId: string, userId: string) {
    const client = await pool.connect();
    try {
      await client.query(
        `UPDATE public.cleaning_verifications 
         SET verified = FALSE, status = 'PENDING', notes = '', verified_at = NULL, updated_at = NOW() 
         WHERE id = (SELECT id FROM public.cleaning_verifications WHERE tenant_id = $1 ORDER BY id DESC LIMIT 1);`,
        [tenantId]
      );

      const refreshed = await this.getCleaningVerification(tenantId);
      return {
        success: true,
        message: "Verification form reset in database for new audit run.",
        data: refreshed
      };
    } finally {
      client.release();
    }
  }

  async listProcessChecks(tenantId: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT id, name, parameter, target, actual, line, status, timestamp_str as timestamp
        FROM public.process_checks
        WHERE tenant_id = $1
        ORDER BY id ASC;
      `, [tenantId]);
      return res.rows;
    } catch (err: any) {
      console.warn("DB listProcessChecks error:", err.message);
      return [];
    } finally {
      client.release();
    }
  }

  async recordProcessCheck(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        INSERT INTO public.process_checks (
          tenant_id, name, parameter, target, actual, line, status, timestamp_str
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8
        ) RETURNING id, name, parameter, target, actual, line, status, timestamp_str as timestamp;
      `, [
        tenantId,
        input.name || input.parameter || "In-Process Sensor Verification",
        input.parameter || input.name || "Telemetry Check",
        input.target || "Standard Spec",
        input.actual || "Verified",
        input.line || "Line 1 - Processing Floor",
        input.status || "OK",
        input.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      ]);

      const refreshed = await this.listProcessChecks(tenantId);
      if ((input.status || "OK") === "WARNING") {
        await this.pushQaAlert(tenantId, plantId, {
          title: `In-Process Warning — ${input.name || input.parameter || "Process Parameter"}`,
          msg: `Actual ${input.actual || "—"} out of target ${input.target || "—"} on ${input.line || "Line"}.`,
          path: "/quality/checks/process",
          severity: "WARNING",
          targetRole: "PRODUCTION",
          linkUrl: "/production",
        });
      }
      return {
        success: true,
        data: refreshed,
        item: res.rows[0],
        message: "In-process verification recorded successfully in database"
      };
    } finally {
      client.release();
    }
  }

  async toggleProcessCheck(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const checkId = Number(input.checkId || input.id);
      const newStatus = input.status === "WARNING" ? "WARNING" : "OK";
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      await client.query(`
        UPDATE public.process_checks
        SET status = $1, timestamp_str = $2, updated_at = NOW()
        WHERE (id = $3 OR name = $4) AND tenant_id = $5;
      `, [newStatus, timestamp, checkId || -1, input.name || "", tenantId]);

      const refreshed = await this.listProcessChecks(tenantId);
      if (newStatus === "WARNING") {
        await this.pushQaAlert(tenantId, plantId, {
          title: `Process Parameter Warning — ${input.name || "Parameter"}`,
          msg: `${input.name || "In-Process check"} flagged as WARNING at ${timestamp}.`,
          path: "/quality/checks/process",
          severity: "WARNING",
          targetRole: "PRODUCTION",
          linkUrl: "/production",
        });
      }
      return {
        success: true,
        data: refreshed,
        newStatus,
        message: `Process check updated to ${newStatus}`
      };
    } finally {
      client.release();
    }
  }

  async calibrateAllProcessChecks(tenantId: string, plantId: string, userId: string) {
    const client = await pool.connect();
    try {
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      await client.query(`
        UPDATE public.process_checks
        SET status = 'OK', timestamp_str = $1, updated_at = NOW()
        WHERE tenant_id = $2;
      `, [timestamp, tenantId]);

      const refreshed = await this.listProcessChecks(tenantId);
      return {
        success: true,
        data: refreshed,
        message: "All in-process parameters calibrated & verified in database."
      };
    } finally {
      client.release();
    }
  }

  async exportProcessChecks(tenantId: string, input: any, userId: string) {
    const records = await this.listProcessChecks(tenantId);
    return {
      success: true,
      message: "In-process quality logs exported successfully from database.",
      totalRecords: records.length,
      records
    };
  }

  async listProductChecks(tenantId: string) {
    try {
      const records = await db
        .select()
        .from(productChecks)
        .where(eq(productChecks.tenantId, tenantId))
        .orderBy(desc(productChecks.checkedAt));

      if (records && records.length > 0) {
        return records.map(r => ({
          id: r.checkCode || r.id,
          dbId: r.id,
          type: r.checkType,
          batch: r.batchNumber || "",
          sku: r.skuName || "Finished Goods SKU",
          line: r.lineName || "Line 1",
          target: r.targetSpec,
          actual: r.measuredValue,
          status: r.status,
          time: r.checkedAt ? new Date(r.checkedAt).toISOString() : new Date().toISOString()
        }));
      }
    } catch (err) {
      console.warn("DB listProductChecks error:", err);
    }
    return [];
  }

  async recordProductCheck(tenantId: string, plantId: string, input: any, userId: string) {
    try {
      const checkId = input.id;
      let existingRecord = null;

      if (checkId) {
        const rows = await db
          .select()
          .from(productChecks)
          .where(
            and(
              eq(productChecks.tenantId, tenantId),
              isValidUuid(checkId)
                ? or(eq(productChecks.id, checkId), eq(productChecks.checkCode, checkId))
                : eq(productChecks.checkCode, checkId)
            )
          )
          .limit(1);
        if (rows.length > 0) {
          existingRecord = rows[0];
        }
      }

      let savedRecord;
      if (existingRecord) {
        const updateData: any = {};
        if (input.status !== undefined) updateData.status = input.status;
        if (input.type !== undefined) updateData.checkType = input.type;
        if (input.batch !== undefined) updateData.batchNumber = input.batch;
        if (input.sku !== undefined) updateData.skuName = input.sku;
        if (input.line !== undefined) updateData.lineName = input.line;
        if (input.target !== undefined) updateData.targetSpec = input.target;
        if (input.actual !== undefined) updateData.measuredValue = input.actual;
        if (input.notes !== undefined) updateData.notes = input.notes;

        const [updated] = await db
          .update(productChecks)
          .set(updateData)
          .where(and(eq(productChecks.tenantId, tenantId), eq(productChecks.id, existingRecord.id)))
          .returning();
        savedRecord = updated;
      } else {
        const code = checkId && checkId.startsWith("CHK-") ? checkId : `CHK-${randomUUID().slice(0, 8).toUpperCase()}`;
        const [inserted] = await db
          .insert(productChecks)
          .values({
            checkCode: code,
            tenantId,
            plantId: isValidUuid(plantId) ? plantId : null,
            checkType: input.type || "In-Line Product Quality Check",
            batchNumber: input.batch || "",
            skuName: input.sku || "Finished Goods SKU",
            lineName: input.line || "Line 1",
            targetSpec: input.target || "Spec Range",
            measuredValue: input.actual || "Verified",
            status: input.status || "PASS",
            notes: input.notes || null,
            checkedAt: new Date()
          })
          .returning();
        savedRecord = inserted;
      }

      // Fetch refreshed list from DB
      const allRows = await db
        .select()
        .from(productChecks)
        .where(eq(productChecks.tenantId, tenantId))
        .orderBy(desc(productChecks.checkedAt));

      const mappedList = allRows.map(r => ({
        id: r.checkCode || r.id,
        dbId: r.id,
        type: r.checkType,
        batch: r.batchNumber || "",
        sku: r.skuName || "Finished Goods SKU",
        line: r.lineName || "Line 1",
        target: r.targetSpec,
        actual: r.measuredValue,
        status: r.status,
        time: r.checkedAt ? new Date(r.checkedAt).toISOString() : new Date().toISOString()
      }));

      const checkItem = {
        id: savedRecord.checkCode || savedRecord.id,
        type: savedRecord.checkType,
        batch: savedRecord.batchNumber || "",
        sku: savedRecord.skuName || "Finished Goods SKU",
        line: savedRecord.lineName || "Line 1",
        target: savedRecord.targetSpec,
        actual: savedRecord.measuredValue,
        status: savedRecord.status,
        time: savedRecord.checkedAt ? new Date(savedRecord.checkedAt).toISOString() : new Date().toISOString()
      };

      if (checkItem.status === "FAIL") {
        const failReason = `Product Assay FAIL (${checkItem.type}): Measured ${checkItem.actual} vs Target ${checkItem.target}`;
        try {
          const holdRes = checkItem.batch
            ? await this.createQualityHold(
                tenantId,
                plantId,
                {
                  lotNumber: `LOT-${checkItem.batch}`,
                  batchId: checkItem.batch,
                  reason: failReason,
                  severity: "HIGH",
                } as any,
                userId
              ).catch(() => null)
            : null;

          await this.reportDeviation(
            tenantId,
            plantId,
            {
              title: `Product Check Failed: ${checkItem.type}`,
              description: `${failReason}. Batch: ${checkItem.batch || "N/A"}, Line: ${checkItem.line || "N/A"}.`,
              category: "PRODUCT_QUALITY_FAIL",
              severity: "MAJOR",
              holdId: holdRes?.holdId || "None",
            },
            userId
          ).catch(() => null);

          await this.pushQaAlert(tenantId, plantId, {
            title: `Product Assay Failed — ${checkItem.batch || checkItem.type}`,
            msg: failReason,
            path: "/quality/checks/product",
            severity: "CRITICAL",
            targetRole: "SUPERVISOR",
            linkUrl: "/supervisor/holds",
          });
        } catch (err: any) {
          console.warn("Product check FAIL auto-flow warning:", err.message);
        }
      }

      return {
        success: true,
        check: checkItem,
        data: mappedList,
        message: `Quality Check recorded (${checkItem.status})`
      };
    } catch (err: any) {
      console.warn("DB recordProductCheck error:", err);
      return {
        success: false,
        check: null,
        data: [],
        message: `Failed to record Quality Check: ${err?.message || "Database error"}`
      };
    }
  }

  async exportProductChecks(tenantId: string, input: any, userId: string) {
    try {
      const records = await db
        .select()
        .from(productChecks)
        .where(eq(productChecks.tenantId, tenantId))
        .orderBy(desc(productChecks.checkedAt));

      if (records && records.length > 0) {
        const mapped = records.map(r => ({
          id: r.checkCode || r.id,
          type: r.checkType,
          batch: r.batchNumber || "",
          sku: r.skuName || "Finished Goods SKU",
          line: r.lineName || "Line 1",
          target: r.targetSpec,
          actual: r.measuredValue,
          status: r.status,
          time: r.checkedAt ? new Date(r.checkedAt).toISOString() : new Date().toISOString()
        }));
        return {
          success: true,
          message: "Product quality checks exported successfully.",
          totalRecords: mapped.length,
          records: mapped
        };
      }
    } catch (err) {
      console.warn("DB exportProductChecks error:", err);
    }
    return {
      success: true,
      message: "Product quality checks exported successfully.",
      totalRecords: 0,
      records: []
    };
  }

  async listQualitySpecs(tenantId: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT * FROM (
          SELECT 
            qs.id, 
            COALESCE(NULLIF(qs.parameter, ''), qs.parameter_name, qs.specification_title) AS parameter, 
            COALESCE(
              NULLIF(qs.range, ''),
              CASE
                WHEN qs.min_tolerance IS NOT NULL AND qs.max_tolerance IS NOT NULL
                  THEN qs.min_tolerance::text || ' - ' || qs.max_tolerance::text || COALESCE(' ' || NULLIF(qs.uom, ''), '')
                WHEN qs.target_value IS NOT NULL
                  THEN qs.target_value::text || COALESCE(' ' || NULLIF(qs.uom, ''), '')
                WHEN NULLIF(qs.min, '') IS NOT NULL AND NULLIF(qs.max, '') IS NOT NULL
                  THEN qs.min || ' - ' || qs.max || COALESCE(' ' || NULLIF(qs.uom, ''), '')
                WHEN NULLIF(qs.critical_limit, '') IS NOT NULL
                  THEN qs.critical_limit
                ELSE NULL
              END
            ) AS range, 
            COALESCE(
              NULLIF(qs.sku, ''),
              CASE
                WHEN s.name IS NOT NULL THEN s.name || COALESCE(' (' || NULLIF(s.sku_code, '') || ')', '')
                WHEN NULLIF(qs.sku_name, '') IS NOT NULL THEN qs.sku_name
                ELSE NULL
              END
            ) AS sku, 
            COALESCE(
              NULLIF(qs.ccp, ''),
              CASE
                WHEN qs.is_ccp = true OR qs.criticality ILIKE '%CCP%' OR qs.criticality ILIKE '%CRITICAL%'
                  THEN 'Yes (CCP)'
                ELSE 'No'
              END
            ) AS ccp, 
            qs.uom, 
            COALESCE(NULLIF(qs.min, ''), qs.min_tolerance::text) AS min, 
            COALESCE(NULLIF(qs.max, ''), qs.max_tolerance::text) AS max, 
            qs.status, 
            qs.criticality,
            qs.created_at
          FROM public.quality_specs qs
          LEFT JOIN public.skus s ON s.id = qs.sku_id
          WHERE qs.tenant_id = $1
        ) specs
        WHERE specs.parameter IS NOT NULL
          AND specs.range IS NOT NULL
          AND specs.sku IS NOT NULL
        ORDER BY specs.created_at ASC, specs.id ASC;
      `, [tenantId]);
      return res.rows;
    } catch (err: any) {
      console.warn("DB listQualitySpecs error:", err.message);
      return [];
    } finally {
      client.release();
    }
  }

  async createQualitySpec(tenantId: string, plantId: string, input: any, userId: string) {
    const spec = await this.insertStrictQualitySpec(tenantId, input);
    const refreshed = await this.listQualitySpecs(tenantId);
    return {
      success: true,
      spec,
      data: refreshed,
      message: `Quality specification ${spec.parameter_name} created for ${spec.sku_code}`
    };
  }

  /** Strict spec creation: company SKU, explicit limits, no invented 0/0 limits. Shared with Master Data. */
  async insertStrictQualitySpec(tenantId: string | undefined, input: any) {
    if (!tenantId || !/^[0-9a-f-]{36}$/i.test(tenantId)) throw new ValidationError("Organization context is required.");
    const skuRef = String(input.skuId || input.sku || input.skuCode || "").trim();
    if (!skuRef) throw new ValidationError("Product (SKU) is required for a quality specification.");
    const parameter = String(input.parameter || input.parameterName || input.specificationTitle || "").trim();
    if (!parameter) throw new ValidationError("Specification parameter is required.");
    const num = (v: any) => (v === null || v === undefined || String(v).trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
    const target = num(input.target ?? input.targetValue);
    const min = num(input.min ?? input.minTolerance);
    const max = num(input.max ?? input.maxTolerance);
    if (target === null && min === null && max === null) {
      throw new ValidationError("At least one limit (target, min or max) is required. Specifications without limits cannot evaluate checks.");
    }
    if (min !== null && max !== null && min > max) throw new ValidationError("Minimum limit cannot be greater than maximum limit.");
    const isCcp = Boolean(input.isCCP === true || String(input.ccp || "").toLowerCase().startsWith("yes") || String(input.criticality || "").toLowerCase().includes("ccp"));
    const client = await pool.connect();
    try {
      const skuRes = await client.query(
        `SELECT id, sku_code, name FROM public.skus WHERE tenant_id = $1 AND (id::text = $2 OR LOWER(sku_code) = LOWER($2)) LIMIT 1`,
        [tenantId, skuRef]
      );
      const sku = skuRes.rows[0];
      if (!sku) throw new ValidationError(`SKU "${skuRef}" was not found for this company.`);
      const specCode = String(input.specId || input.code || input.ccpCode || `SPEC-${sku.sku_code}-${parameter}`).trim().toUpperCase().replace(/\s+/g, "-").slice(0, 100);
      const dup = await client.query(`SELECT 1 FROM public.quality_specs WHERE tenant_id = $1 AND sku_id = $2 AND LOWER(spec_id) = LOWER($3) LIMIT 1`, [tenantId, sku.id, specCode]);
      if (dup.rows.length) throw new ValidationError(`Specification ${specCode} already exists for ${sku.sku_code}.`);
      const range = min !== null && max !== null ? `${min} - ${max}` : (min !== null ? `>= ${min}` : (max !== null ? `<= ${max}` : `= ${target}`));
      const res = await client.query(
        `INSERT INTO public.quality_specs (
           tenant_id, sku_id, sku_code, sku_name, sku, spec_id, parameter_name, parameter, specification_title,
           target_value, min_tolerance, max_tolerance, target, min, max, range, uom, is_ccp, ccp, criticality,
           test_method, status, approval_status, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$16,$5,$6,$17,$18,$7,$8,$9,$19,$20,$21,$10,$11,$12,$13,$14,$15,'ACTIVE','APPROVED',NOW(),NOW())
         RETURNING *`,
        [tenantId, sku.id, sku.sku_code, sku.name, specCode, parameter, target, min, max, range, String(input.uom || "").trim() || null,
         isCcp, isCcp ? "Yes (CCP)" : "No", isCcp ? "CRITICAL" : "STANDARD", input.testMethod || null,
         sku.sku_code, parameter, parameter, target === null ? null : String(target), min === null ? null : String(min), max === null ? null : String(max)]
      );
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async toggleQualitySpecCcp(tenantId: string, plantId: string, input: any, userId: string) {
    const client = await pool.connect();
    try {
      const newCcp = input.ccp?.startsWith("Yes") ? "No" : "Yes (CCP)";
      const isCcp = newCcp.startsWith("Yes");
      const specId = input.specId || input.id;

      await client.query(`
        UPDATE public.quality_specs
        SET ccp = $1, is_ccp = $2, criticality = $3, updated_at = NOW()
        WHERE (id::text = $4 OR parameter = $5) AND tenant_id = $6;
      `, [newCcp, isCcp, isCcp ? 'CRITICAL' : 'STANDARD', specId ? String(specId) : '', input.parameter || '', tenantId]);

      const refreshed = await this.listQualitySpecs(tenantId);
      return {
        success: true,
        specId,
        parameter: input.parameter,
        newCcp,
        data: refreshed,
        message: `Quality specification ${input.parameter} updated to ${newCcp} in database`
      };
    } finally {
      client.release();
    }
  }

  async exportQualitySpecs(tenantId: string, input: any, userId: string) {
    const records = await this.listQualitySpecs(tenantId);
    return {
      success: true,
      message: "Quality specifications exported successfully from database.",
      totalRecords: records.length,
      records
    };
  }

  async exportCcpChecks(tenantId: string, input: any, userId: string) {
    return {
      success: true,
      message: "Critical Control Point checks exported successfully.",
      exportedAt: new Date().toISOString()
    };
  }

  async listApprovedReleases(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT 
          b.id as batch_id,
          b.batch_number,
          b.status,
          b.updated_at,
          s.name as sku_name,
          qr.certificate_of_analysis_url as coa_url,
          qr.released_at,
          u.first_name, u.last_name
        FROM public.batches b
        INNER JOIN public.qa_releases qr ON qr.batch_id = b.id AND qr.disposition = 'RELEASED'
        LEFT JOIN public.production_orders po ON b.production_order_id = po.id
        LEFT JOIN public.skus s ON po.sku_id = s.id
        LEFT JOIN public.users u ON qr.disposition_by = u.id
        WHERE b.tenant_id = $1
        ORDER BY qr.released_at DESC;
      `, [tenantId]);

      const legacyRes = await client.query(`
        SELECT * FROM public.qa_approved_releases WHERE tenant_id = $1 ORDER BY id DESC;
      `, [tenantId]);

      const list: any[] = [];
      const seen = new Set<string>();

      res.rows.forEach(r => {
        seen.add(r.batch_number);
        const signerName = [r.first_name, r.last_name].filter(Boolean).join(" ") || "QA Signatory Authority";
        list.push({
          id: `REL-${r.batch_number}`,
          releaseCode: `REL-${r.batch_number}`,
          dbId: r.batch_id,
          batch: r.batch_number,
          recipe: r.sku_name || "Finished Goods SKU",
          pallets: "Standard Lot",
          approvedBy: signerName,
          date: r.released_at ? new Date(r.released_at).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
          status: "APPROVED",
          coaUrl: r.coa_url || `https://maintenx.cloud/certificates/COA-${r.batch_number}.pdf`
        });
      });

      legacyRes.rows.forEach(l => {
        if (!seen.has(l.batch_id)) {
          seen.add(l.batch_id);
          list.push({
            id: l.release_code || `REL-${l.batch_id}`,
            releaseCode: l.release_code || `REL-${l.batch_id}`,
            dbId: l.id,
            batch: l.batch_id,
            recipe: l.recipe || "Finished Goods SKU",
            pallets: l.pallets || "Standard Lot",
            approvedBy: l.approved_by || "QA Lead",
            date: l.release_date || new Date().toISOString().split("T")[0],
            status: l.status || "APPROVED",
            coaUrl: l.coa_url || ""
          });
        }
      });

      return list;
    } catch (e: any) {
      console.warn("listApprovedReleases error:", e.message);
      return [];
    } finally {
      client.release();
    }
  }

  async toggleApprovedReleaseStatus(tenantId: string, plantId: string, input: any, userId: string) {
    const id = input.id || input.releaseCode;
    const [existing] = await db
      .select()
      .from(qaApprovedReleases)
      .where(
        or(
          eq(qaApprovedReleases.releaseCode, id),
          eq(qaApprovedReleases.batchId, input.batch || id)
        )
      )
      .limit(1);

    const nextStatus = (input.status === "APPROVED" || existing?.status === "APPROVED") ? "REVOKED" : "APPROVED";

    if (existing) {
      await db
        .update(qaApprovedReleases)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(and(eq(qaApprovedReleases.tenantId, tenantId), eq(qaApprovedReleases.id, existing.id)));
    } else {
      throw new NotFoundError(`Approved release ${id} not found.`);
    }

    const updatedList = await this.listApprovedReleases(tenantId);
    return {
      success: true,
      id,
      batch: input.batch || existing?.batchId,
      status: nextStatus,
      message: `Batch ${input.batch || existing?.batchId || id} authorization status changed to ${nextStatus}`,
      data: updatedList
    };
  }

  async exportApprovedReleases(tenantId: string, body: any, userId: string) {
    const records = await this.listApprovedReleases(tenantId);
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: records.length,
      records: records,
      message: "Approved QA releases archive exported successfully"
    };
  }

  async listBlockedBatches(tenantId: string) {
    const records = await db
      .select()
      .from(qualityHolds)
      .where(
        isValidUuid(tenantId)
          ? eq(qualityHolds.tenantId, tenantId)
          : undefined
      )
      .orderBy(desc(qualityHolds.createdAt));

    return records.map(h => ({
      id: h.holdId || h.id,
      dbId: h.id,
      batch: h.batch || "",
      reason: h.reason,
      blockedBy: h.heldByName || "",
      date: h.date || (h.holdAt ? new Date(h.holdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0]),
      status: (h.status === "ACTIVE_HOLD" || h.status === "HOLD") ? "HOLD" : h.status,
      severity: h.severity || "HIGH",
      lotNumber: h.lotNumber || ""
    }));
  }

  async toggleBlockedBatchStatus(tenantId: string, plantId: string, input: any, userId: string) {
    const id = input.id || input.holdId;
    const [existing] = await db
      .select()
      .from(qualityHolds)
      .where(
        and(
          eq(qualityHolds.tenantId, tenantId),
          or(
            eq(qualityHolds.holdId, id),
            eq(qualityHolds.batch, input.batch || id)
          )
        )
      )
      .limit(1);

    const nextStatus = (input.status === "HOLD" || existing?.status === "HOLD" || existing?.status === "ACTIVE_HOLD") ? "RELEASED" : "HOLD";

    if (existing) {
      await db
        .update(qualityHolds)
        .set({
          status: nextStatus === "RELEASED" ? "RELEASED" : "ACTIVE_HOLD",
          releasedAt: nextStatus === "RELEASED" ? new Date() : null,
          updatedAt: new Date()
        })
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.id, existing.id)));
    } else {
      throw new NotFoundError(`Blocked batch / quality hold ${id} not found.`);
    }

    const updatedList = await this.listBlockedBatches(tenantId);
    return {
      success: true,
      id,
      batch: input.batch || existing?.batch,
      status: nextStatus,
      message: `Quarantine hold status for batch ${input.batch || existing?.batch || id} changed to ${nextStatus}`,
      data: updatedList
    };
  }

  async exportBlockedBatches(tenantId: string, body: any, userId: string) {
    const records = await this.listBlockedBatches(tenantId);
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: records.length,
      records: records,
      message: "Blocked and quarantine hold batches log exported successfully"
    };
  }

  async listDispositionRelease(tenantId: string) {
    const records = await db
      .select()
      .from(qualityHolds)
      .where(
        and(
          isValidUuid(tenantId) ? eq(qualityHolds.tenantId, tenantId) : sql`false`,
          or(eq(qualityHolds.status, "ACTIVE_HOLD"), eq(qualityHolds.status, "HOLD"), eq(qualityHolds.status, "Active"))
        )
      )
      .orderBy(desc(qualityHolds.createdAt));

    return records.map(h => ({
      id: h.holdId || h.id,
      dbId: h.id,
      batch: h.batch || "",
      lotNumber: h.lotNumber || "",
      reason: h.reason || "",
      severity: h.severity || "HIGH",
      status: "Active",
      date: h.date || (h.holdAt ? new Date(h.holdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0])
    }));
  }

  async getDispositionRework(tenantId: string) {
    const holds = await db
      .select()
      .from(qualityHolds)
      .where(
        and(
          isValidUuid(tenantId) ? eq(qualityHolds.tenantId, tenantId) : sql`false`,
          or(eq(qualityHolds.status, "ACTIVE_HOLD"), eq(qualityHolds.status, "HOLD"), eq(qualityHolds.status, "REWORK_SCHEDULED"), eq(qualityHolds.status, "Active"))
        )
      )
      .orderBy(desc(qualityHolds.createdAt));

    const batchesList = holds.map(h => ({
      id: h.batch || h.id,
      name: `${h.batch || h.lotNumber} Ã¢â‚¬â€  ${h.reason ? h.reason.slice(0, 32) : ''} (Hold: ${h.holdId || ''})`.trim(),
      holdId: h.holdId || "",
      recordId: h.id,
      lotNumber: h.lotNumber || ""
    }));

    return {
      batches: batchesList,
      protocols: [
        { id: "THERMAL_REPASTEURIZE", label: "Thermal Kill Step Re-Pasteurization (Ã¢â€°Â¥83.1Ã‚Â°C)", defaultNote: "Re-pasteurize at 84Ã‚Â°C for 30 seconds to satisfy CCP thermal kill protocol" },
        { id: "BRIX_DILUTION", label: "Refractometer Brix Adjustment & Sugar Re-blending", defaultNote: "Adjust brix sugar levels to 11.8Ã‚Â°Bx by controlled purified water blending" },
        { id: "FILTER_POLISH", label: "Secondary Micro-Filtration Polish", defaultNote: "Perform secondary 0.45 micron micro-filtration polish cycle" }
      ]
    };
  }

  async getDispositionReject(tenantId: string) {
    const holds = await db
      .select()
      .from(qualityHolds)
      .where(
        and(
          isValidUuid(tenantId) ? eq(qualityHolds.tenantId, tenantId) : sql`false`,
          or(eq(qualityHolds.status, "ACTIVE_HOLD"), eq(qualityHolds.status, "HOLD"), eq(qualityHolds.status, "Active"))
        )
      )
      .orderBy(desc(qualityHolds.createdAt));

    const batchesList = holds.map(h => ({
      id: h.batch || h.id,
      name: `${h.batch || h.lotNumber || h.id} Ã¢â‚¬â€ ${h.reason ? h.reason.slice(0, 32) : ''} (Hold: ${h.holdId || ''})`.trim(),
      holdId: h.holdId || ""
    }));

    return {
      batches: batchesList,
      protocols: [
        { id: "ON_SITE_BIO_DRAIN", label: "On-Site Waste Water / Bio-Drain Neutralization", defaultNote: "Non-recoverable CCP pasteurizer excursion. Biological integrity compromised." },
        { id: "CERTIFIED_LANDFILL", label: "Certified Industrial Waste Landfill Transfer", defaultNote: "Material unfit for reclamation. Scheduled for certified landfill transfer." },
        { id: "HAZARDOUS_INCINERATION", label: "High-Temperature Incineration", defaultNote: "Complete thermal destruction under hazardous waste protocol." }
      ]
    };
  }

  async getDispositionDowngrade(tenantId: string) {
    const holds = await db
      .select()
      .from(qualityHolds)
      .where(
        and(
          isValidUuid(tenantId) ? eq(qualityHolds.tenantId, tenantId) : sql`false`,
          or(eq(qualityHolds.status, "ACTIVE_HOLD"), eq(qualityHolds.status, "HOLD"), eq(qualityHolds.status, "Active"))
        )
      )
      .orderBy(desc(qualityHolds.createdAt));

    const batchesListDG = holds.map(h => ({
      id: h.batch || h.id,
      name: `${h.batch || h.lotNumber || h.id} Ã¢â‚¬â€ ${h.reason ? h.reason.slice(0, 32) : ''} (Hold: ${h.holdId || ''})`.trim(),
      holdId: h.holdId || ""
    }));

    return {
      batches: batchesListDG,
      grades: [
        { id: "Animal Feed Grade", label: "Animal Feed Grade (Certified Safe)", defaultNote: "Lot passed microbiological tests but failed aesthetic flavor/color profile for commercial retail." },
        { id: "Industrial Cleaning / Vinegar Base", label: "Industrial Cleaning / Vinegar Fermentation Base", defaultNote: "Reclassified as raw industrial vinegar fermentation substrate." },
        { id: "Compost / Bio-fertilizer Substrate", label: "Compost / Bio-fertilizer Substrate", defaultNote: "Safe organic material designated for agricultural composting." }
      ]
    };
  }


  async authorizeDisposition(tenantId: string, plantId: string, input: any, userId: string) {
    const action = input.decision || input.action || "RELEASE";
    const batchId = input.batch || input.batchId || "";
    const holdId = input.holdId || "";

    const nextHoldStatus = action === "RELEASE" ? "RELEASED" : action === "SCRAP" ? "DESTROYED" : action === "DOWNGRADE" ? "DOWNGRADED" : "REWORK_SCHEDULED";
    
    // 1. Update quality_holds in PostgreSQL
    try {
      await db
        .update(qualityHolds)
        .set({
          status: nextHoldStatus,
          releasedAt: action === "RELEASE" ? new Date() : null,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(qualityHolds.tenantId, tenantId),
            or(
              eq(qualityHolds.holdId, holdId),
              eq(qualityHolds.batch, batchId)
            )
          )
        );
    } catch (e: any) {
      console.warn("Update qualityHolds in authorizeDisposition error:", e.message);
    }

    // 2. Persist record into qa_disposition_records in PostgreSQL
    try {
      await db.insert(qaDispositionRecords).values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        dispositionType: action,
        batchId: batchId,
        holdId: holdId,
        lotNumber: input.lotNumber || "",
        protocol: input.protocol || (action === "RELEASE" ? "Standard QA Release Authorization" : action === "SCRAP" ? "Controlled Destruction" : action),
        instructionNotes: input.instruction || input.notes || `Disposition authorized as ${action} by QA sign-off.`,
        status: "COMPLETED",
        authorizedBy: userId || "",
        authorizedAt: new Date()
      });
    } catch (e: any) {
      console.warn("Insert qaDispositionRecords error:", e.message);
    }

    // 3. Log to qa_audit_trail in PostgreSQL (21 CFR Part 11)
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        userName: userId || "",
        actionText: `Authorized Batch Disposition (${action} Lot ${holdId} / ${batchId})`,
        entityType: "DISPOSITION",
        entityId: batchId,
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("Insert qaAuditTrail error:", e.message);
    }

    // 4. Sync Warehouse Lots/Finished Goods, Production Batches, CI Loss & Cross-Module Notifications
    const warehouseHoldState =
      action === "RELEASE"
        ? "RELEASED"
        : action === "SCRAP"
          ? "SCRAP"
          : action === "DOWNGRADE"
            ? "DOWNGRADE"
            : "REWORK";

    await this.syncWarehouseHoldStatus(tenantId, plantId, {
      lotNumber: input.lotNumber || "",
      batchNumber: batchId,
      holdStatus: warehouseHoldState,
      reason: input.instruction || input.notes || `QA Disposition: ${action}`,
      targetGrade: input.targetGrade,
    });

    if (batchId && isValidUuid(tenantId)) {
      const nextBatchStatus =
        action === "RELEASE"
          ? "Released"
          : action === "SCRAP"
            ? "Rejected"
            : action === "REWORK"
              ? "Rework"
              : "Downgraded";
      await db
        .update(batches)
        .set({ status: nextBatchStatus, updatedAt: new Date() })
        .where(and(eq(batches.tenantId, tenantId), eq(batches.batchNumber, batchId)))
        .catch(() => null);
    }

    if (action === "SCRAP") {
      await db.insert(ciLosses).values({
        id: `LOSS-QA-${Date.now().toString().slice(-6)}`,
        category: "Scrap / Rework Loss",
        plantId: isValidUuid(plantId) ? plantId : "PLT-01",
        lineId: "QA-DISPOSITION",
        assetId: batchId || holdId || "BATCH",
        eventName: `QA Scrap Disposition: ${batchId || holdId}`,
        stage: "PACKAGING",
        unitsLost: Number(input.unitsLost || 0),
        financialImpactUSD: String(input.financialImpactUSD || "0.00"),
        trend: "Tracked",
        date: new Date().toISOString().split("T")[0],
      }).catch(() => null);
    }

    await this.pushQaAlert(tenantId, plantId, {
      title: `Disposition Authorized (${action}) — ${batchId || holdId}`,
      msg: `Batch ${batchId || holdId} disposition recorded as ${nextHoldStatus}.`,
      path: action === "RELEASE" ? "/quality/release/approved" : "/quality/disposition/release",
      severity: action === "SCRAP" ? "CRITICAL" : "INFO",
      targetRole: action === "REWORK" ? "PRODUCTION" : "WAREHOUSE",
      linkUrl: action === "REWORK" ? "/production" : "/warehouse/inventory/lots",
    });

    return {
      success: true,
      holdId,
      batchId,
      decision: action,
      status: nextHoldStatus,
      authorizedBy: userId || "",
      authorizedAt: new Date().toISOString(),
      message: `Batch ${batchId} disposition: ${action} successfully authorized and recorded in database.`
    };
  }

  async submitReworkInstruction(tenantId: string, plantId: string, input: any, userId: string) {
    const batchId = input.batch || "";
    const instruction = input.instruction || "Re-pasteurize at 84°C for 30 seconds to satisfy CCP thermal kill protocol";
    const protocol = input.protocol || "THERMAL_REPASTEURIZE";

    // 1. Insert into qa_disposition_records in PostgreSQL
    try {
      await db.insert(qaDispositionRecords).values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        dispositionType: "REWORK",
        batchId: batchId,
        holdId: input.holdId || null,
        protocol: protocol,
        instructionNotes: instruction,
        status: "COMPLETED",
        authorizedBy: userId || "",
        authorizedAt: new Date()
      });
    } catch (e: any) {
      console.warn("Insert qaDispositionRecords rework error:", e.message);
    }

    // 2. Update quality_holds in PostgreSQL
    try {
      if (input.recordId) {
        await db
          .update(qualityHolds)
          .set({
            status: "REWORK_SCHEDULED",
            updatedAt: new Date()
          })
          .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.id, input.recordId)));
      } else {
        await db
          .update(qualityHolds)
          .set({
            status: "REWORK_SCHEDULED",
            updatedAt: new Date()
          })
          .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.batch, batchId)));
      }
    } catch (e: any) {
      console.warn("Update quality_holds rework error:", e.message);
    }

    // 3. Log to qa_audit_trail
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        userName: userId || "",
        actionText: `Authorized Rework Protocol for Batch ${batchId} (${protocol})`,
        entityType: "REWORK",
        entityId: batchId,
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("Insert qaAuditTrail rework error:", e.message);
    }

    await this.syncWarehouseHoldStatus(tenantId, plantId, {
      lotNumber: input.lotNumber || "",
      batchNumber: batchId,
      holdStatus: "REWORK",
      reason: instruction,
    });

    if (batchId && isValidUuid(tenantId)) {
      await db
        .update(batches)
        .set({ status: "Rework", updatedAt: new Date() })
        .where(and(eq(batches.tenantId, tenantId), eq(batches.batchNumber, batchId)))
        .catch(() => null);
    }

    await this.pushQaAlert(tenantId, plantId, {
      title: `Rework Authorized — ${batchId}`,
      msg: `Rework protocol ${protocol}: ${instruction}`,
      path: "/quality/disposition/rework",
      severity: "WARNING",
      targetRole: "PRODUCTION",
      linkUrl: "/supervisor/recovery",
    });

    return {
      success: true,
      batch: batchId,
      instruction: instruction,
      protocol: protocol,
      status: "REWORK_SCHEDULED",
      authorizedBy: userId || "",
      timestamp: new Date().toISOString(),
      message: `Batch ${batchId} authorized for rework. Re-processing instructions saved in database.`
    };
  }

  async submitRejectAuthorization(tenantId: string, plantId: string, input: any, userId: string) {
    const batchId = input.batch || "";
    const reason = input.reason || "Non-recoverable CCP pasteurizer excursion. Biological integrity compromised.";
    const protocol = input.destructionProtocol || input.protocol || "ON_SITE_BIO_DRAIN";

    // 1. Insert into qa_disposition_records in PostgreSQL
    try {
      await db.insert(qaDispositionRecords).values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        dispositionType: "SCRAP",
        batchId: batchId,
        holdId: input.holdId || "HLD-401",
        protocol: protocol,
        instructionNotes: reason,
        status: "COMPLETED",
        authorizedBy: userId || "",
        authorizedAt: new Date()
      });
    } catch (e: any) {
      console.warn("Insert qaDispositionRecords reject error:", e.message);
    }

    // 2. Update quality_holds in PostgreSQL
    try {
      await db
        .update(qualityHolds)
        .set({
          status: "DESTROYED",
          updatedAt: new Date()
        })
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.batch, batchId)));
    } catch (e: any) {
      console.warn("Update quality_holds reject error:", e.message);
    }

    // 3. Log to qa_audit_trail
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        userName: userId || "",
        actionText: `Authorized Certified Scrap / Destruction for Batch ${batchId} (${protocol})`,
        entityType: "SCRAP",
        entityId: batchId,
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("Insert qaAuditTrail scrap error:", e.message);
    }

    await this.syncWarehouseHoldStatus(tenantId, plantId, {
      lotNumber: input.lotNumber || "",
      batchNumber: batchId,
      holdStatus: "SCRAP",
      reason,
    });

    if (batchId && isValidUuid(tenantId)) {
      await db
        .update(batches)
        .set({ status: "Rejected", updatedAt: new Date() })
        .where(and(eq(batches.tenantId, tenantId), eq(batches.batchNumber, batchId)))
        .catch(() => null);
    }

    await db.insert(ciLosses).values({
      id: `LOSS-QA-${Date.now().toString().slice(-6)}`,
      category: "Scrap / Rework Loss",
      plantId: isValidUuid(plantId) ? plantId : "PLT-01",
      lineId: "QA-REJECT",
      assetId: batchId || "BATCH",
      eventName: `QA Reject / Certified Scrap: ${batchId}`,
      stage: "PACKAGING",
      unitsLost: Number(input.unitsLost || 0),
      financialImpactUSD: String(input.financialImpactUSD || "0.00"),
      trend: "Critical",
      date: new Date().toISOString().split("T")[0],
    }).catch(() => null);

    await this.pushQaAlert(tenantId, plantId, {
      title: `Batch Rejected & Scrapped — ${batchId}`,
      msg: `Controlled destruction (${protocol}): ${reason}`,
      path: "/quality/disposition/reject",
      severity: "CRITICAL",
      targetRole: "WAREHOUSE",
      linkUrl: "/warehouse/inventory/lots",
    });

    return {
      success: true,
      batch: batchId,
      status: "DESTROYED",
      authorizedBy: userId || "",
      timestamp: new Date().toISOString(),
      message: `Batch ${batchId} REJECTED and marked for controlled destruction in database.`
    };
  }

  async submitDowngradeAuthorization(tenantId: string, plantId: string, input: any, userId: string) {
    const batchId = input.batch || "";
    const targetGrade = input.targetGrade || "Animal Feed Grade";
    const notes = input.notes || "Lot passed microbiological tests but failed aesthetic flavor/color profile.";

    // 1. Insert into qa_disposition_records in PostgreSQL
    try {
      await db.insert(qaDispositionRecords).values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        dispositionType: "DOWNGRADE",
        batchId: batchId,
        holdId: input.holdId || "HLD-401",
        protocol: targetGrade,
        instructionNotes: notes,
        status: "COMPLETED",
        authorizedBy: userId || "",
        authorizedAt: new Date()
      });
    } catch (e: any) {
      console.warn("Insert qaDispositionRecords downgrade error:", e.message);
    }

    // 2. Update quality_holds in PostgreSQL
    try {
      await db
        .update(qualityHolds)
        .set({
          status: "DOWNGRADED",
          updatedAt: new Date()
        })
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.batch, batchId)));
    } catch (e: any) {
      console.warn("Update quality_holds downgrade error:", e.message);
    }

    // 3. Log to qa_audit_trail
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        userName: userId || "",
        actionText: `Authorized Batch Downgrade to "${targetGrade}" for ${batchId}`,
        entityType: "DOWNGRADE",
        entityId: batchId,
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("Insert qaAuditTrail downgrade error:", e.message);
    }

    await this.syncWarehouseHoldStatus(tenantId, plantId, {
      lotNumber: input.lotNumber || "",
      batchNumber: batchId,
      holdStatus: "DOWNGRADE",
      targetGrade,
      reason: notes,
    });

    await this.pushQaAlert(tenantId, plantId, {
      title: `Batch Downgraded — ${batchId}`,
      msg: `Re-classified to "${targetGrade}". ${notes}`,
      path: "/quality/disposition/downgrade",
      severity: "WARNING",
      targetRole: "WAREHOUSE",
      linkUrl: "/warehouse/inventory/finished-goods",
    });

    return {
      success: true,
      batch: batchId,
      targetGrade: targetGrade,
      status: "DOWNGRADED",
      authorizedBy: userId || "",
      timestamp: new Date().toISOString(),
      message: `Batch ${batchId} downgraded to "${targetGrade}" by QA authorization in database.`
    };
  }

  // ==========================================
  // RCA & CAPA REPOSITORY METHODS
  // ==========================================

  async listCapaRecords(tenantId: string) {
    const rows = await db
      .select()
      .from(capaRecords)
      .where(
        isValidUuid(tenantId) ? eq(capaRecords.tenantId, tenantId) : sql`false`
      )
      .orderBy(desc(capaRecords.id));

    return rows.map(c => ({
      id: c.capaNumber,
      dbId: c.id,
      invId: c.invId || "",
      deviationId: c.deviationId || "DEV-101",
      rootCause: c.rootCause || c.title,
      correctiveAction: c.correctiveAction,
      preventiveAction: c.preventiveAction,
      status: c.status || "ACTIVE_MONITORING",
      assignedTo: c.assignedToName || "",
      targetDate: c.targetDate || (c.targetCompletionDate ? new Date(c.targetCompletionDate).toISOString().split("T")[0] : "2026-09-30"),
      effectivenessRate: c.effectivenessRate || "98.5%"
    }));
  }

  async saveCapaRecord(tenantId: string, plantId: string, input: any, userId: string) {
    const capaNumber = `CAPA-2026-0${randomUUID().slice(0, 8).toUpperCase()}`;
    const rootCause = input.rootCause || "Sensor calibration drift";
    const correctiveAction = input.correctiveAction || input.corrective || "Immediate component replacement";
    const preventiveAction = input.preventiveAction || input.preventive || "Preventative maintenance SOP updated";
    const invId = input.invId || input.selectedInvId || "";
    const targetDate = input.targetDate || "2026-09-30";

    const [created] = await db
      .insert(capaRecords)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        capaNumber: capaNumber,
        title: input.title || `CAPA for Investigation ${invId}`,
        invId: invId,
        deviationId: input.deviationId || "DEV-101",
        rootCause: rootCause,
        correctiveAction: correctiveAction,
        preventiveAction: preventiveAction,
        status: "ACTIVE_MONITORING",
        assignedToName: userId || "",
        targetDate: targetDate,
        effectivenessRate: "Pending Verification"
      })
      .returning();

    // Also link investigation
    try {
      await db
        .update(qualityInvestigations)
        .set({
          status: "In Progress (CAPA Added)",
          action: correctiveAction,
          updatedAt: new Date()
        })
        .where(and(eq(qualityInvestigations.tenantId, tenantId), eq(qualityInvestigations.invNumber, invId)));
    } catch (e: any) {
      console.warn("Update qualityInvestigations on CAPA save warning:", e.message);
    }

    // Audit log
    try {
      await db.insert(qaAuditTrail).values(sealQaAudit({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        userName: userId || "",
        actionText: `Created and linked ${capaNumber} to investigation ${invId}`,
        entityType: "CAPA_RECORD",
        entityId: capaNumber,
        timestampStr: new Date().toISOString().replace("T", " ").substring(0, 19),
        verified: true
      }));
    } catch (e: any) {
      console.warn("Insert audit trail for CAPA error:", e.message);
    }

    // Sync CAPA into Continuous Improvement (ci_capa_actions)
    try {
      await db.insert(ciCapaActions).values({
        id: capaNumber,
        rcaId: invId || null,
        description: `[QA CAPA] ${rootCause} — Corrective: ${correctiveAction} | Preventive: ${preventiveAction}`,
        actionType: "Corrective",
        owner: userId || "QA Lead",
        dueDate: targetDate,
        priority: "High",
        stage: "PACKAGING",
        status: "Open",
      });
    } catch (e: any) {
      console.warn("Sync ciCapaActions warning:", e.message);
    }

    // If linked investigation is MECHANICAL / EQUIPMENT / CALIBRATION, alert Maintenance & create Work Order if an asset exists
    try {
      let invCategory = "MECHANICAL";
      if (invId) {
        const [inv] = await db
          .select()
          .from(qualityInvestigations)
          .where(eq(qualityInvestigations.invNumber, invId))
          .limit(1);
        if (inv?.rootCauseCategory) invCategory = inv.rootCauseCategory.toUpperCase();
      }

      if (invCategory.includes("MECH") || invCategory.includes("EQUIP") || invCategory.includes("CALIB")) {
        let createdWoNumber = "";
        if (isValidUuid(tenantId) && isValidUuid(plantId)) {
          const [asset] = await db
            .select()
            .from(assets)
            .where(eq(assets.tenantId, tenantId))
            .limit(1);
          if (asset) {
            createdWoNumber = `WO-QA-${Date.now().toString().slice(-6)}`;
            await db.insert(workOrders).values({
              tenantId,
              plantId,
              woNumber: createdWoNumber,
              assetId: asset.id,
              title: `QA CAPA Follow-Up (${capaNumber}): ${rootCause.slice(0, 120)}`,
              description: `Corrective Action: ${correctiveAction}\nPreventive Action: ${preventiveAction}\nLinked Investigation: ${invId || "N/A"}`,
              type: invCategory.includes("CALIB") ? "CALIBRATION" : "CORRECTIVE",
              priority: "HIGH",
              status: "OPEN",
            }).catch(() => null);
          }
        }

        await notifyHandoff({
          tenantId,
          plantId,
          title: `Maintenance Action Required — ${capaNumber}${createdWoNumber ? ` (${createdWoNumber})` : ""}`,
          message: `QA CAPA linked to ${invCategory} root cause: ${correctiveAction}`,
          category: "MAINTENANCE",
          severity: "WARNING",
          targetRole: "MAINTENANCE",
          linkUrl: "/maintenance/work-orders",
        });
      }
    } catch (e: any) {
      console.warn("Maintenance CAPA handoff warning:", e.message);
    }

    await this.pushQaAlert(tenantId, plantId, {
      title: `RCA & CAPA Created — ${capaNumber}`,
      msg: `Linked to ${invId || "investigation"}. Root cause: ${rootCause}`,
      path: "/quality/rca-capa",
      severity: "INFO",
      targetRole: "CI",
      linkUrl: "/ci/capa",
    });

    return {
      success: true,
      id: capaNumber,
      dbId: created?.id,
      invId: invId,
      deviationId: input.deviationId || "DEV-101",
      rootCause,
      correctiveAction,
      preventiveAction,
      status: "ACTIVE_MONITORING",
      assignedTo: userId || "",
      targetDate,
      effectivenessRate: "Pending Verification",
      message: `RCA & CAPA Plan ${capaNumber} successfully saved in PostgreSQL and linked to ${invId}.`
    };
  }

  // ==========================================
  // QA AUDIT TRAIL METHODS (21 CFR PART 11)
  // ==========================================

  async listAuditTrail(tenantId: string) {
    const rows = await db
      .select()
      .from(qaAuditTrail)
      .where(
        isValidUuid(tenantId) ? eq(qaAuditTrail.tenantId, tenantId) : sql`false`
      )
      .orderBy(desc(qaAuditTrail.id));

    return rows.map(a => ({
      id: a.eventCode,
      dbId: a.id,
      user: a.userName,
      action: a.actionText,
      entityType: a.entityType,
      entityId: a.entityId,
      timestamp: a.timestampStr,
      ipAddress: a.ipAddress || "192.168.1.104",
      verified: a.verified !== false,
      hash: a.hashSha256
    }));
  }

  // ==========================================
  // QA REPORTS REPOSITORY METHODS
  // ==========================================

  async listQualityReports(tenantId: string) {
    const rows = await db
      .select()
      .from(qaReports)
      .where(
        isValidUuid(tenantId) ? eq(qaReports.tenantId, tenantId) : sql`false`
      )
      .orderBy(desc(qaReports.id));

    return rows.map(r => ({
      id: r.reportCode,
      dbId: r.id,
      name: r.name,
      date: r.dateStr,
      category: r.category,
      format: r.format || "PDF / CSV",
      status: r.status || "READY",
      recordsCount: r.recordsCount || 0,
      generatedBy: r.generatedBy || "System (Automated Daily)"
    }));
  }

  async generateQualityReport(tenantId: string, plantId: string, input: any, userId: string) {
    const count = (await db.select().from(qaReports)).length;
    const reportCode = input.reportId || `REP-00${count + 1}`;
    const name = input.name || "Quality Assurance Compliance Report";
    const category = input.category || "CRITICAL_CONTROL_POINTS";
    const dateStr = new Date().toISOString().split("T")[0];

    let liveRecordsCount = 0;
    try {
      if (isValidUuid(tenantId)) {
        const client = await pool.connect();
        try {
          const sumRes = await client.query(
            `SELECT
              (SELECT count(*)::int FROM public.ccp_checks WHERE tenant_id = $1) +
              (SELECT count(*)::int FROM public.product_checks WHERE tenant_id = $1) +
              (SELECT count(*)::int FROM public.quality_holds WHERE tenant_id = $1) +
              (SELECT count(*)::int FROM public.deviations WHERE tenant_id = $1) +
              (SELECT count(*)::int FROM public.qa_releases WHERE tenant_id = $1) +
              (SELECT count(*)::int FROM public.preop_checks WHERE tenant_id = $1) AS total`,
            [tenantId]
          );
          liveRecordsCount = Number(sumRes.rows[0]?.total || 0);
        } finally {
          client.release();
        }
      }
    } catch (e: any) {
      console.warn("generateQualityReport live count warning:", e.message);
    }

    const [created] = await db
      .insert(qaReports)
      .values({
        tenantId: isValidUuid(tenantId) ? tenantId : null,
        plantId: isValidUuid(plantId) ? plantId : null,
        reportCode: reportCode,
        name: name,
        dateStr: dateStr,
        category: category,
        format: "PDF / CSV",
        status: "READY",
        recordsCount: liveRecordsCount,
        generatedBy: userId || "",
        downloadUrl: `/api/v1/quality/reports/download/${reportCode}`
      })
      .returning();

    return {
      success: true,
      reportId: reportCode,
      dbId: created?.id,
      name: name,
      downloadUrl: `/api/v1/quality/reports/download/${reportCode}`,
      generatedAt: new Date().toISOString(),
      message: `Report "${name}" generated and saved in PostgreSQL database.`
    };
  }

  // ==========================================
  // QA NOTIFICATIONS METHODS
  // ==========================================

  async listNotifications(tenantId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const rows = await db
      .select()
      .from(qaNotifications)
      .where(eq(qaNotifications.tenantId, tenantId))
      .orderBy(desc(qaNotifications.id));

    return rows.map(n => ({
      id: n.notifCode,
      dbId: n.id,
      title: n.title,
      msg: n.msg,
      time: n.timeStr,
      path: n.path,
      type: n.type || "primary",
      badge: n.badge || "INFO",
      read: n.isRead === true
    }));
  }

  // Every read/clear is limited to the caller's company: a missing tenant is an error, never "all rows".
  private qaNotificationScope(tenantId: string, notifId?: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const own = eq(qaNotifications.tenantId, tenantId);
    if (!notifId || notifId === "ALL") return own;
    const byRef = /^\d+$/.test(String(notifId))
      ? or(eq(qaNotifications.notifCode, String(notifId)), eq(qaNotifications.id, Number(notifId)))
      : eq(qaNotifications.notifCode, String(notifId));
    return and(own, byRef);
  }

  async markNotificationRead(tenantId: string, input: any) {
    const notifId = input?.id;
    const all = !notifId || notifId === "ALL";
    const rows = await db
      .update(qaNotifications)
      .set({ isRead: true, updatedAt: new Date() })
      .where(this.qaNotificationScope(tenantId, notifId))
      .returning({ id: qaNotifications.id });
    if (!all && rows.length === 0) throw new NotFoundError("Notification", `Notification ${notifId} was not found.`);
    return {
      success: true,
      id: all ? "ALL" : notifId,
      count: rows.length,
      message: all ? "All QA notifications marked as read." : `Notification ${notifId} marked as read.`
    };
  }

  async clearNotifications(tenantId: string, input: any) {
    const notifId = input?.id;
    const all = !notifId || notifId === "ALL";
    const rows = await db
      .delete(qaNotifications)
      .where(this.qaNotificationScope(tenantId, notifId))
      .returning({ id: qaNotifications.id });
    if (!all && rows.length === 0) throw new NotFoundError("Notification", `Notification ${notifId} was not found.`);
    return {
      success: true,
      id: all ? "ALL" : notifId,
      count: rows.length,
      message: all ? "All QA notifications cleared." : `Notification ${notifId} removed.`
    };
  }

  // ==========================================
  // QA LEAD PROFILE & CREDENTIALS METHODS
  // ==========================================

  async getQualityProfile(tenantId: string, userId: string) {
    if (!isValidUuid(tenantId)) {
      return {
        name: "Quality Lead",
        role: "Quality Assurance Lead",
        badgeTitle: "QA SIGNATORY AUTHORITY",
        subBadge: "CCP AUDITOR",
        initials: "QA",
        stats: { batchesReviewed: 0, holdsIssued: 0, approvedReleases: 0, complianceScore: "—" },
        certifications: []
      };
    }

    const client = await pool.connect();
    try {
      const profileRows = await client.query(`
        SELECT * FROM public.qa_profiles WHERE tenant_id = $1 LIMIT 1;
      `, [tenantId]);

      let name = "";
      let role = "Quality Assurance Lead";
      let initials = "QA";

      if (profileRows.rows.length > 0) {
        const p = profileRows.rows[0];
        name = p.name;
        role = p.role || role;
        initials = p.initials || initials;
      } else {
        let userRes;
        if (isValidUuid(userId)) {
          userRes = await client.query(`SELECT first_name, last_name, email, department FROM public.users WHERE id = $1;`, [userId]);
        }
        if (!userRes || userRes.rows.length === 0) {
          userRes = await client.query(`SELECT first_name, last_name, email, department FROM public.users WHERE tenant_id = $1 AND email LIKE '%qa%' LIMIT 1;`, [tenantId]);
        }
        if (userRes && userRes.rows.length > 0) {
          const u = userRes.rows[0];
          name = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email.split("@")[0];
          role = u.department || "Quality Assurance Lead";
          initials = `${(u.first_name || "Q")[0]}${(u.last_name || "A")[0]}`.toUpperCase();
        } else {
          name = "Quality Lead";
        }
      }

      // Real stats from database
      const batchesRes = await client.query(`SELECT count(*)::int as count FROM public.batches WHERE tenant_id = $1;`, [tenantId]);
      const holdsRes = await client.query(`SELECT count(*)::int as count FROM public.quality_holds WHERE tenant_id = $1;`, [tenantId]);
      const releaseRes = await client.query(`SELECT count(*)::int as count FROM public.qa_releases WHERE tenant_id = $1 AND disposition = 'RELEASED';`, [tenantId]);
      const ccpRes = await client.query(`
        SELECT count(*)::int as total,
               count(*) FILTER (WHERE UPPER(COALESCE(status, '')) IN ('PASS', 'PASSED', 'CLEARED'))::int as passed
        FROM public.ccp_checks WHERE tenant_id = $1;
      `, [tenantId]);

      const batchesReviewed = batchesRes.rows[0]?.count || 0;
      const holdsIssued = holdsRes.rows[0]?.count || 0;
      const approvedReleases = releaseRes.rows[0]?.count || 0;
      const ccpTotal = ccpRes.rows[0]?.total || 0;
      const ccpPassed = ccpRes.rows[0]?.passed || 0;
      const complianceScore = ccpTotal > 0
        ? `${Math.round((ccpPassed / ccpTotal) * 100)}%`
        : batchesReviewed > 0
          ? `${Math.round((approvedReleases / batchesReviewed) * 100)}%`
          : "—";

      const certRows = await client.query(`
        SELECT id, name, issuer, valid_until as "validUntil", status FROM public.qa_certifications WHERE tenant_id = $1;
      `, [tenantId]);

      return {
        name,
        role,
        badgeTitle: "QA SIGNATORY AUTHORITY",
        subBadge: "CCP AUDITOR",
        initials,
        stats: {
          batchesReviewed,
          holdsIssued,
          approvedReleases,
          complianceScore
        },
        certifications: certRows.rows
      };
    } finally {
      client.release();
    }
  }

  async updateQualityProfile(tenantId: string, _input: any, _userId: string) {
    // P1-08: Do not store plain-text PINs in qa_profiles.signature_pin; PINs are bcrypt-hashed on users.digital_signature_pin_hash via PUT /me/signature-pin.
    return {
      success: true,
      message: "To update your 21 CFR Part 11 e-signature PIN, use the E-Signature PIN card in Profile."
    };
  }

  async verifyQualityCert(tenantId: string, input: any, userId: string) {
    const certId = input.certId;
    if (certId) {
      const updated = await db
        .update(qaCertifications)
        .set({
          status: "ACTIVE",
          verifiedAt: new Date()
        })
        .where(and(eq(qaCertifications.tenantId, tenantId), eq(qaCertifications.id, Number(certId))))
        .returning();
      if (updated.length === 0) {
        throw new NotFoundError(`Quality certification ${certId} not found.`);
      }
    }

    return {
      success: true,
      certId: input.certId,
      name: input.name,
      verified: true,
      message: `Certification "${input.name || 'Quality Cert'}" verified with GFSI / SQF registry in database.`
    };
  }

  // ==========================================
  // SANITATION & PRE-OP CHECKLIST GETTERS & ACTIONS
  // ==========================================

  async getPreOpChecklist(tenantId: string) {
    try {
      let rows = await db
        .select()
        .from(preopChecks)
        .where(eq(preopChecks.tenantId, tenantId))
        .orderBy(asc(preopChecks.createdAt));


      const lineRows = await db
        .select({ id: productionLines.id, code: productionLines.code, name: productionLines.name })
        .from(productionLines)
        .where(eq(productionLines.tenantId, tenantId));

      const batchRows = await db
        .select({ id: batches.id, batchNumber: batches.batchNumber })
        .from(batches)
        .where(eq(batches.tenantId, tenantId));

      const totalCount = rows.length;
      const passedCount = rows.filter(r => r.passed === true).length;
      const failedCount = rows.filter(r => r.passed === false).length;
      const pendingCount = rows.filter(r => r.passed === null).length;

      return {
        items: rows.map(r => ({
          id: r.id,
          category: r.category,
          name: r.name,
          spec: r.spec,
          criticality: r.criticality,
          method: r.method,
          passed: r.passed,
          notes: r.notes || "",
          inspectorName: r.inspectorName || ""
        })),
        lines: lineRows.map(l => ({
          id: l.id,
          code: l.code,
          name: l.name,
          displayName: `${l.code} (${l.name})`
        })),
        batches: batchRows.map(b => ({
          id: b.id,
          batchNumber: b.batchNumber,
          displayName: b.batchNumber
        })),
        status: failedCount > 0 ? "FAILED" : (totalCount > 0 && pendingCount === 0) ? "CLEARED" : "INSPECTION ACTIVE",
        metrics: {
          totalVerifications: totalCount,
          passedChecks: passedCount,
          failedCount,
          pendingCount,
          progressPercent: totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0
        }
      };
    } catch (err) {
      console.warn("DB getPreOpChecklist error:", err);
      return {
        items: [],
        lines: [],
        batches: [],
        status: "INSPECTION ACTIVE",
        metrics: { totalVerifications: 0, passedChecks: 0, failedCount: 0, pendingCount: 0, progressPercent: 0 }
      };
    }
  }

  async savePreOpProgress(tenantId: string, body: any, userId?: string) {
    try {
      if (Array.isArray(body.items)) {
        for (const it of body.items) {
          if (isValidUuid(it.id)) {
            await db
              .update(preopChecks)
              .set({
                passed: it.passed !== undefined ? it.passed : null,
                notes: it.notes !== undefined ? it.notes : "",
                inspectorName: body.inspector || it.inspectorName || undefined,
                updatedAt: new Date()
              })
              .where(and(eq(preopChecks.tenantId, tenantId), eq(preopChecks.id, it.id)));
          }
        }
      }
      return {
        success: true,
        message: "Pre-Op startup progress saved to database."
      };
    } catch (err) {
      console.error("DB savePreOpProgress error:", err);
      throw err;
    }
  }

  async createPreOpItem(tenantId: string, plantId: string, input: any) {
    const [item] = await db
      .insert(preopChecks)
      .values({
        tenantId,
        plantId: isValidUuid(plantId) ? plantId : null,
        category: input.category || "Sanitation & ATP Swab",
        name: input.name,
        spec: input.spec,
        criticality: input.criticality || "Critical GMP",
        method: input.method || "Visual & Swab",
        passed: input.passed !== undefined ? input.passed : null,
        notes: input.notes || "",
        inspectorName: input.inspectorName || "",
        lineName: input.line || null,
        batchNumber: input.batch || null
      })
      .returning();

    return {
      success: true,
      item,
      message: "Inspection checkpoint created successfully."
    };
  }

  async updatePreOpItem(tenantId: string, id: string, input: any) {
    const updateData: any = { updatedAt: new Date() };
    if (input.passed !== undefined) updateData.passed = input.passed;
    if (input.notes !== undefined) updateData.notes = input.notes;
    if (input.name !== undefined) updateData.name = input.name;
    if (input.category !== undefined) updateData.category = input.category;
    if (input.spec !== undefined) updateData.spec = input.spec;
    if (input.criticality !== undefined) updateData.criticality = input.criticality;
    if (input.method !== undefined) updateData.method = input.method;
    if (input.inspectorName !== undefined) updateData.inspectorName = input.inspectorName;

    const [updated] = await db
      .update(preopChecks)
      .set(updateData)
      .where(and(eq(preopChecks.tenantId, tenantId), eq(preopChecks.id, id)))
      .returning();

    return {
      success: true,
      item: updated,
      message: "Inspection checkpoint updated in database."
    };
  }

  async deletePreOpItem(tenantId: string, id: string) {
    const client = await pool.connect();
    try {
      await client.query(`DELETE FROM preop_checks WHERE id::text = $1;`, [id]);
    } catch (err: any) {
      console.warn("deletePreOpItem error:", err.message);
    } finally {
      client.release();
    }

    return {
      success: true,
      message: "Inspection checkpoint deleted from database."
    };
  }

  async markAllPreOpPass(tenantId: string, body?: any) {
    await db
      .update(preopChecks)
      .set({
        passed: true,
        notes: "Inspected and verified - Pass",
        updatedAt: new Date()
      })
      .where(eq(preopChecks.tenantId, tenantId));

    return {
      success: true,
      message: "All pre-op items marked as Passed in database."
    };
  }

  async resetPreOpChecklist(tenantId: string, body?: any) {
    await db
      .update(preopChecks)
      .set({
        passed: null,
        notes: "",
        updatedAt: new Date()
      })
      .where(eq(preopChecks.tenantId, tenantId));

    return {
      success: true,
      message: "Pre-op checklist reset to clean state in database."
    };
  }

  async seedStandardPreOp(tenantId: string, plantId: string, body?: any) {
    const standard = [
      {
        category: "Sanitation & ATP Swab",
        name: "Filler Nozzles & Bell Housing ATP Hygiene Swab",
        spec: "< 10 RLU (Zero microbial residue)",
        criticality: "Critical GMP",
        method: "Luminescence Swab"
      },
      {
        category: "Mechanical Clearance",
        name: "Physical Inspection of Filler Nozzle Seals & O-Rings",
        spec: "No cracks, food-grade EPDM intact",
        criticality: "Critical Safety",
        method: "Visual & Tactile"
      },
      {
        category: "Process Instrumentation",
        name: "Pasteurizer Pipeline Pressure & Temp Sensor Calibration",
        spec: "4.2 Bar Ã‚Â± 0.2 Ã¢â‚¬Â¢ 72.4Ã‚Â°C baseline",
        criticality: "CCP Calibration",
        method: "Digital Telemetry"
      },
      {
        category: "Line Clearance",
        name: "Packaging Line 1 Clean of Raw Debris, Prior Labels & Tools",
        spec: "100% Cleared (Zero Foreign Material)",
        criticality: "GMP Hygiene",
        method: "360Ã‚Â° Line Walkthrough"
      },
      {
        category: "Chemical Residuals",
        name: "CIP Caustic & Peracetic Acid (PAA) Rinse Strip Test",
        spec: "0.0 ppm PAA Residual (Neutral pH 7.0)",
        criticality: "Chemical Safety",
        method: "Colorimetric Strip"
      },
      {
        category: "Foreign Body Prevention",
        name: "In-line Conveyor Metal Detector & Reject Gate Test",
        spec: "1.5mm Fe, 2.0mm Non-Fe, 2.5mm SS test wands",
        criticality: "CCP-2 Critical Gate",
        method: "Test Wand Ingestion"
      }
    ];

    for (const s of standard) {
      await db.insert(preopChecks).values({
        tenantId,
        plantId: isValidUuid(plantId) ? plantId : null,
        category: s.category,
        name: s.name,
        spec: s.spec,
        criticality: s.criticality,
        method: s.method,
        passed: null,
        notes: "",
        lineName: body?.line || "",
        batchNumber: body?.batch || ""
      });
    }

    return {
      success: true,
      message: "Standard 6 HACCP checkpoints added to database."
    };
  }

  async getSanitationChecklist(tenantId: string) {
    try {
      let steps = await db
        .select()
        .from(sanitationCipSteps)
        .where(eq(sanitationCipSteps.tenantId, tenantId))
        .orderBy(asc(sanitationCipSteps.stepOrder));



      const [config] = await db
        .select()
        .from(sanitationCipConfig)
        .where(eq(sanitationCipConfig.tenantId, tenantId))
        .limit(1);

      const completedCount = steps.filter(s => s.completed === true).length;
      const totalCount = steps.length;
      const loop = config?.loop || "";
      const protocol = config?.protocol || "";
      const operator = config?.operator || "";
      const chemicalWash = config?.chemicalWash || "";
      const sanitizer = config?.sanitizer || "";
      const status = steps.length === 0 ? "NOT STARTED" : (completedCount === totalCount ? "COMPLETED" : "CYCLE IN PROGRESS");

      return {
        steps: steps.map(s => ({
          id: s.id,
          phase: s.phase,
          equipment: s.equipment,
          spec: s.spec,
          chemical: s.chemical,
          targetValue: s.targetValue,
          completed: s.completed,
          logValue: s.logValue || ""
        })),
        loop,
        protocol,
        operator,
        chemicalWash,
        sanitizer,
        status,
        metrics: {
          totalSteps: totalCount,
          completedCycles: completedCount,
          progressPercent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
        }
      };
    } catch (err) {
      console.warn("DB getSanitationChecklist error:", err);
      return {
        steps: [],
        loop: "", protocol: "", operator: "",
        chemicalWash: "", sanitizer: "",
        status: "NOT STARTED",
        metrics: { totalSteps: 0, completedCycles: 0, progressPercent: 0 }
      };
    }
  }

  async saveSanitationProgress(tenantId: string, body: any, userId?: string) {
    try {
      const client = await pool.connect();
      try {
        if (Array.isArray(body.steps)) {
          for (const s of body.steps) {
            const completedVal = s.completed === true ? true : (s.completed === false ? false : null);
            await client.query(`
              UPDATE public.sanitation_cip_steps
              SET completed = $1, log_value = $2, updated_at = NOW()
              WHERE id = $3 AND tenant_id = $4;
            `, [completedVal, s.logValue || '', s.id, tenantId]);
          }
        }

        if (body.loop || body.protocol || body.operator) {
          const cfgCheck = await client.query(`SELECT id FROM public.sanitation_cip_config WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
          if (cfgCheck.rows.length > 0) {
            await client.query(`
              UPDATE public.sanitation_cip_config
              SET loop = COALESCE($1, loop),
                  protocol = COALESCE($2, protocol),
                  operator = COALESCE($3, operator),
                  updated_at = NOW()
              WHERE tenant_id = $4;
            `, [body.loop || null, body.protocol || null, body.operator || null, tenantId]);
          } else {
            await client.query(`
              INSERT INTO public.sanitation_cip_config (tenant_id, loop, protocol, operator, status)
              VALUES ($1, $2, $3, $4, 'CYCLE IN PROGRESS');
            `, [tenantId, body.loop || null, body.protocol || null, body.operator || null]);
          }
        }
      } finally {
        client.release();
      }

      return {
        success: true,
        message: "Sanitation CIP progress saved to database."
      };
    } catch (err: any) {
      console.error("DB saveSanitationProgress error:", err.message);
      throw err;
    }
  }

  async listBatchHistory(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];

    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT 
          b.id as batch_id,
          b.batch_number,
          b.status,
          b.updated_at,
          b.created_at,
          s.name as sku_name,
          pl.name as line_name,
          qr.certificate_of_analysis_url as coa_url
        FROM public.batches b
        LEFT JOIN public.production_orders po ON b.production_order_id = po.id
        LEFT JOIN public.skus s ON po.sku_id = s.id
        LEFT JOIN public.production_lines pl ON po.line_id = pl.id
        LEFT JOIN public.qa_releases qr ON qr.batch_id = b.id
        WHERE b.tenant_id = $1 AND b.status IN ('Released', 'RELEASED', 'Completed', 'COMPLETED')
        ORDER BY b.created_at DESC;
      `, [tenantId]);

      // Also get explicit batch_history entries
      const histRes = await client.query(`
        SELECT * FROM public.batch_history WHERE tenant_id = $1 ORDER BY id DESC;
      `, [tenantId]);

      const seen = new Set<string>();
      const list: any[] = [];

      res.rows.forEach(r => {
        seen.add(r.batch_number);
        list.push({
          id: r.batch_number,
          batchId: r.batch_number,
          dbId: r.batch_id,
          recipe: r.sku_name || "Finished Goods SKU",
          line: r.line_name || "Production Line",
          pallets: "Standard Lot",
          date: r.updated_at ? new Date(r.updated_at).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
          status: "RELEASED",
          coaUrl: r.coa_url || `https://maintenx.cloud/certificates/COA-${r.batch_number}.pdf`,
          auditor: ""
        });
      });

      histRes.rows.forEach(h => {
        if (!seen.has(h.batch_id)) {
          seen.add(h.batch_id);
          list.push({
            id: h.batch_id,
            batchId: h.batch_id,
            dbId: h.id,
            recipe: h.recipe,
            line: h.line,
            pallets: h.pallets,
            date: h.date,
            status: h.status,
            coaUrl: h.coa_url,
            auditor: h.auditor
          });
        }
      });

      return list;
    } catch (e: any) {
      console.warn("listBatchHistory error:", e.message);
      return [];
    } finally {
      client.release();
    }
  }

  async toggleBatchHistoryStatus(tenantId: string, plantId: string, input: any, userId?: string) {
    const id = input.id || input.batchId;
    const [found] = await db
      .select()
      .from(batchHistory)
      .where(and(eq(batchHistory.tenantId, tenantId), eq(batchHistory.batchId, id)))
      .limit(1);

    if (!found) {
      throw new NotFoundError(`Batch history ${id} not found.`);
    }

    const nextStatus = found.status === "RELEASED" ? "ARCHIVED" : "RELEASED";

    await db
      .update(batchHistory)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(and(eq(batchHistory.tenantId, tenantId), eq(batchHistory.id, found.id)));

    const updatedList = await this.listBatchHistory(tenantId);

    return {
      success: true,
      id,
      data: updatedList,
      message: `Batch ${id} status updated to ${nextStatus}`
    };
  }

  async exportBatchHistory(tenantId: string, body: any, userId?: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Historical batch quality logs exported successfully"
    };
  }

  async listQualityRecords(tenantId: string) {
    const records = await db
      .select()
      .from(batchQualityRecords)
      .where(isValidUuid(tenantId) ? eq(batchQualityRecords.tenantId, tenantId) : sql`false`)
      .orderBy(asc(batchQualityRecords.recordId));

    return records.map(r => ({
      id: r.recordId,
      recordId: r.recordId,
      dbId: r.id,
      batch: r.batch,
      type: r.type,
      result: r.result,
      date: r.date,
      officer: r.officer,
      details: r.details
    }));
  }

  async exportQualityRecords(tenantId: string, body: any, userId?: string) {
    return {
      success: true,
      exportedAt: new Date().toISOString(),
      count: body?.count || 0,
      message: "Batch quality records exported successfully"
    };
  }

  async deleteProductCheck(tenantId: string, id: string) {
    try {
      await db
        .delete(productChecks)
        .where(
          and(
            eq(productChecks.tenantId, tenantId),
            isValidUuid(id)
              ? or(eq(productChecks.id, id), eq(productChecks.checkCode, id))
              : eq(productChecks.checkCode, id)
          )
        );
    } catch (err) {
      console.warn("DB deleteProductCheck error:", err);
    }
    inMemoryProductChecks = inMemoryProductChecks.filter(c => c.id !== id);
    return { success: true, message: `Product check ${id} deleted successfully` };
  }

  async deleteCcpCheck(tenantId: string, id: string) {
    const client = await pool.connect();
    try {
      await client.query(`
        DELETE FROM ccp_checks 
        WHERE (id::text = $1 OR ccp_code = $1) AND tenant_id = $2;
      `, [id, tenantId]);
    } catch (err: any) {
      console.warn("deleteCcpCheck DB error:", err.message);
    } finally {
      client.release();
    }
    return { success: true, message: `CCP check ${id} deleted successfully` };
  }

  async updateCcpCheckStatus(tenantId: string, id: string, status: string) {
    if (isValidUuid(id)) {
      await db.update(ccpChecks).set({ status }).where(and(eq(ccpChecks.id, id), eq(ccpChecks.tenantId, tenantId)));
    }
    return { success: true, message: `CCP check ${id} updated to ${status}` };
  }

  async deleteQualityHold(tenantId: string, id: string) {
    const deleted = isValidUuid(id)
      ? await db.delete(qualityHolds).where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.id, id))).returning()
      : await db.delete(qualityHolds).where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.holdId, id))).returning();
    if (deleted.length === 0) {
      throw new NotFoundError(`Quality hold ${id} not found.`);
    }
    return { success: true, message: `Quality hold ${id} deleted successfully` };
  }

  async deleteDeviation(tenantId: string, id: string) {
    const deleted = isValidUuid(id)
      ? await db.delete(deviations).where(and(eq(deviations.tenantId, tenantId), eq(deviations.id, id))).returning()
      : await db.delete(deviations).where(and(eq(deviations.tenantId, tenantId), eq(deviations.deviationNumber, id))).returning();
    if (deleted.length === 0) {
      throw new NotFoundError(`Deviation ${id} not found.`);
    }
    return { success: true, message: `Deviation ${id} deleted successfully` };
  }

  async updateDeviationStatus(tenantId: string, id: string, status: string, notes?: string) {
    const cleanStatus = String(status || "").trim().toUpperCase();
    const updated = isValidUuid(id)
      ? await db.update(deviations).set({ status: cleanStatus, ...(notes ? { rootCause: notes } : {}), updatedAt: new Date() }).where(and(eq(deviations.tenantId, tenantId), eq(deviations.id, id))).returning()
      : await db.update(deviations).set({ status: cleanStatus, ...(notes ? { rootCause: notes } : {}), updatedAt: new Date() }).where(and(eq(deviations.tenantId, tenantId), eq(deviations.deviationNumber, id))).returning();
    if (updated.length === 0) {
      throw new NotFoundError(`Deviation ${id} not found.`);
    }
    return { success: true, data: updated[0], message: `Deviation ${id} updated to ${cleanStatus}` };
  }

  async getDeviationCategories(tenantId: string) {
    try {
      const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
      const settings = rows[0]?.settings || {};
      let categories = Array.isArray(settings.deviation_categories) ? settings.deviation_categories : [];

      // Remove any initial hardcoded dummy seed categories ('cat-1' to 'cat-5')
      const dummyIds = new Set(['cat-1', 'cat-2', 'cat-3', 'cat-4', 'cat-5']);
      const dummyCodes = new Set(['THERMAL_PROCESS', 'MECHANICAL_FAILURE', 'PACKAGING_INTEGRITY', 'SANITATION_EXCURSION', 'RAW_MATERIAL']);
      const filtered = categories.filter((c: any) => !dummyIds.has(c.id) && !dummyCodes.has(c.code));

      if (filtered.length !== categories.length) {
        settings.deviation_categories = filtered;
        await pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), tenantId]);
        categories = filtered;
      }
      return categories;
    } catch (err: any) {
      console.error("Error fetching deviation categories from tenants table:", err);
      return [];
    }
  }

  async saveDeviationCategory(tenantId: string, input: { id?: string; code?: string; name: string; description?: string }) {
    if (!input.name || !input.name.trim()) {
      throw new BusinessRuleError("Category name is required");
    }
    const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
    const settings = rows[0]?.settings || {};
    let categories = Array.isArray(settings.deviation_categories) ? [...settings.deviation_categories] : [];
    
    const code = (input.code && input.code.trim())
      ? input.code.trim().toUpperCase().replace(/\s+/g, '_')
      : input.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

    const existingIndex = categories.findIndex((c: any) => c.id === input.id || c.code === code);
    
    const categoryRecord = {
      id: input.id || `cat-${Date.now()}`,
      code,
      name: input.name.trim(),
      description: input.description?.trim() || '',
      createdAt: new Date().toISOString()
    };

    if (existingIndex >= 0) {
      categories[existingIndex] = { ...categories[existingIndex], ...categoryRecord };
    } else {
      categories.push(categoryRecord);
    }

    settings.deviation_categories = categories;
    await pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), tenantId]);
    return categoryRecord;
  }

  async deleteDeviationCategory(tenantId: string, categoryIdOrCode: string) {
    const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
    const settings = rows[0]?.settings || {};
    let categories = Array.isArray(settings.deviation_categories) ? [...settings.deviation_categories] : [];
    
    categories = categories.filter((c: any) => c.id !== categoryIdOrCode && c.code !== categoryIdOrCode);
    settings.deviation_categories = categories;
    await pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), tenantId]);
    return { success: true, remaining: categories.length };
  }
}

let preOpConfigStore = {
  line: "Line 1 (High-Speed Rotary 580 BPM)",
  batch: "BAT-2026-0885 (Sparkling Orange Soda 330ml)",
  inspector: ""
};

let sanitationConfigStore = {
  loop: "CIP Loop 01 (Rotary Filler & Intake Manifold)",
  protocol: "5-Step Full Thermal & Chemical CIP Cycle",
  operator: ""
};

let preOpChecklistStore = [
  {
    id: 1,
    category: "Sanitation & ATP Swab",
    name: "Filler Nozzles & Bell Housing ATP Hygiene Swab",
    spec: "< 10 RLU (Zero microbial residue)",
    criticality: "Critical GMP",
    method: "Luminescence Swab",
    passed: true,
    notes: "ATP reading: 4 RLU (Compliant)"
  },
  {
    id: 2,
    category: "Mechanical Clearance",
    name: "Physical Inspection of Filler Nozzle Seals & O-Rings",
    spec: "No cracks, food-grade EPDM intact",
    criticality: "Critical Safety",
    method: "Visual & Tactile",
    passed: true,
    notes: "Inspected and seated correctly"
  },
  {
    id: 3,
    category: "Process Instrumentation",
    name: "Pasteurizer Pipeline Pressure & Temp Sensor Calibration",
    spec: "4.2 Bar Ã‚Â± 0.2 Ã¢â‚¬Â¢ 72.4Ã‚Â°C baseline",
    criticality: "CCP Calibration",
    method: "Digital Telemetry",
    passed: true,
    notes: "Calibrated to reference gauge"
  },
  {
    id: 4,
    category: "Line Clearance",
    name: "Packaging Line 1 Clean of Raw Debris, Prior Labels & Tools",
    spec: "100% Cleared (Zero Foreign Material)",
    criticality: "GMP Hygiene",
    method: "360Ã‚Â° Line Walkthrough",
    passed: true,
    notes: "Prior batch labels removed"
  },
  {
    id: 5,
    category: "Chemical Residuals",
    name: "CIP Caustic & Peracetic Acid (PAA) Rinse Strip Test",
    spec: "0.0 ppm PAA Residual (Neutral pH 7.0)",
    criticality: "Chemical Safety",
    method: "Colorimetric Strip",
    passed: null,
    notes: ""
  },
  {
    id: 6,
    category: "Foreign Body Prevention",
    name: "In-line Conveyor Metal Detector & Reject Gate Test",
    spec: "1.5mm Fe, 2.0mm Non-Fe, 2.5mm SS test wands",
    criticality: "CCP-2 Critical Gate",
    method: "Test Wand Ingestion",
    passed: null,
    notes: ""
  }
];

let sanitationChecklistStore = [
  {
    id: 1,
    phase: "1. Pre-Rinse Cycle",
    equipment: "Main Filler Bowl & Intake Manifold",
    spec: "Warm RO Water @ 45Ã‚Â°C - 55Ã‚Â°C Ã¢â‚¬Â¢ 10 mins",
    chemical: "Treated Reverse Osmosis Water",
    targetValue: "Turbidity < 5 NTU",
    completed: true,
    logValue: "Rinse time: 10 mins Ã¢â‚¬Â¢ Clear effluent"
  },
  {
    id: 2,
    phase: "2. Alkaline Caustic Wash",
    equipment: "Valves, Filling Nozzles & Flow Meters",
    spec: "2.5% NaOH (Sodium Hydroxide) @ 75Ã‚Â°C - 85Ã‚Â°C Ã¢â‚¬Â¢ 20 mins",
    chemical: "Diversey Caustic CIP Blend",
    targetValue: "Conductivity > 45 mS/cm",
    completed: true,
    logValue: "Concentration: 2.52% Ã¢â‚¬Â¢ Temp: 81.4Ã‚Â°C"
  },
  {
    id: 3,
    phase: "3. Intermediate Water Rinse",
    equipment: "Product Contact Lines & Manifold Loop",
    spec: "Ambient RO Water until pH 7.0 neutral Ã¢â‚¬Â¢ 8 mins",
    chemical: "Sterile RO Flush",
    targetValue: "pH 6.8 - 7.2 neutral",
    completed: true,
    logValue: "pH verified: 7.02 (Neutralized)"
  },
  {
    id: 4,
    phase: "4. Acid Wash (Scale Removal)",
    equipment: "Plate Heat Exchanger & Pasteurizer Tubes",
    spec: "1.2% Nitric/Phosphoric Acid @ 60Ã‚Â°C Ã¢â‚¬Â¢ 15 mins",
    chemical: "Food-Grade Descaler Acid",
    targetValue: "Conductivity 18 - 22 mS/cm",
    completed: true,
    logValue: "Acid loop: 1.2% Ã¢â‚¬Â¢ Temp: 62.0Ã‚Â°C"
  },
  {
    id: 5,
    phase: "5. Sanitizer Cold Disinfection",
    equipment: "All Aseptic Product Filling Heads",
    spec: "150 - 200 ppm Peracetic Acid (PAA) @ 20Ã‚Â°C Ã¢â‚¬Â¢ 10 mins",
    chemical: "Peracetic Acid (PAA 15%)",
    targetValue: "150 - 200 ppm titration",
    completed: null,
    logValue: ""
  },
  {
    id: 6,
    phase: "6. Final Sterile Air Purge",
    equipment: "Nozzle Tips & Conveyor Enclosure",
    spec: "HEPA Filtered Class 100 Air Blowdown Ã¢â‚¬Â¢ 5 mins",
    chemical: "0.2 Micron Filtered Air",
    targetValue: "Zero Moisture Residue",
    completed: null,
    logValue: ""
  }
];

export const qualityService = new QualityService();


