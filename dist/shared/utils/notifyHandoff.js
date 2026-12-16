"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifyHandoff = notifyHandoff;
const database_js_1 = require("../../config/database.js");
const tenantContext_js_1 = require("./tenantContext.js");
/**
 * Inserts a cross-department handoff notification into public.notifications.
 * Fails silently so notification issues never block operational transactions.
 */
async function notifyHandoff(input) {
    try {
        let resolvedTenantId = (0, tenantContext_js_1.isValidUuid)(input.tenantId || "") ? input.tenantId : null;
        if (!resolvedTenantId) {
            const tRes = await database_js_1.pool.query(`SELECT id FROM public.tenants ORDER BY created_at ASC LIMIT 1`);
            resolvedTenantId = tRes.rows[0]?.id || null;
        }
        if (!resolvedTenantId)
            return;
        const resolvedPlantId = (0, tenantContext_js_1.isValidUuid)(input.plantId || "") ? input.plantId : null;
        await database_js_1.pool.query(`INSERT INTO public.notifications (
        tenant_id, plant_id, title, message, category, severity, target_role, is_read, link_url
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8)`, [
            resolvedTenantId,
            resolvedPlantId,
            input.title.slice(0, 255),
            input.message,
            input.category,
            input.severity || "INFO",
            input.targetRole || "ALL",
            input.linkUrl || null,
        ]);
    }
    catch (err) {
        console.warn("notifyHandoff skipped:", err.message);
    }
}
