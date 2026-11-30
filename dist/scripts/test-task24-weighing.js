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
let passedTests = 0;
let totalTests = 0;
function assert(condition, testId, description) {
    totalTests++;
    if (condition) {
        passedTests++;
        console.log(`[PASS] Test ${testId}: ${description}`);
    }
    else {
        console.error(`[FAIL] Test ${testId}: ${description}`);
        throw new Error(`Test ${testId} failed: ${description}`);
    }
}
async function runTask24Tests() {
    console.log("================================================================================");
    console.log("   TASK 24: WEIGHING INTEGRATION & VERIFICATION TEST SUITE                      ");
    console.log("================================================================================\n");
    let client;
    try {
        client = await index_1.pool.connect();
    }
    catch (err) {
        if (err.code === "28P01") {
            process.env.DATABASE_URL = "postgresql://postgres:aashi%401234@localhost:5432/maintenxos";
            const { Pool } = await import("pg");
            const altPool = new Pool({ connectionString: process.env.DATABASE_URL });
            client = await altPool.connect();
        }
        else {
            throw err;
        }
    }
    const rnd = Math.floor(Math.random() * 90000) + 10000;
    const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = "11111111-1111-1111-1111-111111111111";
    const otherCompanyId = "33333333-3333-3333-3333-333333333333";
    try {
        // -------------------------------------------------------------
        // Set up Master Data: Plant, SKU, BOM/Recipe & Components
        // -------------------------------------------------------------
        console.log("--- Setting up Master Data for Task 24 Weighing ---");
        const plantRes = await client.query(`
      SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;
    `, [tenantId]);
        let plantId;
        if (plantRes.rows.length > 0) {
            plantId = plantRes.rows[0].id;
        }
        else {
            const newPlant = await client.query(`
        INSERT INTO public.plants (
          id, tenant_id, name, code, city, is_active
        ) VALUES (
          gen_random_uuid(), $1, 'Weighing Plant T24', 'PLT-W24', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant W24-${rnd}', 'PLT-OTH-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU (Chicken Sausage)
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-SAUSAGE-${rnd}', 'Chicken Sausage 500g', 'FINISHED_GOODS', 'KG', '14.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKUs
        const rmChicken = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-CHK-W24-${rnd}', 'Chicken Meat Trimmings', 'RAW_MATERIAL', 'KG', '5.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        const rmWater = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-WAT-W24-${rnd}', 'Ice Water', 'RAW_MATERIAL', 'KG', '0.05', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        const rmSeasoning = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-SEA-W24-${rnd}', 'Sausage Seasoning Blend', 'RAW_MATERIAL', 'KG', '8.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe: Chicken Sausage (Base Batch Size: 10,000 KG)
        // Component Chicken: 6,000 KG (60%)
        // Component Ice Water: 3,000 KG (30%)
        // Component Seasoning: 1,000 KG (10%)
        console.log("--- Creating Recipe/BOM & Components in PostgreSQL ---");
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-WEIGH-T24-${rnd}', 'v1.0', 'Chicken Sausage Recipe', 10000, 'KG', 99.5, true, 'ACTIVE'
      ) RETURNING id, bom_number, version, name, batch_size;
    `, [tenantId, fgSku.id])).rows[0];
        const compChicken = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Chicken', $3, 6000, 'KG', 10, 'PREPARATION'
      ) RETURNING id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence;
    `, [bom.id, rmChicken.id, rmChicken.sku_code])).rows[0];
        const compWater = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Ice Water', $3, 3000, 'KG', 20, 'MIXING'
      ) RETURNING id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence;
    `, [bom.id, rmWater.id, rmWater.sku_code])).rows[0];
        const compSeasoning = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Seasoning Blend', $3, 1000, 'KG', 30, 'MIXING'
      ) RETURNING id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence;
    `, [bom.id, rmSeasoning.id, rmSeasoning.sku_code])).rows[0];
        // Foreign Component (belongs to another BOM)
        const otherBom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-OTHER-${rnd}', 'v1.0', 'Other Recipe', 1000, 'KG', 100, false, 'ACTIVE'
      ) RETURNING id;
    `, [tenantId, fgSku.id])).rows[0];
        const foreignComp = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Foreign Ingredient', 'RM-FOR-01', 500, 'KG', 10, 'TEST'
      ) RETURNING id;
    `, [otherBom.id, rmChicken.id])).rows[0];
        // Processing Order & Batch (10,000 KG -> 1.0x Scale, in PROCESSING status)
        console.log("--- Creating Processing Order and Batch (Status: In Progress / PROCESSING) ---");
        const processingOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-ORD-W24-${rnd}', 'PROCESSING',
        $4, $5, 10000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id, bom_id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id])).rows[0];
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-WEIGH-W24-${rnd}',
        $4, 10000, 0, 'KG', 'v1.0', 1, 0, 'In Progress'
      ) RETURNING id, batch_number, tenant_id, plant_id, production_order_id, sku_id, status;
    `, [tenantId, plantId, processingOrder.id, fgSku.id])).rows[0];
        // Non-processing batch (Draft status) for validation test
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-DRAFT-W24-${rnd}',
        $4, 10000, 0, 'KG', 'v1.0', 1, 0, 'Draft'
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, processingOrder.id, fgSku.id])).rows[0];
        // Start Recipe Execution for batch
        console.log("--- Initializing Recipe Execution (Task 23 Integration) ---");
        const recipeExecRes = await production_service_1.productionService.startRecipeExecution(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(recipeExecRes.success === true, "SETUP-2", "Recipe Execution initialized for processing batch");
        // Capture initial inventory transaction count to verify zero deduction rule
        const initialTxCount = Number((await client.query(`SELECT COUNT(*) AS c FROM public.inventory_transactions;`)).rows[0].c);
        // =============================================================
        // TEST 1: Valid batch loads Recipe Components for Weighing
        // =============================================================
        console.log("\n--- TEST 1: Load Recipe Components for Weighing (GET) ---");
        const weighingsList1 = await production_service_1.productionService.getBatchWeighings(tenantId, batch.id);
        assert(weighingsList1.success === true, "1a", "getBatchWeighings returns success: true");
        assert(weighingsList1.totalComponents === 3, "1b", "Loaded exactly 3 Recipe Components");
        assert(weighingsList1.weighedCount === 0, "1c", "Initially 0 components weighed");
        assert(weighingsList1.components.every((c) => c.status === "PENDING"), "1d", "All components initially have status PENDING");
        const chickenCompPreview = weighingsList1.components.find((c) => c.recipeComponentId === compChicken.id);
        if (!chickenCompPreview)
            throw new Error("Chicken component preview missing");
        assert(Number(chickenCompPreview.plannedQuantity) === 6000, "1e", "Component Chicken planned quantity is 6000 KG");
        assert(chickenCompPreview.uom === "KG", "1f", "Component UOM is KG");
        // =============================================================
        // TEST 2: Record Actual Weighed Quantity for Component Chicken
        // Example from requirements:
        // Recipe: Chicken Sausage, Component: Chicken, Required: 6000 KG, Actual Weighed: 5985 KG
        // =============================================================
        console.log("\n--- TEST 2: Record Actual Weighed Quantity (POST) ---");
        const weighRecordRes = await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
            recipeComponentId: compChicken.id,
            actualWeighedQuantity: 5985,
            uom: "KG",
            companyId,
            plantId,
            notes: "First hopper scale batch"
        }, {
            userId: "usr-operator-01",
            email: "operator@maintenx.com"
        });
        assert(weighRecordRes.success === true, "2a", "recordBatchWeighing returns success: true");
        assert(weighRecordRes.data.actualWeighedQuantity === 5985, "2b", "Actual weighed quantity recorded as 5985 KG");
        // =============================================================
        // TEST 3: Correct Batch & Component Relationship Stored
        // =============================================================
        console.log("\n--- TEST 3: Verify Batch/Component Linkages ---");
        const record = weighRecordRes.data;
        assert(record.processingBatchId === batch.id, "3a", "Linked to correct processing_batch_id");
        assert(record.recipeComponentId === compChicken.id, "3b", "Linked to correct recipe_component_id");
        assert(record.companyId === companyId, "3c", "Linked to correct company_id");
        assert(record.plantId === plantId, "3d", "Linked to correct plant_id");
        assert(record.material === "Chicken", "3e", "Material name correctly populated as 'Chicken'");
        assert(record.status === "WEIGHED", "3f", "Status updated to WEIGHED");
        assert(record.weighedBy === "operator@maintenx.com", "3g", "weighedBy recorded from user context");
        assert(record.weighedAt !== null, "3h", "weighedAt timestamp recorded");
        // =============================================================
        // TEST 4 & 5: Planned Quantity and Actual Weighed Quantity Correct
        // =============================================================
        console.log("\n--- TEST 4 & 5: Verify Planned and Actual Quantities ---");
        assert(Number(record.plannedQuantity) === 6000, "4a", "Planned quantity is exactly 6000 KG");
        assert(Number(record.actualWeighedQuantity) === 5985, "5a", "Actual weighed quantity is exactly 5985 KG");
        // =============================================================
        // TEST 6: Variance Calculation
        // Variance = Actual Weighed Quantity - Planned Quantity
        // Variance = 5985 - 6000 = -15 KG
        // =============================================================
        console.log("\n--- TEST 6: Variance Calculation ---");
        assert(Number(record.variance) === -15, "6a", "Variance is correctly calculated as -15 KG (5985 - 6000)");
        // Test positive variance: Component Ice Water planned 3000 KG, actual 3010 KG -> Variance +10 KG
        const waterWeighRes = await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
            recipeComponentId: compWater.id,
            actualWeighedQuantity: 3010,
            uom: "KG",
            companyId,
            plantId
        });
        assert(Number(waterWeighRes.data.variance) === 10, "6b", "Positive variance correctly calculated as +10 KG (3010 - 3000)");
        // =============================================================
        // TEST 7: Invalid Quantity Rejection (actual <= 0, NaN)
        // =============================================================
        console.log("\n--- TEST 7: Invalid Quantity Rejected ---");
        let caughtInvalidQty = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
                recipeComponentId: compSeasoning.id,
                actualWeighedQuantity: -5,
                uom: "KG"
            });
        }
        catch (err) {
            caughtInvalidQty = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "7a", "Negative quantity rejected with ValidationError / 400");
        }
        assert(caughtInvalidQty, "7b", "Rejected negative actual quantity");
        let caughtZeroQty = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
                recipeComponentId: compSeasoning.id,
                actualWeighedQuantity: 0,
                uom: "KG"
            });
        }
        catch (err) {
            caughtZeroQty = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "7c", "Zero quantity rejected with ValidationError / 400");
        }
        assert(caughtZeroQty, "7d", "Rejected zero actual quantity");
        // =============================================================
        // TEST 8: Wrong Company or Plant Rejected
        // =============================================================
        console.log("\n--- TEST 8: Wrong Company/Plant Rejected ---");
        let caughtWrongPlant = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
                recipeComponentId: compSeasoning.id,
                actualWeighedQuantity: 1000,
                uom: "KG",
                plantId: otherPlantId
            });
        }
        catch (err) {
            caughtWrongPlant = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8a", "Mismatched plant rejected with 400");
        }
        assert(caughtWrongPlant, "8b", "Rejected mismatched plant");
        let caughtWrongCompany = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
                recipeComponentId: compSeasoning.id,
                actualWeighedQuantity: 1000,
                uom: "KG",
                companyId: otherCompanyId
            });
        }
        catch (err) {
            caughtWrongCompany = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8c", "Mismatched company rejected with 400");
        }
        assert(caughtWrongCompany, "8d", "Rejected mismatched company");
        // =============================================================
        // TEST 9: Batch Not in PROCESSING Status Rejected
        // =============================================================
        console.log("\n--- TEST 9: Batch Not in PROCESSING Status Rejected ---");
        let caughtDraftBatch = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, draftBatch.id, {
                recipeComponentId: compChicken.id,
                actualWeighedQuantity: 6000,
                uom: "KG"
            });
        }
        catch (err) {
            caughtDraftBatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9a", "Batch not in PROCESSING rejected with 400");
        }
        assert(caughtDraftBatch, "9b", "Rejected weighing for draft batch");
        // Foreign Component Not Belonging to Recipe Rejected
        let caughtForeignComp = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
                recipeComponentId: foreignComp.id,
                actualWeighedQuantity: 500,
                uom: "KG"
            });
        }
        catch (err) {
            caughtForeignComp = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9c", "Foreign component rejected with 400");
        }
        assert(caughtForeignComp, "9d", "Rejected component that does not belong to recipe");
        // =============================================================
        // TEST 10: Duplicate Prevention / Idempotent Update
        // Updating existing weighing record updates the same record instead of creating duplicates
        // =============================================================
        console.log("\n--- TEST 10: Prevent Duplicate Weighing / Update Existing Record ---");
        const countBefore = await client.query(`
      SELECT COUNT(*) AS c FROM public.batch_weighings 
      WHERE processing_batch_id = $1 AND recipe_component_id = $2;
    `, [batch.id, compChicken.id]);
        assert(Number(countBefore.rows[0].c) === 1, "10a", "Initial record count for chicken component is exactly 1");
        // Re-weigh with adjusted quantity 5990 KG
        const updateWeighRes = await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, {
            recipeComponentId: compChicken.id,
            actualWeighedQuantity: 5990,
            uom: "KG",
            notes: "Recalibrated scale adjustment"
        });
        const countAfter = await client.query(`
      SELECT COUNT(*) AS c FROM public.batch_weighings 
      WHERE processing_batch_id = $1 AND recipe_component_id = $2;
    `, [batch.id, compChicken.id]);
        assert(Number(countAfter.rows[0].c) === 1, "10b", "Record count remains 1 after update (no duplicate inserted)");
        assert(Number(updateWeighRes.data.actualWeighedQuantity) === 5990, "10c", "Actual weighed quantity updated to 5990 KG");
        assert(Number(updateWeighRes.data.variance) === -10, "10d", "Variance updated to -10 KG (5990 - 6000)");
        // =============================================================
        // TEST 11: Bulk Weighing & DB Transaction Atomicity
        // =============================================================
        console.log("\n--- TEST 11: Bulk Weighing Transaction Atomicity ---");
        // Weigh Seasoning Blend (third component) via array payload
        const bulkRes = await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, [
            {
                recipeComponentId: compSeasoning.id,
                actualWeighedQuantity: 998,
                uom: "KG",
                notes: "Seasoning weighed on fine scale"
            }
        ]);
        assert(bulkRes.success === true, "11a", "Bulk weighing transaction completed successfully");
        // Verify all components now weighed
        const weighingsListFinal = await production_service_1.productionService.getBatchWeighings(tenantId, batch.id);
        assert(weighingsListFinal.weighedCount === 3, "11b", "All 3 recipe components successfully weighed");
        assert(weighingsListFinal.totalComponents === 3, "11c", "Total components is 3");
        // Test Transaction Rollback when one item in bulk payload fails
        let caughtBulkRollback = false;
        try {
            await production_service_1.productionService.recordBatchWeighing(tenantId, batch.id, [
                {
                    recipeComponentId: compChicken.id,
                    actualWeighedQuantity: 5995,
                    uom: "KG"
                },
                {
                    recipeComponentId: foreignComp.id, // invalid foreign component
                    actualWeighedQuantity: 100,
                    uom: "KG"
                }
            ]);
        }
        catch (err) {
            caughtBulkRollback = true;
        }
        assert(caughtBulkRollback, "11d", "Bulk transaction rolled back on invalid component");
        // Verify rollback: compChicken actual quantity should still be 5990, NOT 5995
        const chickenAfterRollback = await client.query(`
      SELECT actual_weighed_quantity FROM public.batch_weighings 
      WHERE processing_batch_id = $1 AND recipe_component_id = $2;
    `, [batch.id, compChicken.id]);
        assert(Number(chickenAfterRollback.rows[0].actual_weighed_quantity) === 5990, "11e", "Transaction atomic rollback verified (chicken weight stayed 5990)");
        // =============================================================
        // TEST 12: PostgreSQL Persistence Verification
        // =============================================================
        console.log("\n--- TEST 12: PostgreSQL Database Persistence ---");
        const dbRows = await client.query(`
      SELECT id, processing_batch_id, recipe_component_id, material, planned_quantity, 
             actual_weighed_quantity, variance, uom, status, company_id, plant_id
      FROM public.batch_weighings
      WHERE processing_batch_id = $1
      ORDER BY created_at ASC;
    `, [batch.id]);
        assert(dbRows.rows.length === 3, "12a", "Exactly 3 weighing records persisted in public.batch_weighings");
        const dbChicken = dbRows.rows.find((r) => r.recipe_component_id === compChicken.id);
        assert(Number(dbChicken.planned_quantity) === 6000, "12b", "Database planned_quantity is 6000");
        assert(Number(dbChicken.actual_weighed_quantity) === 5990, "12c", "Database actual_weighed_quantity is 5990");
        assert(Number(dbChicken.variance) === -10, "12d", "Database variance is -10");
        assert(dbChicken.status === "WEIGHED", "12e", "Database status is WEIGHED");
        // =============================================================
        // TEST 13: Strict Inventory Rule Verification
        // ZERO inventory deduction, ZERO inventory_transactions, NO FIFO/FEFO
        // =============================================================
        console.log("\n--- TEST 13: Strict Inventory Rule Verification ---");
        const finalTxCount = Number((await client.query(`SELECT COUNT(*) AS c FROM public.inventory_transactions;`)).rows[0].c);
        assert(finalTxCount === initialTxCount, "13a", "No inventory_transactions created (count strictly unchanged)");
        // =============================================================
        // TEST 14: Existing Tasks 1–23 Regression Tests
        // =============================================================
        console.log("\n--- TEST 14: Tasks 1-23 Regression Checks ---");
        // 14a. Task 23 Recipe Execution intact
        const recipeExecCheck = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(recipeExecCheck.success === true, "14a", "Task 23 Recipe Execution continues working");
        assert(recipeExecCheck.executions.length === 3, "14b", "Task 23 Recipe Execution contains all components");
        // 14c. Task 22 Batch Steps intact
        const stepsCheck = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(stepsCheck.success === true, "14c", "Task 22 Batch Steps continues working");
        // 14d. Task 10 Raw Material Availability intact
        const availCheck = await production_service_1.productionService.checkRawMaterialAvailability(tenantId, processingOrder.id, companyId, plantId);
        assert(Boolean(availCheck.processingOrderId), "14d", "Task 10: checkRawMaterialAvailability continues working");
        // 14e. Task 2-3 Processing Order Workflow intact
        const workflow = await production_service_1.productionService.getOrderWorkflow(tenantId, processingOrder.id);
        assert(workflow.orderType === "PROCESSING", "14e", "Task 2-3: getOrderWorkflow returns orderType = PROCESSING");
        console.log("\n================================================================================");
        console.log(`   ALL ${passedTests} OF ${totalTests} TESTS PASSED SUCCESSFULLY!                    `);
        console.log("   Only Task 24 — Weighing was implemented.                                     ");
        console.log("================================================================================\n");
    }
    finally {
        if (client) {
            client.release();
        }
    }
}
runTask24Tests()
    .then(() => {
    console.log("Task 24 test runner finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 24 test runner encountered an error:", err);
    process.exit(1);
});
