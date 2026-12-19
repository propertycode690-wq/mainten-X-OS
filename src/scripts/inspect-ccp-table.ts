import * as dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { pool } from "../db/index";

async function main() {
  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT column_name, data_type, is_nullable 
      FROM information_schema.columns 
      WHERE table_name = 'ccp_checks' 
      ORDER BY ordinal_position;
    `);
    console.log("CCP_CHECKS COLUMNS:", res.rows);

    const specs = await client.query(`
      SELECT column_name, data_type, is_nullable 
      FROM information_schema.columns 
      WHERE table_name = 'quality_specs' 
      ORDER BY ordinal_position;
    `);
    console.log("QUALITY_SPECS COLUMNS:", specs.rows);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(console.error);
