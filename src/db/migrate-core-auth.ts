import { pool } from "../config/database.js";

/**
 * Ensures core authentication, tenant, plant, user, and master-admin tables
 * and columns match the Drizzle schema on existing PostgreSQL databases.
 */
export async function runCoreAuthMigration() {
  const client = await pool.connect();
  try {
    console.log("🚀 Starting database migration for Core Auth, Users, Tenants & Master Admin schema...");

    // 1. Upgrade public.plants table with missing columns
    await client.query(`
      ALTER TABLE public.plants
        ADD COLUMN IF NOT EXISTS daily_capacity VARCHAR(100) DEFAULT '350,000 Units/Day';
    `);

    // 2. Upgrade public.users table with missing columns required by auth & admin modules
    await client.query(`
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS department VARCHAR(255),
        ADD COLUMN IF NOT EXISTS department_id UUID,
        ADD COLUMN IF NOT EXISTS plant_location VARCHAR(255),
        ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS role_id UUID,
        ADD COLUMN IF NOT EXISTS shift VARCHAR(100);
    `);

    // 3. Ensure public.companies, public.departments, and tenant settings columns exist
    await client.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS plan VARCHAR(100) DEFAULT 'enterprise',
        ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.companies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        code VARCHAR(50),
        industry VARCHAR(100),
        tax_id VARCHAR(100),
        currency VARCHAR(50) DEFAULT 'USD ($)',
        hq_location VARCHAR(255),
        fiscal_year_start VARCHAR(50) DEFAULT 'January',
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      ALTER TABLE public.companies
        ADD COLUMN IF NOT EXISTS tenant_id UUID,
        ADD COLUMN IF NOT EXISTS code VARCHAR(50),
        ADD COLUMN IF NOT EXISTS industry VARCHAR(100),
        ADD COLUMN IF NOT EXISTS tax_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS currency VARCHAR(50) DEFAULT 'USD ($)',
        ADD COLUMN IF NOT EXISTS hq_location VARCHAR(255),
        ADD COLUMN IF NOT EXISTS fiscal_year_start VARCHAR(50) DEFAULT 'January',
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      CREATE TABLE IF NOT EXISTS public.departments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        manager_name VARCHAR(255),
        dept_head VARCHAR(255),
        cost_center VARCHAR(100),
        operating_shifts VARCHAR(100) DEFAULT 'General Shift',
        status VARCHAR(50) DEFAULT 'Active',
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      ALTER TABLE public.departments
        ADD COLUMN IF NOT EXISTS plant_id UUID,
        ADD COLUMN IF NOT EXISTS manager_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS dept_head VARCHAR(255),
        ADD COLUMN IF NOT EXISTS cost_center VARCHAR(100),
        ADD COLUMN IF NOT EXISTS operating_shifts VARCHAR(100) DEFAULT 'General Shift',
        ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active',
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
    `);

    // 4. Ensure Master Admin & Licensing tables exist
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.plans (
        id VARCHAR(100) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        subtitle TEXT,
        price_monthly NUMERIC(12, 2) NOT NULL DEFAULT '0',
        price_annual NUMERIC(12, 2) NOT NULL DEFAULT '0',
        currency VARCHAR(10) NOT NULL DEFAULT 'CAD',
        duration VARCHAR(50) NOT NULL DEFAULT 'Unlimited',
        user_limit INTEGER NOT NULL DEFAULT 10,
        access_level VARCHAR(50) NOT NULL DEFAULT 'Standard',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        is_popular BOOLEAN NOT NULL DEFAULT false,
        cta_text VARCHAR(100) NOT NULL DEFAULT 'Choose Plan',
        modules JSONB NOT NULL DEFAULT '[]'::jsonb,
        features JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.support_tickets (
        id VARCHAR(100) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
        company_name VARCHAR(255) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        description TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'Open',
        priority VARCHAR(50) NOT NULL DEFAULT 'Medium',
        assigned_to VARCHAR(255),
        resolution TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.platform_settings (
        id VARCHAR(100) PRIMARY KEY DEFAULT 'global',
        platform_name VARCHAR(255) NOT NULL DEFAULT 'MaintenX-OS',
        support_email VARCHAR(255) NOT NULL DEFAULT 'support@maintenx.com',
        require_2fa BOOLEAN NOT NULL DEFAULT true,
        enforce_strong_passwords BOOLEAN NOT NULL DEFAULT true,
        log_all_ips BOOLEAN NOT NULL DEFAULT true,
        maintenance_mode BOOLEAN NOT NULL DEFAULT false,
        maintenance_message TEXT,
        default_currency VARCHAR(10) NOT NULL DEFAULT 'CAD',
        smtp_config JSONB DEFAULT '{}'::jsonb,
        branding JSONB DEFAULT '{}'::jsonb,
        security_policies JSONB,
        system_config JSONB,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.platform_settings
        ADD COLUMN IF NOT EXISTS security_policies JSONB,
        ADD COLUMN IF NOT EXISTS system_config JSONB;

      CREATE TABLE IF NOT EXISTS public.tenant_modules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        module_key VARCHAR(100) NOT NULL,
        is_enabled BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        CONSTRAINT tenant_module_idx UNIQUE (tenant_id, module_key)
      );
    `);

    // 5. Ensure public.approval_rules & upgraded public.user_invitations columns exist
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.approval_rules (
        id VARCHAR(50) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        event VARCHAR(255) NOT NULL,
        tier VARCHAR(100) NOT NULL,
        authorized_roles VARCHAR(255) NOT NULL,
        compliance VARCHAR(150),
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.user_invitations (
        id VARCHAR(50) PRIMARY KEY,
        tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        email VARCHAR(255) NOT NULL,
        role VARCHAR(255) NOT NULL DEFAULT 'Quality / QA',
        role_id UUID,
        department VARCHAR(255) DEFAULT 'Quality',
        department_id UUID,
        plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
        invited_by VARCHAR(255) DEFAULT 'Sarah Jenkins',
        sent_date VARCHAR(20) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'Pending',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE public.user_invitations
        ADD COLUMN IF NOT EXISTS role_id UUID,
        ADD COLUMN IF NOT EXISTS department_id UUID,
        ADD COLUMN IF NOT EXISTS plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL;
    `);

    console.log("✅ Verified Core Auth, Users, Plants, Departments & Master Admin schema");
  } catch (err: any) {
    console.error("❌ Core Auth migration error:", err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.includes("migrate-core-auth")) {
  runCoreAuthMigration()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error(err);
      await pool.end();
      process.exit(1);
    });
}
