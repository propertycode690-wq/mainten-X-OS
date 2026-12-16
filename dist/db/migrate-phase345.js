"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPhase345Migration = runPhase345Migration;
const database_js_1 = require("../config/database.js");
/**
 * Additive, backward-compatible database migration for Phases 3, 4 & 5:
 * - Phase 3 (MRP): supplier_name, lead_time_days, requires_purchase_order, approved_by, approved_at on public.mrp_requirements
 * - Phase 4 (APS): order_number, mrp_requirement_id, working_days, shifts_per_day, material_status, material_override,
 *                  override_authorized_by, override_reason, approved_by, approved_at, notes on public.aps_schedules
 * - Phase 5 (Production Orders): partial unique index preventing duplicate active orders from the same APS schedule
 */
async function runPhase345Migration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting Phase 3-5 Database Migration...");
        await client.query(`
      ALTER TABLE public.inventory_lots
      ADD COLUMN IF NOT EXISTS company_id UUID;
    `);
        await client.query(`
      ALTER TABLE public.mrp_requirements
      ADD COLUMN IF NOT EXISTS requires_purchase_order BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255),
      ADD COLUMN IF NOT EXISTS lead_time_days INTEGER,
      ADD COLUMN IF NOT EXISTS approved_by VARCHAR(255),
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
    `);
        await client.query(`
      ALTER TABLE public.aps_schedules
      ADD COLUMN IF NOT EXISTS order_number VARCHAR(100),
      ADD COLUMN IF NOT EXISTS mrp_requirement_id UUID,
      ADD COLUMN IF NOT EXISTS working_days INTEGER DEFAULT 5,
      ADD COLUMN IF NOT EXISTS shifts_per_day INTEGER DEFAULT 2,
      ADD COLUMN IF NOT EXISTS material_status VARCHAR(50) DEFAULT 'READY',
      ADD COLUMN IF NOT EXISTS material_override BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS override_authorized_by VARCHAR(255),
      ADD COLUMN IF NOT EXISTS override_reason TEXT,
      ADD COLUMN IF NOT EXISTS approved_by VARCHAR(255),
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS notes TEXT;
    `);
        // Check existing active production_orders for duplicates before creating partial unique index
        const dupCheck = await client.query(`
      SELECT tenant_id, aps_schedule_id, COUNT(*)::int AS cnt
      FROM public.production_orders
      WHERE aps_schedule_id IS NOT NULL AND UPPER(status) <> 'CANCELLED'
      GROUP BY tenant_id, aps_schedule_id
      HAVING COUNT(*) > 1;
    `);
        if (dupCheck.rows.length === 0) {
            await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_production_orders_aps_schedule_active
        ON public.production_orders (tenant_id, aps_schedule_id)
        WHERE aps_schedule_id IS NOT NULL AND UPPER(status) <> 'CANCELLED';
      `);
            console.log("✅ Created partial unique index uq_production_orders_aps_schedule_active");
        }
        else {
            console.warn("⚠️ Skipping uq_production_orders_aps_schedule_active because legacy duplicate aps_schedule_id rows exist; service-level guard enforced.");
        }
        console.log("✅ Phase 3-5 Database Migration completed cleanly without modifying existing records.");
    }
    catch (err) {
        console.error("❌ Phase 3-5 Migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-phase345")) {
    runPhase345Migration()
        .then(() => {
        console.log("Phase 3-5 migration finished.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
