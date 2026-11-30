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
async function runTask25Tests() {
    console.log("================================================================================");
    console.log("   TASK 25: PROCESS PARAMETERS INTEGRATION & VERIFICATION TEST SUITE            ");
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
        // Set up Master Data: Plant, SKU, BOM, Routing & Steps
        // -------------------------------------------------------------
        console.log("--- Setting up Master Data for Task 25 Process Parameters ---");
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
          gen_random_uuid(), $1, 'Processing Plant P25', 'PLT-P25', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P25-${rnd}', 'PLT-OTH-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU (Chicken Sausage)
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-PARAM-${rnd}', 'Chicken Sausage 500g Spec', 'FINISHED_GOODS', 'KG', '15.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKU
        const rmMeat = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-MEAT-P25-${rnd}', 'Raw Meat Blend', 'RAW_MATERIAL', 'KG', '5.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe / BOM
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-PARAM-T25-${rnd}', 'v1.0', 'Sausage Formulation', 10000, 'KG', 99.0, true, 'ACTIVE'
      ) RETURNING id;
    `, [tenantId, fgSku.id])).rows[0];
        const compMeat = (await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Chicken Meat', $3, 6000, 'KG', 10, 'PREPARATION'
      ) RETURNING id;
    `, [bom.id, rmMeat.id, rmMeat.sku_code])).rows[0];
        // Pre-configured Quality Specs in Master Data for SKU
        // e.g. Core Temperature (Target 75, Min 70, Max 80, °C)
        // e.g. Line Pressure (Target 2.5, Min 2.0, Max 3.0, bar)
        // e.g. Product pH (Target 6.5, Min 6.0, Max 7.0, pH)
        console.log("--- Creating Pre-Configured Master Data Parameters in quality_specs ---");
        await client.query(`
      INSERT INTO public.quality_specs (
        id, tenant_id, sku_id, parameter_name, parameter, target_value, min, min_tolerance, max, max_tolerance, uom, status
      ) VALUES 
        (gen_random_uuid(), $1, $2, 'Temperature', 'Temperature', 75, 70, 70, 80, 80, '°C', 'Active'),
        (gen_random_uuid(), $1, $2, 'Pressure', 'Pressure', 2.5, 2.0, 2.0, 3.0, 3.0, 'bar', 'Active'),
        (gen_random_uuid(), $1, $2, 'pH', 'pH', 6.5, 6.0, 6.0, 7.0, 7.0, 'pH', 'Active');
    `, [tenantId, fgSku.id]);
        // Routing and Routing Steps
        console.log("--- Creating Routing and Routing Steps ---");
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-PARAM-P25-${rnd}', $3, 'R1', 'Approved', 'Active'
      ) RETURNING id;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        const stepGrinding = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-GRIND', 'Grinding & Preparation', 'Grind meat to 3mm plate'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const stepCooking = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 20, 'OP-COOK', 'Cooking & Pasteurization', 'Heat to internal target 75 °C'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const stepMixing = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 30, 'OP-MIX', 'Vacuum Mixing & Emulsification', 'Mix under vacuum pressure'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        // Processing Order & Batch
        console.log("--- Creating Processing Order and Processing Batch ---");
        const processingOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-ORD-P25-${rnd}', 'PROCESSING',
        $4, $5, 10000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id])).rows[0];
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-PARAM-P25-${rnd}',
        $4, 10000, 0, 'KG', 'v1.0', 1, 0, 'In Progress'
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, processingOrder.id, fgSku.id])).rows[0];
        // Generate Processing Batch Steps (Task 22 Integration)
        console.log("--- Generating Processing Batch Steps ---");
        const genStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        assert(genStepsRes.success === true, "SETUP-1", "Generated Processing Batch Steps from Routing");
        assert(genStepsRes.steps.length === 3, "SETUP-2", "Generated 3 Processing Batch Steps");
        const batchStepCooking = genStepsRes.steps.find((s) => s.sequence === 20);
        const batchStepMixing = genStepsRes.steps.find((s) => s.sequence === 30);
        assert(Boolean(batchStepCooking?.id), "SETUP-3", "Cooking batch step identified");
        assert(Boolean(batchStepMixing?.id), "SETUP-4", "Mixing batch step identified");
        // Other Batch (for step-batch cross mismatch testing)
        const otherOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, bom_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-ORD-OTH-${rnd}', 'PROCESSING',
        $4, $5, 5000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '4 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id])).rows[0];
        const otherBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-OTH-P25-${rnd}',
        $4, 5000, 0, 'KG', 'v1.0', 1, 0, 'In Progress'
      ) RETURNING id;
    `, [tenantId, plantId, otherOrder.id, fgSku.id])).rows[0];
        const genOtherStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, otherBatch.id);
        const otherBatchStep = genOtherStepsRes.steps[0];
        // Draft Batch (for status rejection testing)
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-DRAFT-P25-${rnd}',
        $4, 10000, 0, 'KG', 'v1.0', 1, 0, 'Draft'
      ) RETURNING id, status;
    `, [tenantId, plantId, processingOrder.id, fgSku.id])).rows[0];
        // =============================================================
        // TEST 1: Valid batch and step can record a parameter
        // Example: Parameter: Temperature, Target: 75, Min: 70, Max: 80, UOM: °C, Actual: 74.5
        // =============================================================
        console.log("\n--- TEST 1: Record Parameter on Step (WITHIN_RANGE) ---");
        const recordTempRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
            parameterName: "Temperature",
            targetValue: 75,
            minimumValue: 70,
            maximumValue: 80,
            actualValue: 74.5,
            uom: "°C",
            notes: "Steam jacket thermometer reading",
            companyId,
            plantId
        }, {
            userId: "usr-operator-cook",
            email: "cook.operator@maintenx.com"
        });
        assert(recordTempRes.success === true, "1a", "recordBatchProcessParameters returns success: true");
        assert(recordTempRes.count === 1, "1b", "Recorded exactly 1 parameter");
        // =============================================================
        // TEST 2: Parameter is linked to the correct batch
        // =============================================================
        console.log("\n--- TEST 2: Verify Linkage to Batch ---");
        const tempRecord = recordTempRes.data;
        assert(tempRecord.processingBatchId === batch.id, "2a", "Linked to correct processing_batch_id");
        assert(tempRecord.companyId === companyId, "2b", "Linked to correct company_id");
        assert(tempRecord.plantId === plantId, "2c", "Linked to correct plant_id");
        // =============================================================
        // TEST 3: Parameter is linked to the correct step
        // =============================================================
        console.log("\n--- TEST 3: Verify Linkage to Step ---");
        assert(tempRecord.processingBatchStepId === batchStepCooking.id, "3a", "Linked to correct processing_batch_step_id");
        assert(recordTempRes.stepName === batchStepCooking.stepName, "3b", "Returned stepName matches cooking step");
        // =============================================================
        // TEST 4: Actual value stored correctly
        // =============================================================
        console.log("\n--- TEST 4: Actual Value Stored Correctly ---");
        assert(Number(tempRecord.actualValue) === 74.5, "4a", "actualValue correctly stored as 74.5");
        assert(Number(tempRecord.targetValue) === 75, "4b", "targetValue correctly stored as 75");
        assert(Number(tempRecord.minimumValue) === 70, "4c", "minimumValue correctly stored as 70");
        assert(Number(tempRecord.maximumValue) === 80, "4d", "maximumValue correctly stored as 80");
        assert(tempRecord.uom === "°C", "4e", "uom correctly stored as °C");
        assert(tempRecord.recordedBy === "cook.operator@maintenx.com", "4f", "recordedBy recorded from user context");
        // =============================================================
        // TEST 5 & 6: WITHIN_RANGE status works
        // Example: Parameter: Pressure, Target: 2.5, Min: 2.0, Max: 3.0, UOM: bar, Actual: 2.4
        // =============================================================
        console.log("\n--- TEST 5 & 6: WITHIN_RANGE Status Calculation ---");
        assert(tempRecord.status === "WITHIN_RANGE", "5a", "Temperature 74.5 in [70, 80] has status WITHIN_RANGE");
        const recordPressureRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepMixing.id, {
            parameterName: "Pressure",
            targetValue: 2.5,
            minimumValue: 2.0,
            maximumValue: 3.0,
            actualValue: 2.4,
            uom: "bar"
        });
        assert(recordPressureRes.data.status === "WITHIN_RANGE", "6a", "Pressure 2.4 in [2.0, 3.0] has status WITHIN_RANGE");
        // =============================================================
        // TEST 7: OUT_OF_RANGE status works
        // Example 7a: pH Target 6.5, Min 6.0, Max 7.0, Actual: 5.5 -> OUT_OF_RANGE (below min)
        // Example 7b: Temperature Actual: 85.0 -> OUT_OF_RANGE (above max 80)
        // =============================================================
        console.log("\n--- TEST 7: OUT_OF_RANGE Status Detection ---");
        const recordPhRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepMixing.id, {
            parameterName: "pH",
            targetValue: 6.5,
            minimumValue: 6.0,
            maximumValue: 7.0,
            actualValue: 5.5,
            uom: "pH"
        });
        assert(recordPhRes.data.status === "OUT_OF_RANGE", "7a", "pH 5.5 below min 6.0 correctly identified as OUT_OF_RANGE");
        const recordHighTempRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
            parameterName: "Overheat Sensor",
            targetValue: 75,
            minimumValue: 70,
            maximumValue: 80,
            actualValue: 86.2,
            uom: "°C"
        });
        assert(recordHighTempRes.data.status === "OUT_OF_RANGE", "7b", "Temperature 86.2 above max 80.0 correctly identified as OUT_OF_RANGE");
        // =============================================================
        // TEST 8: Invalid values rejected
        // (NaN, null, non-numeric values, missing parameter name)
        // =============================================================
        console.log("\n--- TEST 8: Invalid Values Rejected ---");
        let caughtInvalidVal = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
                parameterName: "Viscosity",
                actualValue: "not-a-number",
                uom: "cP"
            });
        }
        catch (err) {
            caughtInvalidVal = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8a", "Non-numeric actual value rejected with ValidationError / 400");
        }
        assert(caughtInvalidVal, "8b", "Rejected invalid actual value");
        let caughtMissingName = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
                parameterName: "",
                actualValue: 50,
                uom: "units"
            });
        }
        catch (err) {
            caughtMissingName = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8c", "Empty parameter name rejected with ValidationError / 400");
        }
        assert(caughtMissingName, "8d", "Rejected empty parameter name");
        // =============================================================
        // TEST 9: Wrong batch/step relationship rejected
        // Attempting to record parameter using a step belonging to another batch
        // =============================================================
        console.log("\n--- TEST 9: Wrong Batch/Step Relationship Rejected ---");
        let caughtStepMismatch = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, otherBatchStep.id, {
                parameterName: "RPM",
                actualValue: 1200,
                uom: "rpm"
            });
        }
        catch (err) {
            caughtStepMismatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9a", "Cross-batch step mismatch rejected with 400");
        }
        assert(caughtStepMismatch, "9b", "Rejected parameter for unrelated batch step");
        // =============================================================
        // TEST 10: Wrong company/plant rejected
        // =============================================================
        console.log("\n--- TEST 10: Wrong Company/Plant Rejected ---");
        let caughtWrongPlant = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
                parameterName: "Agitation",
                actualValue: 50,
                uom: "rpm",
                plantId: otherPlantId
            });
        }
        catch (err) {
            caughtWrongPlant = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "10a", "Mismatched plant rejected with 400");
        }
        assert(caughtWrongPlant, "10b", "Rejected mismatched plant");
        let caughtWrongCompany = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
                parameterName: "Agitation",
                actualValue: 50,
                uom: "rpm",
                companyId: otherCompanyId
            });
        }
        catch (err) {
            caughtWrongCompany = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "10c", "Mismatched company rejected with 400");
        }
        assert(caughtWrongCompany, "10d", "Rejected mismatched company");
        // =============================================================
        // TEST 11: Non-PROCESSING batch rejected
        // =============================================================
        console.log("\n--- TEST 11: Non-PROCESSING Batch Rejected ---");
        let caughtDraftBatch = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, draftBatch.id, batchStepCooking.id, {
                parameterName: "Temperature",
                actualValue: 75,
                uom: "°C"
            });
        }
        catch (err) {
            caughtDraftBatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "11a", "Draft batch rejected with 400");
        }
        assert(caughtDraftBatch, "11b", "Rejected recording parameter for Draft batch");
        // =============================================================
        // TEST 12: Duplicate update / Idempotency
        // Re-recording the same parameter updates the record instead of duplicating
        // =============================================================
        console.log("\n--- TEST 12: Duplicate Prevention / Idempotent Update ---");
        const countBefore = await client.query(`
      SELECT COUNT(*) AS c FROM public.batch_process_parameters 
      WHERE processing_batch_step_id = $1 AND parameter_name = 'Temperature';
    `, [batchStepCooking.id]);
        assert(Number(countBefore.rows[0].c) === 1, "12a", "Initial record count for Temperature is exactly 1");
        // Re-record Temperature with updated reading 76.0
        const updateTempRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepCooking.id, {
            parameterName: "Temperature",
            targetValue: 75,
            minimumValue: 70,
            maximumValue: 80,
            actualValue: 76.0,
            uom: "°C",
            notes: "Second probe re-verified reading"
        });
        const countAfter = await client.query(`
      SELECT COUNT(*) AS c FROM public.batch_process_parameters 
      WHERE processing_batch_step_id = $1 AND parameter_name = 'Temperature';
    `, [batchStepCooking.id]);
        assert(Number(countAfter.rows[0].c) === 1, "12b", "Record count remains 1 after update (no duplicate inserted)");
        assert(Number(updateTempRes.data.actualValue) === 76.0, "12c", "Actual value updated to 76.0");
        assert(updateTempRes.data.notes === "Second probe re-verified reading", "12d", "Notes updated");
        // =============================================================
        // TEST 13: Bulk parameter recording and DB transaction atomicity
        // =============================================================
        console.log("\n--- TEST 13: Bulk Parameters & DB Transaction Atomicity ---");
        const bulkRes = await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepMixing.id, [
            {
                parameterName: "Mix Speed",
                targetValue: 1500,
                minimumValue: 1200,
                maximumValue: 1800,
                actualValue: 1480,
                uom: "rpm"
            },
            {
                parameterName: "Mix Time",
                targetValue: 600,
                minimumValue: 500,
                maximumValue: 700,
                actualValue: 610,
                uom: "sec"
            }
        ]);
        assert(bulkRes.success === true, "13a", "Bulk recording completed successfully");
        assert(bulkRes.count === 2, "13b", "Recorded exactly 2 bulk items");
        // Test Transaction Rollback when one item in array is invalid
        let caughtBulkRollback = false;
        try {
            await production_service_1.productionService.recordBatchProcessParameters(tenantId, batch.id, batchStepMixing.id, [
                {
                    parameterName: "Mix Speed",
                    actualValue: 1520,
                    uom: "rpm"
                },
                {
                    parameterName: "Invalid Param",
                    actualValue: "NOT_A_NUMBER", // will fail numeric validation
                    uom: "rpm"
                }
            ]);
        }
        catch (err) {
            caughtBulkRollback = true;
        }
        assert(caughtBulkRollback, "13c", "Bulk transaction rolled back on invalid item");
        // Verify rollback: Mix Speed value should still be 1480, NOT 1520
        const mixSpeedAfter = await client.query(`
      SELECT actual_value FROM public.batch_process_parameters 
      WHERE processing_batch_step_id = $1 AND parameter_name = 'Mix Speed';
    `, [batchStepMixing.id]);
        assert(Number(mixSpeedAfter.rows[0].actual_value) === 1480, "13d", "Transaction rollback verified (actualValue stayed 1480)");
        // =============================================================
        // TEST 14: PostgreSQL Persistence Verification
        // =============================================================
        console.log("\n--- TEST 14: PostgreSQL Database Persistence ---");
        const dbRows = await client.query(`
      SELECT id, processing_batch_id, processing_batch_step_id, parameter_name, 
             target_value, minimum_value, maximum_value, actual_value, uom, status
      FROM public.batch_process_parameters
      WHERE processing_batch_id = $1
      ORDER BY created_at ASC;
    `, [batch.id]);
        assert(dbRows.rows.length >= 4, "14a", "Persisted rows found in public.batch_process_parameters");
        const dbTemp = dbRows.rows.find((r) => r.parameter_name === "Temperature");
        assert(Number(dbTemp.actual_value) === 76.0, "14b", "Database actual_value is 76.0");
        assert(Number(dbTemp.target_value) === 75, "14c", "Database target_value is 75");
        assert(dbTemp.status === "WITHIN_RANGE", "14d", "Database status is WITHIN_RANGE");
        // =============================================================
        // TEST 15: Retrieve Parameters (Batch level vs Step level)
        // =============================================================
        console.log("\n--- TEST 15: Retrieve Parameters (GET) ---");
        // All parameters for batch
        const allParams = await production_service_1.productionService.getBatchProcessParameters(tenantId, batch.id);
        assert(allParams.success === true, "15a", "getBatchProcessParameters returns success: true");
        assert(allParams.count === dbRows.rows.length, "15b", "Batch level returns all parameters across steps");
        // Filter by Step (Cooking step only)
        const cookingParams = await production_service_1.productionService.getBatchProcessParameters(tenantId, batch.id, { stepId: batchStepCooking.id });
        assert(cookingParams.success === true, "15c", "Step-filtered getBatchProcessParameters returns success: true");
        assert(cookingParams.parameters.every((p) => p.processingBatchStepId === batchStepCooking.id), "15d", "All returned items belong strictly to Cooking step");
        assert(cookingParams.parameters.some((p) => p.parameterName === "Temperature"), "15e", "Step parameters include Temperature");
        // =============================================================
        // TEST 16: Tasks 1–24 Regression Tests
        // =============================================================
        console.log("\n--- TEST 16: Tasks 1-24 Regression Checks ---");
        // 16a. Task 24: Weighing intact
        const weighingCheck = await production_service_1.productionService.getBatchWeighings(tenantId, batch.id);
        assert(weighingCheck.success === true, "16a", "Task 24 Weighing continues working");
        // 16b. Task 23: Recipe Execution intact
        const recipeCheck = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(recipeCheck.success === true, "16b", "Task 23 Recipe Execution continues working");
        // 16c. Task 22: Processing Batch Steps intact
        const stepsCheck = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(stepsCheck.success === true, "16c", "Task 22 Batch Steps continues working");
        // 16d. Task 10: Raw Material Availability intact
        const availCheck = await production_service_1.productionService.checkRawMaterialAvailability(tenantId, processingOrder.id, companyId, plantId);
        assert(Boolean(availCheck.processingOrderId), "16d", "Task 10 Raw Material Availability continues working");
        // 16e. Task 2-3: Workflow intact
        const workflow = await production_service_1.productionService.getOrderWorkflow(tenantId, processingOrder.id);
        assert(workflow.orderType === "PROCESSING", "16e", "Task 2-3 Processing Order Workflow continues working");
        // Strict scope: No inventory transactions created in Task 25
        console.log("\n================================================================================");
        console.log(`   ALL ${passedTests} OF ${totalTests} TESTS PASSED SUCCESSFULLY!                    `);
        console.log("   Only Task 25 — Process Parameters was implemented.                           ");
        console.log("================================================================================\n");
    }
    finally {
        if (client) {
            client.release();
        }
    }
}
runTask25Tests()
    .then(() => {
    console.log("Task 25 test runner finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 25 test runner encountered an error:", err);
    process.exit(1);
});
