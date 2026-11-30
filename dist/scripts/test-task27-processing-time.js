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
async function runTask27Tests() {
    console.log("================================================================================");
    console.log("   TASK 27: PROCESSING TIME RECORDING INTEGRATION & VERIFICATION TEST SUITE     ");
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
        console.log("--- Setting up Master Data for Task 27 Processing Time Recording ---");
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
          gen_random_uuid(), $1, 'Processing Plant P27', 'PLT-P27', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P27-${rnd}', 'PLT-OTH-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU (Cooked Ham Formulation)
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-TIME-${rnd}', 'Cooked Ham Formulation', 'FINISHED_GOODS', 'KG', '20.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKU
        const rmMeat = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-PORK-P27-${rnd}', 'Raw Pork Primal', 'RAW_MATERIAL', 'KG', '6.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe / BOM
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-TIME-T27-${rnd}', 'v1.0', 'Ham Thermal Cooking', 5000, 'KG', 98.5, true, 'ACTIVE'
      ) RETURNING id;
    `, [tenantId, fgSku.id])).rows[0];
        await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, sku_code, quantity, uom, sequence, stage
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Pork Meat', $3, 4000, 'KG', 10, 'PREPARATION'
      ) RETURNING id;
    `, [bom.id, rmMeat.id, rmMeat.sku_code]);
        // Routing and Routing Steps
        console.log("--- Creating Routing and Routing Steps ---");
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-TIME-P27-${rnd}', $3, 'R1', 'Approved', 'Active'
      ) RETURNING id;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        const stepGrinding = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-GRIND', 'Grinding & Preparation', 'Coarse grind pork trim'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const stepCooking = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 20, 'OP-COOK', 'Cooking', 'Thermal pasteurization cycle'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const stepChilling = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 30, 'OP-CHILL', 'Blast Chilling', 'Rapid chill to < 4°C'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        // Processing Orders & Batches
        console.log("--- Creating Processing Order and Processing Batch ---");
        const prodOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, sku_id, bom_id, routing_id,
        order_type, target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-TIME-${rnd}', $4, $5, $6,
        'PROCESSING', 5000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number, sku_id,
        target_volume, uom, status, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PB-TIME-${rnd}', $4,
        5000, 'KG', 'PROCESSING', NOW()
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, prodOrder.id, fgSku.id])).rows[0];
        // Other batch to test cross-batch isolation
        const otherOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, sku_id, bom_id, routing_id,
        order_type, target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-OTH-${rnd}', $4, $5, $6,
        'PROCESSING', 2000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '4 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        const otherBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number, sku_id,
        target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PB-OTH-${rnd}', $4,
        2000, 'KG', 'PROCESSING'
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, otherOrder.id, fgSku.id])).rows[0];
        // Non-PROCESSING (Draft) batch to test validation
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number, sku_id,
        target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PB-DRAFT-${rnd}', $4,
        1000, 'KG', 'Draft'
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, prodOrder.id, fgSku.id])).rows[0];
        // Generate batch steps for primary batch and other batch
        console.log("--- Generating Processing Batch Steps ---");
        const stepsGenRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        assert(stepsGenRes.success === true, "SETUP-1", "Generated Processing Batch Steps from Routing");
        assert(stepsGenRes.steps.length === 3, "SETUP-2", "Generated 3 Processing Batch Steps (Grinding, Cooking, Chilling)");
        const otherStepsGen = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, otherBatch.id);
        const otherBatchStep = otherStepsGen.steps[0];
        const batchStepGrinding = stepsGenRes.steps.find((s) => s.stepName === "Grinding & Preparation");
        const batchStepCooking = stepsGenRes.steps.find((s) => s.stepName === "Cooking");
        const batchStepChilling = stepsGenRes.steps.find((s) => s.stepName === "Blast Chilling");
        assert(!!batchStepGrinding, "SETUP-3", "Grinding batch step identified");
        assert(!!batchStepCooking, "SETUP-4", "Cooking batch step identified");
        assert(!!batchStepChilling, "SETUP-5", "Blast Chilling batch step identified");
        // =============================================================
        // TEST 1 & 2: Valid batch step can start timing & started_at is saved correctly
        // =============================================================
        console.log("\n--- TEST 1 & 2: Start Processing Time on Batch Step ---");
        const startTimeCooking = new Date("2026-10-12T10:00:00.000Z");
        const startRes = await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepCooking.id, {
            startedAt: startTimeCooking.toISOString(),
            notes: "Thermal cycle initiation at 10:00 AM"
        }, {
            userId: "usr-operator-1",
            email: "david.markov@maintenx.com",
            userName: "David Markov",
            role: "OPERATOR",
            companyId,
            plantId
        });
        assert(startRes.success === true, "1a", "startBatchStepProcessingTime returns success: true");
        assert(startRes.batchId === batch.id, "1b", "Linked to correct processing_batch_id");
        assert(startRes.stepId === batchStepCooking.id, "1c", "Linked to correct processing_batch_step_id");
        assert(startRes.stepName === "Cooking", "1d", "Step name matches 'Cooking'");
        assert(startRes.timeRecord.status === "IN_PROGRESS", "1e", "Time status set to IN_PROGRESS");
        assert(startRes.timeRecord.durationUnit === "MINUTES", "1f", "Duration unit defaults to MINUTES");
        assert(startRes.timeRecord.recordedBy === "david.markov@maintenx.com", "1g", "recordedBy captured from userContext");
        // Verify started_at saved correctly
        const dbStartDate = new Date(startRes.timeRecord.startedAt);
        assert(dbStartDate.getTime() === startTimeCooking.getTime(), "2a", "started_at saved correctly to PostgreSQL");
        assert(startRes.timeRecord.endedAt === null, "2b", "ended_at is null while in progress");
        assert(startRes.timeRecord.actualDuration === null, "2c", "actual_duration is null while in progress");
        // Verify batch step status updated to IN_PROGRESS
        const stepCheck = await client.query(`SELECT status FROM public.processing_batch_steps WHERE id = $1;`, [batchStepCooking.id]);
        assert(stepCheck.rows[0].status === "IN_PROGRESS", "2d", "Processing batch step status updated to IN_PROGRESS");
        // =============================================================
        // TEST 3, 4 & 5: Valid batch step can stop timing, ended_at saved, duration calculated by backend
        // Example from prompt:
        // Start: 10:00 AM, End: 10:45 AM -> Actual Duration: 45 minutes
        // =============================================================
        console.log("\n--- TEST 3, 4 & 5: Stop Processing Time & Backend Duration Calculation ---");
        const endTimeCooking = new Date("2026-10-12T10:45:00.000Z"); // 45 minutes after start
        const stopRes = await production_service_1.productionService.stopBatchStepProcessingTime(tenantId, batch.id, batchStepCooking.id, {
            endedAt: endTimeCooking.toISOString(),
            durationUnit: "MINUTES",
            // Test that backend calculates duration authoritative even if frontend sends fake duration
            actualDuration: 999999,
            notes: "Cooking completed at 10:45 AM. Internal core temp reached."
        }, {
            userId: "usr-operator-1",
            email: "david.markov@maintenx.com",
            userName: "David Markov",
            role: "OPERATOR",
            companyId,
            plantId
        });
        assert(stopRes.success === true, "3a", "stopBatchStepProcessingTime returns success: true");
        assert(stopRes.timeRecord.status === "COMPLETED", "3b", "Time status set to COMPLETED");
        // ended_at saved correctly
        const dbEndDate = new Date(stopRes.timeRecord.endedAt);
        assert(dbEndDate.getTime() === endTimeCooking.getTime(), "4a", "ended_at saved correctly to PostgreSQL");
        // Backend calculated duration correctly (45 minutes)
        assert(Number(stopRes.actualDuration) === 45, "5a", "Actual duration calculated by backend as exactly 45 minutes");
        assert(Number(stopRes.timeRecord.actualDuration) === 45, "5b", "actual_duration persisted as 45 in database record");
        assert(stopRes.durationUnit === "MINUTES", "5c", "durationUnit is MINUTES");
        // Frontend spoofed duration (999999) was ignored
        assert(Number(stopRes.actualDuration) !== 999999, "5d", "Frontend-spoofed duration was ignored by authoritative backend calculation");
        // Verify batch step status updated to COMPLETED
        const stepCompletedCheck = await client.query(`SELECT status FROM public.processing_batch_steps WHERE id = $1;`, [batchStepCooking.id]);
        assert(stepCompletedCheck.rows[0].status === "COMPLETED", "5e", "Processing batch step status updated to COMPLETED");
        // =============================================================
        // TEST 6: End time before start time is rejected
        // =============================================================
        console.log("\n--- TEST 6: Reject End Time Earlier than Start Time ---");
        // Start timing for Grinding step at 11:00 AM
        const startGrind = new Date("2026-10-12T11:00:00.000Z");
        await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepGrinding.id, { startedAt: startGrind.toISOString() }, { userId: "usr-op-1", role: "OPERATOR", companyId, plantId });
        let caughtEarlyEnd = false;
        try {
            // Try stopping at 10:30 AM (30 min before 11:00 AM start time)
            const earlyEnd = new Date("2026-10-12T10:30:00.000Z");
            await production_service_1.productionService.stopBatchStepProcessingTime(tenantId, batch.id, batchStepGrinding.id, { endedAt: earlyEnd.toISOString() });
        }
        catch (err) {
            caughtEarlyEnd = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "6a", "End time before start time rejected with ValidationError / 400");
        }
        assert(caughtEarlyEnd, "6b", "Rejected early end time");
        // Stop Grinding properly at 11:30 AM (30 minutes)
        const validGrindEnd = new Date("2026-10-12T11:30:00.000Z");
        const stopGrindRes = await production_service_1.productionService.stopBatchStepProcessingTime(tenantId, batch.id, batchStepGrinding.id, { endedAt: validGrindEnd.toISOString() });
        assert(Number(stopGrindRes.actualDuration) === 30, "6c", "Grinding step stopped properly with 30 min duration");
        // =============================================================
        // TEST 7: Prevent duplicate active timing records for the same step
        // =============================================================
        console.log("\n--- TEST 7: Prevent Duplicate Active Timing Records ---");
        // Start timing for Chilling step
        await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepChilling.id, { startedAt: new Date("2026-10-12T12:00:00.000Z").toISOString() }, { userId: "usr-op-1", role: "OPERATOR", companyId, plantId });
        let caughtDuplicateActive = false;
        try {
            // Attempt to start a second active timing on Chilling step while first is still IN_PROGRESS
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepChilling.id, { startedAt: new Date("2026-10-12T12:15:00.000Z").toISOString() }, { userId: "usr-op-1", role: "OPERATOR", companyId, plantId });
        }
        catch (err) {
            caughtDuplicateActive = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "7a", "Duplicate active timing rejected with ValidationError / 400");
        }
        assert(caughtDuplicateActive, "7b", "Rejected duplicate active timing record");
        // Verify only 1 active record exists for Chilling step in DB
        const chillingCount = await client.query(`SELECT COUNT(*)::int as c FROM public.batch_processing_times 
       WHERE processing_batch_step_id = $1 AND status = 'IN_PROGRESS';`, [batchStepChilling.id]);
        assert(chillingCount.rows[0].c === 1, "7c", "Exactly 1 active timing record in DB");
        // Stop Chilling step (45 minutes later)
        await production_service_1.productionService.stopBatchStepProcessingTime(tenantId, batch.id, batchStepChilling.id, { endedAt: new Date("2026-10-12T12:45:00.000Z").toISOString() });
        // =============================================================
        // TEST 8: Correct Batch/Step Relationship Enforced
        // =============================================================
        console.log("\n--- TEST 8: Wrong Batch/Step Relationship Rejected ---");
        let caughtWrongStepBatch = false;
        try {
            // Attempt to start timing using a step from otherBatch on primary batch
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, otherBatchStep.id, {}, { companyId, plantId });
        }
        catch (err) {
            caughtWrongStepBatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "8a", "Cross-batch step mismatch rejected with 400");
        }
        assert(caughtWrongStepBatch, "8b", "Rejected cross-batch step");
        // =============================================================
        // TEST 9: Wrong Company/Plant Rejected
        // =============================================================
        console.log("\n--- TEST 9: Wrong Company & Plant Rejected ---");
        let caughtWrongPlant = false;
        try {
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepCooking.id, { plantId: otherPlantId }, { plantId: otherPlantId });
        }
        catch (err) {
            caughtWrongPlant = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9a", "Mismatched plant rejected with 400");
        }
        assert(caughtWrongPlant, "9b", "Rejected mismatched plant");
        let caughtWrongCompany = false;
        try {
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepCooking.id, { companyId: otherCompanyId }, { companyId: otherCompanyId });
        }
        catch (err) {
            caughtWrongCompany = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "9c", "Mismatched company rejected with 400");
        }
        assert(caughtWrongCompany, "9d", "Rejected mismatched company");
        // =============================================================
        // TEST 10: Unauthorized Access is Rejected
        // =============================================================
        console.log("\n--- TEST 10: Unauthorized Access Rejected ---");
        let caughtUnauthorized = false;
        try {
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batch.id, batchStepCooking.id, {}, { userId: "usr-viewer", role: "VIEWER", companyId, plantId });
        }
        catch (err) {
            caughtUnauthorized = true;
            assert(err instanceof AppError_1.ForbiddenError || err.statusCode === 403, "10a", "VIEWER role rejected with ForbiddenError / 403");
        }
        assert(caughtUnauthorized, "10b", "Rejected unauthorized access for VIEWER");
        // =============================================================
        // TEST 11: Processing Time History Returned Correctly
        // =============================================================
        console.log("\n--- TEST 11: Processing Time History (GET) ---");
        const historyRes = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batch.id);
        assert(historyRes.success === true, "11a", "getBatchProcessingTimes returns success: true");
        assert(historyRes.batchId === batch.id, "11b", "Batch ID matches");
        assert(historyRes.count >= 3, "11c", `History contains all completed steps (count: ${historyRes.count})`);
        // Verify Cooking step in history
        const cookingHistory = historyRes.processingTimes.find((t) => t.stepName === "Cooking");
        assert(!!cookingHistory, "11d", "History includes Cooking step");
        if (!cookingHistory)
            throw new Error("Cooking history missing");
        assert(Number(cookingHistory.actualDuration) === 45, "11e", "Cooking step history actualDuration is 45");
        assert(cookingHistory.status === "COMPLETED", "11f", "Cooking step history status is COMPLETED");
        // Step-filtered query
        const stepFilteredRes = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batch.id, {
            stepId: batchStepCooking.id
        });
        assert(stepFilteredRes.success === true, "11g", "Step-filtered query returns success: true");
        assert(stepFilteredRes.stepId === batchStepCooking.id, "11h", "Filtered by cooking step ID");
        assert(stepFilteredRes.processingTimes.every((t) => t.processingBatchStepId === batchStepCooking.id), "11i", "All items belong strictly to Cooking step");
        // =============================================================
        // TEST 12: Data Persists Correctly in PostgreSQL
        // =============================================================
        console.log("\n--- TEST 12: Data Persistence in PostgreSQL ---");
        const dbTimes = await client.query(`SELECT * FROM public.batch_processing_times 
       WHERE processing_batch_id = $1 
       ORDER BY started_at ASC;`, [batch.id]);
        assert(dbTimes.rows.length >= 3, "12a", "Persisted rows found in public.batch_processing_times");
        const dbCooking = dbTimes.rows.find((r) => r.processing_batch_step_id === batchStepCooking.id);
        assert(!!dbCooking, "12b", "Database row found for Cooking step");
        assert(Number(dbCooking.actual_duration) === 45, "12c", "Database actual_duration is 45.00");
        assert(dbCooking.duration_unit === "MINUTES", "12d", "Database duration_unit is MINUTES");
        assert(dbCooking.status === "COMPLETED", "12e", "Database status is COMPLETED");
        assert(dbCooking.recorded_by === "david.markov@maintenx.com", "12f", "Database recorded_by matches operator");
        assert(dbCooking.company_id === companyId, "12g", "Database company_id matches");
        assert(dbCooking.plant_id === plantId, "12h", "Database plant_id matches");
        // =============================================================
        // TEST 13: Non-PROCESSING Batch Rejected
        // =============================================================
        console.log("\n--- TEST 13: Non-PROCESSING Batch Rejected ---");
        let caughtDraftBatch = false;
        try {
            await production_service_1.productionService.startBatchStepProcessingTime(tenantId, draftBatch.id, batchStepCooking.id);
        }
        catch (err) {
            caughtDraftBatch = true;
            assert(err instanceof AppError_1.ValidationError || err.statusCode === 400, "13a", "Draft batch rejected with ValidationError / 400");
        }
        assert(caughtDraftBatch, "13b", "Rejected timing on non-PROCESSING batch");
        // =============================================================
        // TEST 14: Existing Tasks 1–26 Continue Working (No Regression)
        // =============================================================
        console.log("\n--- TEST 14: Tasks 1-26 Regression Checks ---");
        // 14a: Task 25 Process Parameters
        const paramsCheck = await production_service_1.productionService.getBatchProcessParameters(tenantId, batch.id);
        assert(paramsCheck.success === true, "14a", "Task 25 Process Parameters continues working");
        // 14b: Task 24 Weighing
        const weighCheck = await production_service_1.productionService.getBatchWeighings(tenantId, batch.id);
        assert(weighCheck.success === true, "14b", "Task 24 Weighing continues working");
        // 14c: Task 23 Recipe Execution
        const recipeCheck = await production_service_1.productionService.getRecipeExecution(tenantId, batch.id);
        assert(recipeCheck.success === true, "14c", "Task 23 Recipe Execution continues working");
        // 14d: Task 22 Processing Batch Steps
        const stepsCheck = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(stepsCheck.success === true, "14d", "Task 22 Processing Batch Steps continues working");
        assert(stepsCheck.steps.length === 3, "14e", "Task 22 Steps intact");
        // 14f: Task 2-3 Processing Order Workflow
        const workflow = await production_service_1.productionService.getOrderWorkflow(tenantId, prodOrder.id);
        assert(workflow.orderType === "PROCESSING", "14f", "Task 2-3 Processing Order Workflow continues working");
        console.log("\n================================================================================");
        console.log(`   ALL ${passedTests} OF ${totalTests} TESTS PASSED SUCCESSFULLY!                    `);
        console.log("   Only Task 27 — Processing Time Recording was implemented.                    ");
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask27Tests()
    .then(() => {
    console.log("Task 27 test runner finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 27 test failed with error:", err);
    process.exit(1);
});
