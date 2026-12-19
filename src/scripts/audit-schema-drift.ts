/**
 * READ-ONLY schema drift report: compares every Drizzle pgTable definition in
 * src/db/schema with the live database's information_schema. It never writes.
 *
 * Usage: npx tsx src/scripts/audit-schema-drift.ts
 */
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { pool } from "../config/database.js";
import * as schema from "../db/schema/index.js";

async function main() {
  const { rows } = await pool.query(
    `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`
  );
  const live = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!live.has(r.table_name)) live.set(r.table_name, new Set());
    live.get(r.table_name)!.add(r.column_name);
  }

  const missingTables: string[] = [];
  const missingColumns: string[] = [];
  const seen = new Set<string>();
  for (const value of Object.values(schema)) {
    if (!(value instanceof PgTable)) continue;
    const cfg = getTableConfig(value);
    if (seen.has(cfg.name)) continue;
    seen.add(cfg.name);
    const cols = live.get(cfg.name);
    if (!cols) {
      missingTables.push(cfg.name);
      continue;
    }
    for (const c of cfg.columns) {
      if (!cols.has(c.name)) missingColumns.push(`${cfg.name}.${c.name} (${c.getSQLType()}${c.notNull ? " NOT NULL" : ""})`);
    }
  }
  console.log(`Drizzle tables checked: ${seen.size}`);
  console.log(`\nTables defined in code but missing in DB (${missingTables.length}):\n  ${missingTables.join("\n  ")}`);
  console.log(`\nColumns defined in code but missing in DB (${missingColumns.length}):\n  ${missingColumns.join("\n  ")}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
