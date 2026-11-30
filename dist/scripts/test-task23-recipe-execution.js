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
async function runTask23Tests() {
    console.log("================================================================================");
    console.log("   TASK 23: RECIPE EXECUTION INTEGRATION & VERIFICATION TEST SUITE              ");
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
        console.log("--- Setting up Test Master Data ---");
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
          gen_random_uuid(), $1, 'Test Processing Plant T23', 'PLT-T23', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant T23-${rnd}', 'PLT-OTH-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-SAUSAGE-${rnd}', 'Premium Smoked Sausage 500g', 'FINISHED_GOODS', 'KG', '12.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKUs
        const rmChicken = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-CHK-T23-${rnd}', 'Boneless Chicken Trimmings', 'RAW_MATERIAL', 'KG', '4.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        const rmWater = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-WAT-T23-${rnd}', 'Filtered Process Water', 'RAW_MATERIAL', 'KG', '0.05', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        const rmSpices = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-SPC-T23-${rnd}', 'Smoked Sausage Spice Premix', 'RAW_MATERIAL', 'KG', '9.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        const rmSalt = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-SLT-T23-${rnd}', 'Sodium Nitrite Curing Salt', 'RAW_MATERIAL', 'KG', '1.20', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Create Recipe / BOM (Batch Size = 10,000 KG)
        console.log("--- Creating Real Recipe/BOM & Components in PostgreSQL ---");
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-RECIPE-T23-${rnd}', 'v1.0', 'Smoked Sausage Master Recipe', 10000, 'KG', 99.0, true, 'ACTIVE'
      ) RETURNING id, bom_number, version, name, batch_size;
    `, [tenantId, fgSku.id])).rows[0];
        // Create Recipe Components (BOM Items) with explicit sequence
        const bomComponents = [
            { sku: rmChicken, qty: 7000, uom: "KG", seq: 10, stage: "GRINDING" },
            { sku: rmWater, qty: 1500, uom: "KG", seq: 20, stage: "MIXING" },
            { sku: rmSpices, qty: 1000, uom: "KG", seq: 30, stage: "MIXING" },
            { sku: rmSalt, qty: 500, uom: "KG", seq: 40, stage: "CURING" }
        ];
        const createdComponents = [];
        for (const comp of bomComponents) {
            const insComp = (await client.query(`
        INSERT INTO public.bom_items (
          id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
        ) VALUES (
          gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8
        ) RETURNING id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage;
      `, [bom.id, comp.sku.id, comp.sku.name, comp.sku.sku_code, comp.qty, comp.uom, comp.seq, comp.stage])).rows[0];
            createdComponents.push(insComp);
        }
        assert(createdComponents.length === 4, "SETUP-1", "Created 4 real Recipe Components in PostgreSQL");
        // -------------------------------------------------------------
        // Create Processing Order & Processing Batch
        // Batch Target Volume: 20,000 KG (Scaling Factor: 20000 / 10000 = 2.0x)
        // -------------------------------------------------------------
        console.log("--- Creating Processing Order and Batch (20,000 KG -> 2x Scaling) ---");
        const processingOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-ORD-T23-${rnd}', 'PROCESSING',
        $4, $5, 20000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id, bom_id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id])).rows[0];
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-RECIPE-T23-${rnd}',
        $4, 20000, 0, 'KG', 'v1.0', 1, 0, 'Draft'
      ) RETURNING id, batch_number, tenant_id, plant_id, production_order_id, sku_id, status;
    `, [tenantId, plantId, processingOrder.id, fgSku.id])).rows[0];
        // =============================================================
        // TEST 1: GET Recipe Execution BEFORE starting (Returns PENDING preview)
        // =============================================================
        console.log("\n--- TEST 1: GET Recipe Execution before start (Preview Mode) ---");
        const previewRes = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(previewRes.success === true, "1a", "getRecipeExecution returns success: true");
        assert(previewRes.started === false, "1b", "Execution marked started: false before start");
        assert(previewRes.executionStatus === "PENDING", "1c", "Execution status is PENDING before start");
        assert(previewRes.executions.length === 4, "1d", "Preview returns all 4 recipe components");
        assert(previewRes.recipe.name === "Smoked Sausage Master Recipe", "1e", "Linked Recipe name correctly resolved");
        // =============================================================
        // TEST 2: Start Recipe Execution (POST /recipe-execution/start)
        // =============================================================
        console.log("\n--- TEST 2: Start Recipe Execution ---");
        const startRes = await production_service_1.productionService.startRecipeExecution(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(startRes.success === true, "2a", "startRecipeExecution returns success: true");
        assert(startRes.alreadyStarted === false, "2b", "First start call marked alreadyStarted: false");
        assert(startRes.executionStatus === "IN_PROGRESS", "2c", "Execution status is IN_PROGRESS");
        assert(startRes.count === 4, "2d", "Created exactly 4 execution records");
        assert(startRes.scalingFactor === 2, "2e", "Scaling factor correctly computed as 2.0x (20,000 / 10,000)");
        // =============================================================
        // TEST 3: Scaled Component Quantities are Correct
        // Chicken: 7,000 * 2 = 14,000 KG
        // Water: 1,500 * 2 = 3,000 KG
        // Spices: 1,000 * 2 = 2,000 KG
        // Salt: 500 * 2 = 1,000 KG
        // =============================================================
        console.log("\n--- TEST 3: Verify Component Scaling Calculations ---");
        const chickenExec = startRes.executions.find((e) => e.sequence === 10);
        const waterExec = startRes.executions.find((e) => e.sequence === 20);
        const spicesExec = startRes.executions.find((e) => e.sequence === 30);
        const saltExec = startRes.executions.find((e) => e.sequence === 40);
        assert(Number(chickenExec.requiredQuantity) === 14000, "3a", "Chicken Meat scaled to 14,000 KG (7,000 x 2)");
        assert(Number(waterExec.requiredQuantity) === 3000, "3b", "Water scaled to 3,000 KG (1,500 x 2)");
        assert(Number(spicesExec.requiredQuantity) === 2000, "3c", "Spices scaled to 2,000 KG (1,000 x 2)");
        assert(Number(saltExec.requiredQuantity) === 1000, "3d", "Curing Salt scaled to 1,000 KG (500 x 2)");
        assert(chickenExec.uom === "KG", "3e", "Component UOM preserved as KG");
        // =============================================================
        // TEST 4: Recipe Component Sequence is Preserved
        // =============================================================
        console.log("\n--- TEST 4: Recipe Component Sequence Preserved ---");
        assert(chickenExec.sequence === 10, "4a", "Chicken sequence is 10");
        assert(waterExec.sequence === 20, "4b", "Water sequence is 20");
        assert(spicesExec.sequence === 30, "4c", "Spices sequence is 30");
        assert(saltExec.sequence === 40, "4d", "Salt sequence is 40");
        // =============================================================
        // TEST 5: Linkages to Batch, Recipe, Component, Company, Plant
        // =============================================================
        console.log("\n--- TEST 5: Verify Linkages ---");
        assert(chickenExec.processingBatchId === batch.id, "5a", "Linked to correct processing_batch_id");
        assert(chickenExec.recipeId === bom.id, "5b", "Linked to correct recipe_id");
        assert(chickenExec.recipeComponentId === createdComponents[0].id, "5c", "Linked to correct recipe_component_id");
        assert(chickenExec.companyId === companyId, "5d", "Linked to correct company_id");
        assert(chickenExec.plantId === plantId, "5e", "Linked to correct plant_id");
        assert(chickenExec.status === "IN_PROGRESS", "5f", "Execution item status set to IN_PROGRESS");
        // =============================================================
        // TEST 6: GET Returns Executions in Sequence Order
        // =============================================================
        console.log("\n--- TEST 6: GET Returns Executions in Sequence Order ---");
        const getRes = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(getRes.success === true, "6a", "GET recipe-execution returns success: true");
        assert(getRes.started === true, "6b", "Execution marked started: true after start");
        assert(getRes.executionStatus === "IN_PROGRESS", "6c", "Overall execution status is IN_PROGRESS");
        assert(getRes.executions.length === 4, "6d", "GET returns all 4 persisted items");
        for (let i = 0; i < getRes.executions.length - 1; i++) {
            const curr = getRes.executions[i];
            const next = getRes.executions[i + 1];
            assert(curr.sequence < next.sequence, `6e-${i}`, `Sequence ${curr.sequence} is ordered before ${next.sequence}`);
        }
        // Test alias by batchNumber
        const getByBatchNum = await production_service_1.productionService.getRecipeExecution(tenantId, batch.batch_number);
        assert(getByBatchNum.executions.length === 4, "6f", "Lookup by batch_number alias returns 4 items");
        // =============================================================
        // TEST 7: Invalid batch is rejected
        // =============================================================
        console.log("\n--- TEST 7: Invalid Batch is Rejected ---");
        let invalidBatchRejected = false;
        try {
            await production_service_1.productionService.startRecipeExecution(tenantId, "00000000-0000-0000-0000-000000000000");
        }
        catch (err) {
            invalidBatchRejected = true;
            assert(err instanceof AppError_1.NotFoundError, "7a", "Non-existent batch throws NotFoundError");
        }
        assert(invalidBatchRejected, "7b", "Invalid batch was strictly rejected");
        // =============================================================
        // TEST 8: Non-processing batch is rejected
        // =============================================================
        console.log("\n--- TEST 8: Non-processing Batch is Rejected ---");
        const pkgOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PKG-ORD-T23-${rnd}', 'PACKAGING',
        $4, $5, 5000, 'Units', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id])).rows[0];
        const pkgBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-PKG-T23-${rnd}',
        $4, 5000, 'Units', 'Draft'
      ) RETURNING id;
    `, [tenantId, plantId, pkgOrder.id, fgSku.id])).rows[0];
        let nonProcRejected = false;
        try {
            await production_service_1.productionService.startRecipeExecution(tenantId, pkgBatch.id);
        }
        catch (err) {
            nonProcRejected = true;
            assert(err instanceof AppError_1.ValidationError, "8a", "PACKAGING order batch throws ValidationError");
        }
        assert(nonProcRejected, "8b", "Non-processing batch strictly rejected");
        // =============================================================
        // TEST 9: Wrong company is rejected
        // =============================================================
        console.log("\n--- TEST 9: Wrong Company is Rejected ---");
        let wrongCompRejected = false;
        try {
            await production_service_1.productionService.startRecipeExecution(tenantId, batch.id, { companyId: otherCompanyId });
        }
        catch (err) {
            wrongCompRejected = true;
            assert(err instanceof AppError_1.ValidationError, "9a", "Mismatched companyId throws ValidationError");
        }
        assert(wrongCompRejected, "9b", "Wrong company request strictly rejected");
        // =============================================================
        // TEST 10: Wrong plant is rejected
        // =============================================================
        console.log("\n--- TEST 10: Wrong Plant is Rejected ---");
        let wrongPlantRejected = false;
        try {
            await production_service_1.productionService.startRecipeExecution(tenantId, batch.id, { plantId: otherPlantId });
        }
        catch (err) {
            wrongPlantRejected = true;
            assert(err instanceof AppError_1.ValidationError, "10a", "Mismatched plantId throws ValidationError");
        }
        assert(wrongPlantRejected, "10b", "Wrong plant request strictly rejected");
        // =============================================================
        // TEST 11: Missing / Invalid Recipe is Rejected
        // =============================================================
        console.log("\n--- TEST 11: Missing Recipe is Rejected ---");
        const unrecipedSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-UNREC-${rnd}', 'Unreciped Product', 'FINISHED_GOODS', 'KG', '5.00', true
      ) RETURNING id;
    `, [tenantId, plantId])).rows[0];
        const unrecipedOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-UNREC-${rnd}', 'PROCESSING',
        $4, NULL, 5000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, unrecipedSku.id])).rows[0];
        const unrecipedBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-UNREC-${rnd}',
        $4, 5000, 'KG', 'Draft'
      ) RETURNING id;
    `, [tenantId, plantId, unrecipedOrder.id, unrecipedSku.id])).rows[0];
        let missingRecipeRejected = false;
        try {
            await production_service_1.productionService.startRecipeExecution(tenantId, unrecipedBatch.id);
        }
        catch (err) {
            missingRecipeRejected = true;
            assert(err instanceof AppError_1.ValidationError, "11a", "Batch without Recipe/BOM throws ValidationError");
        }
        assert(missingRecipeRejected, "11b", "Batch without Recipe/BOM strictly rejected");
        // =============================================================
        // TEST 12: Duplicate Start is Idempotent (No Duplicates Created)
        // =============================================================
        console.log("\n--- TEST 12: Duplicate Start Idempotency ---");
        const startTwiceRes = await production_service_1.productionService.startRecipeExecution(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(startTwiceRes.success === true, "12a", "Second start call returns success: true");
        assert(startTwiceRes.alreadyStarted === true, "12b", "Second start call returns alreadyStarted: true");
        assert(startTwiceRes.count === 4, "12c", "Second call count remains exactly 4");
        const dbRowsCount = (await client.query(`
      SELECT COUNT(*)::int as count FROM public.recipe_executions WHERE processing_batch_id = $1;
    `, [batch.id])).rows[0].count;
        assert(dbRowsCount === 4, "12d", "PostgreSQL database contains strictly 4 records (zero duplicate rows)");
        // =============================================================
        // TEST 13: Transaction Rollback on Failure
        // =============================================================
        console.log("\n--- TEST 13: Atomic Transaction Rollback ---");
        // Verify that unique constraint (batch_id, recipe_component_id) rolls back transaction on duplicate insert
        let rollbackSuccess = false;
        try {
            await client.query("BEGIN;");
            await client.query(`
        INSERT INTO public.recipe_executions (
          tenant_id, company_id, plant_id, processing_batch_id,
          recipe_id, bom_id, recipe_component_id, component_name,
          required_quantity, uom, sequence, status, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, 'Duplicate Component Test',
          100, 'KG', 99, 'IN_PROGRESS', NOW(), NOW()
        );
      `, [tenantId, companyId, plantId, batch.id, bom.id, bom.id, createdComponents[0].id]);
        }
        catch (err) {
            await client.query("ROLLBACK;");
            rollbackSuccess = true;
            assert(err.code === "23505", "13a", "Unique violation caught on duplicate execution item");
        }
        assert(rollbackSuccess, "13b", "Transaction rolled back cleanly without corrupting batch executions");
        // =============================================================
        // TEST 14: Direct PostgreSQL Persistence Verification
        // =============================================================
        console.log("\n--- TEST 14: Data Persistence in PostgreSQL ---");
        const rawPgRows = (await client.query(`
      SELECT id, processing_batch_id, recipe_id, recipe_component_id,
             component_name, required_quantity, uom, sequence, status, started_at
      FROM public.recipe_executions
      WHERE processing_batch_id = $1
      ORDER BY sequence ASC;
    `, [batch.id])).rows;
        assert(rawPgRows.length === 4, "14a", "4 rows retrieved directly from PostgreSQL");
        assert(rawPgRows[0].component_name === "Boneless Chicken Trimmings", "14b", "Row 1 component_name matches");
        assert(Number(rawPgRows[0].required_quantity) === 14000, "14c", "Row 1 required_quantity is 14000");
        assert(rawPgRows[0].status === "IN_PROGRESS", "14d", "Row 1 status is IN_PROGRESS");
        assert(Boolean(rawPgRows[0].started_at), "14e", "started_at timestamp recorded");
        // =============================================================
        // TEST 15: No Inventory Deductions Or Side Effects Occurred
        // =============================================================
        console.log("\n--- TEST 15: Inventory Side-Effect Safety ---");
        // Verify no inventory_transactions were created for this batch or order
        const invTxCount = (await client.query(`
      SELECT COUNT(*)::int as count 
      FROM public.inventory_transactions 
      WHERE reference_id = $1 OR reference_id = $2;
    `, [batch.id, processingOrder.id])).rows[0].count;
        assert(invTxCount === 0, "15a", "Strict Scope: ZERO inventory_transactions created during recipe execution");
        // =============================================================
        // TEST 16: Existing Tasks 1–22 Continue to Work (Regression Test)
        // =============================================================
        console.log("\n--- TEST 16: Existing Tasks 1–22 Regression Verification ---");
        // 16a: Task 22 Batch Steps Generation
        // Create routing and link to order
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RT-T23-${rnd}', $3, 'R1', 'Approved', 'Active'
      ) RETURNING id, routing_code;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        const routingStep = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-10', 'Thermal Smoking', 'Smoke sausages at 75C'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        await client.query(`UPDATE public.production_orders SET routing_id = $1 WHERE id = $2;`, [routing.id, processingOrder.id]);
        const batchStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        assert(batchStepsRes.success === true, "16a", "Task 22: generateProcessingBatchSteps continues to work");
        assert(batchStepsRes.steps.length === 1, "16b", "Task 22: Generated routing steps for batch");
        const getBatchStepsRes = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(getBatchStepsRes.steps.length === 1, "16c", "Task 22: getProcessingBatchSteps returns steps in sequence");
        // 16d: Task 10 Material Availability Check
        const availCheck = await production_service_1.productionService.checkRawMaterialAvailability(tenantId, processingOrder.id, companyId, plantId);
        assert(Boolean(availCheck.processingOrderId), "16d", "Task 10: checkRawMaterialAvailability continues to work seamlessly");
        assert(availCheck.materials.length === 4, "16e", "Task 10: Material availability evaluated against 4 BOM items");
        // 16f: Task 2-3 Workflow Check
        const workflow = await production_service_1.productionService.getOrderWorkflow(tenantId, processingOrder.id);
        assert(workflow.orderType === "PROCESSING", "16f", "Task 2-3: getOrderWorkflow returns orderType = PROCESSING");
        console.log("\n================================================================================");
        console.log(`   ALL TASK 23 TESTS PASSED! (${passedTests}/${totalTests} assertions passed)   `);
        console.log("================================================================================\n");
        return {
            passedTests,
            totalTests,
            batchId: batch.id,
            batchNumber: batch.batch_number,
            executions: startRes.executions
        };
    }
    finally {
        client.release();
    }
}
runTask23Tests()
    .then((res) => {
    console.log("Task 23 Recipe Execution successfully verified!");
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 23 test failed with error:", err);
    process.exit(1);
});
