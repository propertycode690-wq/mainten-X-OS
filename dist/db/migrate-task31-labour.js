"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runTask31LabourMigration = runTask31LabourMigration;
const database_js_1 = require("../config/database.js");
async function runTask31LabourMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting database migration for Task 31: Labour Recording...");
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.batch_labour_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        employee_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE RESTRICT,
        started_at TIMESTAMP WITH TIME ZONE NOT NULL,
        ended_at TIMESTAMP WITH TIME ZONE NOT NULL,
        actual_duration NUMERIC(12, 2) NOT NULL,
        duration_unit VARCHAR(50) DEFAULT 'MINUTES' NOT NULL,
        activity_role VARCHAR(100),
        status VARCHAR(50) DEFAULT 'COMPLETED' NOT NULL,
        notes TEXT,
        recorded_by VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_batch_labour_batch ON public.batch_labour_records(processing_batch_id);
      CREATE INDEX IF NOT EXISTS idx_batch_labour_step ON public.batch_labour_records(processing_batch_step_id);
      CREATE INDEX IF NOT EXISTS idx_batch_labour_employee ON public.batch_labour_records(employee_id);
      CREATE INDEX IF NOT EXISTS idx_batch_labour_tenant ON public.batch_labour_records(tenant_id, plant_id);
    `);
        console.log("✅ Verified public.batch_labour_records table and indexes");
    }
    catch (err) {
        console.error("❌ Task 31 Labour migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-task31-labour")) {
    runTask31LabourMigration()
        .then(() => {
        console.log("Task 31 migration finished successfully.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
