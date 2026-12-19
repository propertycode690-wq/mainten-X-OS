import { pool } from "../../config/database.js";
import { isValidUuid, requireTenantId } from "../../shared/utils/tenantContext.js";
import { NotFoundError, ValidationError } from "../../shared/errors/AppError.js";

/**
 * Executive (enterprise) analytics.
 *
 * Every figure is calculated from this company's own records in PostgreSQL.
 * Nothing is seeded, simulated or kept in process memory. When the inputs a
 * metric needs are not recorded (for example no standard cost or no labour
 * hours), the metric is reported as "N/A" together with the missing inputs,
 * instead of an invented number.
 */

type Row = Record<string, any>;

const WINDOW_DAYS = 30;

async function q(text: string, params: any[] = []): Promise<Row[]> {
  return (await pool.query(text, params)).rows;
}

function num(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function money(n: number | null | undefined, dp = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${n < 0 ? "-" : ""}$${s}`;
}

function signedMoney(n: number | null | undefined, dp = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${n >= 0 ? "+" : "-"}$${s}`;
}

function pct(n: number | null | undefined, dp = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  return `${n.toFixed(dp)}%`;
}

function ratioPct(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null;
}

function round(n: number | null, dp = 1): number | null {
  return n === null || !Number.isFinite(n) ? null : Number(n.toFixed(dp));
}

function hoursFrom(duration: any, unit: any): number {
  const d = num(duration);
  const u = String(unit || "MINUTES").toUpperCase();
  if (u.startsWith("HOUR") || u === "H" || u === "HRS") return d;
  if (u.startsWith("SEC")) return d / 3600;
  return d / 60;
}

function relativeTime(date: any): string {
  if (!date) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

export class ExecutiveService {
  // ---------------------------------------------------------------------------
  // Shared helpers
  // ---------------------------------------------------------------------------

  /** Kept for compatibility with older scripts. Executive views never write demo data. */
  async ensureExecutiveDataSeeded(_tenantId: string, _plantId?: string) {
    return;
  }

  private async tenantPlants(tenantId: string) {
    return q(`SELECT id, name, code, city, state FROM plants WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
  }

  /** Returns a plant id of this company, or null for "all plants". Rejects other companies' plants. */
  private async plantScope(tenantId: string, plantId?: string): Promise<string | null> {
    if (!plantId || plantId === "ALL" || !isValidUuid(plantId)) return null;
    const rows = await q(`SELECT id FROM plants WHERE id = $1 AND tenant_id = $2`, [plantId, tenantId]);
    if (!rows.length) throw new NotFoundError(`Plant '${plantId}' not found for this company`);
    return plantId;
  }

  private async writeAudit(tenantId: string, userId: string | undefined, action: string, entityType: string, entityId: string | null, values: any) {
    const rows = await q(
      `INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, new_values)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
      [tenantId, userId && isValidUuid(userId) ? userId : null, action, entityType, entityId && isValidUuid(entityId) ? entityId : null, JSON.stringify(values ?? {})]
    );
    return rows[0];
  }

  private async ensureRiskTable() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS executive_risks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        risk_code VARCHAR(40) NOT NULL,
        title TEXT NOT NULL,
        probability VARCHAR(20) NOT NULL DEFAULT 'Medium',
        impact VARCHAR(20) NOT NULL DEFAULT 'High',
        owner VARCHAR(255),
        status VARCHAR(30) NOT NULL DEFAULT 'Open',
        mitigation_action TEXT,
        mitigation_target_date DATE,
        created_by UUID,
        mitigated_by UUID,
        mitigated_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS ux_executive_risks_tenant_code ON executive_risks(tenant_id, risk_code);
    `);
  }

  /** Production orders, batches and downtime of the company (optionally one plant) in the reporting window. */
  private async operationsData(tenantId: string, plantId: string | null) {
    const params = [tenantId, plantId, WINDOW_DAYS];
    const orders = await q(
      `SELECT id, plant_id, order_number, order_type, line_id, sku_id, status,
              target_quantity, produced_quantity, scrap_quantity, actual_start, actual_end
         FROM production_orders
        WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text)
          AND UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'DRAFT')
          AND COALESCE(actual_start, planned_start, created_at) >= NOW() - ($3 || ' days')::interval`,
      params
    );
    const batches = await q(
      `SELECT b.id, b.plant_id, b.batch_number, b.status, b.target_volume, b.actual_volume, b.production_order_id,
              b.started_at, b.completed_at
         FROM batches b
        WHERE b.tenant_id = $1 AND ($2::text IS NULL OR b.plant_id::text = $2::text)
          AND UPPER(COALESCE(b.status, '')) NOT IN ('CANCELLED')
          AND COALESCE(b.started_at, b.created_at) >= NOW() - ($3 || ' days')::interval`,
      params
    );
    const downtime = await q(
      `SELECT id, plant_id, line_id, asset_id, category, reason_code, start_time, end_time, duration_minutes
         FROM downtime_logs
        WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text)
          AND start_time >= NOW() - ($3 || ' days')::interval`,
      params
    );
    return { orders, batches, downtime };
  }

  /** Run minutes of orders actually executed (actual start to actual end, or to now while running). */
  private runMinutes(orders: Row[]): number {
    let total = 0;
    for (const o of orders) {
      if (!o.actual_start) continue;
      const end = o.actual_end ? new Date(o.actual_end).getTime() : Date.now();
      total += Math.max(0, (end - new Date(o.actual_start).getTime()) / 60000);
    }
    return total;
  }

  private downtimeMinutes(rows: Row[]): number {
    return rows.reduce((s, d) => {
      if (num(d.duration_minutes) > 0) return s + num(d.duration_minutes);
      if (d.start_time) {
        const end = d.end_time ? new Date(d.end_time).getTime() : Date.now();
        return s + Math.max(0, (end - new Date(d.start_time).getTime()) / 60000);
      }
      return s;
    }, 0);
  }

  /**
   * Availability = (run time - downtime) / run time, Quality = good / total.
   * Performance needs an ideal cycle time, which is not recorded, so OEE is only
   * reported when an ideal rate exists; otherwise OEE is N/A.
   */
  private oeeParts(orders: Row[], downtime: Row[], goodUnits: number, scrapUnits: number) {
    const runMin = this.runMinutes(orders);
    const dtMin = this.downtimeMinutes(downtime);
    const availability = runMin > 0 ? Math.max(0, Math.min(100, ((runMin - Math.min(dtMin, runMin)) / runMin) * 100)) : null;
    const quality = ratioPct(goodUnits, goodUnits + scrapUnits);
    return {
      plannedRunMinutes: Math.round(runMin),
      downtimeMinutes: Math.round(dtMin),
      availabilityPercent: round(availability),
      performancePercent: null as number | null,
      qualityPercent: round(quality),
      oeePercent: null as number | null,
    };
  }

  /** MTBF (calendar based) and MTTR from breakdown downtime of the window. */
  private async reliability(tenantId: string, plantId: string | null) {
    const rows = await q(
      `SELECT d.asset_id, d.start_time, d.end_time, d.duration_minutes
         FROM downtime_logs d
        WHERE d.tenant_id = $1 AND ($2::text IS NULL OR d.plant_id::text = $2::text)
          AND d.asset_id IS NOT NULL
          AND d.start_time >= NOW() - ($3 || ' days')::interval`,
      [tenantId, plantId, WINDOW_DAYS]
    );
    const assetCount = num((await q(
      `SELECT COUNT(*) AS c FROM assets WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text)`,
      [tenantId, plantId]
    ))[0]?.c);
    const failures = rows.length;
    const resolved = rows.filter((r) => r.end_time);
    const downHours = this.downtimeMinutes(rows) / 60;
    const mtbfHours = failures > 0 && assetCount > 0 ? Math.max(0, (assetCount * WINDOW_DAYS * 24 - downHours) / failures) : null;
    const mttrMinutes = resolved.length > 0 ? this.downtimeMinutes(resolved) / resolved.length : null;
    return { failures, mtbfHours: round(mtbfHours, 0), mttrMinutes: round(mttrMinutes, 0) };
  }

  // ---------------------------------------------------------------------------
  // Actual production cost (per batch or production order)
  // ---------------------------------------------------------------------------

  /**
   * Actual cost = consumed raw material + consumed packaging (issued quantity x component standard cost)
   *             + labour hours recorded on the batch x line labour rate
   *             + equipment hours recorded on the batch x work-centre hourly rate
   *             + scrap (scrapped units x product standard cost).
   * Standard cost = planned output x product standard cost.
   * Inputs that are not recorded are listed in `missingInputs` and contribute 0.
   */
  async calculateActualProductionCost(tenantId: string, batchNumberOrId: string) {
    const tId = requireTenantId(tenantId);
    if (!batchNumberOrId) throw new ValidationError("Batch or production order is required.");

    let batch: Row | undefined = (await q(
      `SELECT * FROM batches WHERE tenant_id = $1 AND (batch_number = $2 OR id::text = $2) LIMIT 1`,
      [tId, batchNumberOrId]
    ))[0];
    let order: Row | undefined;
    if (batch?.production_order_id) {
      order = (await q(`SELECT * FROM production_orders WHERE id = $1 AND tenant_id = $2`, [batch.production_order_id, tId]))[0];
    }
    if (!batch) {
      order = (await q(
        `SELECT * FROM production_orders WHERE tenant_id = $1 AND (order_number = $2 OR id::text = $2) LIMIT 1`,
        [tId, batchNumberOrId]
      ))[0];
      if (!order) throw new NotFoundError(`Batch or production order '${batchNumberOrId}' not found for this company`);
    }

    const missing: string[] = [];
    const skuId = batch?.sku_id || order?.sku_id;
    const sku = skuId ? (await q(`SELECT id, sku_code, name, standard_cost FROM skus WHERE id = $1 AND tenant_id = $2`, [skuId, tId]))[0] : undefined;
    const skuStdCost = num(sku?.standard_cost);
    if (!(skuStdCost > 0)) missing.push("product standard cost");

    const targetUnits = batch ? num(batch.target_volume) : num(order?.target_quantity);
    const actualUnits = batch ? num(batch.actual_volume) : num(order?.produced_quantity);

    // Share of order-level records that belongs to this batch (order with several batches).
    let share = 1;
    if (batch && order) {
      const sib = await q(`SELECT COALESCE(SUM(target_volume), 0) AS t FROM batches WHERE production_order_id = $1 AND tenant_id = $2`, [order.id, tId]);
      const totalTarget = num(sib[0]?.t);
      share = totalTarget > 0 ? Math.min(1, num(batch.target_volume) / totalTarget) : 1;
    }

    // 1. Materials actually issued to the order (inventory ledger) and recorded consumption.
    let rawMaterialCost = 0;
    let packagingCost = 0;
    let materialStandardCost = 0;
    if (order) {
      const consumed = await q(
        `SELECT s.category, s.standard_cost, SUM(t.quantity) AS qty
           FROM inventory_transactions t
           JOIN inventory_lots l ON l.id = t.lot_id
           JOIN skus s ON s.id = l.sku_id
          WHERE t.tenant_id = $1 AND t.type = 'CONSUMPTION'
            AND (t.reference_id = $2 OR t.reference_id LIKE $2 || ':%' OR t.reference_id = $3)
          GROUP BY s.id, s.category, s.standard_cost`,
        [tId, order.order_number, order.id]
      );
      let missingComponentCost = false;
      for (const c of consumed) {
        const cost = num(c.qty) * num(c.standard_cost) * share;
        if (!(num(c.standard_cost) > 0)) missingComponentCost = true;
        if (String(c.category || "").toUpperCase().includes("PACK")) packagingCost += cost;
        else rawMaterialCost += cost;
      }
      if (!consumed.length) missing.push("material issues to this order");
      if (missingComponentCost) missing.push("component standard costs");

      // Standard material cost from the BOM for the actual output (flexible budget).
      const bom = (await q(
        `SELECT id, batch_size FROM boms WHERE tenant_id = $1 AND sku_id = $2
          ORDER BY (UPPER(COALESCE(status,'')) = 'ACTIVE') DESC, is_default DESC NULLS LAST, created_at DESC LIMIT 1`,
        [tId, skuId]
      ))[0];
      if (bom) {
        const items = await q(
          `SELECT bi.quantity, s.standard_cost FROM bom_items bi LEFT JOIN skus s ON s.id = bi.component_sku_id AND s.tenant_id = $2 WHERE bi.bom_id = $1`,
          [bom.id, tId]
        );
        const base = num(bom.batch_size) > 0 ? num(bom.batch_size) : 1;
        for (const it of items) materialStandardCost += (num(it.quantity) / base) * actualUnits * num(it.standard_cost);
      }
    }

    // 2. Labour hours recorded against the batch x labour rate of the line.
    let labourHours = 0;
    let labourCost = 0;
    let labourStandardHours: number | null = null;
    const lineId = order?.line_id || null;
    const labourStd = lineId
      ? (await q(`SELECT standard_crew, std_labor_hours_per_1k_units, direct_cost_per_hour FROM labour_standards WHERE tenant_id = $1 AND line_id::text = $2::text LIMIT 1`, [tId, lineId]))[0]
      : undefined;
    const labourRate = labourStd ? num(String(labourStd.direct_cost_per_hour || "").match(/[\d.]+/)?.[0]) : 0;
    if (batch) {
      const lab = await q(`SELECT actual_duration, duration_unit FROM batch_labour_records WHERE tenant_id = $1 AND processing_batch_id = $2`, [tId, batch.id]).catch(() => []);
      labourHours = lab.reduce((s, r) => s + hoursFrom(r.actual_duration, r.duration_unit), 0);
    }
    if (!(labourHours > 0)) missing.push("labour hours on the batch");
    if (!(labourRate > 0)) missing.push("line labour rate");
    labourCost = labourHours * labourRate;
    if (labourStd && num(labourStd.std_labor_hours_per_1k_units) > 0) {
      labourStandardHours = (actualUnits / 1000) * num(labourStd.std_labor_hours_per_1k_units) * Math.max(1, num(labourStd.standard_crew));
    }

    // 3. Equipment hours recorded against the batch x work-centre hourly rate.
    let machineHours = 0;
    let machineCost = 0;
    const wc = lineId
      ? (await q(`SELECT hourly_rate FROM work_centers WHERE tenant_id = $1 AND (line_id::text = $2::text OR id IN (SELECT work_center_id FROM production_lines WHERE id::text = $2::text AND tenant_id = $1)) LIMIT 1`, [tId, lineId]).catch(() => []))[0]
      : undefined;
    const machineRate = num(wc?.hourly_rate);
    if (batch) {
      const eq = await q(`SELECT actual_duration, duration_unit FROM batch_equipment_usage_records WHERE tenant_id = $1 AND processing_batch_id = $2`, [tId, batch.id]).catch(() => []);
      machineHours = eq.reduce((s, r) => s + hoursFrom(r.actual_duration, r.duration_unit), 0);
    }
    if (!(machineHours > 0)) missing.push("equipment hours on the batch");
    if (!(machineRate > 0)) missing.push("work-centre hourly rate");
    machineCost = machineHours * machineRate;

    // 4. Scrap at product standard cost (no salvage recovery is recorded in the system).
    const scrapUnits = num(order?.scrap_quantity) * share;
    const scrapCost = scrapUnits * skuStdCost;
    const overheadCost = 0;
    missing.push("overhead allocation (not configured)");

    const totalActualCost = rawMaterialCost + packagingCost + labourCost + machineCost + overheadCost + scrapCost;
    const standardCostTarget = targetUnits * skuStdCost;
    const varianceAmount = totalActualCost - standardCostTarget;
    const variancePercent = standardCostTarget > 0 ? Number(((varianceAmount / standardCostTarget) * 100).toFixed(1)) : 0;

    return {
      batchId: batch?.batch_number || order?.order_number,
      batchUuid: batch?.id || null,
      orderNumber: order?.order_number || null,
      plantId: batch?.plant_id || order?.plant_id || null,
      orderType: order?.order_type || null,
      skuCode: sku?.sku_code || null,
      skuName: sku?.name || null,
      actualVolume: actualUnits,
      targetVolume: targetUnits,
      rawMaterialCost: Number(rawMaterialCost.toFixed(2)),
      packagingCost: Number(packagingCost.toFixed(2)),
      materialStandardCost: Number(materialStandardCost.toFixed(2)),
      labourHours: Number(labourHours.toFixed(2)),
      labourStandardHours: labourStandardHours === null ? null : Number(labourStandardHours.toFixed(2)),
      labourRate,
      labourCost: Number(labourCost.toFixed(2)),
      machineHours: Number(machineHours.toFixed(2)),
      machineRate,
      machineCost: Number(machineCost.toFixed(2)),
      overheadCost,
      scrapUnits: Number(scrapUnits.toFixed(2)),
      scrapCost: Number(scrapCost.toFixed(2)),
      recoveryValue: 0,
      totalActualCost: Number(totalActualCost.toFixed(2)),
      standardCostTarget: Number(standardCostTarget.toFixed(2)),
      varianceAmount: Number(varianceAmount.toFixed(2)),
      variancePercent,
      status: standardCostTarget > 0 ? (varianceAmount > 0 ? "OVER_BUDGET" : "OPTIMAL") : "NO_STANDARD_COST",
      missingInputs: Array.from(new Set(missing)),
    };
  }

  /** Costs of batches produced in the current month (optionally one plant). */
  private async monthToDateCosts(tenantId: string, plantId: string | null) {
    const rows = await q(
      `SELECT batch_number FROM batches
        WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text)
          AND UPPER(COALESCE(status, '')) IN ('COMPLETED', 'QA_PENDING', 'RELEASED', 'REJECTED', 'ON_HOLD')
          AND COALESCE(completed_at, updated_at, created_at) >= date_trunc('month', NOW())
        ORDER BY COALESCE(completed_at, created_at) DESC LIMIT 200`,
      [tenantId, plantId]
    );
    const costs: any[] = [];
    for (const r of rows) costs.push(await this.calculateActualProductionCost(tenantId, r.batch_number));
    const sum = (k: string) => costs.reduce((s, c: any) => s + num(c[k]), 0);
    return {
      costs,
      count: costs.length,
      raw: sum("rawMaterialCost"),
      packaging: sum("packagingCost"),
      materialStandard: sum("materialStandardCost"),
      labour: sum("labourCost"),
      labourHours: sum("labourHours"),
      machine: sum("machineCost"),
      machineHours: sum("machineHours"),
      scrap: sum("scrapCost"),
      total: sum("totalActualCost"),
      standard: sum("standardCostTarget"),
      missingInputs: Array.from(new Set(costs.flatMap((c: any) => c.missingInputs))),
    };
  }

  // ---------------------------------------------------------------------------
  // Live risks derived from operational records
  // ---------------------------------------------------------------------------
  private async derivedRisks(tenantId: string, plantId: string | null = null) {
    const p = [tenantId, plantId];
    const [holds, openBd, expired, overdue, lowParts] = await Promise.all([
      q(`SELECT COUNT(*) AS c FROM quality_holds WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND UPPER(COALESCE(status,'')) IN ('ACTIVE','OPEN','ON_HOLD','HOLD')`, p),
      q(`SELECT COUNT(*) AS c FROM downtime_logs WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND end_time IS NULL`, p),
      q(`SELECT COUNT(*) AS c, COALESCE(SUM(current_quantity),0) AS qty FROM inventory_lots WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND expiry_date < CURRENT_DATE AND current_quantity > 0 AND UPPER(COALESCE(status,'')) <> 'DEPLETED'`, p),
      q(`SELECT COUNT(*) AS c FROM customer_orders WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND requested_date < CURRENT_DATE AND UPPER(COALESCE(status,'')) NOT IN ('FULFILLED','CANCELLED','CLOSED','DELIVERED')`, p),
      q(`SELECT COUNT(*) AS c FROM spare_parts WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND current_stock < min_stock_level`, p).catch(() => [{ c: 0 }]),
    ]);
    const risks: Row[] = [];
    const add = (id: string, title: string, desc: string, severity: string, owner: string, prob: string) =>
      risks.push({ id, title, desc, severity, impact: severity === "HIGH" ? "Critical" : "High", prob, owner, status: "Open", source: "LIVE_DATA" });
    if (num(holds[0]?.c) > 0) add("SYS-QA-HOLDS", "Product on quality hold", `${num(holds[0].c)} active quality hold(s) are blocking release.`, "HIGH", "Quality", "High");
    if (num(openBd[0]?.c) > 0) add("SYS-BREAKDOWNS", "Equipment down", `${num(openBd[0].c)} breakdown(s) are still open.`, "HIGH", "Maintenance", "High");
    if (num(expired[0]?.c) > 0) add("SYS-EXPIRED-STOCK", "Expired stock on hand", `${num(expired[0].c)} lot(s) past expiry with ${num(expired[0].qty)} units on hand.`, "MEDIUM", "Warehouse", "Medium");
    if (num(overdue[0]?.c) > 0) add("SYS-LATE-ORDERS", "Customer orders past requested date", `${num(overdue[0].c)} open customer order(s) are past their requested date.`, "HIGH", "Planning", "High");
    if (num(lowParts[0]?.c) > 0) add("SYS-SPARES", "Spare parts below minimum", `${num(lowParts[0].c)} spare part(s) are below minimum stock.`, "MEDIUM", "Maintenance", "Medium");
    return risks;
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  async getDashboardSummary(tenantId: string, plantId?: string) {
    const tId = requireTenantId(tenantId);
    const scope = await this.plantScope(tId, plantId);
    const plants = await this.tenantPlants(tId);
    const activePlants = scope ? plants.filter((p) => p.id === scope) : plants;
    const { orders, batches, downtime } = await this.operationsData(tId, scope);

    const isPack = (o: Row) => String(o.order_type || "").toUpperCase() === "PACKAGING";
    const packOrders = orders.filter(isPack);
    const procOrders = orders.filter((o) => !isPack(o));
    const procOrderIds = new Set(procOrders.map((o) => o.id));
    const procBatches = batches.filter((b) => !b.production_order_id || procOrderIds.has(b.production_order_id));

    const procTargetVolume = procBatches.reduce((s, b) => s + num(b.target_volume), 0);
    const procActualVolume = procBatches.reduce((s, b) => s + num(b.actual_volume), 0);
    const procYield = ratioPct(procActualVolume, procTargetVolume);
    const packTargetUnits = packOrders.reduce((s, o) => s + num(o.target_quantity), 0);
    const packActualUnits = packOrders.reduce((s, o) => s + num(o.produced_quantity), 0);
    const packScrapUnits = packOrders.reduce((s, o) => s + num(o.scrap_quantity), 0);
    const packScrapRate = ratioPct(packScrapUnits, packActualUnits + packScrapUnits);
    const packAttainment = ratioPct(packActualUnits, packTargetUnits);
    const procScrapUnits = procOrders.reduce((s, o) => s + num(o.scrap_quantity), 0);

    const procLineIds = new Set(procOrders.map((o) => o.line_id).filter(Boolean));
    const packLineIds = new Set(packOrders.map((o) => o.line_id).filter(Boolean));
    const procDowntime = downtime.filter((d) => procLineIds.has(d.line_id));
    const packDowntime = downtime.filter((d) => packLineIds.has(d.line_id));
    const procOee = this.oeeParts(procOrders, procDowntime, procActualVolume, procScrapUnits);
    const packOee = this.oeeParts(packOrders, packDowntime, Math.max(0, packActualUnits), packScrapUnits);

    const totalTarget = procTargetVolume + packTargetUnits;
    const totalActual = procActualVolume + packActualUnits;
    const overallAttainment = ratioPct(totalActual, totalTarget);

    // Hour-by-hour pacing logged by the plant
    const hbRows = await q(
      `SELECT hour_window, target_units, actual_units, delta, variance_reason, stage
         FROM pm_hb_logs WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text)
          AND created_at >= NOW() - ($3 || ' days')::interval ORDER BY created_at ASC`,
      [tId, scope, WINDOW_DAYS]
    );
    const hbPack = hbRows.filter((r) => String(r.stage || "").toUpperCase() === "PACKAGING");
    const hbProc = hbRows.filter((r) => String(r.stage || "").toUpperCase() !== "PACKAGING");
    const sumHb = (rows: Row[], k: string) => rows.reduce((s, r) => s + num(r[k]), 0);
    const procHbTarget = sumHb(hbProc, "target_units"), procHbActual = sumHb(hbProc, "actual_units");
    const packHbTarget = sumHb(hbPack, "target_units"), packHbActual = sumHb(hbPack, "actual_units");
    const procHbPacing = ratioPct(procHbActual, procHbTarget);
    const packHbPacing = ratioPct(packHbActual, packHbTarget);
    const totalHbTarget = procHbTarget + packHbTarget;
    const totalHbActual = procHbActual + packHbActual;
    const shiftPacing = ratioPct(totalHbActual, totalHbTarget);

    // Costs (month to date)
    const mtd = await this.monthToDateCosts(tId, scope);
    const procCost = mtd.costs.filter((c: any) => String(c.orderType || "").toUpperCase() !== "PACKAGING");
    const packCost = mtd.costs.filter((c: any) => String(c.orderType || "").toUpperCase() === "PACKAGING");
    const sumCost = (list: any[], k: string) => list.reduce((s, c) => s + num(c[k]), 0);
    const bulkCost = sumCost(procCost, "totalActualCost");
    const packConvCost = sumCost(packCost, "totalActualCost");
    const netVariance = mtd.total - mtd.standard;
    const hasStandard = mtd.standard > 0;

    // Reliability, CI
    const rel = await this.reliability(tId, scope);
    const ci = await q(
      `SELECT id, name, plant_id, status, projected_savings_annual, realized_savings_ytd
         FROM ci_projects
        WHERE (tenant_id = $1 OR (tenant_id IS NULL AND plant_id IN (SELECT id::text FROM plants WHERE tenant_id = $1)))
          AND ($2::text IS NULL OR plant_id = $2::text)`,
      [tId, scope]
    );
    const realizedSavings = ci.reduce((s, p) => s + num(p.realized_savings_ytd), 0);
    const pipelineSavings = ci.reduce((s, p) => s + num(p.projected_savings_annual), 0);

    const losses = await q(
      `SELECT category, event_name, line_id, hours_lost, financial_impact_usd
         FROM ci_losses WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id = $2::text)
        ORDER BY financial_impact_usd DESC NULLS LAST LIMIT 4`,
      [tId, scope]
    );
    const topLosses = losses.map((l) => ({
      category: l.category,
      eventName: l.event_name,
      lineId: l.line_id,
      hoursLost: num(l.hours_lost),
      financialImpactUSD: num(l.financial_impact_usd),
    }));

    // Plant portfolio
    const lineCounts = await q(`SELECT plant_id, COUNT(*) AS c FROM production_lines WHERE tenant_id = $1 GROUP BY plant_id`, [tId]);
    const plantsPortfolio = activePlants.map((p) => {
      const pOrders = orders.filter((o) => o.plant_id === p.id);
      const pBatches = batches.filter((b) => b.plant_id === p.id);
      const pTarget = pOrders.filter(isPack).reduce((s, o) => s + num(o.target_quantity), 0) + pBatches.reduce((s, b) => s + num(b.target_volume), 0);
      const pActual = pOrders.filter(isPack).reduce((s, o) => s + num(o.produced_quantity), 0) + pBatches.reduce((s, b) => s + num(b.actual_volume), 0);
      const pScrap = pOrders.reduce((s, o) => s + num(o.scrap_quantity), 0);
      const pProduced = pOrders.reduce((s, o) => s + num(o.produced_quantity), 0);
      const ach = ratioPct(pActual, pTarget);
      const pCost = mtd.costs.filter((c: any) => c.plantId === p.id).reduce((s: number, c: any) => s + num(c.totalActualCost), 0);
      let status = "No Data";
      if (ach !== null) status = ach < 70 ? "Critical" : ach < 85 ? "Warning" : "Optimal";
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        region: [p.city, p.state].filter(Boolean).join(", ") || "N/A",
        lines: num(lineCounts.find((l) => l.plant_id === p.id)?.c),
        achievement: pct(ach),
        activeCI: ci.filter((c) => c.plant_id === p.id && !["COMPLETED", "CLOSED"].includes(String(c.status || "").toUpperCase())).length,
        status,
        oee: "N/A",
        cost: money(pCost),
        scrapRate: pct(ratioPct(pScrap, pProduced + pScrap), 2),
        mtbf: rel.mtbfHours === null ? "N/A" : `${rel.mtbfHours} hrs`,
      };
    });

    const strategicRisks = (await this.derivedRisks(tId, scope)).map((r) => ({ id: r.id, title: r.title, desc: r.desc, severity: r.severity }));

    return {
      productionAttainment: pct(overallAttainment),
      productionTargetUnits: totalTarget.toLocaleString(),
      productionActualUnits: totalActual.toLocaleString(),
      fleetMTBF: rel.mtbfHours === null ? "N/A" : `${rel.mtbfHours}h`,
      fleetMTTR: rel.mttrMinutes === null ? "N/A" : `${rel.mttrMinutes}m`,
      realizedSavingsTotal: `$${(realizedSavings / 1000).toFixed(1)}K`,
      pipelineSavingsTotal: `$${(pipelineSavings / 1000).toFixed(1)}K`,
      manufacturingCostMTD: money(mtd.total),
      standardCostTarget: hasStandard ? money(mtd.standard) : "N/A",
      costVariance: hasStandard ? signedMoney(netVariance) : "N/A",
      costVarianceStatus: !hasStandard ? "NO_STANDARD_COST" : netVariance > 0 ? "OVER_BUDGET" : "OPTIMAL",
      reportingWindowDays: WINDOW_DAYS,

      operationsSummary: {
        processing: {
          targetVolume: procTargetVolume,
          actualVolume: procActualVolume,
          uom: "Batch units",
          attainmentPercent: round(procYield),
          activeBatches: procBatches.filter((b) => ["PROCESSING", "IN_PROGRESS", "RUNNING"].includes(String(b.status).toUpperCase())).length,
          completedBatches: procBatches.filter((b) => ["COMPLETED", "QA_PENDING", "RELEASED"].includes(String(b.status).toUpperCase())).length,
          status: procYield === null ? "NO_DATA" : procYield >= 90 ? "OPTIMAL" : "ON_TRACK",
        },
        packaging: {
          targetUnits: packTargetUnits,
          actualUnits: packActualUnits,
          uom: "Units",
          attainmentPercent: round(packAttainment),
          runningLines: new Set(packOrders.filter((o) => ["IN_PROGRESS", "RUNNING"].includes(String(o.status).toUpperCase())).map((o) => o.line_id)).size,
          completedRuns: packOrders.filter((o) => ["COMPLETED", "CLOSED", "RELEASED_TO_WAREHOUSE"].includes(String(o.status).toUpperCase())).length,
          status: packAttainment === null ? "NO_DATA" : packAttainment >= 85 ? "OPTIMAL" : "ATTENTION_REQUIRED",
        },
        combined: {
          totalTarget,
          totalActual,
          combinedAttainmentPercent: round(overallAttainment),
          combinedOee: null,
          status: overallAttainment === null ? "NO_DATA" : overallAttainment >= 85 ? "OPTIMAL" : "ATTENTION_REQUIRED",
        },
      },

      processingPerformance: {
        ...procOee,
        outputVolume: procActualVolume,
        activeTanksOccupied: procBatches.filter((b) => ["PROCESSING", "IN_PROGRESS"].includes(String(b.status).toUpperCase())).length,
        status: procOee.availabilityPercent === null ? "No run time recorded" : "OEE needs ideal cycle time (not configured)",
      },

      packagingPerformance: {
        ...packOee,
        outputUnits: packActualUnits,
        scrapUnits: packScrapUnits,
        scrapRatePercent: round(packScrapRate, 2),
        status: packOee.availabilityPercent === null ? "No run time recorded" : "OEE needs ideal cycle time (not configured)",
      },

      yieldAnalysis: {
        processingYieldPercent: round(procYield),
        processingTargetYieldPercent: null,
        processingYieldStatus: procYield === null ? "No completed batches" : "Measured",
        packagingScrapRatePercent: round(packScrapRate, 2),
        packagingScrapTargetPercent: null,
        packagingScrapStatus: packScrapRate === null ? "No packaging output" : "Measured",
        totalDefectUnits: packScrapUnits + procScrapUnits,
        notes: procYield === null
          ? "No batch output recorded in the reporting window."
          : `Processing yield ${procYield.toFixed(1)}% over ${procBatches.length} batch(es) in the last ${WINDOW_DAYS} days.`,
      },

      costAnalysis: {
        bulkFormulationCostUSD: Number(bulkCost.toFixed(2)),
        bulkCostPerUnit: procActualVolume > 0 && bulkCost > 0 ? `${money(bulkCost / procActualVolume, 2)} / unit` : "N/A",
        packagingConversionCostUSD: Number(packConvCost.toFixed(2)),
        packagingCostPerUnit: packActualUnits > 0 && packConvCost > 0 ? `${money(packConvCost / packActualUnits, 2)} / unit` : "N/A",
        totalManufacturingCostUSD: Number(mtd.total.toFixed(2)),
        standardBudgetUSD: Number(mtd.standard.toFixed(2)),
        netVarianceUSD: Number(netVariance.toFixed(2)),
        varianceStatus: !hasStandard
          ? "No standard cost configured"
          : `${netVariance > 0 ? "Unfavorable" : "Favorable"} (${signedMoney(netVariance)}, ${((netVariance / mtd.standard) * 100).toFixed(1)}%)`,
        missingInputs: mtd.missingInputs,
        costBreakdown: [
          { category: "Raw materials consumed", department: "Processing", actual: money(mtd.raw), standard: mtd.materialStandard > 0 ? money(mtd.materialStandard) : "N/A", variance: mtd.materialStandard > 0 ? signedMoney(mtd.raw + mtd.packaging - mtd.materialStandard) : "N/A", driver: "Issued quantity x component standard cost vs BOM" },
          { category: "Packaging materials consumed", department: "Packaging", actual: money(mtd.packaging), standard: "N/A", variance: "N/A", driver: "Issued quantity x component standard cost" },
          { category: "Direct labour", department: "Operations", actual: money(mtd.labour), standard: "N/A", variance: "N/A", driver: `${mtd.labourHours.toFixed(1)} recorded labour hours` },
          { category: "Machine time", department: "Operations", actual: money(mtd.machine), standard: "N/A", variance: "N/A", driver: `${mtd.machineHours.toFixed(1)} recorded equipment hours` },
          { category: "Scrap", department: "Operations", actual: money(mtd.scrap), standard: "N/A", variance: "N/A", driver: "Scrapped units x product standard cost" },
        ],
      },

      labourHbPacing: {
        processingHb: { targetPerHour: procHbTarget, actualPerHour: procHbActual, delta: procHbActual - procHbTarget, pacingPercent: round(procHbPacing), status: procHbPacing === null ? "No data" : procHbActual >= procHbTarget ? "Ahead" : "Behind Pace" },
        packagingHb: { targetPerHour: packHbTarget, actualPerHour: packHbActual, delta: packHbActual - packHbTarget, pacingPercent: round(packHbPacing), status: packHbPacing === null ? "No data" : packHbActual >= packHbTarget ? "Ahead" : "Behind Pace" },
        totalOperationsHb: {
          combinedTargetPerHour: totalHbTarget,
          combinedActualPerHour: totalHbActual,
          netDelta: totalHbActual - totalHbTarget,
          shiftPacingPercent: round(shiftPacing),
          eodProjection: shiftPacing === null ? "No hour-by-hour data logged" : `${shiftPacing.toFixed(1)}% attainment pace`,
        },
        recentHours: hbRows.slice(-5).map((r) => ({
          hour: r.hour_window,
          target: num(r.target_units),
          actual: num(r.actual_units),
          delta: num(r.delta),
          varianceReason: r.variance_reason || "",
        })),
      },

      plants: plantsPortfolio,
      activePlantsCount: plantsPortfolio.length,
      topLosses,
      strategicRisks,
      aiRoutingRecommendation: null,
      lastSyncedAt: new Date().toISOString(),
    };
  }

  async syncDashboardData(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const summary = await this.getDashboardSummary(tId);
    await this.writeAudit(tId, userId, "EXECUTIVE_DASHBOARD_REFRESH", "executive_dashboard", null, { attainment: summary.productionAttainment });
    return {
      success: true,
      syncedAt: summary.lastSyncedAt,
      summary,
      message: "Executive figures recalculated from the latest MaintenX records.",
    };
  }

  async exportBoardReport(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const summary = await this.getDashboardSummary(tId, input?.plantId);
    const audit = await this.writeAudit(tId, userId, "EXECUTIVE_BOARD_REPORT_EXPORT", "executive_dashboard", null, { plantId: input?.plantId || "ALL" });
    return {
      success: true,
      reportId: audit?.id,
      generatedAt: audit?.created_at || new Date().toISOString(),
      generatedBy: userId,
      report: summary,
      message: "Board report data compiled from live records.",
    };
  }

  async approveAiRecommendation(_tenantId: string, _input: any, _userId: string): Promise<{ success: boolean; message: string }> {
    throw new ValidationError("No AI recommendation is pending approval. Recommendations are not generated for this company yet.");
  }

  // ---------------------------------------------------------------------------
  // Enterprise / multi-plant
  // ---------------------------------------------------------------------------
  async getMultiPlantKpis(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const plants = await this.tenantPlants(tId);
    if (!plants.length) return { avgOee: "N/A", avgFpy: "N/A", labourEfficiency: "N/A", plants: [] };

    const { orders, batches } = await this.operationsData(tId, null);
    const lines = await q(`SELECT plant_id, COUNT(*) AS c FROM production_lines WHERE tenant_id = $1 GROUP BY plant_id`, [tId]);
    const fpyRows = await q(
      `SELECT b.plant_id,
              COUNT(*) FILTER (WHERE r.disposition = 'RELEASED' AND NOT EXISTS (SELECT 1 FROM quality_holds h WHERE h.batch_id = b.id)) AS first_pass,
              COUNT(*) AS decided
         FROM batches b JOIN qa_releases r ON r.batch_id = b.id
        WHERE b.tenant_id = $1 AND r.released_at >= NOW() - ($2 || ' days')::interval
        GROUP BY b.plant_id`,
      [tId, WINDOW_DAYS]
    );
    const labour = await q(
      `SELECT plant_id, SUM(assigned) AS assigned, SUM(required) AS required FROM labour_allocations WHERE tenant_id = $1 GROUP BY plant_id`,
      [tId]
    ).catch(() => []);
    const audits = await q(
      `SELECT DISTINCT ON (new_values->>'plantId') new_values->>'plantId' AS plant_id, created_at, new_values->>'auditType' AS audit_type
         FROM audit_logs WHERE tenant_id = $1 AND action = 'PLANT_AUDIT_INITIATED'
        ORDER BY new_values->>'plantId', created_at DESC`,
      [tId]
    );

    const plantList = plants.map((p) => {
      const pOrders = orders.filter((o) => o.plant_id === p.id);
      const pBatches = batches.filter((b) => b.plant_id === p.id);
      const packOrders = pOrders.filter((o) => String(o.order_type || "").toUpperCase() === "PACKAGING");
      const target = packOrders.reduce((s, o) => s + num(o.target_quantity), 0) + pBatches.reduce((s, b) => s + num(b.target_volume), 0);
      const actual = packOrders.reduce((s, o) => s + num(o.produced_quantity), 0) + pBatches.reduce((s, b) => s + num(b.actual_volume), 0);
      const attainment = ratioPct(actual, target);
      const f = fpyRows.find((r) => r.plant_id === p.id);
      const fpy = f ? ratioPct(num(f.first_pass), num(f.decided)) : null;
      const l = labour.find((r: Row) => String(r.plant_id) === String(p.id));
      const labourPct = l ? ratioPct(num(l.assigned), num(l.required)) : null;
      const runHours = this.runMinutes(pOrders) / 60;
      const produced = pOrders.reduce((s, o) => s + num(o.produced_quantity), 0);
      const audit = audits.find((a) => a.plant_id === p.id);
      return {
        id: p.id,
        plant: p.name,
        name: p.name,
        code: p.code,
        location: [p.city, p.state].filter(Boolean).join(", ") || "N/A",
        linesCount: num(lines.find((x) => x.plant_id === p.id)?.c),
        attainment: attainment === null ? null : Number(attainment.toFixed(1)),
        oee: "N/A",
        fpy: pct(fpy),
        throughput: runHours > 0 ? `${Math.round(produced / runHours).toLocaleString()}/hr` : "N/A",
        labor: pct(labourPct),
        status: attainment === null ? "No Data" : attainment >= 85 ? "Optimal" : "Attention Required",
        lastAudit: audit ? new Date(audit.created_at).toISOString().slice(0, 10) : "Never",
        auditStatus: audit ? `Initiated (${audit.audit_type || "Performance"})` : "No audit recorded",
      };
    });

    const avg = (vals: (number | null)[]) => {
      const v = vals.filter((x): x is number => x !== null && Number.isFinite(x));
      return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
    };
    return {
      avgOee: "N/A",
      avgFpy: pct(avg(plantList.map((p) => (p.fpy === "N/A" ? null : parseFloat(p.fpy))))),
      labourEfficiency: pct(avg(plantList.map((p) => (p.labor === "N/A" ? null : parseFloat(p.labor))))),
      plants: plantList,
    };
  }

  async initiatePlantAudit(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    if (!input?.plantId || !isValidUuid(input.plantId)) throw new ValidationError("Select the plant to audit.");
    const plant = (await q(`SELECT id, name FROM plants WHERE id = $1 AND tenant_id = $2`, [input.plantId, tId]))[0];
    if (!plant) throw new NotFoundError(`Plant '${input.plantId}' not found for this company`);
    const leadAuditor = String(input.leadAuditor || "").trim();
    if (!leadAuditor) throw new ValidationError("Lead auditor is required.");
    const auditDate = input.auditDate || new Date().toISOString().slice(0, 10);
    const audit = await this.writeAudit(tId, userId, "PLANT_AUDIT_INITIATED", "plant", plant.id, {
      plantId: plant.id,
      plantName: plant.name,
      leadAuditor,
      auditDate,
      auditType: input.auditType || "Performance",
      notes: input.notes || null,
    });
    return {
      success: true,
      auditId: audit?.id,
      plantId: plant.id,
      plantName: plant.name,
      leadAuditor,
      auditDate,
      auditStatus: "Audit In Progress",
      message: `Audit for ${plant.name} recorded.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Finance
  // ---------------------------------------------------------------------------
  async getManufacturingCosts(tenantId: string, batchId?: string) {
    const tId = requireTenantId(tenantId);
    const rows = await q(
      `SELECT b.id, b.batch_number, s.name AS sku_name
         FROM batches b LEFT JOIN skus s ON s.id = b.sku_id
        WHERE b.tenant_id = $1 ORDER BY b.created_at DESC LIMIT 100`,
      [tId]
    );
    const empty = { material: "$0.00", packaging: "$0.00", labour: "$0.00", machineTime: "$0.00", overhead: "$0.00", scrapRecovery: "$0.00", total: "$0.00", standard: "N/A", variance: "N/A", status: "NO_DATA" };
    if (!rows.length) return { batches: [], current: empty, breakdown: [], missingInputs: [] };

    const target = rows.find((r) => r.batch_number === batchId || r.id === batchId) || rows[0];
    const c = await this.calculateActualProductionCost(tId, target.batch_number);
    const current = {
      material: money(c.rawMaterialCost, 2),
      packaging: money(c.packagingCost, 2),
      labour: money(c.labourCost, 2),
      machineTime: money(c.machineCost, 2),
      overhead: money(c.overheadCost, 2),
      scrapRecovery: money(c.scrapCost, 2),
      total: money(c.totalActualCost, 2),
      standard: c.standardCostTarget > 0 ? money(c.standardCostTarget, 2) : "N/A",
      variance: c.standardCostTarget > 0 ? signedMoney(c.varianceAmount, 2) : "N/A",
      status: c.status,
    };
    return {
      batches: rows.map((r) => ({ id: r.batch_number, name: `${r.batch_number}${r.sku_name ? ` (${r.sku_name})` : ""}` })),
      selectedBatch: target.batch_number,
      current,
      missingInputs: c.missingInputs,
      breakdown: [
        { label: "Raw Materials", value: current.material, desc: "Quantity issued to the order x component standard cost" },
        { label: "Packaging Materials", value: current.packaging, desc: "Packaging issued to the order x component standard cost" },
        { label: "Direct Labour Cost", value: current.labour, desc: `${c.labourHours} h recorded x line labour rate` },
        { label: "Machine Time / Utilities", value: current.machineTime, desc: `${c.machineHours} h recorded x work-centre rate` },
        { label: "Overhead Contribution", value: current.overhead, desc: "Overhead allocation is not configured" },
        { label: "Scrap", value: current.scrapRecovery, desc: `${c.scrapUnits} scrapped units x product standard cost` },
      ],
    };
  }

  private async varianceSummary(tenantId: string) {
    const mtd = await this.monthToDateCosts(tenantId, null);
    const materialActual = mtd.raw + mtd.packaging;
    const materialVar = mtd.materialStandard > 0 ? materialActual - mtd.materialStandard : null;
    const labourStdCost = mtd.costs.reduce((s: number, c: any) => s + (c.labourStandardHours !== null ? num(c.labourStandardHours) * num(c.labourRate) : 0), 0);
    const labourVar = labourStdCost > 0 ? mtd.labour - labourStdCost : null;
    const netVar = mtd.standard > 0 ? mtd.total - mtd.standard : null;
    return { mtd, materialActual, materialVar, labourStdCost, labourVar, netVar };
  }

  async getCostVariance(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const v = await this.varianceSummary(tId);
    return {
      totalCostVariance: signedMoney(v.netVar),
      materialYieldVariance: signedMoney(v.materialVar),
      labourVariance: signedMoney(v.labourVar),
      batchesCosted: v.mtd.count,
      missingInputs: v.mtd.missingInputs,
      breakdown: v.mtd.count === 0 ? [] : [
        { dept: "Materials (processing & packaging)", variance: signedMoney(v.materialVar), cause: v.materialVar === null ? "No BOM standard cost available" : "Issued materials vs BOM standard for actual output" },
        { dept: "Direct labour", variance: signedMoney(v.labourVar), cause: v.labourVar === null ? "No labour standard or rate configured" : "Recorded hours vs labour standard" },
        { dept: "Total vs product standard cost", variance: signedMoney(v.netVar), cause: v.netVar === null ? "No product standard cost configured" : `${v.mtd.count} batch(es) this month` },
      ],
    };
  }

  async validateVarianceTargets(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const v = await this.varianceSummary(tId);
    const over = [v.materialVar, v.labourVar].filter((x) => x !== null && (x as number) > 0).length;
    const audit = await this.writeAudit(tId, userId, "COST_VARIANCE_VALIDATED", "cost_variance", null, {
      totalVariance: v.netVar, materialVariance: v.materialVar, labourVariance: v.labourVar, batches: v.mtd.count,
    });
    return {
      success: true,
      validationId: audit?.id,
      validatedAt: audit?.created_at,
      totalVariance: signedMoney(v.netVar),
      departmentsOverTarget: over,
      missingInputs: v.mtd.missingInputs,
      message: v.mtd.count === 0 ? "No batches produced this month to validate." : `Variance checked for ${v.mtd.count} batch(es).`,
    };
  }

  private async materialRates(tenantId: string) {
    const rows = await q(
      `SELECT s.id, s.sku_code, s.name, s.category, s.standard_cost
         FROM skus s WHERE s.tenant_id = $1
          AND (UPPER(COALESCE(s.category,'')) LIKE '%RAW%' OR UPPER(COALESCE(s.category,'')) LIKE '%PACK%' OR UPPER(COALESCE(s.category,'')) LIKE '%INGREDIENT%')
        ORDER BY s.name LIMIT 50`,
      [tenantId]
    );
    return rows.map((s) => ({
      item: `${s.name} (${s.sku_code})`,
      category: s.category,
      stdPrice: num(s.standard_cost) > 0 ? money(num(s.standard_cost), 2) : "Not set",
      actPrice: "N/A",
      status: num(s.standard_cost) > 0 ? "Standard set" : "Standard cost missing",
    }));
  }

  async getMaterialCosts(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const v = await this.varianceSummary(tId);
    return {
      materialCostMtd: money(v.mtd.raw),
      stdTarget: v.mtd.materialStandard > 0 ? money(v.mtd.materialStandard) : "N/A",
      yieldLossAllocation: v.materialVar === null ? "N/A" : money(Math.max(0, v.materialVar)),
      packagingCostMtd: money(v.mtd.packaging),
      packagingStdTarget: "N/A",
      missingInputs: v.mtd.missingInputs,
      rates: await this.materialRates(tId),
    };
  }

  async updateContractRates(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const lead = String(input?.lead || "").trim();
    if (!lead) throw new ValidationError("Purchasing lead is required.");
    const adj = Number(input?.adjustmentPct);
    if (!Number.isFinite(adj)) throw new ValidationError("Rate adjustment percentage must be a number.");
    // Standard costs are master data; the executive records the agreed contract change for master-data owners.
    const audit = await this.writeAudit(tId, userId, "CONTRACT_RATE_CHANGE_RECORDED", "material_contract", null, {
      vendor: input?.vendor || null,
      model: input?.model || null,
      adjustmentPct: adj,
      effectiveDate: input?.effectiveDate || null,
      lead,
      categories: input?.categories || null,
      notes: input?.notes || null,
    });
    return {
      success: true,
      recordId: audit?.id,
      updatedAt: audit?.created_at,
      rates: await this.materialRates(tId),
      message: "Contract rate change recorded. Standard costs are updated in Master Data.",
    };
  }

  async getLabourCosts(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const v = await this.varianceSummary(tId);
    const stdHours = v.mtd.costs.reduce((s: number, c: any) => s + num(c.labourStandardHours), 0);
    const standards = await q(
      `SELECT line_name, line_id, standard_crew, direct_cost_per_hour, std_labor_hours_per_1k_units FROM labour_standards WHERE tenant_id = $1 ORDER BY line_name`,
      [tId]
    );
    return {
      totalLaborCostMtd: money(v.mtd.labour),
      stdTarget: v.labourStdCost > 0 ? money(v.labourStdCost) : "N/A",
      laborEfficiency: v.mtd.labourHours > 0 && stdHours > 0 ? pct((stdHours / v.mtd.labourHours) * 100) : "N/A",
      overtimePremiums: "N/A",
      recordedHours: Number(v.mtd.labourHours.toFixed(2)),
      rates: standards.map((s) => ({
        role: `${s.line_name || "Line"} crew (${num(s.standard_crew)})`,
        stdRate: s.direct_cost_per_hour ? `${String(s.direct_cost_per_hour).startsWith("$") ? "" : "$"}${s.direct_cost_per_hour}/hr` : "Not set",
        actRate: "N/A",
        variance: "N/A",
        status: s.direct_cost_per_hour ? "Standard set" : "Rate missing",
      })),
    };
  }

  async auditLabourAllocation(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const labour = await this.getLabourCosts(tId);
    const audit = await this.writeAudit(tId, userId, "LABOUR_COST_AUDIT", "labour_cost", null, { ...labour, notes: input?.notes || null });
    return { success: true, auditedAt: audit?.created_at, reportId: audit?.id, result: labour, message: "Labour cost audit recorded." };
  }

  async getMachineCosts(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const v = await this.varianceSummary(tId);
    const centers = await q(
      `SELECT code, name, category, hourly_rate FROM work_centers WHERE tenant_id = $1 ORDER BY name LIMIT 50`,
      [tId]
    );
    return {
      machineCostMtd: money(v.mtd.machine),
      stdTarget: "N/A",
      electricitySteam: "N/A",
      toolingAmortization: "N/A",
      recordedHours: Number(v.mtd.machineHours.toFixed(2)),
      rates: centers.map((c) => ({
        machine: `${c.name} (${c.code})`,
        stdRate: num(c.hourly_rate) > 0 ? `${money(num(c.hourly_rate), 2)}/hr` : "Not set",
        actRate: "N/A",
        utility: c.category || "N/A",
        status: num(c.hourly_rate) > 0 ? "Rate set" : "Rate missing",
      })),
    };
  }

  async auditMachineEfficiency(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const machine = await this.getMachineCosts(tId);
    const audit = await this.writeAudit(tId, userId, "MACHINE_COST_AUDIT", "machine_cost", null, { ...machine, notes: input?.notes || null });
    return { success: true, auditedAt: audit?.created_at, reportId: audit?.id, result: machine, message: "Machine cost audit recorded." };
  }

  private async scrapEvents(tenantId: string): Promise<Row[]> {
    const scrapOrders = await q(
      `SELECT o.id, o.order_number, o.order_type, o.scrap_quantity, o.updated_at, s.standard_cost
         FROM production_orders o LEFT JOIN skus s ON s.id = o.sku_id
        WHERE o.tenant_id = $1 AND o.scrap_quantity > 0 AND o.updated_at >= date_trunc('month', NOW())
        ORDER BY o.updated_at DESC LIMIT 50`,
      [tenantId]
    );
    const qaDispositions = await q(
      `SELECT r.id, r.disposition, r.released_at, b.batch_number, b.actual_volume, s.standard_cost
         FROM qa_releases r JOIN batches b ON b.id = r.batch_id LEFT JOIN skus s ON s.id = b.sku_id
        WHERE r.tenant_id = $1 AND r.disposition IN ('REJECTED', 'REWORK') AND r.released_at >= date_trunc('month', NOW())
        ORDER BY r.released_at DESC LIMIT 50`,
      [tenantId]
    );
    const reviewed = await q(
      `SELECT new_values->>'eventId' AS event_id FROM audit_logs WHERE tenant_id = $1 AND action = 'SCRAP_EVENT_AUDITED'`,
      [tenantId]
    );
    const reviewedIds = new Set(reviewed.map((r) => r.event_id));
    const events: Row[] = [
      ...scrapOrders.map((o) => ({
        id: `SCR-${o.order_number}`,
        type: "SCRAP",
        batch: o.order_number,
        costValue: num(o.scrap_quantity) * num(o.standard_cost),
        reason: `${num(o.scrap_quantity)} units scrapped`,
        department: String(o.order_type || "").toUpperCase() === "PACKAGING" ? "Packaging" : "Processing",
      })),
      ...qaDispositions.map((r) => ({
        id: `QA-${r.batch_number}`,
        type: r.disposition === "REWORK" ? "REWORK" : "SCRAP",
        batch: r.batch_number,
        costValue: num(r.actual_volume) * num(r.standard_cost),
        reason: `QA disposition ${r.disposition}`,
        department: "Quality",
      })),
    ];
    return events.map((e) => ({
      ...e,
      cost: num(e.costValue) > 0 ? money(e.costValue) : "N/A",
      status: reviewedIds.has(e.id) ? "Audited & Verified" : "Open",
      loggedBy: "",
    }));
  }

  async getScrapReworkCosts(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const events = await this.scrapEvents(tId);
    const scrapCost = events.filter((e) => e.type === "SCRAP").reduce((s, e) => s + num(e.costValue), 0);
    const reworkCost = events.filter((e) => e.type === "REWORK").reduce((s, e) => s + num(e.costValue), 0);
    const out = (await q(
      `SELECT COALESCE(SUM(produced_quantity),0) AS produced, COALESCE(SUM(scrap_quantity),0) AS scrap
         FROM production_orders WHERE tenant_id = $1 AND updated_at >= date_trunc('month', NOW())`,
      [tId]
    ))[0];
    return {
      scrapCostMtd: money(scrapCost),
      scrapTarget: "Not set",
      reworkCostMtd: money(reworkCost),
      reworkTarget: "Not set",
      yieldLossMargin: pct(ratioPct(num(out?.scrap), num(out?.produced) + num(out?.scrap))),
      yieldLimit: "Not set",
      events: events.map(({ costValue, ...e }) => e),
    };
  }

  async auditScrapEvent(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const events = await this.scrapEvents(tId);
    const event = events.find((e) => e.id === input?.eventId);
    if (!event) throw new NotFoundError(`Scrap/rework event '${input?.eventId || ""}' not found for this company`);
    const audit = await this.writeAudit(tId, userId, "SCRAP_EVENT_AUDITED", "scrap_event", null, { eventId: event.id, batch: event.batch, notes: input?.notes || input?.comments || null });
    const refreshed = await this.scrapEvents(tId);
    return {
      success: true,
      eventId: event.id,
      auditId: audit?.id,
      auditedAt: audit?.created_at,
      events: refreshed.map(({ costValue, ...e }) => e),
      message: `Scrap/rework event ${event.id} audited.`,
    };
  }

  private async tenantCiProjects(tenantId: string) {
    return q(
      `SELECT id, name, status, benefit_status, projected_savings_annual, realized_savings_ytd, plant_id
         FROM ci_projects
        WHERE tenant_id = $1 OR (tenant_id IS NULL AND plant_id IN (SELECT id::text FROM plants WHERE tenant_id = $1))
        ORDER BY created_at DESC`,
      [tenantId]
    );
  }

  async getCiSavings(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const projects = await this.tenantCiProjects(tId);
    const projected = projects.reduce((s, p) => s + num(p.projected_savings_annual), 0);
    const realized = projects.reduce((s, p) => s + num(p.realized_savings_ytd), 0);
    return {
      totalYtdSavings: money(realized),
      projectedCiSavings: money(projected),
      benefitsVerified: pct(ratioPct(realized, projected)),
      projects: projects.map((p) => ({
        id: p.id,
        title: p.name,
        projected: money(num(p.projected_savings_annual)),
        actual: money(num(p.realized_savings_ytd)),
        status: p.benefit_status === "Verified & Locked" ? "Verified" : "Pending Verification",
      })),
    };
  }

  async verifyCiProjectSavings(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    if (!input?.projectId) throw new ValidationError("Project is required.");
    const project = (await this.tenantCiProjects(tId)).find((p) => p.id === input.projectId);
    if (!project) throw new NotFoundError(`CI project '${input.projectId}' not found for this company`);
    if (!(num(project.realized_savings_ytd) > 0)) throw new ValidationError("Record realised savings for this project before verifying them.");
    await pool.query(
      `UPDATE ci_projects SET benefit_status = 'Verified & Locked', locked_by = $2, locked_at = NOW() WHERE id = $1 AND tenant_id = $3::uuid`,
      [project.id, userId && isValidUuid(userId) ? userId : null, tId]
    );
    await this.writeAudit(tId, userId, "CI_SAVINGS_VERIFIED", "ci_project", null, { projectId: project.id, realized: num(project.realized_savings_ytd) });
    const refreshed = await this.getCiSavings(tId);
    return { success: true, projectId: project.id, verifiedAt: new Date().toISOString(), projects: refreshed.projects, message: `Savings verified for ${project.name}.` };
  }

  // ---------------------------------------------------------------------------
  // Business performance
  // ---------------------------------------------------------------------------
  private async periodMetrics(tenantId: string, fromDays: number, toDays: number) {
    const range = [tenantId, fromDays, toDays];
    const prod = (await q(
      `SELECT COALESCE(SUM(target_volume),0) AS target, COALESCE(SUM(actual_volume),0) AS actual
         FROM batches WHERE tenant_id = $1
          AND COALESCE(completed_at, created_at) >= NOW() - ($2 || ' days')::interval
          AND COALESCE(completed_at, created_at) <  NOW() - ($3 || ' days')::interval`,
      range
    ))[0];
    const fpy = (await q(
      `SELECT COUNT(*) FILTER (WHERE r.disposition = 'RELEASED' AND NOT EXISTS (SELECT 1 FROM quality_holds h WHERE h.batch_id = r.batch_id)) AS fp, COUNT(*) AS n
         FROM qa_releases r WHERE r.tenant_id = $1
          AND r.released_at >= NOW() - ($2 || ' days')::interval AND r.released_at < NOW() - ($3 || ' days')::interval`,
      range
    ))[0];
    const demand = (await q(
      `SELECT COALESCE(SUM(quantity),0) AS qty FROM customer_orders WHERE tenant_id = $1
          AND created_at >= NOW() - ($2 || ' days')::interval AND created_at < NOW() - ($3 || ' days')::interval`,
      range
    ))[0];
    return {
      yield: ratioPct(num(prod?.actual), num(prod?.target)),
      fpy: ratioPct(num(fpy?.fp), num(fpy?.n)),
      demand: num(demand?.qty),
    };
  }

  async getBusinessTrends(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const cur = await this.periodMetrics(tId, WINDOW_DAYS, 0);
    const prev = await this.periodMetrics(tId, WINDOW_DAYS * 2, WINDOW_DAYS);
    const change = (a: number | null, b: number | null, isPct: boolean) => {
      if (a === null || b === null) return null;
      if (isPct) return a - b;
      return b > 0 ? ((a - b) / b) * 100 : null;
    };
    const fmtChange = (c: number | null, unit: string) => (c === null ? "N/A" : `${c >= 0 ? "+" : ""}${c.toFixed(1)}${unit}`);
    const impact = (c: number | null) => (c === null ? "N/A" : c >= 0 ? "Positive" : "Negative");
    const yieldChange = change(cur.yield, prev.yield, true);
    const fpyChange = change(cur.fpy, prev.fpy, true);
    const demandChange = change(cur.demand, prev.demand, false);
    return {
      oeeTrend30d: "N/A",
      costVarianceTrend: "N/A",
      demandGrowthTrend: fmtChange(demandChange, "%"),
      trends: [
        { metric: "Processing Yield", current: pct(cur.yield), predicted30d: "N/A", change: fmtChange(yieldChange, " pts"), impact: impact(yieldChange) },
        { metric: "First Pass Yield (FPY)", current: pct(cur.fpy), predicted30d: "N/A", change: fmtChange(fpyChange, " pts"), impact: impact(fpyChange) },
        { metric: "Customer Demand (units)", current: cur.demand.toLocaleString(), predicted30d: "N/A", change: fmtChange(demandChange, "%"), impact: impact(demandChange) },
      ],
    };
  }

  async simulateBusinessTrends(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const trends = await this.getBusinessTrends(tId);
    await this.writeAudit(tId, userId, "BUSINESS_TRENDS_RECALCULATED", "business_trends", null, {});
    return {
      success: true,
      simulatedAt: new Date().toISOString(),
      confidence: "N/A",
      trends,
      message: "No forecasting model is configured; trends were recalculated from the last two 30-day periods.",
    };
  }

  async getCustomerDemand(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const open = await q(
      `SELECT c.order_number, c.customer_name, c.quantity, c.uom, c.requested_date, c.status, c.sku_id, s.name AS sku_name
         FROM customer_orders c LEFT JOIN skus s ON s.id = c.sku_id
        WHERE c.tenant_id = $1 AND UPPER(COALESCE(c.status,'')) NOT IN ('FULFILLED','CANCELLED','CLOSED','DELIVERED')
        ORDER BY c.requested_date ASC NULLS LAST`,
      [tId]
    );
    const stock = await q(
      `SELECT sku_id, COALESCE(SUM(current_quantity - reserved_quantity),0) AS available
         FROM inventory_lots WHERE tenant_id = $1 AND lot_type = 'FINISHED_GOOD' AND status = 'RELEASED'
          AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE) GROUP BY sku_id`,
      [tId]
    );
    const totalBacklog = open.reduce((s, o) => s + num(o.quantity), 0);
    const weekQty = open.filter((o) => o.requested_date && new Date(o.requested_date).getTime() <= Date.now() + 7 * 864e5).reduce((s, o) => s + num(o.quantity), 0);
    let covered = 0;
    const bySku = new Map<string, number>();
    for (const o of open) bySku.set(o.sku_id, (bySku.get(o.sku_id) || 0) + num(o.quantity));
    for (const [sku, qty] of bySku) covered += Math.min(qty, num(stock.find((x) => x.sku_id === sku)?.available));
    const uom = open[0]?.uom || "Units";
    return {
      totalBacklog: `${totalBacklog.toLocaleString()} ${uom}`,
      incomingDemandWeek: `${weekQty.toLocaleString()} ${uom}`,
      demandCoverage: pct(ratioPct(covered, totalBacklog)),
      backlog: open.slice(0, 50).map((o) => ({
        customer: o.customer_name,
        orderNumber: o.order_number,
        product: o.sku_name || "N/A",
        qty: `${num(o.quantity).toLocaleString()} ${o.uom || ""}`.trim(),
        due: o.requested_date ? new Date(o.requested_date).toISOString().slice(0, 10) : "N/A",
        status: o.status,
      })),
    };
  }

  async syncCustomerDemand(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const demand = await this.getCustomerDemand(tId);
    await this.writeAudit(tId, userId, "CUSTOMER_DEMAND_REFRESH", "customer_orders", null, { openOrders: demand.backlog.length });
    return {
      success: true,
      syncedAt: new Date().toISOString(),
      syncedOrdersCount: demand.backlog.length,
      demand,
      message: "Demand recalculated from customer orders in MaintenX (no external ERP is connected).",
    };
  }

  private async dispatchedShipments(tenantId: string) {
    return q(
      `SELECT sh.shipment_number, sh.customer_name, sh.carrier, sh.status, sh.destination, sh.dispatch_date, sh.quantity,
              co.requested_date, co.quantity AS ordered_qty, co.created_at AS order_created,
              (sh.dispatch_date IS NOT NULL AND co.requested_date IS NOT NULL AND sh.dispatch_date::date <= co.requested_date::date) AS on_time,
              (sh.dispatch_date IS NULL AND co.requested_date IS NOT NULL AND co.requested_date::date < CURRENT_DATE) AS overdue_open,
              GREATEST(0, sh.dispatch_date::date - co.created_at::date) AS lead_days
         FROM shipment_orders sh
         LEFT JOIN customer_orders co ON co.tenant_id = sh.tenant_id AND co.order_number = sh.order_number
        WHERE sh.tenant_id = $1 AND sh.created_at >= NOW() - ($2 || ' days')::interval
        ORDER BY sh.created_at DESC`,
      [tenantId, WINDOW_DAYS * 3]
    );
  }

  async getServiceLevel(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const rows = (await this.dispatchedShipments(tId)).filter((r) => r.dispatch_date && r.requested_date);
    const onTime = (r: Row) => r.on_time === true;
    const parseQty = (v: any) => num(String(v ?? "").match(/[\d.]+/)?.[0]);
    const inFull = (r: Row) => parseQty(r.quantity) >= num(r.ordered_qty);
    const otif = ratioPct(rows.filter((r) => onTime(r) && inFull(r)).length, rows.length);
    const shipped = rows.reduce((s, r) => s + parseQty(r.quantity), 0);
    const ordered = rows.reduce((s, r) => s + num(r.ordered_qty), 0);
    const leadDays = rows.length ? rows.reduce((s, r) => s + num(r.lead_days), 0) / rows.length : null;
    const byCustomer = new Map<string, Row[]>();
    for (const r of rows) byCustomer.set(r.customer_name || "Unknown", [...(byCustomer.get(r.customer_name || "Unknown") || []), r]);
    return {
      otifRate: pct(otif),
      orderFillRate: pct(ratioPct(Math.min(shipped, ordered), ordered)),
      leadTimeDays: leadDays === null ? "N/A" : `${leadDays.toFixed(1)} Days`,
      slaExcursions: rows.filter((r) => !onTime(r)).length,
      serviceMetrics: Array.from(byCustomer.entries()).map(([customer, list]) => {
        const a = ratioPct(list.filter(onTime).length, list.length);
        return { customer, targetSla: "Not set", actualSla: pct(a), status: a === null ? "No data" : a >= 95 ? "Optimal" : "At Risk" };
      }),
    };
  }

  async getShipmentPerformance(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const rows = await this.dispatchedShipments(tId);
    const dispatched = rows.filter((r) => r.dispatch_date);
    const withDue = dispatched.filter((r) => r.requested_date);
    const late = withDue.filter((r) => r.on_time !== true);
    const overdueOpen = rows.filter((r) => r.overdue_open === true);
    return {
      onTimeDispatches: pct(ratioPct(withDue.length - late.length, withDue.length)),
      delayedShipments: late.length + overdueOpen.length,
      carrierAttainment: pct(ratioPct(withDue.length - late.length, withDue.length)),
      shipments: rows.slice(0, 20).map((r) => {
        let eta = "Pending";
        if (r.dispatch_date && r.requested_date) eta = late.includes(r) ? "Late" : "On Time";
        else if (r.overdue_open === true) eta = "Overdue";
        return { id: r.shipment_number, destination: r.destination || r.customer_name || "N/A", carrier: r.carrier || "N/A", status: r.status, eta };
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Risk & opportunity
  // ---------------------------------------------------------------------------
  async getRisks(tenantId: string) {
    const tId = requireTenantId(tenantId);
    await this.ensureRiskTable();
    const stored = await q(
      `SELECT risk_code, title, probability, impact, owner, status FROM executive_risks WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [tId]
    );
    const risks = [
      ...(await this.derivedRisks(tId)).map((r) => ({ id: r.id, title: r.title, prob: r.prob, impact: r.impact, owner: r.owner, status: r.status, source: "LIVE_DATA", detail: r.desc })),
      ...stored.map((r) => ({ id: r.risk_code, title: r.title, prob: r.probability, impact: r.impact, owner: r.owner || "", status: r.status, source: "LOGGED" })),
    ];
    const mitigating = risks.filter((r) => r.status === "Mitigating").length;
    return {
      criticalCount: risks.filter((r) => r.impact === "Critical").length,
      openCount: risks.filter((r) => r.status === "Open").length,
      mitigationRate: pct(ratioPct(mitigating, risks.length), 0),
      risks,
    };
  }

  async addRisk(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const title = String(input?.title || "").trim();
    if (!title) throw new ValidationError("Risk title is required.");
    const levels = ["Low", "Medium", "High", "Critical"];
    const prob = levels.includes(input?.prob) ? input.prob : "Medium";
    const impact = levels.includes(input?.impact) ? input.impact : "High";
    await this.ensureRiskTable();
    const code = `RSK-${Date.now().toString(36).toUpperCase()}`;
    const [row] = await q(
      `INSERT INTO executive_risks (tenant_id, risk_code, title, probability, impact, owner, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING risk_code, title, probability, impact, owner, status`,
      [tId, code, title, prob, impact, input?.owner || null, userId && isValidUuid(userId) ? userId : null]
    );
    await this.writeAudit(tId, userId, "EXECUTIVE_RISK_LOGGED", "executive_risk", null, { riskCode: code, title });
    const risk = { id: row.risk_code, title: row.title, prob: row.probability, impact: row.impact, owner: row.owner || "", status: row.status, source: "LOGGED" };
    return { success: true, risk, message: `Risk ${code} logged.` };
  }

  async mitigateRisk(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const riskId = String(input?.riskId || "").trim();
    if (!riskId) throw new ValidationError("Risk is required.");
    if (riskId.startsWith("SYS-")) {
      throw new ValidationError("This risk is calculated from live records. Resolve the underlying records (holds, breakdowns, stock or orders) to clear it.");
    }
    const action = String(input?.action || "").trim();
    if (!action) throw new ValidationError("Describe the mitigation action.");
    await this.ensureRiskTable();
    const rows = await q(
      `UPDATE executive_risks SET status = 'Mitigating', mitigation_action = $3, mitigation_target_date = $4::date,
              mitigated_by = $5, mitigated_at = NOW(), updated_at = NOW()
        WHERE tenant_id = $1 AND risk_code = $2 RETURNING risk_code`,
      [tId, riskId, action, input?.targetDate || null, userId && isValidUuid(userId) ? userId : null]
    );
    if (!rows.length) throw new NotFoundError(`Risk '${riskId}' not found for this company`);
    await this.writeAudit(tId, userId, "EXECUTIVE_RISK_MITIGATION", "executive_risk", null, { riskCode: riskId, action, auditor: input?.auditor || null, department: input?.department || null });
    return { success: true, riskId, status: "Mitigating", actionTaken: action, message: `Mitigation recorded for ${riskId}.` };
  }

  async getOpportunities(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const projects = await this.tenantCiProjects(tId);
    const total = projects.reduce((s, p) => s + num(p.projected_savings_annual), 0);
    return {
      estAnnualizedSavings: money(total),
      implementationCosts: "N/A",
      avgPaybackPeriod: "N/A",
      opportunities: projects.map((p) => ({
        id: p.id,
        title: p.name,
        estSavings: money(num(p.projected_savings_annual)),
        costToImplement: "N/A",
        payback: "N/A",
        status: ["APPROVED", "COMPLETED", "IN_PROGRESS", "ACTIVE"].includes(String(p.status || "").toUpperCase()) ? "Approved" : "Proposed",
      })),
    };
  }

  async approveOpportunity(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    if (!input?.opportunityId) throw new ValidationError("Opportunity is required.");
    const project = (await this.tenantCiProjects(tId)).find((p) => p.id === input.opportunityId);
    if (!project) throw new NotFoundError(`Opportunity '${input.opportunityId}' not found for this company`);
    if (String(project.status || "").toUpperCase() === "COMPLETED") throw new ValidationError("This project is already completed.");
    await pool.query(`UPDATE ci_projects SET status = 'Approved' WHERE id = $1 AND tenant_id = $2::uuid`, [project.id, tId]);
    await this.writeAudit(tId, userId, "CI_OPPORTUNITY_APPROVED", "ci_project", null, { projectId: project.id, name: project.name });
    return { success: true, opportunityId: project.id, approvedAt: new Date().toISOString(), message: `Approved ${project.name}.` };
  }

  // ---------------------------------------------------------------------------
  // Briefing (rule-based summary of live data; no language model is used)
  // ---------------------------------------------------------------------------
  private async buildBriefing(tenantId: string) {
    const s: any = await this.getDashboardSummary(tenantId);
    const risks = await this.derivedRisks(tenantId);
    const parts = [
      `Production attainment over the last ${WINDOW_DAYS} days: ${s.productionAttainment} (${s.productionActualUnits} of ${s.productionTargetUnits} units).`,
      s.operationsSummary.processing.attainmentPercent !== null ? `Processing yield ${s.operationsSummary.processing.attainmentPercent}%.` : "No processing output recorded.",
      `Manufacturing cost month to date ${s.manufacturingCostMTD}${s.costVariance !== "N/A" ? ` (variance ${s.costVariance})` : ""}.`,
      s.fleetMTTR !== "N/A" ? `Mean time to repair ${s.fleetMTTR}.` : "No resolved breakdowns in the period.",
      risks.length ? `Open risks: ${risks.map((r) => r.title.toLowerCase()).join("; ")}.` : "No live risks flagged.",
    ];
    return parts.join(" ");
  }

  async getAiBriefing(tenantId: string) {
    const tId = requireTenantId(tenantId);
    return { briefingDate: new Date().toISOString().split("T")[0], source: "Rule-based summary of live data", briefingText: await this.buildBriefing(tId) };
  }

  async generateAiBriefing(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const briefingText = await this.buildBriefing(tId);
    await this.writeAudit(tId, userId, "EXECUTIVE_BRIEFING_GENERATED", "executive_briefing", null, {});
    return { success: true, generatedAt: new Date().toISOString(), briefingText, message: "Briefing regenerated from live data." };
  }

  // ---------------------------------------------------------------------------
  // Reports
  // ---------------------------------------------------------------------------
  async getReports(tenantId: string) {
    const tId = requireTenantId(tenantId);
    const exports = await q(
      `SELECT id, action, new_values, created_at FROM audit_logs
        WHERE tenant_id = $1 AND action IN ('EXECUTIVE_REPORT_EXPORT', 'EXECUTIVE_BOARD_REPORT_EXPORT')
        ORDER BY created_at DESC LIMIT 50`,
      [tId]
    );
    return {
      activeReportsCount: exports.length,
      dataFreshness: "Real-Time",
      auditCompliance: "N/A",
      scheduledDelivery: "Not scheduled",
      reports: exports.map((e) => ({
        id: e.id,
        name: e.action === "EXECUTIVE_BOARD_REPORT_EXPORT" ? "Executive Board Report" : `Report ${e.new_values?.reportId || ""}`.trim(),
        generatedAt: e.created_at,
      })),
    };
  }

  async exportReport(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const data = await this.getDashboardSummary(tId, input?.plantId);
    const audit = await this.writeAudit(tId, userId, "EXECUTIVE_REPORT_EXPORT", "executive_report", null, {
      reportId: input?.reportId || null,
      facilityScope: input?.facilityScope || null,
      reportingPeriod: input?.reportingPeriod || null,
      signatory: input?.signatory || null,
      format: input?.format || null,
    });
    return {
      success: true,
      reportId: input?.reportId || audit?.id,
      exportId: audit?.id,
      exportedAt: audit?.created_at,
      data,
      message: "Report data compiled from live records.",
    };
  }

  // ---------------------------------------------------------------------------
  // Notifications (this company; the user's own and company-wide ones)
  // ---------------------------------------------------------------------------
  async getNotifications(tenantId: string, userId?: string) {
    const tId = requireTenantId(tenantId);
    const rows = await q(
      `SELECT id, title, message, severity, is_read, link_url, created_at
         FROM notifications
        WHERE tenant_id = $1 AND (user_id IS NULL OR user_id = $2::uuid)
          AND (target_role IS NULL OR UPPER(target_role) IN ('EXECUTIVE', 'ALL'))
        ORDER BY created_at DESC LIMIT 50`,
      [tId, userId && isValidUuid(userId) ? userId : null]
    );
    return {
      unreadCount: rows.filter((n) => !n.is_read).length,
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.severity === "CRITICAL" ? "finance" : "system",
        read: n.is_read,
        title: n.title,
        msg: n.message,
        time: relativeTime(n.created_at),
        path: n.link_url || "/executive/dashboard",
      })),
    };
  }

  private async ownNotification(tenantId: string, id: any, userId?: string) {
    if (!id || !isValidUuid(id)) throw new ValidationError("Notification id is required.");
    const rows = await q(
      `SELECT id FROM notifications WHERE id = $1 AND tenant_id = $2 AND (user_id IS NULL OR user_id = $3::uuid)`,
      [id, tenantId, userId && isValidUuid(userId) ? userId : null]
    );
    if (!rows.length) throw new NotFoundError(`Notification '${id}' not found`);
    return rows[0].id;
  }

  async markNotificationRead(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const id = await this.ownNotification(tId, input?.id, userId);
    await pool.query(`UPDATE notifications SET is_read = TRUE WHERE id = $1 AND tenant_id = $2`, [id, tId]);
    return { success: true, notificationId: id, message: "Notification marked as read." };
  }

  async markAllNotificationsRead(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const r = await pool.query(
      `UPDATE notifications SET is_read = TRUE WHERE tenant_id = $1 AND (user_id IS NULL OR user_id = $2::uuid) AND is_read = FALSE`,
      [tId, userId && isValidUuid(userId) ? userId : null]
    );
    return { success: true, updated: r.rowCount, message: "All notifications marked as read." };
  }

  async deleteNotification(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const id = await this.ownNotification(tId, input?.id, userId);
    await pool.query(`DELETE FROM notifications WHERE id = $1 AND tenant_id = $2`, [id, tId]);
    return { success: true, notificationId: id, message: "Notification deleted." };
  }

  /** Deletes the user's own notifications; company-wide ones are only marked read (other users still need them). */
  async clearAllNotifications(tenantId: string, _input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    const uid = userId && isValidUuid(userId) ? userId : null;
    const deleted = uid ? (await pool.query(`DELETE FROM notifications WHERE tenant_id = $1 AND user_id = $2`, [tId, uid])).rowCount : 0;
    const marked = (await pool.query(`UPDATE notifications SET is_read = TRUE WHERE tenant_id = $1 AND user_id IS NULL AND is_read = FALSE`, [tId])).rowCount;
    return { success: true, deleted, markedRead: marked, message: "Your notifications were cleared." };
  }

  // ---------------------------------------------------------------------------
  // Profile (the signed-in user only)
  // ---------------------------------------------------------------------------
  async getProfile(tenantId: string, userId: string) {
    const tId = requireTenantId(tenantId);
    if (!userId || !isValidUuid(userId)) throw new ValidationError("User context is required.");
    const u = (await q(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.plant_location, u.shift, r.name AS role_name, p.name AS plant_name
         FROM users u LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN plants p ON p.id = u.plant_id
        WHERE u.id = $1 AND u.tenant_id = $2`,
      [userId, tId]
    ))[0];
    if (!u) throw new NotFoundError("User profile not found");
    return {
      email: u.email,
      phone: u.phone || "",
      plant: u.plant_location || u.plant_name || "All Plants",
      shift: u.shift || "",
      role: u.role_name || "Executive",
      name: `${u.first_name || ""} ${u.last_name || ""}`.trim(),
      employeeId: `EMP-${String(u.id).slice(0, 8).toUpperCase()}`,
      certifications: [],
    };
  }

  async updateProfile(tenantId: string, input: any, userId: string) {
    const tId = requireTenantId(tenantId);
    if (!userId || !isValidUuid(userId)) throw new ValidationError("User context is required.");
    const names = String(input?.name || "").trim().split(/\s+/).filter(Boolean);
    const r = await pool.query(
      `UPDATE users SET
          first_name = COALESCE($3, first_name),
          last_name = COALESCE($4, last_name),
          phone = COALESCE($5, phone),
          plant_location = COALESCE($6, plant_location),
          shift = COALESCE($7, shift),
          updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [
        userId,
        tId,
        names[0] || null,
        names.length > 1 ? names.slice(1).join(" ") : null,
        input?.phone || null,
        input?.plant || input?.plantLocation || null,
        input?.shift || null,
      ]
    );
    if (!r.rowCount) throw new NotFoundError("User profile not found");
    return { success: true, updatedProfile: await this.getProfile(tId, userId), message: "Profile updated." };
  }
}

export const executiveService = new ExecutiveService();
