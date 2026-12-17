import { pool } from "../config/database.js";

/**
 * Ensures Planning tables (customer_orders, forecasts, aps_schedules, mrp_requirements,
 * purchase_requisitions, promotion_campaigns, pm_schedule_versions, service_risks)
 * exist with every column expected by Drizzle schemas and services.
 * Must run after Master Data tables and before Production Orders migration.
 */
export async function runPlanningMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.customer_orders (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        order_number VARCHAR(100) NOT NULL,
        customer_name VARCHAR(255) NOT NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        quantity NUMERIC(12, 2) NOT NULL,
        uom VARCHAR(50),
        priority VARCHAR(50) DEFAULT 'NORMAL',
        requested_date TIMESTAMP NOT NULL,
        scheduled_date TIMESTAMP,
        status VARCHAR(50) NOT NULL DEFAULT 'CONFIRMED',
        delivery_address TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.customer_orders
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50),
        ADD COLUMN IF NOT EXISTS priority VARCHAR(50) DEFAULT 'NORMAL',
        ADD COLUMN IF NOT EXISTS scheduled_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'CONFIRMED',
        ADD COLUMN IF NOT EXISTS delivery_address TEXT,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.forecasts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        period VARCHAR(50) NOT NULL,
        baseline_demand NUMERIC(12, 2) NOT NULL,
        promo_uplift NUMERIC(12, 2) DEFAULT 0.00,
        override_quantity NUMERIC(12, 2),
        final_forecast NUMERIC(12, 2) NOT NULL,
        uom VARCHAR(50),
        mape_accuracy NUMERIC(5, 2) DEFAULT 94.60,
        model_type VARCHAR(100) DEFAULT 'EXPONENTIAL_SMOOTHING',
        owner VARCHAR(255) DEFAULT 'Sarah Jenkins',
        reason TEXT,
        status VARCHAR(50) DEFAULT 'Submitted',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.forecasts
        ADD COLUMN IF NOT EXISTS promo_uplift NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS override_quantity NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50),
        ADD COLUMN IF NOT EXISTS mape_accuracy NUMERIC(5, 2) DEFAULT 94.60,
        ADD COLUMN IF NOT EXISTS model_type VARCHAR(100) DEFAULT 'EXPONENTIAL_SMOOTHING',
        ADD COLUMN IF NOT EXISTS owner VARCHAR(255) DEFAULT 'Sarah Jenkins',
        ADD COLUMN IF NOT EXISTS reason TEXT,
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Submitted',
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.aps_schedules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        line_id UUID NOT NULL REFERENCES public.production_lines(id) ON DELETE CASCADE,
        shift_id UUID REFERENCES public.shifts(id) ON DELETE SET NULL,
        order_id UUID REFERENCES public.customer_orders(id) ON DELETE SET NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        start_time TIMESTAMP NOT NULL,
        end_time TIMESTAMP NOT NULL,
        quantity NUMERIC(12, 2) NOT NULL,
        changeover_minutes INTEGER DEFAULT 30,
        cip_required BOOLEAN DEFAULT false,
        status VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
        sequence_number INTEGER DEFAULT 1,
        order_number VARCHAR(100),
        mrp_requirement_id UUID,
        working_days INTEGER DEFAULT 5,
        shifts_per_day INTEGER DEFAULT 2,
        material_status VARCHAR(50) DEFAULT 'READY',
        material_override BOOLEAN DEFAULT false,
        override_authorized_by VARCHAR(255),
        override_reason TEXT,
        approved_by VARCHAR(255),
        approved_at TIMESTAMP,
        notes TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.aps_schedules
        ADD COLUMN IF NOT EXISTS company_id UUID,
        ADD COLUMN IF NOT EXISTS shift_id UUID,
        ADD COLUMN IF NOT EXISTS order_id UUID,
        ADD COLUMN IF NOT EXISTS changeover_minutes INTEGER DEFAULT 30,
        ADD COLUMN IF NOT EXISTS cip_required BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS sequence_number INTEGER DEFAULT 1,
        ADD COLUMN IF NOT EXISTS order_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS mrp_requirement_id UUID,
        ADD COLUMN IF NOT EXISTS working_days INTEGER DEFAULT 5,
        ADD COLUMN IF NOT EXISTS shifts_per_day INTEGER DEFAULT 2,
        ADD COLUMN IF NOT EXISTS material_status VARCHAR(50) DEFAULT 'READY',
        ADD COLUMN IF NOT EXISTS material_override BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS override_authorized_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS override_reason TEXT,
        ADD COLUMN IF NOT EXISTS approved_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS notes TEXT,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.mrp_requirements (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        material_name VARCHAR(255),
        sku_code VARCHAR(100),
        category VARCHAR(100),
        uom VARCHAR(50),
        gross_requirement NUMERIC(14, 4) NOT NULL,
        safety_stock NUMERIC(14, 4) DEFAULT 1000.00,
        available_stock NUMERIC(14, 4) NOT NULL,
        reserved_stock NUMERIC(14, 4) DEFAULT 0.00,
        scheduled_receipts NUMERIC(14, 4) DEFAULT 0.00,
        net_shortage NUMERIC(14, 4) NOT NULL,
        required_date TIMESTAMP NOT NULL,
        status VARCHAR(50) DEFAULT 'SHORTAGE_ALERT',
        suggested_action VARCHAR(255),
        requires_purchase_order BOOLEAN DEFAULT false,
        supplier_name VARCHAR(255),
        lead_time_days INTEGER,
        approved_by VARCHAR(255),
        approved_at TIMESTAMP,
        calculation_trace JSONB,
        calculated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.mrp_requirements
        ADD COLUMN IF NOT EXISTS material_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS sku_code VARCHAR(100),
        ADD COLUMN IF NOT EXISTS category VARCHAR(100),
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50),
        ADD COLUMN IF NOT EXISTS safety_stock NUMERIC(14, 4) DEFAULT 1000.00,
        ADD COLUMN IF NOT EXISTS reserved_stock NUMERIC(14, 4) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS scheduled_receipts NUMERIC(14, 4) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS suggested_action VARCHAR(255),
        ADD COLUMN IF NOT EXISTS requires_purchase_order BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS lead_time_days INTEGER,
        ADD COLUMN IF NOT EXISTS approved_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS calculation_trace JSONB,
        ADD COLUMN IF NOT EXISTS calculated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.purchase_requisitions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        req_number VARCHAR(100) NOT NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        vendor_name VARCHAR(255),
        estimated_cost NUMERIC(12, 2),
        urgency VARCHAR(50) DEFAULT 'HIGH',
        status VARCHAR(50) DEFAULT 'PENDING_APPROVAL',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.promotion_campaigns (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        uplift_percent NUMERIC(5, 2) NOT NULL,
        incremental_units NUMERIC(14, 2) DEFAULT 0.00,
        start_date TIMESTAMP NOT NULL,
        end_date TIMESTAMP NOT NULL,
        channel VARCHAR(100) DEFAULT 'Wholesale Club Flyer',
        status VARCHAR(50) NOT NULL DEFAULT 'SCHEDULED',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_schedule_versions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        version_id VARCHAR(100) NOT NULL,
        title VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Draft',
        created_by VARCHAR(255) DEFAULT 'Alex Morgan (Plant Manager)',
        orders_count INTEGER DEFAULT 4,
        total_planned_hours NUMERIC(8, 2) DEFAULT 80.00,
        utilization_percent NUMERIC(5, 2) DEFAULT 90.00,
        reason TEXT,
        changes_description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.service_risks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        risk_code VARCHAR(50) NOT NULL,
        customer VARCHAR(255) NOT NULL,
        order_ref VARCHAR(100),
        risk_title TEXT NOT NULL,
        potential_penalty VARCHAR(255),
        financial_exposure NUMERIC(12, 2) DEFAULT 0.00,
        severity VARCHAR(50) DEFAULT 'High Risk',
        impact TEXT,
        recommendation TEXT,
        is_mitigated BOOLEAN DEFAULT false,
        mitigated_at TIMESTAMP,
        mitigated_by VARCHAR(255),
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
  } finally {
    client.release();
  }
}

