import { pool } from "../../config/database.js";
import { isValidUuid } from "./tenantContext.js";

export interface HandoffNotificationInput {
  tenantId?: string | null;
  plantId?: string | null;
  title: string;
  message: string;
  category: "PLANNING" | "WAREHOUSE" | "PRODUCTION" | "QUALITY" | "MAINTENANCE" | "CI" | "SYSTEM";
  severity?: "INFO" | "WARNING" | "CRITICAL";
  targetRole?: string;
  linkUrl?: string;
}

/**
 * Inserts a cross-department handoff notification into public.notifications.
 * Fails silently so notification issues never block operational transactions.
 */
export async function notifyHandoff(input: HandoffNotificationInput): Promise<void> {
  try {
    let resolvedTenantId = isValidUuid(input.tenantId || "") ? input.tenantId! : null;
    if (!resolvedTenantId) {
      const tRes = await pool.query(`SELECT id FROM public.tenants ORDER BY created_at ASC LIMIT 1`);
      resolvedTenantId = tRes.rows[0]?.id || null;
    }
    if (!resolvedTenantId) return;

    const resolvedPlantId = isValidUuid(input.plantId || "") ? input.plantId! : null;

    await pool.query(
      `INSERT INTO public.notifications (
        tenant_id, plant_id, title, message, category, severity, target_role, is_read, link_url
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8)`,
      [
        resolvedTenantId,
        resolvedPlantId,
        input.title.slice(0, 255),
        input.message,
        input.category,
        input.severity || "INFO",
        input.targetRole || "ALL",
        input.linkUrl || null,
      ]
    );
  } catch (err) {
    console.warn("notifyHandoff skipped:", (err as Error).message);
  }
}
