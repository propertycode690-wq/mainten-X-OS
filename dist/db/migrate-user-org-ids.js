"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runUserOrgIdStandardizationMigration = runUserOrgIdStandardizationMigration;
const database_js_1 = require("../config/database.js");
/**
 * Additive, backward-compatible migration for User Management & Org ID standardization:
 * - Adds canonical UUID foreign key columns `plant_id`, `department_id`, `role_id` to `public.users`
 * - Adds `plant_id`, `department_id`, `role_id` to `public.user_invitations`
 * - Fixes legacy code values in `public.departments.plant_id` (e.g., "PLT-01") to canonical plant UUIDs
 * - Ensures `company_admin` ("Company Administrator") role exists in `public.roles`
 * - Backfills canonical IDs on existing user rows without deleting/overwriting existing text columns
 */
async function runUserOrgIdStandardizationMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting User & Org ID Standardization Migration...");
        await client.query(`
      ALTER TABLE public.users
      ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES public.roles(id) ON DELETE SET NULL;
    `);
        await client.query(`
      ALTER TABLE public.user_invitations
      ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES public.roles(id) ON DELETE SET NULL;
    `);
        // Ensure Company Administrator system role exists cleanly
        const existingCompanyAdmin = await client.query(`
      SELECT id FROM public.roles WHERE LOWER(code) = 'company_admin' LIMIT 1;
    `);
        if (existingCompanyAdmin.rows.length === 0) {
            const tenantRes = await client.query(`SELECT id FROM public.tenants ORDER BY created_at ASC LIMIT 1;`);
            const defaultTenantId = tenantRes.rows[0]?.id || null;
            await client.query(`
        INSERT INTO public.roles (tenant_id, code, name, description, is_system)
        VALUES ($1, 'company_admin', 'Company Administrator', 'Company-level administrator with full organization setup access', true);
        `, [defaultTenantId]);
        }
        // Backfill departments.plant_id where legacy string codes (like 'PLT-01') were stored instead of canonical plant UUID
        await client.query(`
      UPDATE public.departments d
      SET plant_id = p.id::text
      FROM public.plants p
      WHERE (d.plant_id IS NULL OR d.plant_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
        AND d.tenant_id = p.tenant_id
        AND (
          UPPER(COALESCE(d.plant_id, '')) = UPPER(p.code)
          OR p.id = (
            SELECT p2.id FROM public.plants p2
            WHERE p2.tenant_id = d.tenant_id
            ORDER BY p2.created_at ASC
            LIMIT 1
          )
        );
    `);
        // Backfill users.role_id and users.plant_id from user_roles where null
        await client.query(`
      UPDATE public.users u
      SET
        role_id = COALESCE(u.role_id, ur."roleId"),
        plant_id = COALESCE(u.plant_id, ur."plantId")
      FROM public.user_roles ur
      WHERE ur."userId" = u.id
        AND (u.role_id IS NULL OR u.plant_id IS NULL);
    `);
        // Backfill users.department_id by matching department name within the same tenant
        await client.query(`
      UPDATE public.users u
      SET department_id = d.id
      FROM public.departments d
      WHERE u.department_id IS NULL
        AND u.department IS NOT NULL
        AND d.tenant_id = u.tenant_id
        AND LOWER(TRIM(u.department)) = LOWER(TRIM(d.name));
    `);
        console.log("✅ User & Org ID Standardization Migration completed cleanly.");
    }
    catch (err) {
        console.error("❌ User & Org ID Migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-user-org-ids")) {
    runUserOrgIdStandardizationMigration()
        .then(() => {
        console.log("Migration finished.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
