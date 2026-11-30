import * as dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { pool } from "./index";

export async function runTask34Migration() {
  console.log("Migrating Task 34: CCP Pass / Fail Evaluation & Revisions...");
  const client = await pool.connect();
  try {
    await client.query("BEGIN;");

    // 1. Upgrade public.ccp_checks table
    await client.query(`
      ALTER TABLE public.ccp_checks 
      ALTER COLUMN operator_id DROP NOT NULL;
    `);

    await client.query(`
      ALTER TABLE public.ccp_checks 
      ALTER COLUMN actual_value DROP NOT NULL;
    `);

    await client.query(`
      ALTER TABLE public.ccp_checks 
      ALTER COLUMN target_value DROP NOT NULL;
    `);

    await client.query(`
      ALTER TABLE public.ccp_checks 
      ALTER COLUMN status SET DEFAULT 'PENDING';
    `);

    await client.query(`
      ALTER TABLE public.ccp_checks 
      ADD COLUMN IF NOT EXISTS company_id UUID,
      ADD COLUMN IF NOT EXISTS step_id UUID,
      ADD COLUMN IF NOT EXISTS spec_id UUID,
      ADD COLUMN IF NOT EXISTS check_type VARCHAR(50) DEFAULT 'NUMERIC',
      ADD COLUMN IF NOT EXISTS manual_result VARCHAR(50),
      ADD COLUMN IF NOT EXISTS evaluation_status VARCHAR(50) DEFAULT 'PENDING',
      ADD COLUMN IF NOT EXISTS evaluated_at TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS evaluated_by UUID,
      ADD COLUMN IF NOT EXISTS evaluated_by_name VARCHAR(150),
      ADD COLUMN IF NOT EXISTS evaluation_notes TEXT,
      ADD COLUMN IF NOT EXISTS original_value NUMERIC(10, 3),
      ADD COLUMN IF NOT EXISTS original_status VARCHAR(50),
      ADD COLUMN IF NOT EXISTS is_corrected BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS correction_reason TEXT,
      ADD COLUMN IF NOT EXISTS corrected_by UUID,
      ADD COLUMN IF NOT EXISTS corrected_by_name VARCHAR(150),
      ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;
    `);

    // 2. Create public.ccp_check_revisions table
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.ccp_check_revisions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID,
        company_id UUID,
        plant_id UUID,
        batch_id UUID,
        check_id UUID,
        revision_number INTEGER NOT NULL DEFAULT 1,
        action VARCHAR(50) NOT NULL,
        check_type VARCHAR(50) DEFAULT 'NUMERIC',
        measured_value NUMERIC(10, 3),
        manual_result VARCHAR(50),
        target_value NUMERIC(10, 3),
        critical_limit_min NUMERIC(10, 3),
        critical_limit_max NUMERIC(10, 3),
        uom VARCHAR(50),
        result VARCHAR(50) NOT NULL,
        evaluation_notes TEXT,
        correction_reason TEXT,
        evaluated_by UUID,
        evaluated_by_name VARCHAR(150),
        evaluated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_ccp_revisions_check ON public.ccp_check_revisions(check_id);
      CREATE INDEX IF NOT EXISTS idx_ccp_revisions_batch ON public.ccp_check_revisions(batch_id);
    `);

    await client.query("COMMIT;");
    console.log("✅ Task 34 migration completed successfully.");
  } catch (err: any) {
    await client.query("ROLLBACK;");
    console.error("❌ Task 34 migration failed:", err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.includes("migrate-task34-ccp-evaluation")) {
  runTask34Migration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
