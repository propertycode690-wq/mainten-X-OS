import { pool } from "../config/database.js";

/**
 * Warehouse Pallets & Containers table (Dec 2026).
 *
 * ADDITIVE ONLY: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS.
 * Nothing is dropped, renamed, or deleted.
 */
export async function runWarehousePalletsMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.warehouse_pallets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        pallet_code VARCHAR(100) NOT NULL,
        location VARCHAR(255),
        status VARCHAR(50) NOT NULL DEFAULT 'Staged',
        lot_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        sku VARCHAR(100),
        product_name VARCHAR(255),
        quantity VARCHAR(100),
        destination VARCHAR(255),
        qa_status VARCHAR(50),
        created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_warehouse_pallets_tenant_code
        ON public.warehouse_pallets(tenant_id, pallet_code);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_warehouse_pallets_tenant_status
        ON public.warehouse_pallets(tenant_id, status);
    `);
  } finally {
    client.release();
  }
}
