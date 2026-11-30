"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_1 = require("../db/index");
const production_service_1 = require("../modules/production/production.service");
const AppError_1 = require("../shared/errors/AppError");
async function runTask11Tests() {
    console.log("=== STARTING TASK 11: RAW-MATERIAL ALLOCATION VERIFICATION TESTS ===");
    const client = await index_1.pool.connect();
    try {
        const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = "11111111-1111-1111-1111-111111111111";
        const plantId = "22222222-2222-2222-2222-222222222222";
        // 0. Ensure tables exist
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.tenants (id UUID PRIMARY KEY, name VARCHAR(255) NOT NULL);
      INSERT INTO public.tenants (id, name, slug) VALUES ('${tenantId}', 'Test Tenant', 'test-tenant') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS public.companies (id UUID PRIMARY KEY, name VARCHAR(255) NOT NULL);
      INSERT INTO public.companies (id, name) VALUES ('${companyId}', 'Test Meat Co') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS public.plants (id UUID PRIMARY KEY, tenant_id UUID REFERENCES public.tenants(id), code VARCHAR(50), name VARCHAR(255) NOT NULL, city VARCHAR(100));
      INSERT INTO public.plants (id, tenant_id, code, name, city) VALUES ('${plantId}', '${tenantId}', 'PL-01', 'Plant 1', 'Mumbai') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS public.skus (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id),
        plant_id UUID REFERENCES public.plants(id),
        sku_code VARCHAR(100) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) DEFAULT 'RAW_MATERIAL',
        uom VARCHAR(50) DEFAULT 'KG'
      );

      CREATE TABLE IF NOT EXISTS public.boms (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id),
        bom_number VARCHAR(100) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        sku_id UUID REFERENCES public.skus(id),
        batch_size NUMERIC(14,4) DEFAULT 10000.00,
        status VARCHAR(50) DEFAULT 'ACTIVE'
      );

      CREATE TABLE IF NOT EXISTS public.bom_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        bom_id UUID REFERENCES public.boms(id) ON DELETE CASCADE,
        component_sku_id UUID REFERENCES public.skus(id),
        component_name VARCHAR(255),
        sku_code VARCHAR(100),
        quantity NUMERIC(14,4) NOT NULL,
        uom VARCHAR(50) DEFAULT 'KG'
      );

      CREATE TABLE IF NOT EXISTS public.inventory_lots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id),
        plant_id UUID REFERENCES public.plants(id),
        sku_id UUID REFERENCES public.skus(id),
        lot_number VARCHAR(100) NOT NULL UNIQUE,
        lot_type VARCHAR(50) DEFAULT 'RAW_MATERIAL',
        initial_quantity NUMERIC(14,4) NOT NULL,
        current_quantity NUMERIC(14,4) NOT NULL,
        reserved_quantity NUMERIC(14,4) DEFAULT 0,
        uom VARCHAR(50) DEFAULT 'KG',
        status VARCHAR(50) DEFAULT 'RELEASED'
      );

      CREATE TABLE IF NOT EXISTS public.inventory_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES public.tenants(id),
        plant_id UUID REFERENCES public.plants(id),
        lot_id UUID REFERENCES public.inventory_lots(id),
        type VARCHAR(50) NOT NULL,
        quantity NUMERIC(14,4) NOT NULL,
        uom VARCHAR(50) DEFAULT 'KG',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);
        // Clean up previous test data in correct foreign key order
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PR-TEST-%';`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number = 'BOM-SAUSAGE-999';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE '%-999';`);
        // Helper for inserting SKU safely
        const getOrInsertSku = async (code, name, cat = "RAW_MATERIAL") => {
            const s = await client.query(`SELECT id FROM public.skus WHERE sku_code = $1;`, [code]);
            if (s.rows.length > 0)
                return s.rows[0].id;
            const ins = await client.query(`
        INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
        VALUES ('${tenantId}', '${plantId}', $1, $2, $3, 'KG') RETURNING id;
      `, [code, name, cat]);
            return ins.rows[0].id;
        };
        const chickenSkuId = await getOrInsertSku("RM-CHK-999", "Chicken Meat");
        const waterSkuId = await getOrInsertSku("RM-WTR-999", "Water");
        const spiceSkuId = await getOrInsertSku("RM-SPC-999", "Spices");
        const saltSkuId = await getOrInsertSku("RM-SLT-999", "Salt");
        const finishedSkuId = await getOrInsertSku("FG-SAUSAGE-999", "Chicken Sausage", "FINISHED_GOOD");
        const bomRes = await client.query(`
      INSERT INTO public.boms (tenant_id, bom_number, name, sku_id, batch_size, status)
      VALUES ('${tenantId}', 'BOM-SAUSAGE-999', 'Chicken Sausage Recipe', '${finishedSkuId}', 10000.00, 'ACTIVE')
      RETURNING id;
    `);
        const bomId = bomRes.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom) VALUES
      ('${bomId}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-999', 7000.00, 'KG'),
      ('${bomId}', '${waterSkuId}', 'Water', 'RM-WTR-999', 1500.00, 'KG'),
      ('${bomId}', '${spiceSkuId}', 'Spices', 'RM-SPC-999', 300.00, 'KG'),
      ('${bomId}', '${saltSkuId}', 'Salt', 'RM-SLT-999', 200.00, 'KG');
    `);
        // Helper to create test Processing Order
        const createTestOrder = async (orderNum, targetQty = 10000) => {
            await client.query(`DELETE FROM public.production_orders WHERE order_number = $1;`, [orderNum]);
            const orderRes = await client.query(`
        INSERT INTO public.production_orders (
          tenant_id, company_id, plant_id, order_number, order_type, sku_id, target_quantity, bom_id, status, planned_start, planned_end
        ) VALUES (
          '${tenantId}', '${companyId}', '${plantId}', $1, 'PROCESSING', '${finishedSkuId}', $2, '${bomId}', 'PLANNED', NOW(), NOW() + INTERVAL '1 day'
        )
        RETURNING id, order_number;
      `, [orderNum, targetQty]);
            return orderRes.rows[0];
        };
        // --- TEST CASE 1: Required 7,000 KG, Available 8,000 KG -> Allocate 7,000 KG -> ALLOCATED ---
        console.log("\n--- TEST CASE 1: Full Allocation (Available 8,000 KG >= Required 7,000 KG) ---");
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order1 = await createTestOrder("PR-TEST-1001", 10000);
        const res1 = await production_service_1.productionService.allocateRawMaterials(tenantId, order1.id, companyId, plantId);
        console.log("Test 1 Result Overall Status:", res1.overallAllocationStatus);
        const chickenMat1 = res1.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat:", chickenMat1);
        if (chickenMat1?.allocatedQuantity === 7000 && chickenMat1?.remainingRequirement === 0 && chickenMat1?.status === "ALLOCATED" && res1.overallAllocationStatus === "ALLOCATED") {
            console.log("✅ TEST 1 PASSED: 7,000 KG allocated out of 8,000 KG available. Status = ALLOCATED");
        }
        else {
            throw new Error(`❌ TEST 1 FAILED: Expected 7000 allocated & ALLOCATED status, got: ${JSON.stringify(chickenMat1)}`);
        }
        // --- TEST CASE 2: Required 7,000 KG, Available 5,000 KG -> Allocate 5,000 KG -> PARTIALLY_ALLOCATED ---
        console.log("\n--- TEST CASE 2: Partial Allocation (Available 5,000 KG < Required 7,000 KG) ---");
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-5000', 'RAW_MATERIAL', 'KG', 5000.00, 5000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order2 = await createTestOrder("PR-TEST-1002", 10000);
        const res2 = await production_service_1.productionService.allocateRawMaterials(tenantId, order2.id, companyId, plantId);
        const chickenMat2 = res2.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat:", chickenMat2);
        if (chickenMat2?.allocatedQuantity === 5000 && chickenMat2?.remainingRequirement === 2000 && chickenMat2?.status === "PARTIALLY_ALLOCATED") {
            console.log("✅ TEST 2 PASSED: 5,000 KG allocated, 2,000 KG remaining. Status = PARTIALLY_ALLOCATED");
        }
        else {
            throw new Error(`❌ TEST 2 FAILED: Expected 5000 allocated & 2000 remaining, got: ${JSON.stringify(chickenMat2)}`);
        }
        // --- TEST CASE 3: Required 7,000 KG, Available 0 KG -> Allocate 0 KG -> NOT_ALLOCATED ---
        console.log("\n--- TEST CASE 3: Zero Allocation (Available 0 KG) ---");
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        const order3 = await createTestOrder("PR-TEST-1003", 10000);
        const res3 = await production_service_1.productionService.allocateRawMaterials(tenantId, order3.id, companyId, plantId);
        const chickenMat3 = res3.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat:", chickenMat3);
        if (chickenMat3?.allocatedQuantity === 0 && chickenMat3?.remainingRequirement === 7000 && chickenMat3?.status === "NOT_ALLOCATED") {
            console.log("✅ TEST 3 PASSED: 0 KG allocated, 7,000 KG remaining. Status = NOT_ALLOCATED");
        }
        else {
            throw new Error(`❌ TEST 3 FAILED: Expected 0 allocated & 7000 remaining, got: ${JSON.stringify(chickenMat3)}`);
        }
        // --- TEST CASE 4: Run Allocation Twice (Prevent Duplicate Allocation) ---
        console.log("\n--- TEST CASE 4: Re-allocation Idempotency (Run Twice) ---");
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order4 = await createTestOrder("PR-TEST-1004", 10000);
        // Run 1
        const run1 = await production_service_1.productionService.allocateRawMaterials(tenantId, order4.id, companyId, plantId);
        // Run 2
        const run2 = await production_service_1.productionService.allocateRawMaterials(tenantId, order4.id, companyId, plantId);
        const chickenRun2 = run2.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Run 2 Chicken Meat:", chickenRun2);
        if (chickenRun2?.alreadyAllocatedQuantity === 7000 && chickenRun2?.newlyAllocatedQuantity === 0 && chickenRun2?.allocatedQuantity === 7000) {
            console.log("✅ TEST 4 PASSED: Re-running allocation allocated 0 additional KG. Total allocated remains 7,000 KG.");
        }
        else {
            throw new Error(`❌ TEST 4 FAILED: Duplicate allocation detected! Got: ${JSON.stringify(chickenRun2)}`);
        }
        // --- TEST CASE 5: Company / Plant Mismatch Rejection ---
        console.log("\n--- TEST CASE 5: Company / Plant Mismatch Rejection ---");
        let mismatchCaught = false;
        try {
            await production_service_1.productionService.allocateRawMaterials(tenantId, order1.id, "different-company-id", plantId);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError) {
                mismatchCaught = true;
                console.log("Caught expected mismatch error:", err.message);
            }
        }
        if (mismatchCaught) {
            console.log("✅ TEST 5 PASSED: Allocation rejected due to company mismatch.");
        }
        else {
            throw new Error("❌ TEST 5 FAILED: Company mismatch was not rejected!");
        }
        // --- TEST CASE 6: Invalid Processing Order Validation ---
        console.log("\n--- TEST CASE 6: Invalid Processing Order Validation ---");
        let invalidCaught = false;
        try {
            await production_service_1.productionService.allocateRawMaterials(tenantId, "00000000-0000-0000-0000-000000000000", companyId, plantId);
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError || err instanceof AppError_1.ValidationError) {
                invalidCaught = true;
                console.log("Caught expected invalid order error:", err.message);
            }
        }
        if (invalidCaught) {
            console.log("✅ TEST 6 PASSED: Invalid processing order rejected.");
        }
        else {
            throw new Error("❌ TEST 6 FAILED: Invalid processing order was not rejected!");
        }
        // --- TEST CASE 7: Inventory Quantity Unchanged Verification ---
        console.log("\n--- TEST CASE 7: Verify Inventory Quantity Remains Unchanged ---");
        const invBeforeRes = await client.query(`SELECT current_quantity, reserved_quantity FROM public.inventory_lots WHERE lot_number = 'LOT-CHK-8000';`);
        const beforeCurr = Number(invBeforeRes.rows[0].current_quantity);
        const beforeResv = Number(invBeforeRes.rows[0].reserved_quantity);
        const order7 = await createTestOrder("PR-TEST-1007", 10000);
        await production_service_1.productionService.allocateRawMaterials(tenantId, order7.id, companyId, plantId);
        const invAfterRes = await client.query(`SELECT current_quantity, reserved_quantity FROM public.inventory_lots WHERE lot_number = 'LOT-CHK-8000';`);
        const afterCurr = Number(invAfterRes.rows[0].current_quantity);
        const afterResv = Number(invAfterRes.rows[0].reserved_quantity);
        if (beforeCurr === afterCurr && beforeResv === afterResv) {
            console.log(`✅ TEST 7 PASSED: Inventory current_quantity (${afterCurr}) and reserved_quantity (${afterResv}) remained UNCHANGED.`);
        }
        else {
            throw new Error(`❌ TEST 7 FAILED: Inventory modified! Before: curr=${beforeCurr}, resv=${beforeResv} | After: curr=${afterCurr}, resv=${afterResv}`);
        }
        // --- TEST CASE 8: Verify No inventory_transactions Created ---
        console.log("\n--- TEST CASE 8: Verify Zero inventory_transactions Created ---");
        const txRes = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions;`);
        const txCount = Number(txRes.rows[0].count);
        if (txCount === 0) {
            console.log("✅ TEST 8 PASSED: Zero inventory_transactions were created.");
        }
        else {
            throw new Error(`❌ TEST 8 FAILED: Found ${txCount} inventory_transactions!`);
        }
        console.log("\n========================================================");
        console.log("🎉 ALL TASK 11 VERIFICATION TESTS PASSED SUCCESSFULLY! 🎉");
        console.log("========================================================");
    }
    finally {
        client.release();
        await index_1.pool.end();
    }
}
runTask11Tests().catch((err) => {
    console.error("\n❌ TASK 11 TEST SUITE FAILED:", err);
    process.exit(1);
});
