"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
async function main() {
    const res = await database_js_1.pool.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND (table_name LIKE 'ci_%' OR table_name LIKE 'pm_%')
    ORDER BY table_name;
  `);
    for (const r of res.rows) {
        const colRes = await database_js_1.pool.query(`
      SELECT column_name FROM information_schema.columns 
      WHERE table_name = $1 AND column_name = 'tenant_id'
    `, [r.table_name]);
        console.log(`Table ${r.table_name}: has tenant_id? ${(colRes.rowCount ?? 0) > 0}`);
    }
    await database_js_1.pool.end();
}
main();
