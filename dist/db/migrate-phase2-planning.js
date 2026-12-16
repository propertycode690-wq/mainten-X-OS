"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPhase2PlanningMigration = runPhase2PlanningMigration;
const database_js_1 = require("../config/database.js");
/**
 * Phase 2 Migration:
 * - Adds nullable `uom` to `customer_orders` & `forecasts` (preserving all existing rows).
 * - Adds `updated_at` to `forecasts` (fixes silent update mismatch).
 * - Adds `calculation_trace` JSONB to `mrp_requirements` for shortage input traceability.
 * - Ensures standard planning UOMs (KG, LB, Units, Pallets) exist in `public.uoms` without overwriting existing entries.
 */
async function runPhase2PlanningMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting Phase 2 Planning & MRP Migration...");
        await client.query(`
      ALTER TABLE public.customer_orders
      ADD COLUMN IF NOT EXISTS uom VARCHAR(50);
    `);
        await client.query(`
      ALTER TABLE public.forecasts
      ADD COLUMN IF NOT EXISTS uom VARCHAR(50),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
    `);
        await client.query(`
      ALTER TABLE public.mrp_requirements
      ADD COLUMN IF NOT EXISTS calculation_trace JSONB;
    `);
        const standardUoms = [
            { code: "KG", name: "Kilograms", category: "Weight", type: "Base Unit", baseUnit: "KG", factor: "1.0000" },
            { code: "LB", name: "Pounds", category: "Weight", type: "Derived Unit", baseUnit: "KG", factor: "0.4536" },
            { code: "Units", name: "Units", category: "Count", type: "Base Unit", baseUnit: "Units", factor: "1.0000" },
            { code: "Pallets", name: "Pallets", category: "Packaging", type: "Derived Unit", baseUnit: "Units", factor: "1200.0000" },
        ];
        for (const u of standardUoms) {
            await client.query(`
        INSERT INTO public.uoms (code, name, category, type, base_unit, conversion_factor, status)
        SELECT $1::varchar, $2::varchar, $3::varchar, $4::varchar, $5::varchar, $6::numeric, 'Active'
        WHERE NOT EXISTS (
          SELECT 1 FROM public.uoms WHERE UPPER(code) = UPPER($1::varchar)
        );
        `, [u.code, u.name, u.category, u.type, u.baseUnit, u.factor]);
        }
        console.log("✅ Phase 2 Planning & MRP Migration applied cleanly (no existing records modified).");
    }
    catch (err) {
        console.error("❌ Phase 2 Planning Migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-phase2-planning")) {
    runPhase2PlanningMigration()
        .then(() => {
        console.log("Phase 2 migration finished.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
