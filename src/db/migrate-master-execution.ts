import { pool } from "../config/database.js";

/**
 * Ensures all Master Data tables and columns exist in PostgreSQL before
 * Planning, Production Orders, and Warehouse tables that reference them.
 */
export async function runMasterDataMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.product_families (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) DEFAULT 'Finished Goods',
        plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        allergen_risk VARCHAR(100) DEFAULT 'None',
        standard_margin VARCHAR(50) DEFAULT '55.0%',
        status VARCHAR(50) DEFAULT 'Active',
        effective_from VARCHAR(50),
        effective_to VARCHAR(50),
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.product_families
        ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'Finished Goods',
        ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS allergen_risk VARCHAR(100) DEFAULT 'None',
        ADD COLUMN IF NOT EXISTS standard_margin VARCHAR(50) DEFAULT '55.0%',
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS effective_from VARCHAR(50),
        ADD COLUMN IF NOT EXISTS effective_to VARCHAR(50),
        ADD COLUMN IF NOT EXISTS description TEXT,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.skus (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        sku_code VARCHAR(100) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        family_id UUID REFERENCES public.product_families(id) ON DELETE SET NULL,
        uom VARCHAR(50) NOT NULL DEFAULT 'Units',
        barcode VARCHAR(100),
        standard_cost NUMERIC(12, 4) DEFAULT 0.00,
        shelf_life_days INTEGER DEFAULT 365,
        picking_policy VARCHAR(50),
        min_stock_level NUMERIC(12, 2) DEFAULT 1000,
        max_stock_level NUMERIC(12, 2) DEFAULT 50000,
        description TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.skus
        ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS family_id UUID,
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50) NOT NULL DEFAULT 'Units',
        ADD COLUMN IF NOT EXISTS barcode VARCHAR(100),
        ADD COLUMN IF NOT EXISTS standard_cost NUMERIC(12, 4) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS shelf_life_days INTEGER DEFAULT 365,
        ADD COLUMN IF NOT EXISTS picking_policy VARCHAR(50),
        ADD COLUMN IF NOT EXISTS min_stock_level NUMERIC(12, 2) DEFAULT 1000,
        ADD COLUMN IF NOT EXISTS max_stock_level NUMERIC(12, 2) DEFAULT 50000,
        ADD COLUMN IF NOT EXISTS description TEXT,
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.boms (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        bom_number VARCHAR(100),
        version VARCHAR(50) NOT NULL DEFAULT 'v1.0',
        name VARCHAR(255) NOT NULL,
        batch_size NUMERIC(12, 2) NOT NULL DEFAULT 10000,
        batch_uom VARCHAR(50) NOT NULL DEFAULT 'Units',
        yield_percent NUMERIC(5, 2) DEFAULT 98.50,
        is_default BOOLEAN NOT NULL DEFAULT true,
        status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
        approval_status VARCHAR(50) DEFAULT 'Draft',
        effective_date TIMESTAMP,
        created_by VARCHAR(100) DEFAULT 'Sarah Jenkins',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.boms
        ADD COLUMN IF NOT EXISTS bom_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS approval_status VARCHAR(50) DEFAULT 'Draft',
        ADD COLUMN IF NOT EXISTS effective_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS created_by VARCHAR(100) DEFAULT 'Sarah Jenkins',
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.bom_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        bom_id UUID NOT NULL REFERENCES public.boms(id) ON DELETE CASCADE,
        component_sku_id UUID REFERENCES public.skus(id) ON DELETE RESTRICT,
        component_name VARCHAR(255),
        sku_code VARCHAR(50),
        quantity NUMERIC(14, 4) NOT NULL,
        scrap_percentage NUMERIC(5, 2) DEFAULT 0.00,
        uom VARCHAR(50) NOT NULL,
        sequence INTEGER NOT NULL DEFAULT 1,
        stage VARCHAR(100) DEFAULT 'MIXING'
      );

      ALTER TABLE public.bom_items
        ADD COLUMN IF NOT EXISTS component_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS sku_code VARCHAR(50),
        ADD COLUMN IF NOT EXISTS scrap_percentage NUMERIC(5, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS sequence INTEGER NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS stage VARCHAR(100) DEFAULT 'MIXING';

      CREATE TABLE IF NOT EXISTS public.work_centers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL DEFAULT 'PACKAGING',
        capacity VARCHAR(100),
        capacity_per_hour NUMERIC(10, 2) DEFAULT 5000,
        hourly_rate NUMERIC(10, 2) DEFAULT 1500,
        line_id VARCHAR(100),
        line_name VARCHAR(255),
        status VARCHAR(50) DEFAULT 'Active',
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.work_centers
        ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT 'PACKAGING',
        ADD COLUMN IF NOT EXISTS capacity VARCHAR(100),
        ADD COLUMN IF NOT EXISTS capacity_per_hour NUMERIC(10, 2) DEFAULT 5000,
        ADD COLUMN IF NOT EXISTS hourly_rate NUMERIC(10, 2) DEFAULT 1500,
        ADD COLUMN IF NOT EXISTS line_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS line_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

      CREATE TABLE IF NOT EXISTS public.production_lines (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        work_center_id UUID REFERENCES public.work_centers(id) ON DELETE SET NULL,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        line_type VARCHAR(100) DEFAULT 'BOTTLING',
        nominal_speed_bpm INTEGER DEFAULT 250,
        status VARCHAR(50) DEFAULT 'RUNNING',
        health_score INTEGER DEFAULT 94,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.lines (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        plant_id UUID,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        line_type VARCHAR(100) DEFAULT 'BOTTLING',
        nominal_speed_bpm INTEGER DEFAULT 250,
        status VARCHAR(50) DEFAULT 'RUNNING',
        health_score INTEGER DEFAULT 94,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.shifts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(100) NOT NULL,
        start_time VARCHAR(10) NOT NULL,
        end_time VARCHAR(10) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS public.asset_types (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        code VARCHAR(50),
        name VARCHAR(150) NOT NULL,
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.criticality_levels (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        code VARCHAR(50),
        name VARCHAR(150) NOT NULL,
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.assets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        line_id UUID REFERENCES public.production_lines(id) ON DELETE SET NULL,
        asset_id VARCHAR(50),
        asset_code VARCHAR(100),
        name VARCHAR(255) NOT NULL,
        type VARCHAR(100),
        line_name VARCHAR(255),
        plant_name VARCHAR(255),
        criticality VARCHAR(100),
        critical_level VARCHAR(50) DEFAULT 'CRITICAL_P1',
        model_number VARCHAR(100),
        manufacturer VARCHAR(100),
        status VARCHAR(50) DEFAULT 'OPERATIONAL',
        health_score INTEGER DEFAULT 95,
        health_percent INTEGER DEFAULT 92,
        rated_speed VARCHAR(100),
        mtbf_hours NUMERIC(10, 2) DEFAULT 412.5,
        mttr_hours NUMERIC(10, 2) DEFAULT 1.8,
        serial_number VARCHAR(100),
        nameplate_power VARCHAR(50),
        warranty_expiry VARCHAR(50),
        operating_hours INTEGER,
        location VARCHAR(100),
        install_date TIMESTAMP,
        last_service_date TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.assets
        ADD COLUMN IF NOT EXISTS asset_id VARCHAR(50),
        ADD COLUMN IF NOT EXISTS asset_code VARCHAR(100),
        ADD COLUMN IF NOT EXISTS type VARCHAR(100),
        ADD COLUMN IF NOT EXISTS line_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS plant_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS criticality VARCHAR(100),
        ADD COLUMN IF NOT EXISTS critical_level VARCHAR(50) DEFAULT 'CRITICAL_P1',
        ADD COLUMN IF NOT EXISTS model_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS manufacturer VARCHAR(100),
        ADD COLUMN IF NOT EXISTS health_score INTEGER DEFAULT 95,
        ADD COLUMN IF NOT EXISTS health_percent INTEGER DEFAULT 92,
        ADD COLUMN IF NOT EXISTS rated_speed VARCHAR(100),
        ADD COLUMN IF NOT EXISTS mtbf_hours NUMERIC(10, 2) DEFAULT 412.5,
        ADD COLUMN IF NOT EXISTS mttr_hours NUMERIC(10, 2) DEFAULT 1.8,
        ADD COLUMN IF NOT EXISTS serial_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS nameplate_power VARCHAR(50),
        ADD COLUMN IF NOT EXISTS warranty_expiry VARCHAR(50),
        ADD COLUMN IF NOT EXISTS operating_hours INTEGER,
        ADD COLUMN IF NOT EXISTS location VARCHAR(100),
        ADD COLUMN IF NOT EXISTS install_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS last_service_date TIMESTAMP,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.staff (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        employee_code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        designation VARCHAR(100) NOT NULL,
        shift_code VARCHAR(50) DEFAULT 'SHIFT_A',
        phone VARCHAR(50),
        is_available BOOLEAN NOT NULL DEFAULT true,
        certifications JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.quality_specs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
        spec_id VARCHAR(50) UNIQUE,
        specification_title VARCHAR(255),
        sku_code VARCHAR(50),
        sku_name VARCHAR(255),
        parameter VARCHAR(255),
        parameter_name VARCHAR(150),
        target VARCHAR(50),
        target_value NUMERIC(10, 3),
        min VARCHAR(50),
        min_tolerance NUMERIC(10, 3),
        max VARCHAR(50),
        max_tolerance NUMERIC(10, 3),
        uom VARCHAR(50),
        criticality VARCHAR(100),
        is_ccp BOOLEAN DEFAULT false,
        critical_limit VARCHAR(255),
        test_method VARCHAR(255),
        approval_status VARCHAR(50) DEFAULT 'Draft',
        revision VARCHAR(50) DEFAULT 'Rev 1.0',
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      ALTER TABLE public.quality_specs
        ADD COLUMN IF NOT EXISTS spec_id VARCHAR(50),
        ADD COLUMN IF NOT EXISTS specification_title VARCHAR(255),
        ADD COLUMN IF NOT EXISTS sku_code VARCHAR(50),
        ADD COLUMN IF NOT EXISTS sku_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS parameter VARCHAR(255),
        ADD COLUMN IF NOT EXISTS target VARCHAR(50),
        ADD COLUMN IF NOT EXISTS min VARCHAR(50),
        ADD COLUMN IF NOT EXISTS max VARCHAR(50),
        ADD COLUMN IF NOT EXISTS criticality VARCHAR(100),
        ADD COLUMN IF NOT EXISTS critical_limit VARCHAR(255),
        ADD COLUMN IF NOT EXISTS test_method VARCHAR(255),
        ADD COLUMN IF NOT EXISTS approval_status VARCHAR(50) DEFAULT 'Draft',
        ADD COLUMN IF NOT EXISTS revision VARCHAR(50) DEFAULT 'Rev 1.0',
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.routings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        routing_code VARCHAR(100) NOT NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        line_id UUID REFERENCES public.production_lines(id) ON DELETE SET NULL,
        revision VARCHAR(50) NOT NULL DEFAULT 'R1',
        approval_status VARCHAR(50) NOT NULL DEFAULT 'Approved',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        std_run_rate_bph INTEGER NOT NULL DEFAULT 12000,
        setup_duration_min INTEGER NOT NULL DEFAULT 45,
        expected_yield_pct NUMERIC(5, 2) NOT NULL DEFAULT 98.50,
        effective_from TIMESTAMP,
        effective_to TIMESTAMP,
        notes TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.routing_steps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        routing_id UUID NOT NULL REFERENCES public.routings(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL DEFAULT 10,
        operation_code VARCHAR(100) NOT NULL,
        operation_name VARCHAR(255) NOT NULL,
        work_center_id UUID REFERENCES public.work_centers(id) ON DELETE SET NULL,
        std_duration_min NUMERIC(10, 2) DEFAULT 15.00,
        setup_duration_min NUMERIC(10, 2) DEFAULT 10.00,
        crew_size INTEGER DEFAULT 2,
        is_quality_gate BOOLEAN NOT NULL DEFAULT false,
        instructions TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.changeover_rules (
        id VARCHAR(64) PRIMARY KEY,
        matrix_id VARCHAR(64),
        from_sku_id VARCHAR(64),
        from_sku_code VARCHAR(64),
        from_family VARCHAR(128),
        to_sku_id VARCHAR(64),
        to_sku_code VARCHAR(64),
        to_family VARCHAR(128),
        changeover_duration_min INTEGER DEFAULT 30,
        sanitation_class VARCHAR(255),
        allergen_cleaning_required BOOLEAN DEFAULT false,
        notes TEXT,
        status VARCHAR(32) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.operations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        operation_code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        sequence INTEGER DEFAULT 10,
        department VARCHAR(100) DEFAULT 'Packaging',
        std_duration_min INTEGER DEFAULT 45,
        setup_duration_min INTEGER DEFAULT 15,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.line_targets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        target_id VARCHAR(50),
        plant_id VARCHAR(50) DEFAULT 'PLT-01',
        line_id VARCHAR(50) NOT NULL,
        line_name VARCHAR(255),
        sku_id VARCHAR(50),
        sku_code VARCHAR(50),
        sku_name VARCHAR(255),
        shift VARCHAR(100) DEFAULT 'Morning Shift (A)',
        target_quantity INTEGER DEFAULT 0,
        target_oee_pct NUMERIC(5, 2) DEFAULT 85.00,
        target_speed_bpm INTEGER DEFAULT 250,
        effective_date TIMESTAMP DEFAULT NOW(),
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.packaging (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        pack_code VARCHAR(50) NOT NULL,
        name VARCHAR(255),
        sku_id VARCHAR(100),
        sku_code VARCHAR(50),
        sku_name VARCHAR(255),
        units_per_pack INTEGER DEFAULT 24,
        pack_type VARCHAR(255) DEFAULT 'Corrugated Tray & Shrink Wrap',
        case_configuration VARCHAR(255) DEFAULT '4x6 Units (24 Count)',
        pallet_configuration VARCHAR(255) DEFAULT '60 Cases / 1,440 Units per Pallet',
        pallet_count INTEGER DEFAULT 60,
        packaging_uom VARCHAR(50) DEFAULT 'CASE-24',
        tare_weight_kg NUMERIC(10, 2) DEFAULT 12.50,
        gross_weight_kg NUMERIC(10, 2) DEFAULT 12.50,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.sanitation_classes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        class_id VARCHAR(50),
        sanitation_id VARCHAR(50),
        code VARCHAR(50),
        name VARCHAR(255),
        sanitation_class VARCHAR(255),
        description TEXT,
        duration_min INTEGER DEFAULT 45,
        wash_duration_min INTEGER DEFAULT 45,
        cleaning_method VARCHAR(255),
        cleaning_level VARCHAR(100),
        risk_level VARCHAR(100),
        applicable_products TEXT,
        chemical_agent VARCHAR(255),
        validation_method VARCHAR(255),
        frequency VARCHAR(100),
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.allergen_rules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        rule_id VARCHAR(50),
        allergen_id VARCHAR(50),
        rule_code VARCHAR(50),
        allergen_type VARCHAR(100),
        allergen_name VARCHAR(255),
        sku_id VARCHAR(100),
        sku_code VARCHAR(100),
        risk_level VARCHAR(100),
        cleaning_protocol VARCHAR(255),
        protocol VARCHAR(255),
        changeover_restriction VARCHAR(255),
        verification_test VARCHAR(255),
        required_downtime_min INTEGER DEFAULT 60,
        validation_required BOOLEAN DEFAULT true,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      ALTER TABLE public.allergen_rules
        ADD COLUMN IF NOT EXISTS rule_id VARCHAR(50),
        ADD COLUMN IF NOT EXISTS allergen_id VARCHAR(50),
        ADD COLUMN IF NOT EXISTS allergen_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS sku_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS sku_code VARCHAR(100),
        ADD COLUMN IF NOT EXISTS risk_level VARCHAR(100),
        ADD COLUMN IF NOT EXISTS protocol VARCHAR(255),
        ADD COLUMN IF NOT EXISTS changeover_restriction VARCHAR(255),
        ADD COLUMN IF NOT EXISTS verification_test VARCHAR(255),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.uoms (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) DEFAULT 'Packaging',
        type VARCHAR(100) DEFAULT 'Packaging',
        base_unit VARCHAR(100) DEFAULT 'EA',
        conversion_factor NUMERIC(10, 4) DEFAULT 1.0000,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.labour_allocations (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id UUID,
        plant_id VARCHAR(64) DEFAULT 'PLT-01',
        shift VARCHAR(50) DEFAULT 'Shift A',
        line VARCHAR(255) NOT NULL,
        line_id VARCHAR(64),
        required INTEGER NOT NULL DEFAULT 1,
        assigned INTEGER NOT NULL DEFAULT 0,
        supervisor VARCHAR(255) NOT NULL,
        supervisor_id VARCHAR(64),
        status VARCHAR(50) DEFAULT 'Full Coverage',
        notes TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.labour_standards (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        standard_id VARCHAR(50),
        line_id VARCHAR(50),
        line_name VARCHAR(255),
        standard_crew INTEGER DEFAULT 8,
        std_labor_hours_per_1k_units NUMERIC(10, 2) DEFAULT 2.00,
        direct_cost_per_hour VARCHAR(50) DEFAULT '$25.00',
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.employee_skills (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        employee_id VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        department VARCHAR(150) NOT NULL DEFAULT 'Production Operations',
        department_id VARCHAR(50),
        role VARCHAR(150) NOT NULL DEFAULT 'Line Operator',
        plant_id VARCHAR(50) DEFAULT 'PLT-01',
        plant_name VARCHAR(150) DEFAULT 'Plant 1 - Meat Processing & Smokehouse Facility',
        skill_level VARCHAR(100) NOT NULL DEFAULT 'Level 2 (Certified Operator)',
        skills JSONB NOT NULL DEFAULT '[]'::jsonb,
        certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
        assigned_line_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.ccp_limits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ccp_number VARCHAR(50) NOT NULL UNIQUE,
        process_step VARCHAR(255) NOT NULL,
        hazard VARCHAR(255) NOT NULL,
        critical_limit VARCHAR(255) NOT NULL,
        auto_divert_action VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Critical Mandatory',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.storage_resources (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        resource_id VARCHAR(50) UNIQUE,
        resource_code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        resource_type VARCHAR(100) NOT NULL DEFAULT 'Selective Pallet Rack',
        plant_id VARCHAR(50) DEFAULT 'PLT-01',
        plant_name VARCHAR(150) DEFAULT 'Plant 1 - Meat Processing & Smokehouse Facility',
        zone VARCHAR(100) DEFAULT 'General Staging',
        capacity_unit VARCHAR(50) DEFAULT 'Pallet Positions',
        total_capacity INTEGER DEFAULT 500,
        capacity VARCHAR(100) DEFAULT '500 Pallet Positions',
        current_occupancy VARCHAR(100) DEFAULT '0 Pallets (0%)',
        temperature_zone VARCHAR(100) DEFAULT 'Ambient (18°C - 24°C)',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        effective_from VARCHAR(50) DEFAULT '2025-01-01',
        effective_to VARCHAR(50) DEFAULT '2030-12-31',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.storage_types (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        type_code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) DEFAULT 'Warehouse Storage',
        description TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Nullable adjustments & upsert indexes guarded so existing databases never fail
    await client.query(`
      DO $$ BEGIN
        ALTER TABLE public.product_families ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.bom_items ALTER COLUMN component_sku_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.work_centers ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.work_centers ALTER COLUMN plant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.production_lines ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.production_lines ALTER COLUMN plant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.assets ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.assets ALTER COLUMN plant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.assets ALTER COLUMN asset_code DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.quality_specs ALTER COLUMN tenant_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.quality_specs ALTER COLUMN sku_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.quality_specs ALTER COLUMN parameter_name DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.quality_specs ALTER COLUMN target_value DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_product_families_code_unique ON public.product_families (code);
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_operations_code_unique ON public.operations (operation_code);
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_criticality_levels_name_unique ON public.criticality_levels (name);
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_ccp_limits_ccp_number_unique ON public.ccp_limits (ccp_number);
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_resources_code_unique ON public.storage_resources (resource_code);
      EXCEPTION WHEN others THEN NULL; END $$;
    `);
  } finally {
    client.release();
  }
}

/**
 * Ensures Production Batch Execution, Traceability, Continuous Improvement (with tenant_id!),
 * Plant Manager, Maintenance extras, Integrations, Data Health, and Billing tables exist.
 */
export async function runExecutionAndModulesMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.batches (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        batch_number VARCHAR(100) NOT NULL UNIQUE,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        recipe_version VARCHAR(50) NOT NULL DEFAULT 'v1.0',
        tank_number VARCHAR(50) DEFAULT 'T-01',
        target_volume NUMERIC(12, 2) NOT NULL,
        actual_volume NUMERIC(12, 2) DEFAULT 0.00,
        uom VARCHAR(50) NOT NULL DEFAULT 'Liters',
        current_step INTEGER NOT NULL DEFAULT 1,
        progress_percent INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(50) NOT NULL DEFAULT 'Draft',
        started_at TIMESTAMP,
        completed_at TIMESTAMP,
        completed_by VARCHAR(100),
        completed_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.batches
        ADD COLUMN IF NOT EXISTS tank_number VARCHAR(50) DEFAULT 'T-01',
        ADD COLUMN IF NOT EXISTS actual_volume NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS completed_by VARCHAR(100),
        ADD COLUMN IF NOT EXISTS completed_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.batch_steps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        step_number INTEGER NOT NULL,
        step_name VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        operator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
        verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        parameters JSONB DEFAULT '{}'::jsonb,
        started_at TIMESTAMP,
        completed_at TIMESTAMP,
        notes TEXT
      );

      CREATE TABLE IF NOT EXISTS public.downtime_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        line_id UUID NOT NULL REFERENCES public.production_lines(id) ON DELETE CASCADE,
        asset_id UUID REFERENCES public.assets(id) ON DELETE SET NULL,
        order_id UUID REFERENCES public.production_orders(id) ON DELETE SET NULL,
        reason_code VARCHAR(100) NOT NULL,
        category VARCHAR(100) NOT NULL DEFAULT 'UNPLANNED_STOPPAGE',
        start_time TIMESTAMP NOT NULL,
        end_time TIMESTAMP,
        duration_minutes INTEGER NOT NULL DEFAULT 0,
        comments TEXT,
        logged_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.shift_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        line_id UUID NOT NULL REFERENCES public.production_lines(id) ON DELETE CASCADE,
        order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        shift_code VARCHAR(50) NOT NULL,
        operator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
        hour_window VARCHAR(50) NOT NULL,
        good_units_produced INTEGER NOT NULL DEFAULT 0,
        scrap_units_produced INTEGER NOT NULL DEFAULT 0,
        logged_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.processing_batch_steps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        routing_step_id UUID NOT NULL REFERENCES public.routing_steps(id) ON DELETE RESTRICT,
        step_name VARCHAR(255) NOT NULL,
        sequence INTEGER NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'PLANNED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT processing_batch_steps_batch_routing_step_unique UNIQUE (processing_batch_id, routing_step_id)
      );

      CREATE TABLE IF NOT EXISTS public.recipe_executions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        recipe_id UUID NOT NULL REFERENCES public.boms(id) ON DELETE CASCADE,
        bom_id UUID REFERENCES public.boms(id) ON DELETE CASCADE,
        recipe_component_id UUID NOT NULL REFERENCES public.bom_items(id) ON DELETE RESTRICT,
        component_sku_id UUID REFERENCES public.skus(id) ON DELETE RESTRICT,
        component_name VARCHAR(255),
        sku_code VARCHAR(100),
        required_quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL DEFAULT 'KG',
        sequence INTEGER NOT NULL DEFAULT 1,
        stage VARCHAR(100) DEFAULT 'MIXING',
        status VARCHAR(50) NOT NULL DEFAULT 'IN_PROGRESS',
        started_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT recipe_executions_batch_component_unique UNIQUE (processing_batch_id, recipe_component_id)
      );

      CREATE TABLE IF NOT EXISTS public.batch_weighings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        recipe_execution_id UUID REFERENCES public.recipe_executions(id) ON DELETE SET NULL,
        recipe_component_id UUID NOT NULL REFERENCES public.bom_items(id) ON DELETE RESTRICT,
        material VARCHAR(255) NOT NULL,
        sku_code VARCHAR(100),
        planned_quantity NUMERIC(14, 4) NOT NULL,
        actual_weighed_quantity NUMERIC(14, 4) NOT NULL,
        variance NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL DEFAULT 'KG',
        weighed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        weighed_by VARCHAR(100) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'WEIGHED',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT batch_weighings_batch_component_unique UNIQUE (processing_batch_id, recipe_component_id)
      );

      CREATE TABLE IF NOT EXISTS public.batch_process_parameters (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID NOT NULL REFERENCES public.processing_batch_steps(id) ON DELETE CASCADE,
        parameter_name VARCHAR(255) NOT NULL,
        parameter_id VARCHAR(100),
        target_value NUMERIC(14, 4),
        minimum_value NUMERIC(14, 4),
        maximum_value NUMERIC(14, 4),
        actual_value NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        recorded_by VARCHAR(255),
        status VARCHAR(50) NOT NULL DEFAULT 'WITHIN_RANGE',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT batch_process_params_step_param_unique UNIQUE (processing_batch_step_id, parameter_name)
      );

      CREATE TABLE IF NOT EXISTS public.batch_processing_times (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID NOT NULL REFERENCES public.processing_batch_steps(id) ON DELETE CASCADE,
        started_at TIMESTAMPTZ NOT NULL,
        ended_at TIMESTAMPTZ,
        actual_duration NUMERIC(12, 2),
        duration_unit VARCHAR(50) NOT NULL DEFAULT 'MINUTES',
        recorded_by VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'IN_PROGRESS',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.batch_yield_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        actual_input_quantity NUMERIC(14, 4) NOT NULL,
        actual_good_output_quantity NUMERIC(14, 4) NOT NULL,
        input_uom VARCHAR(50) NOT NULL,
        output_uom VARCHAR(50) NOT NULL,
        yield_percent NUMERIC(7, 4) NOT NULL,
        expected_yield_percent NUMERIC(7, 4),
        variance NUMERIC(7, 4),
        recorded_by VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'RECORDED',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.batch_scrap_loss_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        loss_category VARCHAR(100) NOT NULL,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        reason VARCHAR(255) NOT NULL,
        notes TEXT,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        recorded_by VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'RECORDED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.batch_equipment_usage_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        equipment_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE RESTRICT,
        started_at TIMESTAMPTZ NOT NULL,
        ended_at TIMESTAMPTZ,
        actual_duration NUMERIC(12, 2),
        duration_unit VARCHAR(50) NOT NULL DEFAULT 'MINUTES',
        status VARCHAR(50) NOT NULL DEFAULT 'COMPLETED',
        notes TEXT,
        recorded_by VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.batch_labour_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_batch_id UUID NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
        processing_batch_step_id UUID REFERENCES public.processing_batch_steps(id) ON DELETE SET NULL,
        employee_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE RESTRICT,
        started_at TIMESTAMPTZ NOT NULL,
        ended_at TIMESTAMPTZ NOT NULL,
        actual_duration NUMERIC(12, 2) NOT NULL,
        duration_unit VARCHAR(50) NOT NULL DEFAULT 'MINUTES',
        activity_role VARCHAR(100),
        status VARCHAR(50) NOT NULL DEFAULT 'COMPLETED',
        notes TEXT,
        recorded_by VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.lot_genealogies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        parent_lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        child_lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        batch_id UUID REFERENCES public.batches(id) ON DELETE SET NULL,
        quantity_used NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.recall_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        recall_code VARCHAR(100) NOT NULL UNIQUE,
        initiated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        target_lot_number VARCHAR(100) NOT NULL,
        reason VARCHAR(255) NOT NULL,
        scope VARCHAR(100) NOT NULL DEFAULT 'FULL_CHAIN_FORWARD_AND_BACKWARD',
        impact_summary JSONB DEFAULT '{}'::jsonb,
        status VARCHAR(50) NOT NULL DEFAULT 'SIMULATION_COMPLETED',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      -- Common tables (notifications, exceptions, documents, ci_ideas, purchasing_vendors, shift_approvals)
      ALTER TABLE public.notifications
        ADD COLUMN IF NOT EXISTS target_role VARCHAR(100) NOT NULL DEFAULT 'ALL';

      CREATE TABLE IF NOT EXISTS public.shift_approvals (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) DEFAULT 'PLT-01',
        approval_code VARCHAR(100) NOT NULL,
        type VARCHAR(100) NOT NULL,
        details TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        requested_by VARCHAR(255) DEFAULT 'Line Operator',
        proposed_speed INTEGER,
        supervisor_comment TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        approved_at TIMESTAMPTZ
      );

      -- Continuous Improvement tables (all with nullable tenant_id for multi-tenant isolation in ci.service.ts)
      CREATE TABLE IF NOT EXISTS public.ci_rca_investigations (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        title VARCHAR(255) NOT NULL,
        asset_id VARCHAR(100) NOT NULL,
        asset_name VARCHAR(255) NOT NULL,
        line_id VARCHAR(100) NOT NULL,
        line_name VARCHAR(255) NOT NULL,
        source_breakdown_id VARCHAR(100),
        source_work_order_id VARCHAR(100),
        severity VARCHAR(50) NOT NULL DEFAULT 'High',
        status VARCHAR(100) NOT NULL DEFAULT 'Open',
        current_phase VARCHAR(100) NOT NULL DEFAULT 'Event',
        problem_statement TEXT NOT NULL,
        lead_investigator VARCHAR(255) NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        team_members JSONB DEFAULT '[]'::jsonb,
        event_date VARCHAR(50) NOT NULL,
        days_active INTEGER DEFAULT 0,
        why_tree JSONB DEFAULT '[]'::jsonb,
        eight_d JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_rca_investigations
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        ADD COLUMN IF NOT EXISTS team_members JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS why_tree JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS eight_d JSONB DEFAULT '{}'::jsonb;

      CREATE TABLE IF NOT EXISTS public.ci_rca_evidence (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        rca_id VARCHAR(100) NOT NULL,
        type VARCHAR(100) NOT NULL,
        title VARCHAR(255) NOT NULL,
        details TEXT NOT NULL,
        file_url TEXT,
        sample_id VARCHAR(100),
        uploaded_by VARCHAR(255) NOT NULL,
        date VARCHAR(50) NOT NULL,
        updated_by VARCHAR(255),
        updated_at TIMESTAMP,
        activity_history JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_rca_evidence
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS file_url TEXT,
        ADD COLUMN IF NOT EXISTS sample_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS activity_history JSONB DEFAULT '[]'::jsonb;

      CREATE TABLE IF NOT EXISTS public.ci_rca_hypotheses (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        rca_id VARCHAR(100) NOT NULL,
        statement TEXT NOT NULL,
        test_method TEXT NOT NULL,
        evidence_result TEXT,
        validation_status VARCHAR(100) NOT NULL DEFAULT 'In Progress',
        validated_by VARCHAR(255),
        validated_at VARCHAR(50),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_rca_hypotheses
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.ci_capa_actions (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        rca_id VARCHAR(100),
        project_id VARCHAR(100),
        description TEXT NOT NULL,
        action_type VARCHAR(50) NOT NULL DEFAULT 'Corrective',
        owner VARCHAR(255) NOT NULL,
        due_date VARCHAR(50) NOT NULL,
        priority VARCHAR(50) NOT NULL DEFAULT 'Medium',
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        status VARCHAR(50) NOT NULL DEFAULT 'Open',
        completion_date VARCHAR(50),
        evidence_notes TEXT,
        effectiveness_result TEXT,
        prevention_method VARCHAR(120),
        created_by VARCHAR(255),
        verified_by VARCHAR(255),
        verified_at VARCHAR(50),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_capa_actions
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        ADD COLUMN IF NOT EXISTS prevention_method VARCHAR(120),
        ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);

      CREATE TABLE IF NOT EXISTS public.ci_projects (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(100) NOT NULL DEFAULT 'Kaizen Event',
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        line_id VARCHAR(100) NOT NULL,
        asset_id VARCHAR(100),
        linked_rca_id VARCHAR(100),
        sponsor VARCHAR(255) NOT NULL,
        owner VARCHAR(255) NOT NULL,
        start_date VARCHAR(50) NOT NULL,
        target_date VARCHAR(50) NOT NULL,
        status VARCHAR(100) NOT NULL DEFAULT 'In Progress',
        progress INTEGER NOT NULL DEFAULT 0,
        baseline_metric VARCHAR(255) NOT NULL,
        target_metric VARCHAR(255) NOT NULL,
        current_metric VARCHAR(255) NOT NULL,
        projected_savings_annual NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        realized_savings_ytd NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        benefit_status VARCHAR(100) NOT NULL DEFAULT 'Draft',
        locked_by VARCHAR(255),
        locked_at VARCHAR(50),
        unlock_reason TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_projects
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.ci_losses (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        category VARCHAR(100) NOT NULL,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        line_id VARCHAR(100) NOT NULL,
        line_name VARCHAR(255),
        asset_id VARCHAR(100) NOT NULL,
        asset_name VARCHAR(255),
        event_name VARCHAR(255) NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        start_time VARCHAR(50),
        end_time VARCHAR(50),
        hours_lost NUMERIC(8, 2) NOT NULL DEFAULT 0.00,
        units_lost INTEGER NOT NULL DEFAULT 0,
        rework_quantity INTEGER DEFAULT 0,
        input_quantity NUMERIC(12, 2),
        actual_output NUMERIC(12, 2),
        expected_output NUMERIC(12, 2),
        record_type VARCHAR(50),
        material_name VARCHAR(255),
        batch_number VARCHAR(100),
        issue_category VARCHAR(120),
        reported_by VARCHAR(255),
        financial_impact_usd NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        linked_rca_id VARCHAR(100),
        linked_project_id VARCHAR(100),
        trend VARCHAR(50) NOT NULL DEFAULT 'Tracked',
        date VARCHAR(50) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_losses
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS line_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS asset_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        ADD COLUMN IF NOT EXISTS start_time VARCHAR(50),
        ADD COLUMN IF NOT EXISTS end_time VARCHAR(50),
        ADD COLUMN IF NOT EXISTS rework_quantity INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS input_quantity NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS actual_output NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS expected_output NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS record_type VARCHAR(50),
        ADD COLUMN IF NOT EXISTS material_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS issue_category VARCHAR(120),
        ADD COLUMN IF NOT EXISTS reported_by VARCHAR(255);

      CREATE TABLE IF NOT EXISTS public.ci_standards (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        type VARCHAR(100) NOT NULL DEFAULT 'Controlled SOP',
        version VARCHAR(50) NOT NULL DEFAULT 'v1.0',
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        line_id VARCHAR(100),
        asset_id VARCHAR(100),
        source_project_id VARCHAR(100),
        source_rca_id VARCHAR(100),
        owner VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        effective_date VARCHAR(50) NOT NULL,
        review_date VARCHAR(50) NOT NULL,
        approved_by VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_standards
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.ci_verified_solutions (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        asset_id VARCHAR(100) NOT NULL,
        asset_name VARCHAR(255) NOT NULL,
        failure_mode VARCHAR(255) NOT NULL,
        symptom TEXT NOT NULL,
        root_cause TEXT NOT NULL,
        solution_steps TEXT NOT NULL,
        parts_used VARCHAR(255),
        source_rca_id VARCHAR(100),
        verified_by VARCHAR(255) NOT NULL,
        verified_date VARCHAR(50) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Published',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_verified_solutions
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.ci_capex_projects (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        line_id VARCHAR(100) NOT NULL,
        asset_id VARCHAR(100) NOT NULL,
        linked_rca_id VARCHAR(100),
        linked_project_id VARCHAR(100),
        budget NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        estimated_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        actual_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        engineering_justification TEXT NOT NULL,
        status VARCHAR(100) NOT NULL DEFAULT 'Budget Approved',
        owner VARCHAR(255) NOT NULL,
        target_commission_date VARCHAR(50) NOT NULL,
        dossier_ref VARCHAR(100) NOT NULL,
        approval_status VARCHAR(100) NOT NULL DEFAULT 'Approved by Plant GM',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_capex_projects
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.ci_reliability_records (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        asset_id VARCHAR(100) NOT NULL,
        asset_name VARCHAR(255) NOT NULL,
        line_id VARCHAR(100) NOT NULL,
        line_name VARCHAR(255) NOT NULL,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        failures_count INTEGER NOT NULL DEFAULT 0,
        total_downtime_min INTEGER NOT NULL DEFAULT 0,
        mtbf_hrs INTEGER NOT NULL DEFAULT 0,
        mttr_min INTEGER NOT NULL DEFAULT 0,
        last_failure_date VARCHAR(50) NOT NULL,
        failure_category VARCHAR(100) NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        criticality VARCHAR(50) NOT NULL DEFAULT 'Medium',
        is_bad_actor BOOLEAN NOT NULL DEFAULT false,
        bad_actor_reason TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.ci_reliability_records
        ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING';

      -- Plant Manager execution tables
      CREATE TABLE IF NOT EXISTS public.pm_hb_logs (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        pitch_id VARCHAR(100) NOT NULL,
        hour_window VARCHAR(100) NOT NULL,
        target_units INTEGER NOT NULL,
        actual_units INTEGER NOT NULL,
        delta INTEGER NOT NULL,
        cumulative_delta INTEGER NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        variance_reason TEXT,
        corrective_action TEXT,
        shift_code VARCHAR(50) NOT NULL DEFAULT 'Shift A',
        logged_date VARCHAR(50) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_production_schedules (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        sku_id VARCHAR(100),
        sku_name VARCHAR(255) NOT NULL,
        line_id VARCHAR(100) NOT NULL,
        line_name VARCHAR(255) NOT NULL,
        planned_quantity INTEGER NOT NULL,
        start_time VARCHAR(50) NOT NULL,
        end_time VARCHAR(50) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Scheduled',
        locked BOOLEAN NOT NULL DEFAULT false,
        attainment_percent NUMERIC(5, 2) DEFAULT 98.50,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_capacity_plans (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        line_id VARCHAR(100) NOT NULL,
        line_name VARCHAR(255) NOT NULL,
        week_code VARCHAR(50) NOT NULL,
        available_hours NUMERIC(8, 2) NOT NULL,
        planned_hours NUMERIC(8, 2) NOT NULL,
        utilization_percent NUMERIC(5, 2) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Optimal',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_planning_constraints (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        constraint_type VARCHAR(100) NOT NULL,
        rule_description TEXT NOT NULL,
        affected_line VARCHAR(100) NOT NULL,
        schedule_impact VARCHAR(255) NOT NULL,
        risk_level VARCHAR(50) NOT NULL DEFAULT 'Medium',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_recovery_plans (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        scenario_name VARCHAR(255) NOT NULL DEFAULT 'Recovery Scenario',
        type VARCHAR(100) DEFAULT 'Speed Tune',
        status VARCHAR(50) DEFAULT 'PROPOSED',
        speed_boost_percent NUMERIC(5, 2) DEFAULT 0,
        overtime_hours NUMERIC(5, 2) DEFAULT 0,
        projected_recovery_units INTEGER DEFAULT 0,
        feasibility_percent NUMERIC(5, 2) DEFAULT 90,
        estimated_cost_usd NUMERIC(10, 2) DEFAULT 0,
        applied_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_shift_handoffs (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        shift_from VARCHAR(50) NOT NULL,
        shift_to VARCHAR(50) NOT NULL,
        handed_over_by VARCHAR(255) NOT NULL,
        received_by VARCHAR(255) NOT NULL,
        units_produced INTEGER NOT NULL DEFAULT 0,
        scrap_units INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL,
        signature_status VARCHAR(50) NOT NULL DEFAULT 'Digitally Signed',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_machine_telemetry (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        machine_code VARCHAR(100) NOT NULL,
        name VARCHAR(255) NOT NULL,
        line_id VARCHAR(100) NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        status VARCHAR(50) NOT NULL DEFAULT 'RUNNING',
        speed_bph INTEGER NOT NULL DEFAULT 4200,
        rated_speed_bph INTEGER NOT NULL DEFAULT 4500,
        target_count INTEGER NOT NULL DEFAULT 30000,
        produced_count INTEGER NOT NULL DEFAULT 28400,
        scrap_count INTEGER NOT NULL DEFAULT 210,
        runtime_hours NUMERIC(6, 2) NOT NULL DEFAULT 6.80,
        downtime_minutes INTEGER NOT NULL DEFAULT 18,
        efficiency_percent NUMERIC(5, 2) NOT NULL DEFAULT 94.20,
        current_order VARCHAR(100) DEFAULT 'PO-2026-001',
        operator VARCHAR(255) DEFAULT 'Rajesh Sharma',
        process_parameters JSONB,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pm_exceptions (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id VARCHAR(100) NOT NULL DEFAULT 'PLT-01',
        title VARCHAR(255) NOT NULL,
        stage VARCHAR(50) NOT NULL DEFAULT 'PACKAGING',
        severity VARCHAR(50) NOT NULL,
        category VARCHAR(100) NOT NULL,
        asset_or_order VARCHAR(255),
        impact_description TEXT NOT NULL,
        owner VARCHAR(255) NOT NULL DEFAULT 'Unassigned',
        escalation_level VARCHAR(100) NOT NULL DEFAULT 'L1 - Shift Supervisor',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        resolution_notes TEXT,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Maintenance extra columns & tables
      ALTER TABLE public.spare_parts
        ADD COLUMN IF NOT EXISTS linked_assets TEXT DEFAULT '';

      ALTER TABLE public.spare_consumption
        ADD COLUMN IF NOT EXISTS asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS public.maintenance_reports (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID,
        report_code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        description TEXT,
        frequency VARCHAR(50) NOT NULL DEFAULT 'Monthly',
        target_module VARCHAR(50) NOT NULL DEFAULT 'assets',
        data_points INTEGER DEFAULT 0,
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        last_generated_at TIMESTAMP,
        last_export_format VARCHAR(20) DEFAULT 'CSV',
        regulatory_standard VARCHAR(100) DEFAULT 'ISO 55001 / FDA CFR 21',
        created_by VARCHAR(100) DEFAULT 'System',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      -- Integrations, Data Health & Governance, Billing tables
      CREATE TABLE IF NOT EXISTS public.erp_connector_config (
        id VARCHAR(100) PRIMARY KEY DEFAULT 'SAP_S4HANA',
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        system_type VARCHAR(100) DEFAULT 'SAP S/4HANA',
        gateway_endpoint VARCHAR(255) DEFAULT 'sap-prod-gw.corp.flowstate.io:3300',
        client_system VARCHAR(100) DEFAULT 'PRD_100 • S4H_CORP',
        auth_mode VARCHAR(100) DEFAULT 'OAuth2 mTLS Certificate',
        status VARCHAR(50) DEFAULT 'Connected',
        sync_frequency VARCHAR(50) DEFAULT '15 Mins',
        sync_status VARCHAR(100) DEFAULT 'Synchronized (Last: 2 mins ago)',
        connector_health VARCHAR(50) DEFAULT '100%',
        error_queue VARCHAR(50) DEFAULT '0 Errors',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.erp_sync_events (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        time VARCHAR(100) NOT NULL,
        event_type VARCHAR(100) NOT NULL,
        entity_scope VARCHAR(255) NOT NULL,
        records_processed VARCHAR(50) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Success',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.barcode_formats (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        standard VARCHAR(255) NOT NULL,
        use_case VARCHAR(255) NOT NULL,
        ai_app_prefix VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.api_keys (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        key_masked VARCHAR(255) NOT NULL,
        key_hash VARCHAR(255),
        rate_limit VARCHAR(100) NOT NULL DEFAULT '500 req/min',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_missing (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID,
        table_name VARCHAR(255) NOT NULL,
        record_key VARCHAR(255) NOT NULL,
        field_name VARCHAR(255) NOT NULL,
        suggestion TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Open',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_duplicates (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID,
        entity_type VARCHAR(255) NOT NULL,
        primary_record VARCHAR(255) NOT NULL,
        duplicate_record VARCHAR(255) NOT NULL,
        similarity VARCHAR(50) NOT NULL DEFAULT '95% Match',
        status VARCHAR(50) NOT NULL DEFAULT 'Potential Duplicate',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_invalid_references (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID,
        parent_table VARCHAR(255) NOT NULL,
        referenced_field VARCHAR(255) NOT NULL,
        foreign_id VARCHAR(255) NOT NULL,
        issue TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Invalid Reference',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_broken_relationships (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID,
        from_entity VARCHAR(255) NOT NULL,
        to_entity VARCHAR(255) NOT NULL,
        relationship VARCHAR(255) NOT NULL,
        issue TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Broken Relationship',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_stale_records (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID,
        name VARCHAR(255) NOT NULL,
        table_name VARCHAR(255) NOT NULL,
        last_produced VARCHAR(100) NOT NULL,
        inventory_on_hand VARCHAR(50) NOT NULL DEFAULT '0',
        status VARCHAR(50) NOT NULL DEFAULT 'Stale / Obsolete',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_health_remediations (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id VARCHAR(100),
        rule VARCHAR(255) NOT NULL,
        affected_table VARCHAR(255) NOT NULL,
        records_healed VARCHAR(50) DEFAULT '1',
        status VARCHAR(50) NOT NULL DEFAULT 'Auto-Healed',
        execution_timestamp VARCHAR(100),
        details TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.data_migration_batches (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id VARCHAR(64),
        target VARCHAR(255) NOT NULL,
        connector VARCHAR(255) NOT NULL,
        transferred VARCHAR(100) NOT NULL,
        conformity VARCHAR(50) NOT NULL,
        status VARCHAR(100) NOT NULL,
        records_count INTEGER DEFAULT 0,
        details JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.system_governance_reports (
        id VARCHAR(64) PRIMARY KEY,
        tenant_id VARCHAR(64),
        title VARCHAR(255) NOT NULL,
        uptime VARCHAR(50) NOT NULL,
        db_storage VARCHAR(50) NOT NULL,
        api_latency VARCHAR(50) NOT NULL,
        licenses_used INTEGER DEFAULT 13,
        licenses_total INTEGER DEFAULT 100,
        tier VARCHAR(100) DEFAULT 'ENTERPRISE TIER ACTIVE',
        edge_health VARCHAR(100) DEFAULT '99.99% HEALTH',
        status VARCHAR(50) DEFAULT 'PUBLISHED',
        generated_by VARCHAR(128) DEFAULT 'Sarah Jenkins',
        metrics JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        plan_id VARCHAR(100) NOT NULL,
        plan_name VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
        billing_cycle VARCHAR(50) NOT NULL DEFAULT 'MONTHLY',
        amount NUMERIC(12, 2) NOT NULL,
        currency VARCHAR(10) NOT NULL DEFAULT 'INR',
        current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        current_period_end TIMESTAMPTZ NOT NULL,
        razorpay_subscription_id VARCHAR(100),
        razorpay_customer_id VARCHAR(100),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
        order_id VARCHAR(100) NOT NULL,
        payment_id VARCHAR(100),
        amount NUMERIC(12, 2) NOT NULL,
        currency VARCHAR(10) NOT NULL DEFAULT 'INR',
        status VARCHAR(50) NOT NULL DEFAULT 'CREATED',
        method VARCHAR(50),
        receipt_number VARCHAR(100),
        razorpay_signature VARCHAR(255),
        notes JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.payment_webhooks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id VARCHAR(150) NOT NULL UNIQUE,
        event_type VARCHAR(100) NOT NULL,
        payload JSONB NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'PROCESSED',
        error TEXT,
        processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      DO $$ BEGIN
        ALTER TABLE public.spare_consumption ALTER COLUMN work_order_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.recall_events ALTER COLUMN initiated_by DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
      DO $$ BEGIN
        ALTER TABLE public.shift_logs ALTER COLUMN operator_id DROP NOT NULL;
      EXCEPTION WHEN others THEN NULL; END $$;
    `);
  } finally {
    client.release();
  }
}
