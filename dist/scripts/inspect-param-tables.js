"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_1 = require("../db/index");
async function check() {
    const r = await index_1.pool.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema='public' 
      AND (table_name LIKE '%param%' OR table_name LIKE '%step%' OR table_name LIKE '%spec%')
    ORDER BY table_name;
  `);
    console.log('Found tables:', r.rows);
    // Check columns of batch_steps and processing_batch_steps
    const cols = await index_1.pool.query(`
    SELECT table_name, column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name IN ('processing_batch_steps', 'batch_steps', 'quality_specs', 'routing_steps')
    ORDER BY table_name, ordinal_position;
  `);
    console.log('Columns:', cols.rows);
    process.exit(0);
}
check().catch(e => { console.error(e); process.exit(1); });
