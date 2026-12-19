import { pool } from "../config/database.js";

/**
 * Delivery-audit schema alignment (Dec 2026).
 *
 * ADDITIVE ONLY: every statement is `ADD COLUMN IF NOT EXISTS`,
 * `CREATE TABLE IF NOT EXISTS` or `CREATE INDEX IF NOT EXISTS`.
 * Nothing is dropped, renamed or rewritten, and no existing row is changed,
 * so it is safe to run repeatedly against any environment.
 *
 * Each block states the defect it closes.
 */
export async function runDeliveryAuditMigration() {
  const client = await pool.connect();
  try {
    // Drizzle schema (db/schema/warehouse.ts) declares suppliers.contact_person but
    // the column was never created, so every supplier insert failed with HTTP 500.
    await client.query(`ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255);`);

    // Company Admin requirement: production lines belong to a plant AND a department.
    await client.query(`
      ALTER TABLE public.production_lines
        ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_production_lines_department ON public.production_lines(department_id);
    `);

    // Columns declared in the Drizzle schema (src/db/schema/*) but missing from the
    // database (found by src/scripts/audit-schema-drift.ts). Their absence made
    // whole features fail: e.g. boms.effective_date broke BOM create AND list
    // (every company saw zero BOMs, so MRP had nothing to explode).
    // All are added as NULLABLE with the exact declared types.
    const driftColumns: Array<[string, string, string]> = [
      ["boms", "effective_date", "TIMESTAMP"],
      ["quality_specs", "spec_id", "VARCHAR(50)"],
      ["quality_specs", "specification_title", "VARCHAR(255)"],
      ["quality_specs", "sku_code", "VARCHAR(50)"],
      ["quality_specs", "sku_name", "VARCHAR(255)"],
      ["quality_specs", "parameter", "VARCHAR(255)"],
      ["quality_specs", "target", "VARCHAR(50)"],
      ["quality_specs", "min", "VARCHAR(50)"],
      ["quality_specs", "max", "VARCHAR(50)"],
      ["quality_specs", "critical_limit", "VARCHAR(255)"],
      ["quality_specs", "test_method", "VARCHAR(255)"],
      ["quality_specs", "status", "VARCHAR(50)"],
      ["quality_specs", "updated_at", "TIMESTAMP"],
      ["goods_receipts", "lot_number", "VARCHAR(100)"],
      ["goods_receipts", "dock_bay", "VARCHAR(100)"],
      ["goods_receipts", "carrier", "VARCHAR(100)"],
      ["goods_receipts", "truck_number", "VARCHAR(100)"],
      ["goods_receipts", "bol_number", "VARCHAR(100)"],
      ["goods_receipts", "temperature", "VARCHAR(64)"],
      ["goods_receipts", "qa_status", "VARCHAR(64)"],
      ["location_bins", "max_capacity", "NUMERIC(14,4)"],
      ["shipment_orders", "pallet_count", "INTEGER"],
      ["spare_consumption", "asset_id", "UUID"],
      ["raw_material_reservations", "issued_quantity", "NUMERIC(14, 4) NOT NULL DEFAULT 0"],
      ["batches", "notes", "TEXT"],
      ["pm_recovery_plans", "type", "VARCHAR(100)"],
      ["pm_recovery_plans", "status", "VARCHAR(50)"],
      ["pm_recovery_plans", "created_at", "TIMESTAMPTZ DEFAULT NOW()"],
      // Raw-SQL inserts referencing columns that were never created (found by a
      // read-only scan of INSERT statements): purchase order creation failed with
      // HTTP 500, so goods receiving against a PO was impossible.
      ["purchase_orders", "supplier_id", "VARCHAR(64)"],
      ["purchase_orders", "tax_amount", "NUMERIC(14,2) DEFAULT 0"],
      ["purchase_orders", "currency", "VARCHAR(10)"],
      // Allergen rule master data (Quality / Company Admin)
      ["allergen_rules", "rule_id", "VARCHAR(100)"],
      ["allergen_rules", "allergen_id", "VARCHAR(100)"],
      ["allergen_rules", "allergen_name", "VARCHAR(255)"],
      ["allergen_rules", "sku_id", "UUID"],
      ["allergen_rules", "sku_code", "VARCHAR(100)"],
      ["allergen_rules", "risk_level", "VARCHAR(100)"],
      ["allergen_rules", "protocol", "TEXT"],
      ["allergen_rules", "changeover_restriction", "TEXT"],
      ["allergen_rules", "verification_test", "TEXT"],
      ["allergen_rules", "updated_at", "TIMESTAMP DEFAULT NOW()"],
      // Breakdown -> work order link and supervisor sign-off evidence (nullable, additive)
      ["work_orders", "downtime_log_id", "UUID"],
      ["work_orders", "signed_off_by", "UUID"],
      ["work_orders", "signed_off_at", "TIMESTAMP"],
    ];
    for (const [table, column, type] of driftColumns) {
      const exists = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
        [table]
      );
      if (!exists.rowCount) continue; // table is created lazily elsewhere; nothing to align yet
      await client.query(`ALTER TABLE public.${table} ADD COLUMN IF NOT EXISTS "${column}" ${type};`);
    }

    // Executive risk register (previously kept in process memory and lost on restart).
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.executive_risks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        risk_code VARCHAR(40) NOT NULL,
        title TEXT NOT NULL,
        probability VARCHAR(20) NOT NULL DEFAULT 'Medium',
        impact VARCHAR(20) NOT NULL DEFAULT 'High',
        owner VARCHAR(255),
        status VARCHAR(30) NOT NULL DEFAULT 'Open',
        mitigation_action TEXT,
        mitigation_target_date DATE,
        created_by UUID,
        mitigated_by UUID,
        mitigated_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_executive_risks_tenant_code ON public.executive_risks(tenant_id, risk_code);`);

    // Allergen rule ids are unique per company (not globally).
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_allergen_rules_tenant_rule
        ON public.allergen_rules(tenant_id, rule_id) WHERE rule_id IS NOT NULL;
    `);
  } finally {
    client.release();
  }
}
