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
async function runTask32Tests() {
    console.log("================================================================================");
    console.log("       TASK 32: BATCH COMPLETION INTEGRATION & VERIFICATION TEST SUITE          ");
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
    try {
        // -------------------------------------------------------------
        // Set up Master Data: Plant, Staff, Machine, SKU, Recipe, Routing
        // -------------------------------------------------------------
        console.log("--- Step 1: Setting up Master Data for Task 32 Batch Completion ---");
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
          gen_random_uuid(), $1, 'Processing Facility T32', 'PLT-T32', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant T32-${rnd}', 'PLT-OTH32-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Staff
        const staff = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-C32-${rnd}', 'Elena Rostova', 'Quality Lead', 'Processing', true
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, plantId])).rows[0];
        // Equipment
        const eq = (await client.query(`
      INSERT INTO public.equipment (
        id, tenant_id, plant_id, code, name, type, status, is_critical
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-32-${rnd}', 'Industrial Cooker 32', 'Thermal Chamber', 'AVAILABLE', true
      ) RETURNING id, code, name;
    `, [tenantId, plantId])).rows[0];
        // Material Items / Ingredients
        const beefItem = (await client.query(`
      INSERT INTO public.items (
        id, tenant_id, code, name, category, uom, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'RM-BEEF32-${rnd}', 'Lean Beef 32', 'RAW_MATERIAL', 'KG', true
      ) RETURNING id, name, code, uom;
    `, [tenantId])).rows[0];
        const spiceItem = (await client.query(`
      INSERT INTO public.items (
        id, tenant_id, code, name, category, uom, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'RM-SPICE32-${rnd}', 'Seasoning Blend 32', 'RAW_MATERIAL', 'KG', true
      ) RETURNING id, name, code, uom;
    `, [tenantId])).rows[0];
        // Finished Good Item
        const fgItem = (await client.query(`
      INSERT INTO public.items (
        id, tenant_id, code, name, category, uom, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'FG-SAUSAGE32-${rnd}', 'Cooked Sausage 32', 'FINISHED_GOODS', 'KG', true
      ) RETURNING id, name, code, uom;
    `, [tenantId])).rows[0];
        // Recipe
        const recipeRes = (await client.query(`
      INSERT INTO public.recipes (
        id, tenant_id, product_id, code, version, name, status, base_quantity, uom
      ) VALUES (
        gen_random_uuid(), $1, $2, 'REC-32-${rnd}', '1.0', 'Recipe for Batch 32', 'ACTIVE', 100, 'KG'
      ) RETURNING id, name;
    `, [tenantId, fgItem.id])).rows[0];
        const recipeId = recipeRes.id;
        // Recipe Items
        await client.query(`
      INSERT INTO public.recipe_items (
        id, recipe_id, item_id, sequence, quantity, uom, is_mandatory
      ) VALUES
      (gen_random_uuid(), $1, $2, 1, 80, 'KG', true),
      (gen_random_uuid(), $1, $3, 2, 20, 'KG', true);
    `, [recipeId, beefItem.id, spiceItem.id]);
        // Routing
        const routingRes = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, product_id, code, version, name, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-32-${rnd}', '1.0', 'Routing 32', 'ACTIVE'
      ) RETURNING id, name;
    `, [tenantId, fgItem.id])).rows[0];
        const routingId = routingRes.id;
        // Routing Steps
        await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, step_number, operation_name, work_center_id, standard_time_minutes, is_mandatory
      ) VALUES
      (gen_random_uuid(), $1, 10, 'Pre-Weigh & Staging', 'WC-PREWEIGH', 30, true),
      (gen_random_uuid(), $1, 20, 'High-Shear Mixing', 'WC-MIXING', 45, true);
    `, [routingId]);
        // Production Order
        const poRes = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, plant_id, order_number, product_id, recipe_id, routing_id,
        planned_quantity, target_quantity, uom, status, priority
      ) VALUES (
        gen_random_uuid(), $1, $2, 'PO-T32-${rnd}', $3, $4, $5,
        100, 100, 'KG', 'PROCESSING', 'MEDIUM'
      ) RETURNING id, order_number;
    `, [tenantId, plantId, fgItem.id, recipeId, routingId])).rows[0];
        const productionOrderId = poRes.id;
        // Create Processing Batch
        const batchRes = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, batch_number, production_order_id, product_id,
        planned_quantity, actual_quantity, uom, status, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, 'PB-T32-${rnd}', $3, $4,
        100, 100, 'KG', 'PROCESSING', NOW()
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, productionOrderId, fgItem.id])).rows[0];
        const batchId = batchRes.id;
        console.log(`Created test processing batch: ${batchRes.batch_number} (${batchId})\n`);
        // Generate Batch Steps from Routing
        const genStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batchId);
        const steps = genStepsRes.steps;
        assert(steps.length === 2, "32.0", `Batch steps generated successfully (count = ${steps.length})`);
        const step1 = steps[0];
        const step2 = steps[1];
        const supervisorUser = {
            userId: "00000000-0000-0000-0000-000000000001",
            email: "supervisor@maintenx.com",
            role: "supervisor",
            name: "Marcus Vance"
        };
        const viewerUser = {
            userId: "00000000-0000-0000-0000-000000000002",
            email: "viewer@maintenx.com",
            role: "viewer",
            name: "Guest Auditor"
        };
        // =========================================================================
        // Test 1: Completion Readiness API Evaluation on Incomplete Batch
        // =========================================================================
        console.log("--- Test 1: Completion Readiness API on Incomplete Batch ---");
        const readiness1 = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness1.canComplete === false, "32.1", "Readiness returns canComplete === false for fresh batch");
        assert(readiness1.missingRequirements.length > 0, "32.2", "Readiness lists missing requirements");
        assert(readiness1.missingRequirements.some((r) => r.includes("Step 10") || r.includes("Step 20")), "32.3", "Readiness flags incomplete routing steps");
        // =========================================================================
        // Test 2: Reject Completion when Routing Steps are Incomplete
        // =========================================================================
        console.log("--- Test 2: Reject Completion when Routing Steps are Incomplete ---");
        let errThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            errThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.4", "ValidationError thrown when attempting completion with incomplete steps");
            assert(e.message.includes("Cannot complete batch"), "32.5", "Clear error message returned explaining incomplete requirements");
        }
        assert(errThrew, "32.6", "Strict completion rejection verified for incomplete steps");
        // Verify DB status remains PROCESSING
        const checkStatus1 = await client.query(`SELECT status, completed_at FROM public.batches WHERE id = $1;`, [batchId]);
        assert(checkStatus1.rows[0].status === "PROCESSING", "32.7", "Database batch status remains PROCESSING");
        assert(checkStatus1.rows[0].completed_at === null, "32.8", "Database completed_at is null");
        // =========================================================================
        // Test 3: Reject Completion when Recipe Components are Missing / Unweighed
        // =========================================================================
        console.log("--- Test 3: Reject Completion when Recipe Components are Missing / Unweighed ---");
        // Start recipe execution
        await production_service_1.productionService.startRecipeExecution(tenantId, batchId);
        // Complete steps in DB temporarily to isolate recipe weighing validation
        await client.query(`
      UPDATE public.processing_batch_steps
      SET status = 'COMPLETED', completed_at = NOW()
      WHERE processing_batch_id = $1;
    `, [batchId]);
        const readiness2 = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness2.canComplete === false, "32.9", "canComplete is false when recipe components are unweighed");
        assert(readiness2.missingRequirements.some((r) => r.toLowerCase().includes("recipe") || r.toLowerCase().includes("weighed")), "32.10", "Missing requirements correctly lists unweighed recipe ingredients");
        let recipeErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            recipeErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.11", "ValidationError thrown when recipe components are unweighed");
        }
        assert(recipeErrThrew, "32.12", "Completion rejected due to unweighed recipe components");
        // Weigh the ingredients now to satisfy recipe validation
        await production_service_1.productionService.recordBatchWeighing(tenantId, batchId, {
            recipeItemId: recipeRes.id,
            itemId: beefItem.id,
            targetQuantity: 80,
            actualQuantity: 80.2,
            uom: "KG",
            weighedBy: "Operator Carlos"
        });
        await production_service_1.productionService.recordBatchWeighing(tenantId, batchId, {
            recipeItemId: recipeRes.id,
            itemId: spiceItem.id,
            targetQuantity: 20,
            actualQuantity: 20.1,
            uom: "KG",
            weighedBy: "Operator Carlos"
        });
        // =========================================================================
        // Test 4: Reject Completion when Process Timer is Active / Running
        // =========================================================================
        console.log("--- Test 4: Reject Completion when Process Timer is Running ---");
        // Start timer on step 1
        await production_service_1.productionService.startBatchStepProcessingTime(tenantId, batchId, step1.id, {
            notes: "High speed emulsification cycle"
        });
        const readiness3 = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness3.canComplete === false, "32.13", "canComplete is false while active timer is running");
        assert(readiness3.missingRequirements.some((r) => r.toLowerCase().includes("timer")), "32.14", "Missing requirements identifies active running timer");
        let timerErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            timerErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.15", "ValidationError thrown when timer is still active");
        }
        assert(timerErrThrew, "32.16", "Completion rejected due to running timer");
        // Stop timer
        await production_service_1.productionService.stopBatchStepProcessingTime(tenantId, batchId, step1.id, {
            notes: "Cycle completed"
        });
        // =========================================================================
        // Test 5: Reject Completion when Equipment Usage is IN_PROGRESS
        // =========================================================================
        console.log("--- Test 5: Reject Completion when Equipment Usage is IN_PROGRESS ---");
        const activeEqUsage = (await client.query(`
      INSERT INTO public.batch_equipment_usage_records (
        id, tenant_id, company_id, plant_id, processing_batch_id, equipment_id,
        started_at, status, recorded_by
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5,
        NOW() - INTERVAL '30 minutes', 'IN_PROGRESS', 'Operator Carlos'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, batchId, eq.id])).rows[0];
        const readiness4 = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness4.canComplete === false, "32.17", "canComplete is false when equipment usage is IN_PROGRESS");
        assert(readiness4.missingRequirements.some((r) => r.toLowerCase().includes("equipment")), "32.18", "Missing requirements identifies in-progress equipment usage");
        let eqErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            eqErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.19", "ValidationError thrown when equipment usage is IN_PROGRESS");
        }
        assert(eqErrThrew, "32.20", "Completion rejected due to running equipment usage");
        // Complete the equipment usage record
        await client.query(`
      UPDATE public.batch_equipment_usage_records
      SET status = 'COMPLETED', ended_at = NOW(), actual_duration = 30
      WHERE id = $1;
    `, [activeEqUsage.id]);
        // =========================================================================
        // Test 6: Reject Completion when Labour Recording is IN_PROGRESS
        // =========================================================================
        console.log("--- Test 6: Reject Completion when Labour Recording is IN_PROGRESS ---");
        const activeLabour = (await client.query(`
      INSERT INTO public.batch_labour_records (
        id, tenant_id, company_id, plant_id, processing_batch_id, employee_id,
        started_at, status, recorded_by
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5,
        NOW() - INTERVAL '45 minutes', 'IN_PROGRESS', 'Supervisor Marcus'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, batchId, staff.id])).rows[0];
        const readiness5 = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness5.canComplete === false, "32.21", "canComplete is false when labour is IN_PROGRESS");
        assert(readiness5.missingRequirements.some((r) => r.toLowerCase().includes("labour")), "32.22", "Missing requirements identifies in-progress labour");
        let labourErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            labourErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.23", "ValidationError thrown when labour record is IN_PROGRESS");
        }
        assert(labourErrThrew, "32.24", "Completion rejected due to active labour record");
        // Complete the labour record
        await client.query(`
      UPDATE public.batch_labour_records
      SET status = 'COMPLETED', ended_at = NOW(), actual_duration = 45
      WHERE id = $1;
    `, [activeLabour.id]);
        // Record optional yield and scrap loss
        await production_service_1.productionService.recordBatchYield(tenantId, batchId, {
            inputQuantity: 100.3,
            goodOutputQuantity: 98.5,
            inputUom: "KG",
            outputUom: "KG",
            recordedBy: "Elena Rostova"
        });
        await production_service_1.productionService.recordBatchScrapLoss(tenantId, batchId, {
            lossCategory: "Trimming Loss",
            quantity: 1.8,
            uom: "KG",
            reason: "Trimming & Cutting",
            recordedBy: "Elena Rostova"
        });
        // =========================================================================
        // Test 7: Reject Completion when Batch is in Invalid Status (DRAFT)
        // =========================================================================
        console.log("--- Test 7: Reject Completion when Batch is in Invalid Status ---");
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, batch_number, production_order_id, product_id,
        planned_quantity, actual_quantity, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'PB-DRAFT-${rnd}', $3, $4,
        50, 50, 'KG', 'DRAFT'
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, productionOrderId, fgItem.id])).rows[0];
        let draftErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, draftBatch.id, {}, supervisorUser);
        }
        catch (e) {
            draftErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.25", "ValidationError thrown for DRAFT batch completion attempt");
            assert(e.message.includes("DRAFT"), "32.26", "Error message clearly explains batch must be in PROCESSING status");
        }
        assert(draftErrThrew, "32.27", "Rejected completion on DRAFT batch");
        // =========================================================================
        // Test 8: Successful Completion when All Requirements are Satisfied
        // =========================================================================
        console.log("--- Test 8: Successful Completion when All Requirements are Satisfied ---");
        const readyState = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readyState.canComplete === true, "32.28", "Batch readiness returns canComplete === true when all checks pass");
        assert(readyState.missingRequirements.length === 0, "32.29", "0 missing requirements reported on ready batch");
        const completeResult = await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {
            notes: "All processing steps verified. Total yield 98.2%. Operational sign-off granted."
        }, supervisorUser);
        assert(completeResult.status === "COMPLETED", "32.30", "completeProcessingBatch returns status = COMPLETED");
        assert(completeResult.completedAt !== null && completeResult.completedAt !== undefined, "32.31", "completedAt timestamp is returned");
        assert(completeResult.completedBy === supervisorUser.name, "32.32", "completedBy recorded correctly as supervisor name");
        // Verify DB persistence in public.batches
        const persistedBatch = (await client.query(`
      SELECT status, completed_at, completed_by, completed_by_user_id
      FROM public.batches
      WHERE id = $1;
    `, [batchId])).rows[0];
        assert(persistedBatch.status === "COMPLETED", "32.33", "Database status persisted as COMPLETED");
        assert(persistedBatch.completed_at !== null, "32.34", "Database completed_at timestamp persisted");
        assert(persistedBatch.completed_by === supervisorUser.name, "32.35", "Database completed_by user name persisted");
        assert(persistedBatch.completed_by_user_id === supervisorUser.userId, "32.36", "Database completed_by_user_id UUID persisted");
        // Verify readiness now reflects completed state
        const afterCompleteReadiness = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(afterCompleteReadiness.canComplete === false, "32.37", "canComplete is false for already completed batch");
        assert(afterCompleteReadiness.status === "COMPLETED", "32.38", "Readiness returns current status as COMPLETED");
        // =========================================================================
        // Test 9: Prevent Repeated Completion on Already Completed Batch
        // =========================================================================
        console.log("--- Test 9: Prevent Repeated Completion ---");
        let repeatErrThrew = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            repeatErrThrew = true;
            assert(e instanceof AppError_1.ValidationError, "32.39", "ValidationError thrown on repeated completion request");
            assert(e.message.toLowerCase().includes("already"), "32.40", "Error message states batch is already completed");
        }
        assert(repeatErrThrew, "32.41", "Repeated completion request strictly prevented");
        // =========================================================================
        // Test 10: Multi-Tenant & Plant Isolation
        // =========================================================================
        console.log("--- Test 10: Multi-Tenant & Plant Isolation ---");
        const fakeTenantId = "99999999-9999-9999-9999-999999999999";
        let tenantNotFoundReadiness = false;
        try {
            await production_service_1.productionService.getBatchCompletionReadiness(fakeTenantId, batchId);
        }
        catch (e) {
            tenantNotFoundReadiness = true;
            assert(e instanceof AppError_1.NotFoundError, "32.42", "NotFoundError thrown when accessing readiness across tenant");
        }
        assert(tenantNotFoundReadiness, "32.43", "Cross-tenant readiness access denied");
        let tenantNotFoundComplete = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(fakeTenantId, batchId, {}, supervisorUser);
        }
        catch (e) {
            tenantNotFoundComplete = true;
            assert(e instanceof AppError_1.NotFoundError, "32.44", "NotFoundError thrown when attempting completion across tenant");
        }
        assert(tenantNotFoundComplete, "32.45", "Cross-tenant completion attempt denied");
        // Cross-plant isolation check
        let crossPlantFailed = false;
        try {
            await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId, { plantId: otherPlantId });
        }
        catch (e) {
            crossPlantFailed = true;
            assert(e instanceof AppError_1.NotFoundError, "32.46", "NotFoundError thrown when querying batch from mismatched plant");
        }
        assert(crossPlantFailed, "32.47", "Plant isolation enforced for batch completion");
        // =========================================================================
        // Test 11: Authorization Enforcement
        // =========================================================================
        console.log("--- Test 11: Authorization Enforcement ---");
        // Create another valid processing batch ready for completion to test viewer rejection
        const batch2 = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, batch_number, production_order_id, product_id,
        planned_quantity, actual_quantity, uom, status, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, 'PB-AUTH-${rnd}', $3, $4,
        100, 100, 'KG', 'PROCESSING', NOW()
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, productionOrderId, fgItem.id])).rows[0];
        let viewerForbidden = false;
        try {
            await production_service_1.productionService.completeProcessingBatch(tenantId, batch2.id, {}, viewerUser);
        }
        catch (e) {
            viewerForbidden = true;
            assert(e instanceof AppError_1.ForbiddenError, "32.48", "ForbiddenError thrown for unauthorized user role");
        }
        assert(viewerForbidden, "32.49", "Unauthorized viewer role forbidden from completing batches");
        // =========================================================================
        // Test 12: Concurrency & Transaction Safety
        // =========================================================================
        console.log("--- Test 12: Concurrency & Transaction Safety ---");
        // Create batch 3 ready to complete
        const batch3 = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, batch_number, production_order_id, product_id,
        planned_quantity, actual_quantity, uom, status, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, 'PB-CONC-${rnd}', $3, $4,
        100, 100, 'KG', 'PROCESSING', NOW()
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, productionOrderId, fgItem.id])).rows[0];
        // Fire 2 concurrent complete requests on batch 3 simultaneously
        console.log("Triggering 2 simultaneous completion requests...");
        const results = await Promise.allSettled([
            production_service_1.productionService.completeProcessingBatch(tenantId, batch3.id, { notes: "Run A" }, supervisorUser),
            production_service_1.productionService.completeProcessingBatch(tenantId, batch3.id, { notes: "Run B" }, supervisorUser)
        ]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        assert(fulfilled.length === 1, "32.50", "Exactly one concurrent complete request succeeded");
        assert(rejected.length === 1, "32.51", "Second concurrent request was safely rejected (no double completion)");
        const checkBatch3 = (await client.query(`
      SELECT status, completed_at, completed_by FROM public.batches WHERE id = $1;
    `, [batch3.id])).rows[0];
        assert(checkBatch3.status === "COMPLETED", "32.52", "Concurrent execution resulted in clean COMPLETED state in DB");
        // =========================================================================
        // Test 13: Regression Verification for Existing Tasks 27–31
        // =========================================================================
        console.log("--- Test 13: Regression Checks for Tasks 27–31 ---");
        // Check Recipe Execution & Weighings (Task 27)
        const weighings = await production_service_1.productionService.getBatchWeighings(tenantId, batchId);
        assert(weighings.weighings.length >= 2, "32.53", "Task 27 Recipe weighings intact");
        // Check Process Timers (Task 28)
        const timers = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batchId);
        assert(timers.timers.length >= 1, "32.54", "Task 28 Process timing records intact");
        // Check Yield Recording (Task 28)
        const yieldRecord = await production_service_1.productionService.getBatchYield(tenantId, batchId);
        assert(yieldRecord.yieldRecord !== null, "32.55", "Task 28 Yield records intact");
        // Check Scrap/Loss Recording (Task 29)
        const scrapLoss = await production_service_1.productionService.getBatchScrapLoss(tenantId, batchId);
        assert(scrapLoss.records.length >= 1, "32.56", "Task 29 Scrap/loss records intact");
        // Check Equipment Usage (Task 30)
        const eqUsage = await production_service_1.productionService.getBatchEquipmentUsage(tenantId, batchId);
        assert(eqUsage.records.length >= 1, "32.57", "Task 30 Equipment usage records intact");
        // Check Labour Recording (Task 31)
        const labourRecords = await production_service_1.productionService.getBatchLabour(tenantId, batchId);
        assert(labourRecords.records.length >= 1, "32.58", "Task 31 Labour records intact");
        console.log("\n================================================================================");
        console.log(`TASK 32 VERIFICATION COMPLETE: ${passedTests} / ${totalTests} TESTS PASSED!`);
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask32Tests()
    .then(() => {
    console.log("Task 32 test script finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 32 test script failed with error:", err);
    process.exit(1);
});
