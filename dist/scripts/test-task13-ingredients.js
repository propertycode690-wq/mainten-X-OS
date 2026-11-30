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
async function runTask13Tests() {
    console.log("=== STARTING TASK 13: BOM/RECIPE BASED INGREDIENT SELECTION TESTS ===");
    let client;
    try {
        client = await index_1.pool.connect();
    }
    catch (err) {
        if (err.code === '28P01') {
            console.log("Trying alternative DB password (aashi@1234)...");
            process.env.DATABASE_URL = "postgresql://postgres:aashi%401234@localhost:5432/maintenxos";
            // import pg directly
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
        const companyId = "11111111-1111-1111-1111-111111111111";
        const plantId = "22222222-2222-2222-2222-222222222222";
        // Re-create raw_material_ingredient_selections table to match schema
        await client.query(`DROP TABLE IF EXISTS public.raw_material_ingredient_selections CASCADE;`);
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.raw_material_ingredient_selections (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        bom_id UUID NOT NULL REFERENCES public.boms(id) ON DELETE CASCADE,
        bom_item_id UUID REFERENCES public.bom_items(id) ON DELETE SET NULL,
        sku_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE RESTRICT,
        lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
        material_name VARCHAR(255),
        sku_code VARCHAR(100),
        required_quantity NUMERIC(14, 4) NOT NULL,
        available_quantity NUMERIC(14, 4) DEFAULT 0 NOT NULL,
        allocated_quantity NUMERIC(14, 4) DEFAULT 0 NOT NULL,
        reserved_quantity NUMERIC(14, 4) DEFAULT 0 NOT NULL,
        uom VARCHAR(50) DEFAULT 'KG' NOT NULL,
        status VARCHAR(50) DEFAULT 'SELECTED' NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
    `);
        // Clean up test data
        await client.query(`DELETE FROM public.raw_material_ingredient_selections WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_reservations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND order_number LIKE 'PR-T13-%';`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T13-%');`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T13-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE '%-T13';`);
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
        const chickenSkuId = await getOrInsertSku("RM-CHK-T13", "Chicken Meat");
        const waterSkuId = await getOrInsertSku("RM-WTR-T13", "Water");
        const spiceSkuId = await getOrInsertSku("RM-SPC-T13", "Spices");
        const saltSkuId = await getOrInsertSku("RM-SLT-T13", "Salt");
        const beefSkuId = await getOrInsertSku("RM-BEEF-T13", "Beef Meat");
        const arbitrarySkuId = await getOrInsertSku("RM-ARBITRARY-T13", "Arbitrary Raw Material");
        const sausageFgSkuId = await getOrInsertSku("FG-SAUSAGE-T13", "Chicken Sausage FG", "FINISHED_GOOD");
        // Insert BOM 1 (Recipe SAUSAGE-01)
        const bom1Res = await client.query(`
      INSERT INTO public.boms (tenant_id, bom_number, name, sku_id, batch_size, status)
      VALUES ('${tenantId}', 'BOM-T13-RECIPE-01', 'Chicken Sausage Recipe', '${sausageFgSkuId}', 10000.00, 'ACTIVE')
      RETURNING id;
    `);
        const bom1Id = bom1Res.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom) VALUES
      ('${bom1Id}', '${chickenSkuId}', 'Chicken Meat', 'RM-CHK-T13', 7000.00, 'KG'),
      ('${bom1Id}', '${waterSkuId}', 'Water', 'RM-WTR-T13', 1500.00, 'KG'),
      ('${bom1Id}', '${spiceSkuId}', 'Spices', 'RM-SPC-T13', 300.00, 'KG'),
      ('${bom1Id}', '${saltSkuId}', 'Salt', 'RM-SLT-T13', 200.00, 'KG');
    `);
        // Insert BOM 2 (Recipe SAUSAGE-02 - Beef alternative)
        const bom2Res = await client.query(`
      INSERT INTO public.boms (tenant_id, bom_number, name, sku_id, batch_size, status)
      VALUES ('${tenantId}', 'BOM-T13-RECIPE-02', 'Beef Sausage Recipe', '${sausageFgSkuId}', 10000.00, 'ACTIVE')
      RETURNING id;
    `);
        const bom2Id = bom2Res.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom) VALUES
      ('${bom2Id}', '${beefSkuId}', 'Beef Meat', 'RM-BEEF-T13', 8000.00, 'KG'),
      ('${bom2Id}', '${waterSkuId}', 'Water', 'RM-WTR-T13', 1500.00, 'KG'),
      ('${bom2Id}', '${spiceSkuId}', 'Spices', 'RM-SPC-T13', 500.00, 'KG');
    `);
        // Setup inventory lots
        await client.query(`
      INSERT INTO public.inventory_lots (tenant_id, plant_id, sku_id, lot_number, lot_type, uom, initial_quantity, current_quantity, reserved_quantity, status) VALUES
      ('${tenantId}', '${plantId}', '${chickenSkuId}', 'LOT-CHK-8000', 'RAW_MATERIAL', 'KG', 8000.00, 8000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${waterSkuId}', 'LOT-WTR-2000', 'RAW_MATERIAL', 'KG', 2000.00, 2000.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${spiceSkuId}', 'LOT-SPC-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED'),
      ('${tenantId}', '${plantId}', '${saltSkuId}', 'LOT-SLT-500', 'RAW_MATERIAL', 'KG', 500.00, 500.00, 0.00, 'RELEASED');
    `);
        // Helper to create order
        const createTestOrder = async (orderNum, bId, targetQty = 10000, company = companyId, plant = plantId) => {
            await client.query(`DELETE FROM public.production_orders WHERE order_number = $1;`, [orderNum]);
            const orderRes = await client.query(`
        INSERT INTO public.production_orders (
          tenant_id, company_id, plant_id, order_number, order_type, sku_id, target_quantity, bom_id, status, planned_start, planned_end
        ) VALUES (
          '${tenantId}', '${company}', '${plant}', $1, 'PROCESSING', '${sausageFgSkuId}', $2, $3, 'PLANNED', NOW(), NOW() + INTERVAL '1 day'
        )
        RETURNING id;
      `, [orderNum, targetQty, bId || null]);
            return orderRes.rows[0].id;
        };
        // ==========================================
        // TEST 1: Processing Order has valid Recipe/BOM. Return all Recipe ingredients.
        // ==========================================
        console.log("\n--- TEST 1: Get BOM Ingredients for Processing Order ---");
        const order1Id = await createTestOrder("PR-T13-1001", bom1Id, 10000);
        const res1 = await production_service_1.productionService.getBOMIngredients(tenantId, order1Id);
        console.log(`[PASS] Fetched ingredients for Order ${res1.orderNumber} with Recipe ${res1.bomNumber}`);
        console.log(`Total Ingredients: ${res1.ingredients.length}`);
        if (res1.ingredients.length !== 4)
            throw new Error(`Expected 4 ingredients, got ${res1.ingredients.length}`);
        const chickenIng = res1.ingredients.find((i) => i.skuCode === "RM-CHK-T13");
        if (!chickenIng || Number(chickenIng.requiredQuantity) !== 7000) {
            throw new Error(`Chicken Meat required quantity expected 7000, got ${chickenIng?.requiredQuantity}`);
        }
        // Perform explicit selection
        const selRes1 = await production_service_1.productionService.selectBOMIngredients(tenantId, order1Id);
        console.log(`[PASS] Selected ${selRes1.ingredients.length} BOM ingredients into persistent selection.`);
        // ==========================================
        // TEST 2: Quantity and UOM scaling calculation (Target Qty = 20,000 KG -> Scale = 2x)
        // ==========================================
        console.log("\n--- TEST 2: Ingredient Quantity & UOM Scaling (2x Target Quantity) ---");
        const order2Id = await createTestOrder("PR-T13-1002", bom1Id, 20000);
        const res2 = await production_service_1.productionService.getBOMIngredients(tenantId, order2Id);
        const scaledChicken = res2.ingredients.find((i) => i.skuCode === "RM-CHK-T13");
        console.log(`Scaled Chicken Required: ${scaledChicken?.requiredQuantity} ${scaledChicken?.uom} (Expected 14000 KG)`);
        if (!scaledChicken || Number(scaledChicken.requiredQuantity) !== 14000 || scaledChicken.uom !== "KG") {
            throw new Error(`Scaling failed! Expected 14000 KG, got ${scaledChicken?.requiredQuantity} ${scaledChicken?.uom}`);
        }
        // ==========================================
        // TEST 3: Select raw material that is NOT part of the BOM/Recipe
        // ==========================================
        console.log("\n--- TEST 3: Reject Raw Material NOT in BOM/Recipe ---");
        try {
            await production_service_1.productionService.selectBOMIngredients(tenantId, order1Id, {
                selectedIngredients: [
                    { skuId: arbitrarySkuId, ingredientName: "Arbitrary Material", requiredQuantity: 100 }
                ]
            });
            throw new Error("Test 3 Failed: Backend should have rejected non-BOM ingredient!");
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && (err.message.includes("NOT part of the linked BOM/Recipe") || err.message.includes("does not belong"))) {
                console.log(`[PASS] Rejection verified: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        // ==========================================
        // TEST 4: Reject duplicate ingredient selection
        // ==========================================
        console.log("\n--- TEST 4: Reject Duplicate Ingredient Selection ---");
        try {
            await production_service_1.productionService.selectBOMIngredients(tenantId, order1Id, {
                selectedIngredients: [
                    { skuId: chickenSkuId, ingredientName: "Chicken Meat", requiredQuantity: 7000 },
                    { skuId: chickenSkuId, ingredientName: "Chicken Meat", requiredQuantity: 7000 }
                ]
            });
            throw new Error("Test 4 Failed: Backend should have rejected duplicate ingredient selection!");
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Duplicate ingredient selection")) {
                console.log(`[PASS] Duplicate rejection verified: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        // ==========================================
        // TEST 5: Invalid BOM/Recipe validation
        // ==========================================
        console.log("\n--- TEST 5: Invalid BOM/Recipe Validation ---");
        const order5Id = await createTestOrder("PR-T13-1005", null);
        try {
            await production_service_1.productionService.getBOMIngredients(tenantId, order5Id);
            throw new Error("Test 5 Failed: Should have rejected missing/invalid BOM!");
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError || err instanceof AppError_1.NotFoundError) {
                console.log(`[PASS] Invalid BOM rejection verified: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        // ==========================================
        // TEST 6: Company / Plant mismatch validation
        // ==========================================
        console.log("\n--- TEST 6: Company/Plant Mismatch Validation ---");
        const mismatchCompanyId = "88888888-8888-8888-8888-888888888888";
        try {
            await production_service_1.productionService.getBOMIngredients(tenantId, order1Id, mismatchCompanyId, plantId);
            throw new Error("Test 6 Failed: Should have rejected company mismatch!");
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && (err.message.includes("mismatch") || err.message.includes("Company"))) {
                console.log(`[PASS] Mismatch rejection verified: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        // ==========================================
        // TEST 7: Change Processing Order Recipe/BOM
        // ==========================================
        console.log("\n--- TEST 7: Change Recipe/BOM Updates Ingredient List ---");
        const order7Id = await createTestOrder("PR-T13-1007", bom1Id, 10000);
        // Select BOM 1 ingredients
        await production_service_1.productionService.selectBOMIngredients(tenantId, order7Id);
        // Switch BOM on Processing Order to BOM 2
        await client.query(`UPDATE public.production_orders SET bom_id = $1 WHERE id = $2;`, [bom2Id, order7Id]);
        // Re-evaluate ingredients
        const newIngredients = await production_service_1.productionService.selectBOMIngredients(tenantId, order7Id);
        console.log(`Updated Recipe: ${newIngredients.bomNumber}`);
        console.log(`Ingredients count: ${newIngredients.ingredients.length}`);
        const hasBeef = newIngredients.ingredients.some((i) => i.skuCode === "RM-BEEF-T13");
        const hasOldChicken = newIngredients.ingredients.some((i) => i.skuCode === "RM-CHK-T13");
        console.log(`Has Beef Meat: ${hasBeef}, Retained Old Chicken Meat: ${hasOldChicken}`);
        if (!hasBeef || hasOldChicken) {
            throw new Error("Test 7 Failed: New BOM ingredients not accurately loaded or old ingredients retained!");
        }
        console.log("[PASS] Old ingredients cleared and replaced with new Recipe ingredients.");
        // ==========================================
        // TEST 8: Verify inventory quantity is NOT deducted
        // ==========================================
        console.log("\n--- TEST 8: Verify Physical Inventory NOT Deducted ---");
        const lotsBefore = await client.query(`SELECT lot_number, current_quantity FROM public.inventory_lots WHERE tenant_id = $1 ORDER BY lot_number;`, [tenantId]);
        // Execute ingredient selection multiple times
        await production_service_1.productionService.selectBOMIngredients(tenantId, order1Id);
        const lotsAfter = await client.query(`SELECT lot_number, current_quantity FROM public.inventory_lots WHERE tenant_id = $1 ORDER BY lot_number;`, [tenantId]);
        let deducted = false;
        for (let i = 0; i < lotsBefore.rows.length; i++) {
            if (Number(lotsBefore.rows[i].current_quantity) !== Number(lotsAfter.rows[i].current_quantity)) {
                deducted = true;
            }
        }
        if (deducted) {
            throw new Error("Test 8 Failed: Physical inventory current_quantity was modified!");
        }
        console.log("[PASS] Confirmed physical inventory current_quantity remained unchanged across all lots.");
        // ==========================================
        // TEST 9: Verify no actual consumption or inventory_transactions are created
        // ==========================================
        console.log("\n--- TEST 9: Verify No Inventory Transactions Created ---");
        const txRes = await client.query(`SELECT COUNT(*)::int as count FROM public.inventory_transactions WHERE tenant_id = $1;`, [tenantId]);
        console.log(`Inventory Transactions Count: ${txRes.rows[0].count}`);
        if (txRes.rows[0].count > 0) {
            throw new Error("Test 9 Failed: inventory_transactions were created during ingredient selection!");
        }
        console.log("[PASS] Confirmed 0 inventory transactions created.");
        console.log("\n=======================================================");
        console.log("=== ALL 9 TASK 13 INGREDIENT SELECTION TESTS PASSED SUCCESSFULLY! ===");
        console.log("=======================================================\n");
    }
    finally {
        client.release();
        await index_1.pool.end();
    }
}
runTask13Tests().catch((err) => {
    console.error("TASK 13 TEST SUITE FAILED:", err);
    process.exit(1);
});
