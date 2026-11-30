"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_1 = require("../db/index");
const production_service_1 = require("../modules/production/production.service");
const AppError_1 = require("../shared/errors/AppError");
async function runTask12Tests() {
    console.log("=== STARTING TASK 12: RAW-MATERIAL RESERVATION VERIFICATION TESTS ===");
    const client = await index_1.pool.connect();
    try {
        const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = "11111111-1111-1111-1111-111111111111";
        const plantId = "22222222-2222-2222-2222-222222222222";
        await client.query(`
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
        uom VARCHAR(50) DEFAULT 'KG' NOT NULL,
        status VARCHAR(50) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
    `);
        // Clean up test tables in correct foreign key order
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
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
        // --- TEST CASE 1: Full Reservation (Allocated 7,000 KG, Available 8,000 KG -> Reserved 7,000 KG) ---
        console.log("\n--- TEST CASE 1: Full Reservation (Allocated 7,000 KG -> Reserve 7,000 KG) ---");
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order1 = await createTestOrder("PR-TEST-1201", 10000);
        // Allocate first
        await production_service_1.productionService.allocateRawMaterials(tenantId, order1.id, companyId, plantId);
        // Reserve
        const res1 = await production_service_1.productionService.reserveRawMaterials(tenantId, order1.id, companyId, plantId);
        const chickenMat1 = res1.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat Reservation:", chickenMat1);
        if (chickenMat1?.reservedQuantity === 7000 && chickenMat1?.remainingReservationQuantity === 0 && chickenMat1?.status === "RESERVED" && res1.overallReservationStatus === "RESERVED") {
            console.log("✅ TEST 1 PASSED: 7,000 KG reserved out of 7,000 KG allocated. Status = RESERVED");
        }
        else {
            throw new Error(`❌ TEST 1 FAILED: Expected 7000 reserved & RESERVED status, got: ${JSON.stringify(chickenMat1)}`);
        }
        // --- TEST CASE 2: Partial Reservation (Allocated 7,000 KG, Available Unreserved Stock 4,000 KG -> Reserved 4,000 KG) ---
        console.log("\n--- TEST CASE 2: Partial Reservation (Allocated 7,000 KG, Available 4,000 KG -> Reserve 4,000 KG) ---");
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-4000', 'RAW_MATERIAL', 'KG', 4000.00, 4000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order2 = await createTestOrder("PR-TEST-1202", 10000);
        // Force allocation record for 7000 KG allocated
        await client.query(`
      INSERT INTO public.raw_material_allocations (
        tenant_id, company_id, plant_id, processing_order_id, sku_id, material_name, sku_code, required_quantity, allocated_quantity, remaining_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${order2.id}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-999', 7000, 7000, 0, 'KG', 'ALLOCATED'
      );
    `);
        const res2 = await production_service_1.productionService.reserveRawMaterials(tenantId, order2.id, companyId, plantId);
        const chickenMat2 = res2.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat Reservation:", chickenMat2);
        if (chickenMat2?.reservedQuantity === 4000 && chickenMat2?.remainingReservationQuantity === 3000 && chickenMat2?.status === "PARTIALLY_RESERVED") {
            console.log("✅ TEST 2 PASSED: 4,000 KG reserved, 3,000 KG remaining reservation. Status = PARTIALLY_RESERVED");
        }
        else {
            throw new Error(`❌ TEST 2 FAILED: Expected 4000 reserved & 3000 remaining, got: ${JSON.stringify(chickenMat2)}`);
        }
        // --- TEST CASE 3: Reservation Cap Limit (Allocated 5,000 KG, Available 8,000 KG -> Cap Reservation to 5,000 KG) ---
        console.log("\n--- TEST CASE 3: Reservation Cap Limit (Allocated 5,000 KG -> Reserve Cap 5,000 KG) ---");
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        const order3 = await createTestOrder("PR-TEST-1203", 10000);
        // Allocation is 5,000 KG
        await client.query(`
      INSERT INTO public.raw_material_allocations (
        tenant_id, company_id, plant_id, processing_order_id, sku_id, material_name, sku_code, required_quantity, allocated_quantity, remaining_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${order3.id}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-999', 7000, 5000, 2000, 'KG', 'PARTIALLY_ALLOCATED'
      );
    `);
        const res3 = await production_service_1.productionService.reserveRawMaterials(tenantId, order3.id, companyId, plantId);
        const chickenMat3 = res3.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Chicken Meat Reservation:", chickenMat3);
        if (chickenMat3?.reservedQuantity === 5000 && chickenMat3?.remainingReservationQuantity === 0 && chickenMat3?.status === "RESERVED") {
            console.log("✅ TEST 3 PASSED: Reserved strictly capped at allocated quantity (5,000 KG out of 8,000 KG available stock).");
        }
        else {
            throw new Error(`❌ TEST 3 FAILED: Expected 5000 reserved cap, got: ${JSON.stringify(chickenMat3)}`);
        }
        // --- TEST CASE 4: Re-reservation Idempotency (Run Twice) ---
        console.log("\n--- TEST CASE 4: Re-reservation Idempotency (Run Twice) ---");
        // Run 1
        const run1 = await production_service_1.productionService.reserveRawMaterials(tenantId, order3.id, companyId, plantId);
        // Run 2
        const run2 = await production_service_1.productionService.reserveRawMaterials(tenantId, order3.id, companyId, plantId);
        const chickenRun2 = run2.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Run 2 Chicken Meat:", chickenRun2);
        if (chickenRun2?.alreadyReservedQuantity === 5000 && chickenRun2?.newlyReservedQuantity === 0 && chickenRun2?.reservedQuantity === 5000) {
            console.log("✅ TEST 4 PASSED: Re-running reservation reserved 0 additional KG. Total reserved remains 5,000 KG.");
        }
        else {
            throw new Error(`❌ TEST 4 FAILED: Duplicate reservation detected! Got: ${JSON.stringify(chickenRun2)}`);
        }
        // --- TEST CASE 5: Concurrency Protection (Double Reservation Prevention between 2 Orders) ---
        console.log("\n--- TEST CASE 5: Double Reservation Prevention between Two Orders ---");
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED');
    `);
        const order5A = await createTestOrder("PR-TEST-1205A", 10000);
        const order5B = await createTestOrder("PR-TEST-1205B", 10000);
        // Order 5A allocated 6,000 KG, Order 5B allocated 6,000 KG
        await client.query(`
      INSERT INTO public.raw_material_allocations (tenant_id, company_id, plant_id, processing_order_id, sku_id, material_name, sku_code, required_quantity, allocated_quantity, remaining_quantity, uom, status) VALUES
      ('${tenantId}', '${companyId}', '${plantId}', '${order5A.id}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-999', 7000, 6000, 1000, 'KG', 'PARTIALLY_ALLOCATED'),
      ('${tenantId}', '${companyId}', '${plantId}', '${order5B.id}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-999', 7000, 6000, 1000, 'KG', 'PARTIALLY_ALLOCATED');
    `);
        // Order 5A reserves first (reserves 6,000 out of 8,000 stock) -> 2,000 unreserved stock left
        const res5A = await production_service_1.productionService.reserveRawMaterials(tenantId, order5A.id, companyId, plantId);
        const mat5A = res5A.materials.find(m => m.skuCode === "RM-CHK-999");
        // Order 5B reserves second (attempts 6,000, but only 2,000 unreserved stock left!)
        const res5B = await production_service_1.productionService.reserveRawMaterials(tenantId, order5B.id, companyId, plantId);
        const mat5B = res5B.materials.find(m => m.skuCode === "RM-CHK-999");
        console.log("Order 5A reserved:", mat5A?.reservedQuantity);
        console.log("Order 5B reserved:", mat5B?.reservedQuantity);
        if (mat5A?.reservedQuantity === 6000 && mat5B?.reservedQuantity === 2000) {
            console.log("✅ TEST 5 PASSED: Order 5A reserved 6,000 KG. Order 5B was limited to remaining 2,000 KG unreserved stock. Total reserved = 8,000 KG.");
        }
        else {
            throw new Error(`❌ TEST 5 FAILED: Double reservation occurred! 5A: ${mat5A?.reservedQuantity}, 5B: ${mat5B?.reservedQuantity}`);
        }
        // --- TEST CASE 6: Company / Plant Mismatch Rejection ---
        console.log("\n--- TEST CASE 6: Company / Plant Mismatch Rejection ---");
        let mismatchCaught = false;
        try {
            await production_service_1.productionService.reserveRawMaterials(tenantId, order5A.id, "different-company-id", plantId);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError) {
                mismatchCaught = true;
                console.log("Caught expected mismatch error:", err.message);
            }
        }
        if (mismatchCaught) {
            console.log("✅ TEST 6 PASSED: Reservation rejected due to company mismatch.");
        }
        else {
            throw new Error("❌ TEST 6 FAILED: Company mismatch was not rejected!");
        }
        // --- TEST CASE 7: Verify Physical Inventory Quantity NOT Deducted ---
        console.log("\n--- TEST CASE 7: Verify Physical Inventory current_quantity Remains Unchanged ---");
        const invCheckRes = await client.query(`SELECT current_quantity, reserved_quantity FROM public.inventory_lots WHERE lot_number = 'LOT-CHK-8000';`);
        const physCurr = Number(invCheckRes.rows[0].current_quantity);
        const resvQty = Number(invCheckRes.rows[0].reserved_quantity);
        if (physCurr === 8000 && resvQty === 8000) {
            console.log(`✅ TEST 7 PASSED: Physical current_quantity (${physCurr}) is NOT deducted. Reserved quantity (${resvQty}) logically locks stock.`);
        }
        else {
            throw new Error(`❌ TEST 7 FAILED: Physical inventory was modified! current_quantity=${physCurr}`);
        }
        // --- TEST CASE 8: Verify Zero Actual Consumption & Zero inventory_transactions ---
        console.log("\n--- TEST CASE 8: Verify Zero Actual Consumption & Zero inventory_transactions Created ---");
        const txRes = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions;`);
        const txCount = Number(txRes.rows[0].count);
        if (txCount === 0) {
            console.log("✅ TEST 8 PASSED: Zero inventory_transactions created. Actual consumption was NOT executed.");
        }
        else {
            throw new Error(`❌ TEST 8 FAILED: Found ${txCount} inventory_transactions!`);
        }
        console.log("\n========================================================");
        console.log("🎉 ALL TASK 12 VERIFICATION TESTS PASSED SUCCESSFULLY! 🎉");
        console.log("========================================================");
    }
    finally {
        client.release();
        await index_1.pool.end();
    }
}
runTask12Tests().catch((err) => {
    console.error("\n❌ TASK 12 TEST SUITE FAILED:", err);
    process.exit(1);
});