/**
 * Ensures Warehouse, Procurement, WMS, Traceability, and Material Allocation/Consumption
 * tables and columns exist cleanly. Runs after Production Orders migration so all FK targets exist.
 */
export async function runWarehouseMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.warehouses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(100) DEFAULT 'RAW_AND_FINISHED',
        is_active BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS public.location_bins (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
        bin_code VARCHAR(50) NOT NULL,
        aisle VARCHAR(20),
        rack VARCHAR(20),
        shelf VARCHAR(20),
        bin VARCHAR(20),
        zone VARCHAR(50) DEFAULT 'AMBIENT',
        max_capacity NUMERIC(14, 4) DEFAULT 100000,
        is_occupied BOOLEAN NOT NULL DEFAULT false
      );

      ALTER TABLE public.location_bins
        ADD COLUMN IF NOT EXISTS aisle VARCHAR(20),
        ADD COLUMN IF NOT EXISTS rack VARCHAR(20),
        ADD COLUMN IF NOT EXISTS shelf VARCHAR(20),
        ADD COLUMN IF NOT EXISTS bin VARCHAR(20),
        ADD COLUMN IF NOT EXISTS zone VARCHAR(50) DEFAULT 'AMBIENT',
        ADD COLUMN IF NOT EXISTS max_capacity NUMERIC(14, 4) DEFAULT 100000,
        ADD COLUMN IF NOT EXISTS is_occupied BOOLEAN NOT NULL DEFAULT false;

      CREATE TABLE IF NOT EXISTS public.suppliers (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        supplier_code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) DEFAULT 'Raw Material Concentrate',
        materials_supplied TEXT,
        status VARCHAR(50) DEFAULT 'Active',
        otif_score NUMERIC(5, 2) DEFAULT 0.00,
        quality_acceptance_rate NUMERIC(5, 2) DEFAULT 0.00,
        avg_lead_time_days NUMERIC(5, 2) DEFAULT 0.00,
        risk_rating VARCHAR(50) DEFAULT 'Low Risk',
        contact_person VARCHAR(255),
        contact_email VARCHAR(255),
        contact_phone VARCHAR(50),
        last_order VARCHAR(255) DEFAULT 'No POs yet',
        open_orders_count INTEGER DEFAULT 0,
        active_contracts_count INTEGER DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.warehouse_locations (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        warehouse VARCHAR(255) NOT NULL,
        zone VARCHAR(255) NOT NULL,
        rack VARCHAR(100) NOT NULL,
        location VARCHAR(100) NOT NULL,
        full_hierarchy VARCHAR(255),
        capacity_pallets INTEGER NOT NULL DEFAULT 40,
        occupied_pallets INTEGER NOT NULL DEFAULT 0,
        material VARCHAR(255) DEFAULT 'Unoccupied Available Staging Bay',
        material_code VARCHAR(100) DEFAULT 'BIN-EMPTY',
        batch_lot VARCHAR(100) DEFAULT 'N/A',
        quantity VARCHAR(100) DEFAULT '0 units',
        status VARCHAR(50) DEFAULT 'Available',
        temp VARCHAR(50) DEFAULT '20.0°C',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.wms_receiving (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        po_number VARCHAR(100) NOT NULL,
        supplier VARCHAR(255) NOT NULL,
        item VARCHAR(255) NOT NULL,
        qty VARCHAR(100) NOT NULL,
        dock VARCHAR(100) DEFAULT 'Dock Bay 01',
        carrier VARCHAR(100) DEFAULT 'Titan Freight Lines',
        trailer_no VARCHAR(100),
        temp_check VARCHAR(50) DEFAULT 'Ambient',
        bol_number VARCHAR(100),
        status VARCHAR(50) DEFAULT 'Dock Arrived',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.finished_goods (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID,
        sku VARCHAR(100) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        finished_lot VARCHAR(100) NOT NULL,
        batch_number VARCHAR(100) NOT NULL,
        quantity VARCHAR(100) NOT NULL,
        storage_location VARCHAR(255) NOT NULL,
        production_date DATE DEFAULT CURRENT_DATE,
        expiry_date DATE,
        qa_status VARCHAR(50) DEFAULT 'QA Released',
        pallet_serial VARCHAR(150),
        shipment_status VARCHAR(50) DEFAULT 'Ready to Ship',
        destination VARCHAR(255),
        temp_check VARCHAR(100) DEFAULT 'Ambient Controlled',
        notes TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.purchase_orders (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID,
        po_number VARCHAR(100) NOT NULL,
        supplier_id VARCHAR(64),
        supplier_name VARCHAR(255) NOT NULL,
        supplier_code VARCHAR(100),
        order_date VARCHAR(50),
        delivery_due_date VARCHAR(50),
        tax_amount NUMERIC(12, 2) DEFAULT 0,
        total_amount_usd NUMERIC(12, 2) DEFAULT 0,
        currency VARCHAR(20) DEFAULT 'USD',
        items_count INTEGER DEFAULT 1,
        status VARCHAR(50) DEFAULT 'Submitted',
        receiving_status VARCHAR(100) DEFAULT 'Pending Dock Arrival',
        buyer VARCHAR(255),
        priority VARCHAR(50) DEFAULT 'Standard',
        lines JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.purchase_orders
        ADD COLUMN IF NOT EXISTS plant_id UUID,
        ADD COLUMN IF NOT EXISTS supplier_id VARCHAR(64),
        ADD COLUMN IF NOT EXISTS supplier_code VARCHAR(100),
        ADD COLUMN IF NOT EXISTS order_date VARCHAR(50),
        ADD COLUMN IF NOT EXISTS delivery_due_date VARCHAR(50),
        ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS total_amount_usd NUMERIC(12, 2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS currency VARCHAR(20) DEFAULT 'USD',
        ADD COLUMN IF NOT EXISTS items_count INTEGER DEFAULT 1,
        ADD COLUMN IF NOT EXISTS receiving_status VARCHAR(100) DEFAULT 'Pending Dock Arrival',
        ADD COLUMN IF NOT EXISTS buyer VARCHAR(255),
        ADD COLUMN IF NOT EXISTS priority VARCHAR(50) DEFAULT 'Standard',
        ADD COLUMN IF NOT EXISTS lines JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.inventory_lots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        lot_number VARCHAR(100) NOT NULL UNIQUE,
        lot_type VARCHAR(50) NOT NULL,
        supplier_name VARCHAR(255),
        supplier_lot_number VARCHAR(100),
        initial_quantity NUMERIC(14, 4) NOT NULL,
        current_quantity NUMERIC(14, 4) NOT NULL,
        reserved_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0.00,
        uom VARCHAR(50) NOT NULL,
        location_bin_id UUID REFERENCES public.location_bins(id) ON DELETE SET NULL,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        mfg_date TIMESTAMP,
        received_date TIMESTAMP,
        expiry_date TIMESTAMP,
        status VARCHAR(50) NOT NULL DEFAULT 'RELEASED',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.inventory_lots
        ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS supplier_lot_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS reserved_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS location_bin_id UUID,
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS mfg_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS received_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS expiry_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.raw_material_consumption (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        raw_material_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        inventory_lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        inventory_deducted BOOLEAN NOT NULL DEFAULT false,
        inventory_deducted_at TIMESTAMPTZ,
        created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.inventory_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
        processing_order_id UUID REFERENCES public.production_orders(id) ON DELETE CASCADE,
        actual_consumption_id UUID REFERENCES public.raw_material_consumption(id) ON DELETE CASCADE,
        type VARCHAR(50) NOT NULL,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        previous_quantity NUMERIC(14, 4),
        remaining_quantity NUMERIC(14, 4),
        from_bin_id UUID REFERENCES public.location_bins(id) ON DELETE SET NULL,
        to_bin_id UUID REFERENCES public.location_bins(id) ON DELETE SET NULL,
        reference_type VARCHAR(100),
        reference_id VARCHAR(255),
        notes TEXT,
        performed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.inventory_transactions
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS processing_order_id UUID REFERENCES public.production_orders(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS actual_consumption_id UUID REFERENCES public.raw_material_consumption(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS previous_quantity NUMERIC(14, 4),
        ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(14, 4),
        ADD COLUMN IF NOT EXISTS from_bin_id UUID,
        ADD COLUMN IF NOT EXISTS to_bin_id UUID,
        ADD COLUMN IF NOT EXISTS reference_type VARCHAR(100),
        ADD COLUMN IF NOT EXISTS reference_id VARCHAR(255),
        ADD COLUMN IF NOT EXISTS notes TEXT,
        ADD COLUMN IF NOT EXISTS performed_by UUID,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.goods_receipts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        grn_number VARCHAR(100) NOT NULL UNIQUE,
        po_number VARCHAR(100),
        vendor_name VARCHAR(255) NOT NULL,
        received_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        received_date TIMESTAMP NOT NULL DEFAULT NOW(),
        status VARCHAR(50) NOT NULL DEFAULT 'COMPLETED',
        lot_number VARCHAR(100),
        dock_bay VARCHAR(100),
        carrier VARCHAR(100),
        truck_number VARCHAR(100),
        bol_number VARCHAR(100),
        temperature VARCHAR(64),
        qa_status VARCHAR(64),
        items JSONB DEFAULT '[]'::jsonb
      );

      ALTER TABLE public.goods_receipts
        ADD COLUMN IF NOT EXISTS po_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS lot_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS dock_bay VARCHAR(100),
        ADD COLUMN IF NOT EXISTS carrier VARCHAR(100),
        ADD COLUMN IF NOT EXISTS truck_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS bol_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS temperature VARCHAR(64),
        ADD COLUMN IF NOT EXISTS qa_status VARCHAR(64),
        ADD COLUMN IF NOT EXISTS items JSONB DEFAULT '[]'::jsonb;

      CREATE TABLE IF NOT EXISTS public.shipment_orders (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID,
        shipment_number VARCHAR(100),
        customer_name VARCHAR(255) NOT NULL,
        carrier VARCHAR(100) DEFAULT 'Swift Freight Logistics',
        tracking_number VARCHAR(100),
        status VARCHAR(50) NOT NULL DEFAULT 'Scheduled',
        dispatch_date TIMESTAMP DEFAULT NOW(),
        shipped_lots JSONB DEFAULT '[]'::jsonb,
        order_number VARCHAR(100),
        finished_goods VARCHAR(255),
        batch_lot VARCHAR(100),
        quantity VARCHAR(100),
        uom VARCHAR(50) DEFAULT 'Cases',
        pallet_count INTEGER DEFAULT 1,
        destination VARCHAR(255),
        trailer_no VARCHAR(100),
        seal_no VARCHAR(100),
        bol_number VARCHAR(100),
        tracking_milestones JSONB DEFAULT '[]'::jsonb,
        customer_order_id UUID,
        sku_id UUID,
        pallets NUMERIC(12, 2),
        shipped_quantity NUMERIC(14, 4),
        inventory_deducted BOOLEAN DEFAULT false,
        inventory_deducted_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.shipment_orders
        ADD COLUMN IF NOT EXISTS shipped_lots JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS order_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS finished_goods VARCHAR(255),
        ADD COLUMN IF NOT EXISTS batch_lot VARCHAR(100),
        ADD COLUMN IF NOT EXISTS quantity VARCHAR(100),
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50) DEFAULT 'Cases',
        ADD COLUMN IF NOT EXISTS pallet_count INTEGER DEFAULT 1,
        ADD COLUMN IF NOT EXISTS destination VARCHAR(255),
        ADD COLUMN IF NOT EXISTS trailer_no VARCHAR(100),
        ADD COLUMN IF NOT EXISTS seal_no VARCHAR(100),
        ADD COLUMN IF NOT EXISTS bol_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS tracking_milestones JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS customer_order_id UUID,
        ADD COLUMN IF NOT EXISTS sku_id UUID,
        ADD COLUMN IF NOT EXISTS pallets NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS shipped_quantity NUMERIC(14, 4),
        ADD COLUMN IF NOT EXISTS inventory_deducted BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS inventory_deducted_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.raw_material_allocations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
        material_name VARCHAR(255),
        sku_code VARCHAR(100),
        required_quantity NUMERIC(14, 4) NOT NULL,
        allocated_quantity NUMERIC(14, 4) NOT NULL,
        remaining_quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL DEFAULT 'KG',
        status VARCHAR(50) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.raw_material_reservations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
        material_name VARCHAR(255),
        sku_code VARCHAR(100),
        required_quantity NUMERIC(14, 4) NOT NULL,
        allocated_quantity NUMERIC(14, 4) NOT NULL,
        reserved_quantity NUMERIC(14, 4) NOT NULL,
        remaining_reservation_quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL DEFAULT 'KG',
        status VARCHAR(50) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.raw_material_ingredient_selections (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        bom_id UUID NOT NULL REFERENCES public.boms(id) ON DELETE CASCADE,
        bom_item_id UUID REFERENCES public.bom_items(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
        material_name VARCHAR(255),
        sku_code VARCHAR(100),
        required_quantity NUMERIC(14, 4) NOT NULL,
        available_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0.00,
        allocated_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0.00,
        reserved_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0.00,
        uom VARCHAR(50) NOT NULL DEFAULT 'KG',
        status VARCHAR(50) NOT NULL DEFAULT 'SELECTED',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

    `);

    // Ensure nullable columns in schema/warehouse.ts don't retain legacy NOT NULL constraints from 0000 snapshot
    await client.query(`
      DO $$ BEGIN
        ALTER TABLE public.shipment_orders ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.shipment_orders ALTER COLUMN plant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.shipment_orders ALTER COLUMN shipment_number DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.shipment_orders ALTER COLUMN dispatch_date DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
    `);
  } finally {
    client.release();
  }
}
