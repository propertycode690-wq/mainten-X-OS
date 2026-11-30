import { pool } from "../config/database.js";

async function inspect() {
  const tables = await pool.query(`
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND (table_name LIKE '%batch%' OR table_name LIKE '%step%' OR table_name LIKE '%routing%');
  `);
  console.log("Matching tables in public schema:", tables.rows.map(r => r.table_name));

  for (const t of tables.rows) {
    const cols = await pool.query(`
      SELECT column_name, data_type, is_nullable 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position;
    `, [t.table_name]);
    console.log(`\nColumns for ${t.table_name}:`);
    console.table(cols.rows);
  }

  process.exit(0);
}

inspect().catch(err => {
  console.error("Inspect error:", err);
  process.exit(1);
});
