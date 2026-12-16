"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exceptionsService = exports.ExceptionsService = void 0;
const database_js_1 = require("../../config/database.js");
const isValidUuid = (id) => typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
class ExceptionsService {
    async listExceptions(tenantId, plantId, severity, category) {
        if (!tenantId || !isValidUuid(tenantId))
            return [];
        const client = await database_js_1.pool.connect();
        try {
            let query = `
        SELECT id, title, severity, category, stage,
               asset_or_order as "assetOrOrder", 
               impact_description as "impactDescription",
               owner, escalation_level as "escalationLevel",
               status, resolution_notes as "resolutionNotes",
               resolved_at as "resolvedAt", created_at as "createdAt"
        FROM pm_exceptions
        WHERE tenant_id = $1::uuid
      `;
            const params = [tenantId];
            if (plantId && plantId !== 'ALL' && plantId !== 'PLT-01') {
                params.push(plantId);
                query += ` AND plant_id = $${params.length}`;
            }
            if (severity && severity !== 'ALL') {
                params.push(severity);
                query += ` AND severity = $${params.length}`;
            }
            if (category && category !== 'ALL') {
                params.push(category);
                query += ` AND category = $${params.length}`;
            }
            query += ` ORDER BY CASE WHEN status != 'Resolved' THEN 0 ELSE 1 END, created_at DESC;`;
            const res = await client.query(query, params);
            const assetRes = await client.query(`SELECT id::text as id, name FROM assets WHERE tenant_id = $1::uuid;`, [tenantId]);
            const assetNameMap = new Map();
            for (const a of assetRes.rows) {
                assetNameMap.set(a.id, a.name);
            }
            return res.rows.map((e) => {
                let title = e.title || '';
                let assetOrOrder = e.assetOrOrder || '';
                if (assetOrOrder && assetNameMap.has(assetOrOrder)) {
                    assetOrOrder = assetNameMap.get(assetOrOrder);
                }
                const uuidMatch = title.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
                if (uuidMatch && assetNameMap.has(uuidMatch[0])) {
                    title = title.replace(uuidMatch[0], assetNameMap.get(uuidMatch[0]));
                }
                return {
                    ...e,
                    title,
                    assetOrOrder: assetOrOrder || 'N/A',
                };
            });
        }
        finally {
            client.release();
        }
    }
    async getException(id) {
        const client = await database_js_1.pool.connect();
        try {
            const res = await client.query(`
        SELECT id, title, severity, category, stage,
               asset_or_order as "assetOrOrder", 
               impact_description as "impactDescription",
               owner, escalation_level as "escalationLevel",
               status, resolution_notes as "resolutionNotes",
               resolved_at as "resolvedAt", created_at as "createdAt"
        FROM pm_exceptions
        WHERE id = $1;
      `, [id]);
            return res.rows[0];
        }
        finally {
            client.release();
        }
    }
    async createException(input) {
        const client = await database_js_1.pool.connect();
        try {
            const maxRes = await client.query(`SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM 'EX-2026-([0-9]+)') AS INTEGER)), 100) + 1 as next_num
         FROM pm_exceptions
         WHERE id ~ '^EX-2026-[0-9]+$';`);
            const newId = `EX-2026-${maxRes.rows[0].next_num}`;
            const resolvedTenantId = input.tenantId && isValidUuid(input.tenantId) ? input.tenantId : null;
            const res = await client.query(`
        INSERT INTO pm_exceptions (id, tenant_id, plant_id, title, severity, category, stage, asset_or_order, impact_description, owner, escalation_level, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Active')
        RETURNING id, title, severity, category, stage, asset_or_order as "assetOrOrder", impact_description as "impactDescription", owner, escalation_level as "escalationLevel", status;
      `, [
                newId,
                resolvedTenantId,
                input.plantId || 'PLT-01',
                input.title,
                input.severity || 'P2',
                input.category || 'Equipment Stoppage',
                input.stage || 'PACKAGING',
                input.assetOrOrder || '',
                input.impactDescription || input.title,
                input.owner || 'Unassigned',
                input.escalationLevel || 'L1 - Shift Supervisor'
            ]);
            return res.rows[0];
        }
        finally {
            client.release();
        }
    }
    async assignException(id, input) {
        const client = await database_js_1.pool.connect();
        try {
            const res = await client.query(`
        UPDATE pm_exceptions
        SET owner = COALESCE($2, owner),
            escalation_level = COALESCE($3, escalation_level),
            status = CASE WHEN status = 'Active' THEN 'In Review' ELSE status END,
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, owner, escalation_level as "escalationLevel", status;
      `, [id, input.owner, input.escalationLevel]);
            return res.rows[0];
        }
        finally {
            client.release();
        }
    }
    async resolveException(id, input) {
        const client = await database_js_1.pool.connect();
        try {
            const res = await client.query(`
        UPDATE pm_exceptions
        SET status = 'Resolved',
            resolution_notes = $2,
            resolved_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, status, resolution_notes as "resolutionNotes", resolved_at as "resolvedAt";
      `, [id, input.resolutionNotes]);
            return res.rows[0];
        }
        finally {
            client.release();
        }
    }
}
exports.ExceptionsService = ExceptionsService;
exports.exceptionsService = new ExceptionsService();
