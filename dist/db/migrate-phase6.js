"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPhase6InventoryShipmentMigration = runPhase6InventoryShipmentMigration;
const database_js_1 = require("../config/database.js");
/**
 * Additive, backward-compatible Phase 6 Migration:
 * - Ensures inventory_transactions has tracking & idempotency columns + unique reference index
 * - Adds customer_order_id, sku_id, pallets, shipped_quantity, uom, inventory_deducted, inventory_deducted_at to shipment_orders
 */
async function runPhase6InventoryShipmentMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting Phase 6 Inventory & Shipment Integration Migration...");
        await client.query(`
      ALTER TABLE public.inventory_transactions
      ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS processing_order_id UUID REFERENCES public.production_orders(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS actual_consumption_id UUID,
      ADD COLUMN IF NOT EXISTS previous_quantity NUMERIC(14, 4),
      ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(14, 4),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();
    `);
        await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_tx_ref_unique
      ON public.inventory_transactions (tenant_id, type, reference_type, reference_id)
      WHERE reference_type IS NOT NULL AND reference_id IS NOT NULL;
    `);
        await client.query(`
      ALTER TABLE public.shipment_orders
      ADD COLUMN IF NOT EXISTS customer_order_id UUID REFERENCES public.customer_orders(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS sku_id UUID REFERENCES public.skus(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS pallets NUMERIC(12, 2),
      ADD COLUMN IF NOT EXISTS shipped_quantity NUMERIC(14, 4),
      ADD COLUMN IF NOT EXISTS uom VARCHAR(50),
      ADD COLUMN IF NOT EXISTS inventory_deducted BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS inventory_deducted_at TIMESTAMP;
    `);
        console.log("✅ Phase 6 Inventory & Shipment Migration completed cleanly.");
    }
    catch (err) {
        console.error("❌ Phase 6 Migration failed:", err);
        throw err;
    }
    finally {
        client.release();
    }
}
if (process.argv[1] && process.argv[1].includes("migrate-phase6")) {
    runPhase6InventoryShipmentMigration()
        .then(() => {
        console.log("Phase 6 migration finished.");
        process.exit(0);
    })
        .catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
