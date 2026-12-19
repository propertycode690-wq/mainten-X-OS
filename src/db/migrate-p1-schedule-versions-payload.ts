import { pool } from "../config/database.js";

export async function migrateScheduleVersionsPayload() {
  await pool.query(`
    ALTER TABLE public.pm_schedule_versions
    ADD COLUMN IF NOT EXISTS payload jsonb;
  `);
}
