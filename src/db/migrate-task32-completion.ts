import * as dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { pool } from "./index";

async function runMigration() {
  console.log("Migrating Task 32: Batch Completion fields on batches table...");
  const client = await pool.connect();
  try {
    await client.query("BEGIN;");

    await client.query(`
      ALTER TABLE public.batches 
      ADD COLUMN IF NOT EXISTS completed_by VARCHAR(100);
    `);

    await client.query(`
      ALTER TABLE public.batches 
      ADD COLUMN IF NOT EXISTS completed_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;
    `);

    // Ensure index on status and completed_at for fast query performance
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_batches_completion 
      ON public.batches (status, completed_at);
    `);

    await client.query("COMMIT;");
    console.log("Task 32 migration completed successfully.");
    process.exit(0);
  } catch (err: any) {
    await client.query("ROLLBACK;");
    console.error("Migration failed:", err);
    process.exit(1);
  } finally {
    client.release();
  }
}

runMigration();
