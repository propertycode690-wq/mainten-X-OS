import { pool } from "../config/database.js";

async function run() {
  const r = await pool.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'batches'
    ORDER BY ordinal_position;
  `);
  console.table(r.rows);
  process.exit(0);
}

run().catch(console.error);
