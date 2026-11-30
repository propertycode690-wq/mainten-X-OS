"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runProductionOrdersMigration = runProductionOrdersMigration;
const database_js_1 = require("../config/database.js");
async function runProductionOrdersMigration() {
    const client = await database_js_1.pool.connect();
    try {
        console.log("🚀 Starting database migration for production_orders table structure...");
        // 1. Add missing columns safely if they do not exist
        await client.query(`
      ALTER TABLE public.aps_schedules
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL;

      ALTER TABLE public.production_orders
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS parent_production_order_id UUID REFERENCES public.production_orders(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS order_type VARCHAR(50) DEFAULT 'PROCESSING' NOT NULL,
        ADD COLUMN IF NOT EXISTS uom VARCHAR(50) DEFAULT 'Units' NOT NULL,
        ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS bom_id UUID REFERENCES public.boms(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS recipe_id UUID,
        ADD COLUMN IF NOT EXISTS recipe VARCHAR(255),
        ADD COLUMN IF NOT EXISTS bom VARCHAR(255),
        ADD COLUMN IF NOT EXISTS aps_schedule_id UUID REFERENCES public.aps_schedules(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS routing_id UUID REFERENCES public.routings(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS routing_code VARCHAR(255);
    `);
        console.log("✅ Added company_id, parent_production_order_id, order_type, uom, created_by, bom_id, recipe_id, routing_id, aps_schedule_id columns to production_orders and aps_schedules");
        // 2. Make line_id nullable (if not already) so processing orders can be created before line allocation
        await client.query(`
      ALTER TABLE public.production_orders
        ALTER COLUMN line_id DROP NOT NULL;
    `);
        console.log("✅ Made line_id nullable for flexible order creation");
        // 3. Ensure unique constraint/index on (tenant_id, order_number)
        await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_prod_orders_tenant_order 
        ON public.production_orders(tenant_id, order_number);
    `);
        console.log("✅ Verified unique index on (tenant_id, order_number)");
        // 4. Create performance indexes
        await client.query(`
      CREATE INDEX IF NOT EXISTS idx_prod_orders_tenant ON public.production_orders(tenant_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_parent ON public.production_orders(parent_production_order_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_company ON public.production_orders(company_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_plant ON public.production_orders(plant_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_sku ON public.production_orders(sku_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_order_type ON public.production_orders(order_type);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_status ON public.production_orders(status);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_created_by ON public.production_orders(created_by);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_bom_id ON public.production_orders(bom_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_routing_id ON public.production_orders(routing_id);
      CREATE INDEX IF NOT EXISTS idx_prod_orders_aps_schedule_id ON public.production_orders(aps_schedule_id);
    `);
        console.log("✅ Verified indexes for production_orders");
        // 5. Backfill existing orders if any exist with NULL order_type or uom
        await client.query(`
      UPDATE public.production_orders 
      SET order_type = 'PROCESSING' 
      WHERE order_type IS NULL OR order_type NOT IN ('PROCESSING', 'PACKAGING');

      UPDATE public.production_orders 
      SET uom = 'Units' 
      WHERE uom IS NULL;
    `);
        console.log("✅ Backfilled existing orders if necessary");
        // 6. Ensure CHECK constraint on order_type: ONLY 'PROCESSING' or 'PACKAGING' allowed
        await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'chk_prod_orders_order_type'
        ) THEN
          ALTER TABLE public.production_orders
            ADD CONSTRAINT chk_prod_orders_order_type 
            CHECK (order_type IN ('PROCESSING', 'PACKAGING'));
        END IF;
      END $$;
    `);
        console.log("✅ Verified CHECK constraint on order_type: ONLY 'PROCESSING' or 'PACKAGING'");
        // 7. Ensure Sausage Recipe / BOM / Routing Master Data exists for tests without creating duplicates
        const tenantRes = await client.query(`SELECT id FROM public.tenants LIMIT 1;`);
        const defaultTenantId = tenantRes.rows[0]?.id;
        if (defaultTenantId) {
            const plantRes = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [defaultTenantId]);
            const defaultPlantId = plantRes.rows[0]?.id || null;
            // Check or insert Chicken Sausage Base SKU
            let sausageSkuRes = await client.query(`SELECT id FROM public.skus WHERE LOWER(name) = 'chicken sausage base' OR sku_code = 'SKU-SAUS-01' LIMIT 1;`);
            let sausageSkuId = sausageSkuRes.rows[0]?.id;
            if (!sausageSkuId) {
                const insSku = await client.query(`
          INSERT INTO public.skus (
            id, tenant_id, plant_id, sku_code, name, category, uom,
            standard_cost, min_stock_level, max_stock_level, is_active
          ) VALUES (
            gen_random_uuid(), $1, $2, 'SKU-SAUS-01', 'Chicken Sausage Base', 'FINISHED_GOODS', 'KG',
            '4.50', 500, 20000, true
          ) RETURNING id;
        `, [defaultTenantId, defaultPlantId]);
                sausageSkuId = insSku.rows[0].id;
                console.log("✅ Seeded master SKU 'Chicken Sausage Base' (SKU-SAUS-01)");
            }
            // Check or insert BOM-01 / SAUSAGE-RECIPE-01
            const bomCheck = await client.query(`SELECT id FROM public.boms WHERE bom_number = 'BOM-01' OR name = 'SAUSAGE-RECIPE-01' LIMIT 1;`);
            if (bomCheck.rows.length === 0) {
                await client.query(`
          INSERT INTO public.boms (
            id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom,
            yield_percent, is_default, status, approval_status, created_by
          ) VALUES (
            gen_random_uuid(), $1, $2, 'BOM-01', 'v1.0',
            'SAUSAGE-RECIPE-01', 10000, 'KG',
            99.00, true, 'ACTIVE', 'Approved', 'Production Lead'
          );
        `, [defaultTenantId, sausageSkuId]);
                console.log("✅ Seeded master BOM 'BOM-01' (Recipe: SAUSAGE-RECIPE-01)");
            }
            // Check or insert SAUSAGE-ROUTING-01 with ordered steps
            let rtgCheck = await client.query(`SELECT id FROM public.routings WHERE routing_code = 'SAUSAGE-ROUTING-01' LIMIT 1;`);
            let rtgId = rtgCheck.rows[0]?.id;
            if (!rtgId) {
                const insRtg = await client.query(`
          INSERT INTO public.routings (
            id, tenant_id, plant_id, routing_code, sku_id, revision, status, approval_status, notes
          ) VALUES (
            gen_random_uuid(), $1, $2, 'SAUSAGE-ROUTING-01', $3, 'R1', 'Active', 'Approved', 'Standard Processing Routing for Chicken Sausage'
          ) RETURNING id;
        `, [defaultTenantId, defaultPlantId, sausageSkuId]);
                rtgId = insRtg.rows[0].id;
                const sausageSteps = [
                    { seq: 10, code: "OP-10", name: "Raw Material Preparation", instructions: "Verify raw meat temperature (<4°C) and weigh ingredients" },
                    { seq: 20, code: "OP-20", name: "Grinding", instructions: "Coarse grind raw meat through 8mm plate" },
                    { seq: 30, code: "OP-30", name: "Mixing", instructions: "Vacuum mix meat, ice water, salt and spices at 40 RPM" },
                    { seq: 40, code: "OP-40", name: "Cooking", instructions: "Smokehouse thermal cook until internal core temp reaches 74°C" },
                    { seq: 50, code: "OP-50", name: "Cooling", instructions: "Chilled water shower to rapidly cool core temp to <10°C" },
                    { seq: 60, code: "OP-60", name: "Final Processing Check", instructions: "QA visual audit, weight verification and seal check" }
                ];
                for (const st of sausageSteps) {
                    await client.query(`
            INSERT INTO public.routing_steps (
              id, routing_id, sequence, operation_code, operation_name, instructions
            ) VALUES (
              gen_random_uuid(), $1, $2, $3, $4, $5
            );
          `, [rtgId, st.seq, st.code, st.name, st.instructions]);
                }
                console.log("✅ Seeded master Routing 'SAUSAGE-ROUTING-01' with 6 ordered steps");
            }
        }
        console.log("🎉 Production Orders migration completed successfully!");
    }
    catch (error) {
        console.error("❌ Migration error on production_orders:", error);
        throw error;
    }
    finally {
        client.release();
    }
}
// Allow direct execution: npx tsx src/db/migrate-production-orders.ts
if (process.argv[1]?.includes("migrate-production-orders")) {
    runProductionOrdersMigration()
        .then(() => process.exit(0))
        .catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
