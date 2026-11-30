"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runTask29ScrapLossMigration = runTask29ScrapLossMigration;
const database_js_1 = require("../config/database.js");
async function runTask29ScrapLossMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting database migration for Task 29: Scrap / Loss Recording...");
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.batch_scrap_loss_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL,
        company_id UUID,
        plant_id UUID NOT NULL,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        loss_category VARCHAR(100) NOT NULL,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        reason VARCHAR(255) NOT NULL,
        notes TEXT,
        recorded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        recorded_by VARCHAR(255) NOT NULL,
        status VARCHAR(50) DEFAULT 'RECORDED' NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_batch_scrap_loss_batch ON public.batch_scrap_loss_records(processing_batch_id);
      CREATE INDEX IF NOT EXISTS idx_batch_scrap_loss_step ON public.batch_scrap_loss_records(processing_batch_step_id);
      CREATE INDEX IF NOT EXISTS idx_batch_scrap_loss_tenant ON public.batch_scrap_loss_records(tenant_id, plant_id);
    `);
        console.log("✅ Verified public.batch_scrap_loss_records table and indexes");
    }
    catch (err) {
        console.error("❌ Task 29 Scrap / Loss migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-task29-scrap-loss")) {
    runTask29ScrapLossMigration()
        .then(() => {
        console.log("Task 29 migration finished successfully.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
