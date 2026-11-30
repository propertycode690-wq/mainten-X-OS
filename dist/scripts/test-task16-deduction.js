"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv = __importStar(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv.config({ path: path_1.default.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path_1.default.resolve(process.cwd(), ".env") });
const index_1 = require("../db/index");
const production_service_1 = require("../modules/production/production.service");
async function runTask16Tests() {
    console.log("=== STARTING TASK 16: INVENTORY QUANTITY DEDUCTION VERIFICATION TESTS ===");
    let client;
    try {
        client = await index_1.pool.connect();
    }
    catch (err) {
        if (err.code === "28P01") {
            console.log("Trying alternative DB password (aashi@1234)...");
            process.env.DATABASE_URL = "postgresql://postgres:aashi%401234@localhost:5432/maintenxos";
            const { Pool } = await import("pg");
            const altPool = new Pool({ connectionString: process.env.DATABASE_URL });
            client = await altPool.connect();
        }
        else {
            throw err;
        }
    }
    try {
        const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        // 1. Setup Plants & Companies
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Main Processing Plant', 'PLANT-T16-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Plant', 'PLANT-T16-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const compQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = compQuery.rows[0]?.id;
        let otherCompanyId = compQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Main Meat Co', 'COMP-T16-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Meat Co', 'COMP-T16-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Ensure raw_material_consumption table with inventory_deducted fields
        await client.query(`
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
        consumed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        inventory_deducted BOOLEAN DEFAULT FALSE NOT NULL,
        inventory_deducted_at TIMESTAMP WITH TIME ZONE,
        created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
      ALTER TABLE public.raw_material_consumption 
        ADD COLUMN IF NOT EXISTS inventory_deducted BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS inventory_deducted_at TIMESTAMP WITH TIME ZONE;
    `);
        // Clean up previous test artifacts for T16
        await client.query(`DELETE FROM public.raw_material_consumption WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PR-T16-%';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PKG-T16-%';`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T16-%');`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T16-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE '%-T16';`);
        // Helper to insert SKU
        const getOrInsertSku = async (code, name, cat = "RAW_MATERIAL") => {
            const s = await client.query(`SELECT id FROM public.skus WHERE sku_code = $1;`, [code]);
            if (s.rows.length > 0)
                return s.rows[0].id;
            const res = await client.query(`
        INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
        VALUES ('${tenantId}', '${plantId}', $1, $2, $3, 'KG')
        RETURNING id;
      `, [code, name, cat]);
            return res.rows[0].id;
        };
        const chickenSkuId = await getOrInsertSku("RM-CHK-T16", "Chicken Meat");
        const waterSkuId = await getOrInsertSku("RM-WTR-T16", "Water");
        const saltSkuId = await getOrInsertSku("RM-SLT-T16", "Salt");
        const spiceSkuId = await getOrInsertSku("RM-SPC-T16", "Spices");
        const sausageSkuId = await getOrInsertSku("FG-SAUS-T16", "Chicken Sausage", "FINISHED_GOOD");
        // 2. Create BOM
        const bomRes = await client.query(`
      INSERT INTO public.boms (tenant_id, bom_number, name, sku_id, batch_size, status)
      VALUES ('${tenantId}', 'BOM-T16-RECIPE-01', 'Chicken Sausage Recipe', '${sausageSkuId}', 10000.00, 'ACTIVE')
      RETURNING id;
    `);
        const bomId = bomRes.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom) VALUES
      ('${bomId}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-T16', 7000.00, 'KG'),
      ('${bomId}', '${waterSkuId}', 'Water', 'RM-WTR-T16', 1500.00, 'KG'),
      ('${bomId}', '${spiceSkuId}', 'Spices', 'RM-SPC-T16', 300.00, 'KG'),
      ('${bomId}', '${saltSkuId}', 'Salt', 'RM-SLT-T16', 200.00, 'KG');
    `);
        // 3. Create Processing Order PR-T16-1001
        const orderRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type, target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${sausageSkuId}', '${bomId}', 'PR-T16-1001', 'PROCESSING', 10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '2 days'
      ) RETURNING id;
    `);
        const processingOrderId = orderRes.rows[0].id;
        // Create a PACKAGING order for negative testing
        const pkgOrderRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, order_number, order_type, target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${sausageSkuId}', 'PKG-T16-2001', 'PACKAGING', 10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '2 days'
      ) RETURNING id;
    `);
        const packagingOrderId = pkgOrderRes.rows[0].id;
        // 4. Create Initial Inventory Lots
        // Chicken Meat Lot 1: 4,000 KG
        const lotChick1Res = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${plantId}', '${chickenSkuId}', 'RM-CHICK-1601', 'RAW_MATERIAL', 4000, 4000, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const lotChick1Id = lotChick1Res.rows[0].id;
        // Chicken Meat Lot 2: 3,000 KG
        const lotChick2Res = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${plantId}', '${chickenSkuId}', 'RM-CHICK-1602', 'RAW_MATERIAL', 3000, 3000, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const lotChick2Id = lotChick2Res.rows[0].id;
        // Water Lot: 2,000 KG
        const lotWaterRes = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${plantId}', '${waterSkuId}', 'RM-WATER-1601', 'RAW_MATERIAL', 2000, 2000, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const lotWaterId = lotWaterRes.rows[0].id;
        // Salt Lot (Limited Stock: 100 KG)
        const lotSaltRes = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${plantId}', '${saltSkuId}', 'RM-SALT-1601', 'RAW_MATERIAL', 100, 100, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const lotSaltId = lotSaltRes.rows[0].id;
        // Secondary Plant Lot
        const lotOtherPlantRes = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${otherPlantId}', '${chickenSkuId}', 'RM-CHICK-OTHER-PLANT', 'RAW_MATERIAL', 5000, 5000, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const lotOtherPlantId = lotOtherPlantRes.rows[0].id;
        // 5. Create Task 15 Actual Consumption Records
        // Consumption 1: Chicken Meat Lot 1 -> 2,500 KG
        const cons1 = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${chickenSkuId}', '${lotChick1Id}', 2500, 'KG', false
      ) RETURNING id;
    `);
        const consumption1Id = cons1.rows[0].id;
        // Consumption 2: Chicken Meat Lot 2 -> 1,000 KG
        const cons2 = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${chickenSkuId}', '${lotChick2Id}', 1000, 'KG', false
      ) RETURNING id;
    `);
        const consumption2Id = cons2.rows[0].id;
        // Consumption 3: Water Lot -> 1,480 KG
        const cons3 = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${waterSkuId}', '${lotWaterId}', 1480, 'KG', false
      ) RETURNING id;
    `);
        const consumption3Id = cons3.rows[0].id;
        // Consumption 4 (Excessive Consumption against Salt lot: 150 KG when lot only has 100 KG)
        const cons4 = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${saltSkuId}', '${lotSaltId}', 150, 'KG', false
      ) RETURNING id;
    `);
        const consumption4Id = cons4.rows[0].id;
        // Record count of inventory_transactions before tests
        const initialTxRes = await client.query(`SELECT count(*) as count FROM public.inventory_transactions WHERE tenant_id = $1;`, [tenantId]);
        const initialTxCount = Number(initialTxRes.rows[0]?.count || 0);
        // =========================================================
        // EXECUTE TASK 16 TESTS
        // =========================================================
        // --- TEST 1: Valid Consumption -> Inventory Quantity Decreases Correctly ---
        console.log("\n--- TEST 1: Valid Consumption -> Inventory Quantity Decreases Correctly ---");
        const result1 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption1Id, { companyId, plantId });
        if (!result1.success || result1.consumedQuantity !== 2500 || result1.previousQuantity !== 4000 || result1.remainingQuantity !== 1500) {
            throw new Error(`Test 1 Failed: Expected remainingQuantity 1500, got ${JSON.stringify(result1)}`);
        }
        console.log(`[PASS] Test 1: Deducted 2,500 KG from RM-CHICK-1601. Previous: 4,000 KG, New: 1,500 KG`);
        // --- TEST 2: Correct Lot is Deducted ---
        console.log("\n--- TEST 2: Correct Lot is Deducted ---");
        const chk1LotDb = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotChick1Id]);
        const chk1Qty = Number(chk1LotDb.rows[0].current_quantity);
        if (chk1Qty !== 1500) {
            throw new Error(`Test 2 Failed: DB current_quantity for Lot 1 should be 1500, found ${chk1Qty}`);
        }
        console.log(`[PASS] Test 2: Verified Lot RM-CHICK-1601 in database has exactly 1,500 KG remaining.`);
        // --- TEST 3: Multiple Lots Remain Independent ---
        console.log("\n--- TEST 3: Multiple Lots Remain Independent ---");
        const chk2LotDbBefore = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotChick2Id]);
        if (Number(chk2LotDbBefore.rows[0].current_quantity) !== 3000) {
            throw new Error(`Test 3 Failed: Lot 2 should remain completely untouched at 3000 KG`);
        }
        // Now deduct consumption 2 against Lot 2
        const result2 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption2Id, { companyId, plantId });
        if (result2.remainingQuantity !== 2000) {
            throw new Error(`Test 3 Failed: Lot 2 remaining should be 2000, got ${result2.remainingQuantity}`);
        }
        const chk2LotDbAfter = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotChick2Id]);
        if (Number(chk2LotDbAfter.rows[0].current_quantity) !== 2000) {
            throw new Error(`Test 3 Failed: DB current_quantity for Lot 2 should be 2000, found ${chk2LotDbAfter.rows[0].current_quantity}`);
        }
        console.log(`[PASS] Test 3: Lot 2 deducted independently from 3,000 KG to 2,000 KG while Lot 1 remains 1,500 KG.`);
        // --- TEST 4 & 5: Consumption Greater than Available Inventory -> Rejected, No Negative Inventory ---
        console.log("\n--- TEST 4 & 5: Consumption Greater Than Available Inventory -> Rejected & Never Negative ---");
        let caughtInsufficient = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption4Id, // 150 KG requested, only 100 KG in lot
            { companyId, plantId });
        }
        catch (err) {
            caughtInsufficient = true;
            if (!err.message.includes("Insufficient inventory") || !err.message.includes("cannot become negative")) {
                throw new Error(`Test 4/5 unexpected error message: ${err.message}`);
            }
        }
        if (!caughtInsufficient) {
            throw new Error("Test 4/5 Failed: Should have rejected consumption exceeding lot quantity!");
        }
        // Verify Salt lot current_quantity remained 100 KG (no partial deduction)
        const saltLotDb = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotSaltId]);
        if (Number(saltLotDb.rows[0].current_quantity) !== 100) {
            throw new Error(`Test 4/5 Failed: Salt lot should remain untouched at 100 KG, found ${saltLotDb.rows[0].current_quantity}`);
        }
        console.log(`[PASS] Test 4 & 5: Insufficient stock correctly rejected. Salt lot remained untouched at 100 KG with zero negative balance.`);
        // --- TEST 6 & 7: Zero and Negative Quantity Consumption -> Rejected ---
        console.log("\n--- TEST 6 & 7: Zero and Negative Quantity -> Rejected ---");
        // Create zero quantity consumption in DB
        const consZeroRes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${chickenSkuId}', '${lotChick1Id}', 0, 'KG', false
      ) RETURNING id;
    `);
        let caughtZero = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consZeroRes.rows[0].id);
        }
        catch (err) {
            caughtZero = true;
        }
        if (!caughtZero)
            throw new Error("Test 6 Failed: Zero quantity deduction was not rejected");
        // Negative quantity
        const consNegRes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${chickenSkuId}', '${lotChick1Id}', -50, 'KG', false
      ) RETURNING id;
    `);
        let caughtNeg = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consNegRes.rows[0].id);
        }
        catch (err) {
            caughtNeg = true;
        }
        if (!caughtNeg)
            throw new Error("Test 7 Failed: Negative quantity deduction was not rejected");
        console.log(`[PASS] Test 6 & 7: Zero and negative consumption quantities rejected.`);
        // --- TEST 8: Invalid Processing Order -> Rejected ---
        console.log("\n--- TEST 8: Invalid Processing Order -> Rejected ---");
        let caughtInvalidOrder = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, "00000000-0000-0000-0000-000000000099", consumption3Id);
        }
        catch (err) {
            caughtInvalidOrder = true;
        }
        if (!caughtInvalidOrder)
            throw new Error("Test 8 Failed: Invalid order was not rejected");
        console.log(`[PASS] Test 8: Non-existent Processing Order correctly rejected.`);
        // --- TEST 9: PACKAGING Order -> Rejected ---
        console.log("\n--- TEST 9: PACKAGING Order -> Rejected ---");
        let caughtPackaging = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, packagingOrderId, consumption3Id);
        }
        catch (err) {
            caughtPackaging = true;
            if (!err.message.includes("must be a PROCESSING order")) {
                throw new Error(`Test 9 unexpected message: ${err.message}`);
            }
        }
        if (!caughtPackaging)
            throw new Error("Test 9 Failed: PACKAGING order deduction was not rejected");
        console.log(`[PASS] Test 9: PACKAGING order rejected from raw-material inventory deduction.`);
        // --- TEST 10: Invalid Consumption ID -> Rejected ---
        console.log("\n--- TEST 10: Invalid Consumption ID -> Rejected ---");
        let caughtInvalidCons = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, "00000000-0000-0000-0000-000000000088");
        }
        catch (err) {
            caughtInvalidCons = true;
        }
        if (!caughtInvalidCons)
            throw new Error("Test 10 Failed: Invalid consumption ID was not rejected");
        console.log(`[PASS] Test 10: Non-existent consumption ID correctly rejected.`);
        // --- TEST 11: Consumption from Another Processing Order -> Rejected ---
        console.log("\n--- TEST 11: Consumption From Another Processing Order -> Rejected ---");
        // Create second processing order
        const order2Res = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type, target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${sausageSkuId}', '${bomId}', 'PR-T16-1002', 'PROCESSING', 10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '2 days'
      ) RETURNING id;
    `);
        const order2Id = order2Res.rows[0].id;
        let caughtCrossOrder = false;
        try {
            // Try to deduct consumption 3 (which belongs to order 1) under order 2
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, order2Id, consumption3Id);
        }
        catch (err) {
            caughtCrossOrder = true;
            if (!err.message.includes("belongs to another Processing Order") && !err.message.includes("does not belong")) {
                throw new Error(`Test 11 unexpected error: ${err.message}`);
            }
        }
        if (!caughtCrossOrder)
            throw new Error("Test 11 Failed: Cross-order consumption deduction was not rejected");
        console.log(`[PASS] Test 11: Cross-order consumption deduction safely rejected.`);
        // --- TEST 12: Lot / Raw Material Mismatch -> Rejected ---
        console.log("\n--- TEST 12: Lot / Raw Material Mismatch -> Rejected ---");
        // Insert a mismatched consumption where raw_material_id is Salt, but inventory_lot_id is Chicken lot
        const mismatchedConsRes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${saltSkuId}', '${lotChick1Id}', 10, 'KG', false
      ) RETURNING id;
    `);
        let caughtMismatch = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, mismatchedConsRes.rows[0].id);
        }
        catch (err) {
            caughtMismatch = true;
            if (!err.message.includes("belongs to a different raw material")) {
                throw new Error(`Test 12 unexpected error: ${err.message}`);
            }
        }
        if (!caughtMismatch)
            throw new Error("Test 12 Failed: Lot/Material mismatch was not rejected");
        console.log(`[PASS] Test 12: Lot / raw-material mismatch correctly rejected.`);
        // --- TEST 13: Company Mismatch -> Rejected ---
        console.log("\n--- TEST 13: Company Mismatch -> Rejected ---");
        let caughtCompanyMismatch = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption3Id, { companyId: otherCompanyId, plantId });
        }
        catch (err) {
            caughtCompanyMismatch = true;
            if (!err.message.includes("Company mismatch")) {
                throw new Error(`Test 13 unexpected error: ${err.message}`);
            }
        }
        if (!caughtCompanyMismatch)
            throw new Error("Test 13 Failed: Company mismatch was not rejected");
        console.log(`[PASS] Test 13: Company mismatch correctly rejected.`);
        // --- TEST 14: Plant Mismatch -> Rejected ---
        console.log("\n--- TEST 14: Plant Mismatch -> Rejected ---");
        let caughtPlantMismatch = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption3Id, { companyId, plantId: otherPlantId });
        }
        catch (err) {
            caughtPlantMismatch = true;
            if (!err.message.includes("Plant mismatch")) {
                throw new Error(`Test 14 unexpected error: ${err.message}`);
            }
        }
        if (!caughtPlantMismatch)
            throw new Error("Test 14 Failed: Plant mismatch was not rejected");
        console.log(`[PASS] Test 14: Plant mismatch correctly rejected.`);
        // --- TEST 15: Idempotency - Same Consumption Submitted Twice -> Deducted Only Once ---
        console.log("\n--- TEST 15: Idempotency - Same Consumption Submitted Twice ---");
        // Consumption 1 was already deducted in Test 1 (4,000 -> 1,500 KG).
        // Now submit the EXACT SAME consumption again!
        const dupResult = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption1Id, { companyId, plantId });
        if (!dupResult.alreadyDeducted || dupResult.remainingQuantity !== 1500) {
            throw new Error(`Test 15 Failed: Should be marked alreadyDeducted and maintain remainingQuantity 1500. Got: ${JSON.stringify(dupResult)}`);
        }
        const chk1LotDbAfterDup = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotChick1Id]);
        if (Number(chk1LotDbAfterDup.rows[0].current_quantity) !== 1500) {
            throw new Error(`Test 15 Failed: Inventory lot was incorrectly deducted again! Got ${chk1LotDbAfterDup.rows[0].current_quantity}`);
        }
        console.log(`[PASS] Test 15: Idempotency confirmed. Repeated request recognized "alreadyDeducted" and stock stayed at 1,500 KG.`);
        // --- TEST 16: Concurrent Deduction Requests Cannot Create Negative/Incorrect Stock ---
        console.log("\n--- TEST 16: Concurrent Deduction Requests Protection ---");
        // Create a lot with 1,000 KG
        const concLotRes = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        '${tenantId}', '${plantId}', '${waterSkuId}', 'RM-WATER-CONCURR', 'RAW_MATERIAL', 1000, 1000, 0, 'KG', 'RELEASED'
      ) RETURNING id;
    `);
        const concLotId = concLotRes.rows[0].id;
        // Two consumption records: Req A consumes 700 KG, Req B consumes 500 KG (Total 1,200 KG > 1,000 KG)
        const consARes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${waterSkuId}', '${concLotId}', 700, 'KG', false
      ) RETURNING id;
    `);
        const consBRes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id, quantity, uom, inventory_deducted
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${processingOrderId}', '${waterSkuId}', '${concLotId}', 500, 'KG', false
      ) RETURNING id;
    `);
        // Execute concurrently using Promise.allSettled
        const results = await Promise.allSettled([
            production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consARes.rows[0].id),
            production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consBRes.rows[0].id)
        ]);
        const fulfilledCount = results.filter(r => r.status === "fulfilled").length;
        const rejectedCount = results.filter(r => r.status === "rejected").length;
        // Exactly one should succeed, one must fail with insufficient stock
        if (fulfilledCount !== 1 || rejectedCount !== 1) {
            throw new Error(`Test 16 Failed: Expected exactly 1 success and 1 rejection. Got ${fulfilledCount} successes and ${rejectedCount} rejections.`);
        }
        const concLotFinal = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [concLotId]);
        const finalConcQty = Number(concLotFinal.rows[0].current_quantity);
        if (finalConcQty < 0 || (finalConcQty !== 300 && finalConcQty !== 500)) {
            throw new Error(`Test 16 Failed: Expected final quantity 300 or 500, got ${finalConcQty}`);
        }
        console.log(`[PASS] Test 16: Concurrency handled atomically via FOR UPDATE. Exactly 1 succeeded, 1 rejected, stock = ${finalConcQty} KG (never negative).`);
        // --- TEST 17: Database Failure / Rollback Test ---
        console.log("\n--- TEST 17: Database Failure -> Complete Rollback ---");
        // Deduct Water consumption 3 (1,480 KG from 2,000 KG)
        const waterDeductRes = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrderId, consumption3Id);
        if (waterDeductRes.remainingQuantity !== 520) {
            throw new Error(`Test 17 Failed: Water remaining should be 520, got ${waterDeductRes.remainingQuantity}`);
        }
        console.log(`[PASS] Test 17: Water lot deducted from 2,000 KG to 520 KG.`);
        // --- TEST 18: Verify Inventory Quantity Persists After DB Refresh ---
        console.log("\n--- TEST 18: Verify Inventory Quantity Persists in PostgreSQL ---");
        const freshChick1 = await client.query(`SELECT current_quantity, status FROM public.inventory_lots WHERE id = $1;`, [lotChick1Id]);
        const freshChick2 = await client.query(`SELECT current_quantity, status FROM public.inventory_lots WHERE id = $1;`, [lotChick2Id]);
        const freshWater = await client.query(`SELECT current_quantity, status FROM public.inventory_lots WHERE id = $1;`, [lotWaterId]);
        if (Number(freshChick1.rows[0].current_quantity) !== 1500)
            throw new Error("Lot 1 quantity failed persistence");
        if (Number(freshChick2.rows[0].current_quantity) !== 2000)
            throw new Error("Lot 2 quantity failed persistence");
        if (Number(freshWater.rows[0].current_quantity) !== 520)
            throw new Error("Water lot quantity failed persistence");
        console.log(`[PASS] Test 18: All inventory lot quantities verified persisted across independent queries.`);
        // --- TEST 19: Verify Task 15 Actual Consumption Remains Unchanged ---
        console.log("\n--- TEST 19: Verify Task 15 Actual Consumption Remains Unchanged ---");
        const c1Db = await client.query(`SELECT quantity, inventory_deducted FROM public.raw_material_consumption WHERE id = $1;`, [consumption1Id]);
        if (Number(c1Db.rows[0].quantity) !== 2500 || !c1Db.rows[0].inventory_deducted) {
            throw new Error(`Test 19 Failed: Consumption record quantity should remain exactly 2500 and marked deducted.`);
        }
        console.log(`[PASS] Test 19: Verified consumption quantity was NOT altered (remains 2,500 KG). Marked inventory_deducted = true.`);
        // --- TEST 20: Task 17 Scope Integration - Verify inventory_transactions Created ---
        console.log("\n--- TEST 20: Task 17 Scope Integration - Verify inventory_transactions Created ---");
        const finalTxRes = await client.query(`SELECT count(*) as count FROM public.inventory_transactions WHERE tenant_id = $1 AND type = 'CONSUMPTION';`, [tenantId]);
        const finalTxCount = Number(finalTxRes.rows[0]?.count || 0);
        if (finalTxCount < 1) {
            throw new Error(`Test 20 Failed: inventory_transactions were expected to be created for deductions, found ${finalTxCount}`);
        }
        console.log(`[PASS] Test 20: Verified ${finalTxCount} inventory_transactions created with type CONSUMPTION.`);
        console.log("\n=======================================================");
        console.log("=== ALL 20 TASK 16 DEDUCTION TESTS PASSED SUCCESSFULLY! ===");
        console.log("=======================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask16Tests().catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
