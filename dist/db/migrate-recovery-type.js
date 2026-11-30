"use strict";
/**
 * migrate-recovery-type.ts
 * Adds missing columns to pm_recovery_plans that the frontend uses but
 * were never applied to the live database:
 *   - type VARCHAR(100)  (Speed Tune / Crew Allocation / Overtime / etc.)
 */
Object.defineProperty(exports, "__esModule", { value: true });
const drizzle_orm_1 = require("drizzle-orm");
const index_js_1 = require("./index.js");
async function main() {
    console.log("[migrate-recovery-type] Starting migration...");
    try {
        await index_js_1.db.execute((0, drizzle_orm_1.sql) `
      ALTER TABLE pm_recovery_plans
      ADD COLUMN IF NOT EXISTS type VARCHAR(100) DEFAULT 'Speed Tune';
    `);
        console.log("[migrate-recovery-type] Added column type.");
    }
    catch (e) {
        console.warn("[migrate-recovery-type] type column:", e.message);
    }
    try {
        await index_js_1.db.execute((0, drizzle_orm_1.sql) `
      ALTER TABLE pm_recovery_plans
      ADD COLUMN IF NOT EXISTS classification VARCHAR(100) DEFAULT 'Speed Tune';
    `);
        console.log("[migrate-recovery-type] Added column classification.");
    }
    catch (e) {
        console.warn("[migrate-recovery-type] classification column:", e.message);
    }
    console.log("[migrate-recovery-type] Done.");
    process.exit(0);
}
main().catch((e) => {
    console.error("[migrate-recovery-type] Fatal:", e);
    process.exit(1);
});
