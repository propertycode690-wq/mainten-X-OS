import { pool } from "../../config/database.js";

export type OeeResult = {
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  runMinutes: number;
  downtimeMinutes: number;
  produced: number;
  scrap: number;
};

/**
 * OEE from recorded production since `since`: Availability = (run - downtime) / run,
 * Performance = output / (rated line speed x operating time), Quality = good / (good + scrap).
 * A factor is null when its inputs are not recorded; OEE is null unless all three exist.
 * `plantId` must already be validated as belonging to the tenant (or be null for all plants).
 */
export async function computeOeeSince(tenantId: string, plantId: string | null, since: Date): Promise<{ total: OeeResult; lines: Array<OeeResult & { lineId: string; lineName: string | null }> }> {
  const orders = (await pool.query(
    `SELECT o.line_id, l.name AS line_name, o.actual_start, o.actual_end, o.produced_quantity, o.scrap_quantity, l.rated_speed_bph
       FROM production_orders o LEFT JOIN production_lines l ON l.id = o.line_id
      WHERE o.tenant_id = $1 AND ($2::text IS NULL OR o.plant_id::text = $2::text)
        AND o.actual_start IS NOT NULL AND COALESCE(o.actual_end, NOW()) >= $3`,
    [tenantId, plantId, since]
  )).rows;
  const dt = (await pool.query(
    `SELECT line_id, start_time, end_time FROM downtime_logs
      WHERE tenant_id = $1 AND ($2::text IS NULL OR plant_id::text = $2::text) AND COALESCE(end_time, NOW()) >= $3`,
    [tenantId, plantId, since]
  )).rows;

  type Acc = { run: number; down: number; good: number; scrap: number; ideal: number; idealKnown: boolean; lineName: string | null };
  const blank = (lineName: string | null = null): Acc => ({ run: 0, down: 0, good: 0, scrap: 0, ideal: 0, idealKnown: true, lineName });
  const total = blank();
  const perLine = new Map<string, Acc>();
  for (const o of orders) {
    const s = Math.max(new Date(o.actual_start).getTime(), since.getTime());
    const e = o.actual_end ? new Date(o.actual_end).getTime() : Date.now();
    const runMin = Math.max(0, (e - s) / 60000);
    const lineDown = dt.filter((d: any) => d.line_id === o.line_id).reduce((acc: number, d: any) => {
      const ds = Math.max(new Date(d.start_time).getTime(), s);
      const de = Math.min(d.end_time ? new Date(d.end_time).getTime() : Date.now(), e);
      return acc + Math.max(0, (de - ds) / 60000);
    }, 0);
    const down = Math.min(lineDown, runMin);
    const key = String(o.line_id || "");
    if (!perLine.has(key)) perLine.set(key, blank(o.line_name || null));
    for (const a of [total, perLine.get(key)!]) {
      a.run += runMin;
      a.down += down;
      a.good += Number(o.produced_quantity) || 0;
      a.scrap += Number(o.scrap_quantity) || 0;
      const rated = Number(o.rated_speed_bph) || 0;
      if (rated > 0) a.ideal += (rated / 60) * Math.max(0, runMin - down);
      else a.idealKnown = false;
    }
  }
  const r1 = (n: number | null) => (n === null ? null : Number(n.toFixed(1)));
  const finish = (a: Acc): OeeResult => {
    const availability = a.run > 0 ? ((a.run - a.down) / a.run) * 100 : null;
    const performance = a.idealKnown && a.ideal > 0 ? Math.min(100, ((a.good + a.scrap) / a.ideal) * 100) : null;
    const quality = a.good + a.scrap > 0 ? (a.good / (a.good + a.scrap)) * 100 : null;
    const oee = availability !== null && performance !== null && quality !== null ? (availability * performance * quality) / 10000 : null;
    return { availability: r1(availability), performance: r1(performance), quality: r1(quality), oee: r1(oee), runMinutes: Math.round(a.run), downtimeMinutes: Math.round(a.down), produced: a.good, scrap: a.scrap };
  };
  return {
    total: finish(total),
    lines: [...perLine.entries()].map(([lineId, a]) => ({ lineId, lineName: a.lineName, ...finish(a) })),
  };
}

export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
