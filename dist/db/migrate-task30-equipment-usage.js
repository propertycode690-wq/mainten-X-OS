"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runTask30EquipmentUsageMigration = runTask30EquipmentUsageMigration;
const database_js_1 = require("../config/database.js");
async function runTask30EquipmentUsageMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting database migration for Task 30: Equipment Usage Recording...");
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.batch_equipment_usage_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        equipment_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE RESTRICT,
        started_at TIMESTAMP WITH TIME ZONE NOT NULL,
        ended_at TIMESTAMP WITH TIME ZONE,
        actual_duration NUMERIC(12, 2),
        duration_unit VARCHAR(50) DEFAULT 'MINUTES' NOT NULL,
        status VARCHAR(50) DEFAULT 'COMPLETED' NOT NULL,
        notes TEXT,
        recorded_by VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_batch_equipment_batch ON public.batch_equipment_usage_records(processing_batch_id);
      CREATE INDEX IF NOT EXISTS idx_batch_equipment_step ON public.batch_equipment_usage_records(processing_batch_step_id);
      CREATE INDEX IF NOT EXISTS idx_batch_equipment_equip ON public.batch_equipment_usage_records(equipment_id);
      CREATE INDEX IF NOT EXISTS idx_batch_equipment_tenant ON public.batch_equipment_usage_records(tenant_id, plant_id);
    `);
        console.log("✅ Verified public.batch_equipment_usage_records table and indexes");
    }
    catch (err) {
        console.error("❌ Task 30 Equipment Usage migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-task30-equipment-usage")) {
    runTask30EquipmentUsageMigration()
        .then(() => {
        console.log("Task 30 migration finished successfully.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
