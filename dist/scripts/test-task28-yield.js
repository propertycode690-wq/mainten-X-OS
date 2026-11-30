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
async function runTask28Tests() {
    console.log("================================================================================");
    console.log("   TASK 28: YIELD RECORDING INTEGRATION & VERIFICATION TEST SUITE               ");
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
        // Set up Master Data: Plant, SKU, BOM, Routing & Batches
        // -------------------------------------------------------------
        console.log("--- Setting up Master Data for Task 28 Yield Recording ---");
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
          gen_random_uuid(), $1, 'Processing Plant P28', 'PLT-P28', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P28-${rnd}', 'PLT-OTH28-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU (Cooked Ham Formulation)
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-YLD-${rnd}', 'Cooked Ham Yield FG', 'FINISHED_GOODS', 'KG', '20.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKU
        const rmMeat = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-PORK-YLD-${rnd}', 'Raw Pork Primal Y28', 'RAW_MATERIAL', 'KG', '6.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe / BOM with 96.0% Expected Yield
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-YLD-${rnd}', 'v1.0', 'Ham Formulation Y28', 1000, 'KG', 96.0000, true, 'ACTIVE'
      ) RETURNING id, yield_percent;
    `, [tenantId, fgSku.id])).rows[0];
        // Routing with Steps
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status, expected_yield_pct
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-YLD-${rnd}', $3, 'R1', 'Approved', 'Active', 96.0000
      ) RETURNING id, expected_yield_pct;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        const rtgStep1 = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-WEIGH-28', 'Preparation & Weighing', 'Weigh recipe components'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        // Processing Order with company_id & plant_id
        const prodOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-YLD-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, $5, $6, 1000.00, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        // Batch 1: In PROCESSING status
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-YLD-${rnd}',
        'PROCESSING', 1000.00, 0.00, 'KG', NOW()
      ) RETURNING id, batch_number, status, uom;
    `, [tenantId, plantId, prodOrder.id, fgSku.id])).rows[0];
        // Generate batch steps for batch 1 (Task 22)
        const genStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        // Batch 2: Draft / Non-processing batch
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-DRAFT-${rnd}',
        'DRAFT', 500.00, 0.00, 'KG', NOW()
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, prodOrder.id, fgSku.id])).rows[0];
        // Packaging Order & Batch (to test non-processing rejection)
        const pkgOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PKG-YLD-${rnd}', 'PACKAGING', 'IN_PROGRESS',
        $4, 1000.00, 'UNITS', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type;
    `, [tenantId, companyId, plantId, fgSku.id])).rows[0];
        const pkgBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-PKG-${rnd}',
        'PROCESSING', 1000.00, 0.00, 'UNITS', NOW()
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, pkgOrder.id, fgSku.id])).rows[0];
        const operatorUser = {
            userId: "u-operator-28",
            userName: "David Operator",
            email: "david.operator@maintenx.com",
            role: "operator",
            companyId,
            plantId
        };
        console.log("Master Data setup complete.\n");
        // =============================================================
        // TEST 1: Record Yield with Explicit Input and Output Quantities
        // =============================================================
        console.log("--- TEST 1: Record Yield with Explicit Input and Output ---");
        // Actual Input: 1000 KG, Good Output: 950 KG
        // Expected Yield: 96% (from BOM)
        // Yield % = (950 / 1000) * 100 = 95.0000%
        // Variance = 95.0000 - 96.0000 = -1.0000%
        const record1 = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 1000,
            actualGoodOutputQuantity: 950,
            inputUom: "KG",
            outputUom: "KG",
            notes: "Primary cooking cycle yield"
        }, operatorUser);
        assert(record1.success === true, "1a", "Yield recorded successfully");
        assert(record1.actualInputQuantity === 1000, "1b", "Actual input quantity recorded as 1000");
        assert(record1.actualGoodOutputQuantity === 950, "1c", "Actual good output quantity recorded as 950");
        assert(record1.yieldPercent === 95, "1d", "Backend calculated yield percentage is exactly 95.0000%");
        assert(record1.expectedYieldPercent === 96, "1e", "Expected yield percent discovered from BOM as 96.0000%");
        assert(record1.variance === -1, "1f", "Variance calculated as Actual - Expected = -1.0000%");
        assert(record1.yieldRecord.recordedBy === "david.operator@maintenx.com", "1g", "RecordedBy set to operator email");
        // =============================================================
        // TEST 2: Retrieve Yield Summary and Calculations (GET)
        // =============================================================
        console.log("\n--- TEST 2: Retrieve Yield Summary and Calculations (GET) ---");
        const getRes1 = await production_service_1.productionService.getBatchYield(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(getRes1.success === true, "2a", "getBatchYield succeeded");
        assert(getRes1.batchId === batch.id, "2b", "Batch ID matches");
        assert(getRes1.expectedYieldPercent === 96, "2c", "Expected yield target returned");
        assert(getRes1.latestYield !== null, "2d", "Latest yield record is available");
        assert(getRes1.latestYield?.yieldPercent === 95, "2e", "Latest yield percent is 95%");
        assert(getRes1.latestYield?.variance === -1, "2f", "Latest variance is -1%");
        assert(getRes1.history.length === 1, "2g", "History contains 1 record");
        // =============================================================
        // TEST 3: Update Batches Actual Volume in Database
        // =============================================================
        console.log("\n--- TEST 3: Verify batches.actual_volume is Updated ---");
        const batchRowRes = await client.query(`SELECT actual_volume FROM public.batches WHERE id = $1;`, [batch.id]);
        assert(Number(batchRowRes.rows[0].actual_volume) === 950, "3a", "batches.actual_volume updated to 950.00");
        // =============================================================
        // TEST 4: Reuse Raw Material Consumption Records When Input is Omitted
        // =============================================================
        console.log("\n--- TEST 4: Auto-Reuse Raw Material Consumption Data ---");
        // Create new batch 3 linked to an order with raw material consumption records
        const prodOrder2 = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-CONS-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, $5, $6, 500.00, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        const batch3 = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-CONS-${rnd}',
        'PROCESSING', 500.00, 0.00, 'KG', NOW()
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, prodOrder2.id, fgSku.id])).rows[0];
        // Seed an inventory lot and raw material consumption records for prodOrder2 (Total: 400 KG + 100 KG = 500 KG)
        const lotRes = await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type,
        initial_quantity, current_quantity, reserved_quantity, uom, status,
        received_date
      ) VALUES (
        $1, $2, $3, $4, 'LOT-P28-${rnd}', 'RAW_MATERIAL',
        1000, 1000, 0, 'KG', 'RELEASED', NOW()
      ) RETURNING id;
    `, [tenantId, companyId, plantId, rmMeat.id]);
        const lotId = lotRes.rows[0].id;
        await client.query(`
      INSERT INTO public.raw_material_consumption (
        id, tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
        inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
      ) VALUES 
      (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 400.00, 'KG', NOW(), false),
      (gen_random_uuid(), $1, $2, $3, $4, $5, $6, 100.00, 'KG', NOW(), false);
    `, [tenantId, companyId, plantId, prodOrder2.id, rmMeat.id, lotId]);
        // Record yield without actualInputQuantity (Good output: 480 KG)
        // Auto-discovered input should be 500 KG
        // Yield % = (480 / 500) * 100 = 96.0000%
        // Variance = 96.0000 - 96.0000 = 0.0000%
        const recordFromCons = await production_service_1.productionService.recordBatchYield(tenantId, batch3.id, {
            goodOutputQuantity: 480,
            outputUom: "KG",
            notes: "Auto-reused raw material consumption"
        }, operatorUser);
        assert(recordFromCons.actualInputQuantity === 500, "4a", "Auto-discovered actual input of 500 KG from raw_material_consumption");
        assert(recordFromCons.actualGoodOutputQuantity === 480, "4b", "Good output recorded as 480 KG");
        assert(recordFromCons.yieldPercent === 96, "4c", "Calculated yield % is exactly 96.0000%");
        assert(recordFromCons.variance === 0, "4d", "Variance is exactly 0.0000% vs 96% BOM target");
        // =============================================================
        // TEST 5: Reuse Batch Weighing Records When Consumption is Absent
        // =============================================================
        console.log("\n--- TEST 5: Auto-Reuse Batch Weighings Data ---");
        const prodOrder3 = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-WEIGH-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, 200.00, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id])).rows[0];
        const batch4 = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-WEIGH-${rnd}',
        'PROCESSING', 200.00, 0.00, 'KG', NOW()
      ) RETURNING id;
    `, [tenantId, plantId, prodOrder3.id, fgSku.id])).rows[0];
        // Seed bom_item and batch weighings for batch4 (Total: 200 KG)
        const bomItemWeigh = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Pork Meat', $3, 200, 'KG', 10, 'PREPARATION'
      ) RETURNING id;
    `, [bom.id, rmMeat.id, rmMeat.sku_code])).rows[0];
        await client.query(`
      INSERT INTO public.batch_weighings (
        id, tenant_id, company_id, plant_id, processing_batch_id,
        recipe_component_id, material, sku_code, planned_quantity, actual_weighed_quantity, variance,
        uom, weighed_at, weighed_by, status
      ) VALUES 
      (
        gen_random_uuid(), $1, $2, $3, $4,
        $5, 'Pork Meat', $6, 200.00, 200.00, 0.00,
        'KG', NOW(), 'Operator', 'WEIGHED'
      );
    `, [tenantId, companyId, plantId, batch4.id, bomItemWeigh.id, rmMeat.sku_code]);
        // Record yield without actualInputQuantity (Good output: 190 KG)
        // Auto-discovered input should be 200 KG
        // Yield % = (190 / 200) * 100 = 95.0000%
        const recordFromWeigh = await production_service_1.productionService.recordBatchYield(tenantId, batch4.id, {
            goodOutputQuantity: 190,
            outputUom: "KG",
            expectedYieldPercent: 95.0000,
            notes: "Auto-reused batch weighings"
        }, operatorUser);
        assert(recordFromWeigh.actualInputQuantity === 200, "5a", "Auto-discovered actual input of 200 KG from batch_weighings");
        assert(recordFromWeigh.yieldPercent === 95, "5b", "Calculated yield is 95.0000%");
        assert(recordFromWeigh.variance === 0, "5c", "Variance against explicitly passed expected yield is 0.0000%");
        // =============================================================
        // TEST 6: Validation — Reject Missing Input When No Consumption/Weighing Exists
        // =============================================================
        console.log("\n--- TEST 6: Reject Missing Input When No Discovery Data Exists ---");
        const emptyOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-EMPTY-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, 100.00, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id])).rows[0];
        const emptyBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id, batch_number,
        status, target_volume, actual_volume, uom, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'PB-EMPTY-${rnd}',
        'PROCESSING', 100.00, 0.00, 'KG', NOW()
      ) RETURNING id;
    `, [tenantId, plantId, emptyOrder.id, fgSku.id])).rows[0];
        let caughtMissingInput = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, emptyBatch.id, {
                actualGoodOutputQuantity: 95
                // input quantity deliberately omitted, no consumption or weighing in DB
            }, operatorUser);
        }
        catch (err) {
            caughtMissingInput = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "6a", "ValidationError thrown for missing input quantity");
            assert(err.message.includes("Actual input quantity is required"), "6b", "Clear validation message indicating missing input");
        }
        assert(caughtMissingInput, "6c", "Did not invent missing input quantity");
        // =============================================================
        // TEST 7: Validation — Zero or Negative Input Quantity Rejected
        // =============================================================
        console.log("\n--- TEST 7: Reject Zero or Negative Input Quantity ---");
        let caughtZeroInput = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 0,
                actualGoodOutputQuantity: 50
            }, operatorUser);
        }
        catch (err) {
            caughtZeroInput = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "7a", "ValidationError thrown for zero input");
        }
        assert(caughtZeroInput, "7b", "Input quantity <= 0 rejected");
        let caughtNegativeInput = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: -100,
                actualGoodOutputQuantity: 50
            }, operatorUser);
        }
        catch (err) {
            caughtNegativeInput = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "7c", "ValidationError thrown for negative input");
        }
        assert(caughtNegativeInput, "7d", "Negative input quantity rejected");
        // =============================================================
        // TEST 8: Validation — Negative Good Output Quantity Rejected
        // =============================================================
        console.log("\n--- TEST 8: Reject Negative Good Output Quantity ---");
        let caughtNegativeOutput = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: -10
            }, operatorUser);
        }
        catch (err) {
            caughtNegativeOutput = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8a", "ValidationError thrown for negative output");
        }
        assert(caughtNegativeOutput, "8b", "Negative good output quantity rejected");
        // =============================================================
        // TEST 9: Validation — Incompatible UOMs Rejected
        // =============================================================
        console.log("\n--- TEST 9: Reject Incompatible UOMs ---");
        let caughtIncompatibleUom = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95,
                inputUom: "KG",
                outputUom: "METERS" // Incompatible mass vs length
            }, operatorUser);
        }
        catch (err) {
            caughtIncompatibleUom = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9a", "ValidationError thrown for incompatible UOMs");
            assert(err.message.includes("Incompatible UOMs"), "9b", "Error explains UOM incompatibility");
        }
        assert(caughtIncompatibleUom, "9c", "Incompatible UOMs strictly blocked");
        // Compatible UOM conversion (e.g. 500,000 G input vs 475 KG output -> 95%)
        const compatRecord = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 500000,
            inputUom: "G",
            actualGoodOutputQuantity: 475,
            outputUom: "KG"
        }, operatorUser);
        assert(compatRecord.yieldPercent === 95, "9d", "Compatible UOMs (G to KG) converted and calculated accurately as 95%");
        // =============================================================
        // TEST 10: Validation — Non-PROCESSING Batch / Packaging Order Rejected
        // =============================================================
        console.log("\n--- TEST 10: Reject Non-PROCESSING Batch / Packaging Order ---");
        // Non-PROCESSING batch status
        let caughtDraftBatch = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, draftBatch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95
            }, operatorUser);
        }
        catch (err) {
            caughtDraftBatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "10a", "ValidationError for DRAFT status batch");
        }
        assert(caughtDraftBatch, "10b", "Non-PROCESSING batch status rejected");
        // PACKAGING Order Batch
        let caughtPackagingOrder = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, pkgBatch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95
            }, operatorUser);
        }
        catch (err) {
            caughtPackagingOrder = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "10c", "ValidationError for PACKAGING order batch");
        }
        assert(caughtPackagingOrder, "10d", "Packaging order batch rejected (only PROCESSING batches allowed)");
        // =============================================================
        // TEST 11: Company & Plant Isolation and Permissions
        // =============================================================
        console.log("\n--- TEST 11: Company & Plant Isolation ---");
        let caughtCompanyMismatch = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95
            }, {
                ...operatorUser,
                companyId: otherCompanyId // Wrong company
            });
        }
        catch (err) {
            caughtCompanyMismatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "11a", "Company mismatch error thrown");
        }
        assert(caughtCompanyMismatch, "11b", "Company mismatch blocked");
        let caughtPlantMismatch = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95
            }, {
                ...operatorUser,
                plantId: otherPlantId // Wrong plant
            });
        }
        catch (err) {
            caughtPlantMismatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "11c", "Plant mismatch error thrown");
        }
        assert(caughtPlantMismatch, "11d", "Plant mismatch blocked");
        // Viewer role permission check
        let caughtViewer = false;
        try {
            await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
                actualInputQuantity: 100,
                actualGoodOutputQuantity: 95
            }, {
                ...operatorUser,
                role: "viewer"
            });
        }
        catch (err) {
            caughtViewer = true;
            assert(err instanceof AppError_1.ForbiddenError || err.statusCode === 403, "11e", "ForbiddenError thrown for viewer");
        }
        assert(caughtViewer, "11f", "Unauthorized viewer blocked from recording yield");
        // =============================================================
        // TEST 12: Duplicate Prevention & History Preservation
        // =============================================================
        console.log("\n--- TEST 12: Duplicate Prevention & Measurement History ---");
        // Count existing records for batch
        const histBefore = await production_service_1.productionService.getBatchYield(tenantId, batch.id, { companyId, plantId });
        const countBefore = histBefore.count;
        // Resubmit identical input and output quantities (idempotency check)
        const idempotentRes = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 500000,
            inputUom: "G",
            actualGoodOutputQuantity: 475,
            outputUom: "KG",
            notes: "Updated note on identical yield run"
        }, operatorUser);
        assert(idempotentRes.success === true, "12a", "Idempotent re-submission succeeds");
        const histAfterSame = await production_service_1.productionService.getBatchYield(tenantId, batch.id, { companyId, plantId });
        assert(histAfterSame.count === countBefore, "12b", "Duplicate row prevented (count did not increase)");
        assert(histAfterSame.latestYield?.notes === "Updated note on identical yield run", "12c", "Notes updated idempotently");
        // Submit different quantities (new measurement)
        const newMeasurementRes = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 1000,
            actualGoodOutputQuantity: 970, // Changed output
            notes: "Second measurement pass with additional recovered yield"
        }, operatorUser);
        assert(newMeasurementRes.yieldPercent === 97, "12d", "New measurement yield % calculated as 97.0000%");
        const histAfterNew = await production_service_1.productionService.getBatchYield(tenantId, batch.id, { companyId, plantId });
        assert(histAfterNew.count === countBefore + 1, "12e", "New measurement preserved in history (count incremented)");
        assert(histAfterNew.latestYield?.yieldPercent === 97, "12f", "Latest yield reflects newest measurement (97%)");
        // =============================================================
        // TEST 13: Data Persistence in PostgreSQL
        // =============================================================
        console.log("\n--- TEST 13: PostgreSQL Persistence Verification ---");
        const dbYields = await client.query(`SELECT * FROM public.batch_yield_records 
       WHERE processing_batch_id = $1 
       ORDER BY created_at DESC;`, [batch.id]);
        assert(dbYields.rows.length >= 2, "13a", "Rows persisted in public.batch_yield_records");
        const latestRow = dbYields.rows[0];
        assert(Number(latestRow.actual_good_output_quantity) === 970, "13b", "Database good output quantity is 970.00");
        assert(Number(latestRow.yield_percent) === 97, "13c", "Database yield_percent is 97.0000");
        assert(latestRow.status === "RECORDED", "13d", "Database status is RECORDED");
        assert(latestRow.recorded_by === "david.operator@maintenx.com", "13e", "Database recorded_by matches operator");
        assert(latestRow.company_id === companyId, "13f", "Database company_id matches");
        assert(latestRow.plant_id === plantId, "13g", "Database plant_id matches");
        // =============================================================
        // TEST 14: Regression Checks — Tasks 1–27 Intact
        // =============================================================
        console.log("\n--- TEST 14: Tasks 1-27 Regression Checks ---");
        // 14a: Task 27 Processing Time Recording
        const timesCheck = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batch.id);
        assert(timesCheck.success === true, "14a", "Task 27 Processing Time Recording continues working");
        // 14b: Task 25 Process Parameters
        const paramsCheck = await production_service_1.productionService.getBatchProcessParameters(tenantId, batch.id);
        assert(paramsCheck.success === true, "14b", "Task 25 Process Parameters continues working");
        // 14c: Task 24 Weighing
        const weighCheck = await production_service_1.productionService.getBatchWeighings(tenantId, batch.id);
        assert(weighCheck.success === true, "14c", "Task 24 Weighing continues working");
        // 14d: Task 23 Recipe Execution
        const recipeCheck = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(recipeCheck.success === true, "14d", "Task 23 Recipe Execution continues working");
        // 14e: Task 22 Processing Batch Steps
        const stepsCheck = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(stepsCheck.success === true, "14e", "Task 22 Processing Batch Steps continues working");
        // 14f: Task 2-3 Processing Order Workflow
        const workflow = await production_service_1.productionService.getOrderWorkflow(tenantId, prodOrder.id);
        assert(workflow.orderType === "PROCESSING", "14f", "Task 2-3 Processing Order Workflow continues working");
        console.log("\n================================================================================");
        console.log(`   ALL ${passedTests} OF ${totalTests} TESTS PASSED SUCCESSFULLY!                    `);
        console.log("   Only Task 28 — Yield Recording was implemented.                              ");
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask28Tests()
    .then(() => {
    console.log("Task 28 test runner finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 28 test failed with error:", err);
    process.exit(1);
});
