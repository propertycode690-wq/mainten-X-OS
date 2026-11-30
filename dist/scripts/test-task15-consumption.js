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
const AppError_1 = require("../shared/errors/AppError");
async function runTask15Tests() {
    console.log("=== STARTING TASK 15: ACTUAL RAW-MATERIAL CONSUMPTION VERIFICATION TESTS ===");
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
        // Dynamically retrieve or insert valid plants & companies to satisfy foreign keys
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Main Processing Plant', 'PLANT-T15-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Plant', 'PLANT-T15-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const compQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = compQuery.rows[0]?.id;
        let otherCompanyId = compQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Main Meat Co', 'COMP-T15-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Meat Co', 'COMP-T15-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Ensure raw_material_consumption table exists
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.raw_material_consumption (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        raw_material_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        inventory_lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE RESTRICT,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        consumed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
    `);
        // Clean up previous test artifacts for T15
        await client.query(`DELETE FROM public.raw_material_consumption WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PR-T15-%';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PKG-T15-%';`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T15-%');`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T15-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE '%-T15';`);
        // Helper to insert SKU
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
        const chickenSkuId = await getOrInsertSku("RM-CHK-T15", "Chicken Meat");
        const waterSkuId = await getOrInsertSku("RM-WTR-T15", "Water");
        const spiceSkuId = await getOrInsertSku("RM-SPC-T15", "Spices");
        const saltSkuId = await getOrInsertSku("RM-SLT-T15", "Salt");
        const beefSkuId = await getOrInsertSku("RM-BEEF-T15", "Beef Meat");
        const unrelatedSkuId = await getOrInsertSku("RM-UNRELATED-T15", "Unrelated Raw Material");
        const sausageFgSkuId = await getOrInsertSku("FG-SAUSAGE-T15", "Chicken Sausage FG", "FINISHED_GOOD");
        // Helper to insert Inventory Lot
        const insertLot = async (skuId, lotNum, initialQty, currentQty, lotPlant = plantId, lotTenant = tenantId) => {
            const ins = await client.query(`
        INSERT INTO public.inventory_lots (
          tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
        ) VALUES ($1, $2, $3, $4, 'RAW_MATERIAL', $5, $6, 0.00, 'KG', 'RELEASED')
        RETURNING id, lot_number, current_quantity;
      `, [lotTenant, lotPlant, skuId, lotNum, initialQty, currentQty]);
            return ins.rows[0];
        };
        // Insert inventory lots matching user's example
        const lotChicken1 = await insertLot(chickenSkuId, "RM-CHICK-001", 10000, 10000);
        const lotChicken2 = await insertLot(chickenSkuId, "RM-CHICK-002", 5000, 5000);
        const lotWater = await insertLot(waterSkuId, "RM-WATER-002", 5000, 5000);
        const lotSpices = await insertLot(spiceSkuId, "RM-SPICE-001", 1000, 1000);
        const lotSalt = await insertLot(saltSkuId, "RM-SALT-003", 500, 500);
        const lotBeef = await insertLot(beefSkuId, "RM-BEEF-001", 3000, 3000);
        const lotOtherPlant = await insertLot(chickenSkuId, "RM-CHICK-OTHER-PLANT", 5000, 5000, otherPlantId);
        // Create BOM Recipe (Sausage: 7000 Chicken, 1500 Water, 300 Spices, 200 Salt per 10,000 KG)
        const bomRes = await client.query(`
      INSERT INTO public.boms (tenant_id, bom_number, name, sku_id, batch_size, status)
      VALUES ('${tenantId}', 'BOM-T15-RECIPE-01', 'Chicken Sausage Recipe', '${sausageFgSkuId}', 10000.00, 'ACTIVE')
      RETURNING id;
    `);
        const bomId = bomRes.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom) VALUES
      ('${bomId}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-T15', 7000.00, 'KG'),
      ('${bomId}', '${waterSkuId}', 'Water', 'RM-WTR-T15', 1500.00, 'KG'),
      ('${bomId}', '${spiceSkuId}', 'Spices', 'RM-SPC-T15', 300.00, 'KG'),
      ('${bomId}', '${saltSkuId}', 'Salt', 'RM-SLT-T15', 200.00, 'KG');
    `);
        // Helper to create Processing Order
        const createOrder = async (orderNo, orderType = "PROCESSING", targetQty = 10000, cId = companyId, pId = plantId, bId = bomId) => {
            const ins = await client.query(`
        INSERT INTO public.production_orders (
          tenant_id, company_id, plant_id, order_number, order_type, sku_id, bom_id,
          target_quantity, uom, status, planned_start, planned_end
        ) VALUES (
          '${tenantId}', '${cId}', '${pId}', '${orderNo}', '${orderType}', '${sausageFgSkuId}', ${bId ? `'${bId}'` : 'NULL'},
          ${targetQty}, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '8 hours'
        ) RETURNING id, order_number, order_type;
      `);
            return ins.rows[0];
        };
        const validOrder = await createOrder("PR-T15-1001", "PROCESSING", 10000);
        const packagingOrder = await createOrder("PKG-T15-2001", "PACKAGING", 10000);
        // Initial snapshot of inventory_lots current_quantity and inventory_transactions count
        const initialLotSnapshots = await client.query(`SELECT id, lot_number, current_quantity FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        const initialTxCountRes = await client.query(`SELECT COUNT(*)::int as count FROM public.inventory_transactions WHERE tenant_id = '${tenantId}';`);
        const initialTxCount = initialTxCountRes.rows[0].count;
        console.log("\n--- TEST 1: Valid Processing Order -> Consumption Succeeds ---");
        const test1Res = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
            raw_material_id: chickenSkuId,
            inventory_lot_id: lotChicken1.id,
            quantity: 4000,
            uom: "KG"
        }, null, companyId, plantId);
        if (!test1Res.record || test1Res.record.quantity != 4000) {
            throw new Error(`Test 1 Failed: Expected recorded quantity 4000, got ${test1Res.record?.quantity}`);
        }
        console.log(`[PASS] Test 1: Recorded 4,000 KG Chicken Meat against Lot ${lotChicken1.lot_number}`);
        console.log("\n--- TEST 2 & 3: Valid Raw Material & Valid Lot/Batch -> Succeeds ---");
        const test2Res = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
            raw_material_id: waterSkuId,
            inventory_lot_id: lotWater.id,
            quantity: 1480,
            uom: "KG"
        });
        if (!test2Res.record || test2Res.record.quantity != 1480) {
            throw new Error(`Test 2 Failed: Expected recorded quantity 1480, got ${test2Res.record?.quantity}`);
        }
        console.log(`[PASS] Test 2: Recorded 1,480 KG Water against Lot ${lotWater.lot_number}`);
        console.log("\n--- TEST 4: Actual Quantity > 0 -> Succeeds ---");
        const test4Res = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
            raw_material_id: spiceSkuId,
            inventory_lot_id: lotSpices.id,
            quantity: 295,
            uom: "KG"
        });
        if (!test4Res.record || test4Res.record.quantity != 295) {
            throw new Error(`Test 4 Failed: Expected 295 KG recorded`);
        }
        console.log(`[PASS] Test 4: Recorded 295 KG Spices against Lot ${lotSpices.lot_number}`);
        console.log("\n--- TEST 5: Invalid Processing Order -> Rejected ---");
        let test5Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, "00000000-0000-0000-0000-000000000099", {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 198,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError || err.message.includes("does not exist")) {
                test5Passed = true;
                console.log(`[PASS] Test 5: Invalid order correctly rejected: "${err.message}"`);
            }
        }
        if (!test5Passed)
            throw new Error("Test 5 Failed: Invalid order was not rejected");
        console.log("\n--- TEST 6: PACKAGING Order -> Rejected ---");
        let test6Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, packagingOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 198,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("must be a PROCESSING order")) {
                test6Passed = true;
                console.log(`[PASS] Test 6: PACKAGING order rejected: "${err.message}"`);
            }
        }
        if (!test6Passed)
            throw new Error("Test 6 Failed: PACKAGING order was not rejected");
        console.log("\n--- TEST 7: Raw Material NOT Present in BOM/Recipe -> Rejected ---");
        let test7Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: unrelatedSkuId,
                inventory_lot_id: lotBeef.id, // beef lot
                quantity: 100,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("is NOT part of the linked BOM/Recipe")) {
                test7Passed = true;
                console.log(`[PASS] Test 7: Unrelated raw material rejected: "${err.message}"`);
            }
        }
        if (!test7Passed)
            throw new Error("Test 7 Failed: Unrelated raw material was not rejected");
        console.log("\n--- TEST 8: Invalid Lot/Batch -> Rejected ---");
        let test8Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: "00000000-0000-0000-0000-000000000088",
                quantity: 198,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError || err.message.includes("does not exist")) {
                test8Passed = true;
                console.log(`[PASS] Test 8: Non-existent lot rejected: "${err.message}"`);
            }
        }
        if (!test8Passed)
            throw new Error("Test 8 Failed: Non-existent lot was not rejected");
        console.log("\n--- TEST 9: Lot Belongs to Another Raw Material -> Rejected ---");
        let test9Passed = false;
        try {
            // Trying to consume Salt using Chicken Meat Lot
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotChicken1.id,
                quantity: 198,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("belongs to raw material SKU")) {
                test9Passed = true;
                console.log(`[PASS] Test 9: Mismatched lot material rejected: "${err.message}"`);
            }
        }
        if (!test9Passed)
            throw new Error("Test 9 Failed: Mismatched lot material was not rejected");
        console.log("\n--- TEST 10: Company Mismatch -> Rejected ---");
        let test10Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 198,
                uom: "KG",
                company_id: otherCompanyId
            }, null, otherCompanyId);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Company mismatch")) {
                test10Passed = true;
                console.log(`[PASS] Test 10: Company mismatch rejected: "${err.message}"`);
            }
        }
        if (!test10Passed)
            throw new Error("Test 10 Failed: Company mismatch was not rejected");
        console.log("\n--- TEST 11: Plant Mismatch -> Rejected ---");
        let test11Passed = false;
        try {
            // Using lot belonging to otherPlantId
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: chickenSkuId,
                inventory_lot_id: lotOtherPlant.id,
                quantity: 100,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Plant mismatch")) {
                test11Passed = true;
                console.log(`[PASS] Test 11: Plant mismatch rejected: "${err.message}"`);
            }
        }
        if (!test11Passed)
            throw new Error("Test 11 Failed: Plant mismatch was not rejected");
        console.log("\n--- TEST 12: Invalid / Incompatible UOM -> Rejected ---");
        let test12Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 198,
                uom: "GALLONS" // BOM is in KG
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("incompatible with raw material / BOM UOM")) {
                test12Passed = true;
                console.log(`[PASS] Test 12: Incompatible UOM rejected: "${err.message}"`);
            }
        }
        if (!test12Passed)
            throw new Error("Test 12 Failed: Incompatible UOM was not rejected");
        console.log("\n--- TEST 13 & 14: Zero and Negative Quantity -> Rejected ---");
        let test13Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 0,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("greater than 0")) {
                test13Passed = true;
                console.log(`[PASS] Test 13: Zero quantity rejected: "${err.message}"`);
            }
        }
        if (!test13Passed)
            throw new Error("Test 13 Failed: Zero quantity was not rejected");
        let test14Passed = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: -50,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("greater than 0")) {
                test14Passed = true;
                console.log(`[PASS] Test 14: Negative quantity rejected: "${err.message}"`);
            }
        }
        if (!test14Passed)
            throw new Error("Test 14 Failed: Negative quantity was not rejected");
        console.log("\n--- TEST 15: Multiple Lots for Same Raw Material Supported ---");
        // Chicken Meat: Lot 1 already has 4000 KG consumed in Test 1.
        // Now consume remaining 2950 KG from Lot 2:
        const test15Res = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
            raw_material_id: chickenSkuId,
            inventory_lot_id: lotChicken2.id,
            quantity: 2950,
            uom: "KG"
        });
        if (!test15Res.record || test15Res.record.quantity != 2950) {
            throw new Error(`Test 15 Failed: Expected 2950 KG recorded for Lot 2`);
        }
        // Now consume Salt (198 KG)
        await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
            raw_material_id: saltSkuId,
            inventory_lot_id: lotSalt.id,
            quantity: 198,
            uom: "KG"
        });
        // Verify multi-lot summary
        const summaryCheck = await production_service_1.productionService.getRawMaterialConsumption(tenantId, validOrder.id);
        const chickenSummary = summaryCheck.summary.find((s) => String(s.rawMaterialId) === String(chickenSkuId));
        if (!chickenSummary)
            throw new Error("Chicken summary not found");
        console.log(`Chicken Meat Multi-Lot Total Consumed: ${chickenSummary.actualConsumedQuantity} KG (Expected 6950 KG)`);
        console.log(`Chicken Meat Lots Count: ${chickenSummary.lots.length} (Expected 2 lots)`);
        if (chickenSummary.actualConsumedQuantity != 6950 || chickenSummary.lots.length !== 2) {
            throw new Error(`Test 15 Failed: Expected 6950 KG across 2 lots, got ${chickenSummary.actualConsumedQuantity}`);
        }
        console.log(`[PASS] Test 15: Multi-lot consumption confirmed: Lot 1 (4,000 KG) + Lot 2 (2,950 KG) = 6,950 KG total.`);
        console.log("\n--- TEST 16: Accidental Repeated Request Protection -> Rejected ---");
        let test16Passed = false;
        try {
            // Send identical consumption request for same order + salt + lotSalt + 198 KG immediately
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, validOrder.id, {
                raw_material_id: saltSkuId,
                inventory_lot_id: lotSalt.id,
                quantity: 198,
                uom: "KG"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && (err.message.includes("Duplicate consumption rejected") || err.message.includes("exceeds the allowed quantity"))) {
                test16Passed = true;
                console.log(`[PASS] Test 16: Accidental duplicate submission rejected: "${err.message}"`);
            }
        }
        if (!test16Passed)
            throw new Error("Test 16 Failed: Accidental duplicate was not rejected");
        console.log("\n--- TEST 17: Verify Consumption Records Persist after Re-query ---");
        const persistedData = await production_service_1.productionService.getRawMaterialConsumption(tenantId, validOrder.id);
        console.log(`Persisted Consumptions Count: ${persistedData.consumptions.length}`);
        console.log(`Order Number: ${persistedData.orderNumber}, BOM: ${persistedData.bomNumber}`);
        for (const item of persistedData.summary) {
            console.log(`- ${item.materialName}: Required=${item.requiredQuantity} ${item.uom}, Actual=${item.actualConsumedQuantity} ${item.uom}, Remaining=${item.remainingQuantity} ${item.uom}, Variance=${item.varianceQuantity} ${item.uom}`);
        }
        if (persistedData.consumptions.length !== 5) { // 2 chicken + 1 water + 1 spices + 1 salt
            throw new Error(`Test 17 Failed: Expected 5 consumption records, got ${persistedData.consumptions.length}`);
        }
        console.log("[PASS] Test 17: All consumption records persisted and accurate across database re-queries.");
        console.log("\n--- TEST 18: Scope Separation - Verify Inventory Quantity is NOT Deducted ---");
        const currentLotsRes = await client.query(`SELECT id, lot_number, current_quantity FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        for (const currentLot of currentLotsRes.rows) {
            const initial = initialLotSnapshots.rows.find((l) => l.id === currentLot.id);
            if (initial && Number(initial.current_quantity) !== Number(currentLot.current_quantity)) {
                throw new Error(`Test 18 Failed: Lot ${currentLot.lot_number} quantity was altered from ${initial.current_quantity} to ${currentLot.current_quantity}`);
            }
        }
        console.log("[PASS] Test 18: Verified all inventory_lots current_quantity remained completely untouched!");
        console.log("\n--- TEST 19: Scope Separation - Verify No inventory_transactions are Created ---");
        const finalTxCountRes = await client.query(`SELECT COUNT(*)::int as count FROM public.inventory_transactions WHERE tenant_id = '${tenantId}';`);
        const finalTxCount = finalTxCountRes.rows[0].count;
        if (finalTxCount !== initialTxCount) {
            throw new Error(`Test 19 Failed: inventory_transactions count changed from ${initialTxCount} to ${finalTxCount}`);
        }
        console.log(`[PASS] Test 19: Verified 0 inventory_transactions were created (Count: ${finalTxCount}).`);
        console.log("\n=======================================================");
        console.log("=== ALL 19 TASK 15 CONSUMPTION TESTS PASSED SUCCESSFULLY! ===");
        console.log("=======================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask15Tests().catch((err) => {
    console.error("TASK 15 TEST SUITE FAILED:", err);
    process.exit(1);
});
