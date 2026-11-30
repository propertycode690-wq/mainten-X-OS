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
async function runTask29Tests() {
    console.log("================================================================================");
    console.log("   TASK 29: SCRAP / LOSS RECORDING INTEGRATION & VERIFICATION TEST SUITE        ");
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
        // Set up Master Data: Plant, SKU, BOM, Routing, Batch & Steps
        // -------------------------------------------------------------
        console.log("--- Setting up Master Data for Task 29 Scrap / Loss Recording ---");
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
          gen_random_uuid(), $1, 'Processing Plant P29', 'PLT-P29', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P29-${rnd}', 'PLT-OTH29-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Finished Good SKU (Processed Smoked Turkey)
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-SCRAP-${rnd}', 'Smoked Turkey FG', 'FINISHED_GOODS', 'KG', '22.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Raw Material SKU
        const rmTurkey = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RM-TURKEY-${rnd}', 'Raw Turkey Breast', 'RAW_MATERIAL', 'KG', '7.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe / BOM with 95.0% Expected Yield
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-SCRAP-${rnd}', 'v1.0', 'Smoked Turkey Recipe', 500, 'KG', 95.0, true, 'ACTIVE'
      ) RETURNING id, bom_number;
    `, [tenantId, fgSku.id])).rows[0];
        // Routing with Steps
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status, expected_yield_pct
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-SCRAP-${rnd}', $3, 'R1', 'Approved', 'Active', 95.0
      ) RETURNING id, expected_yield_pct;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        const rtgStep1 = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-DEBONE-${rnd}', 'Deboning & Trimming', 'Debone turkey breast'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const rtgStep2 = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 20, 'OP-CURE-${rnd}', 'Curing & Tumbling', 'Vacuum tumble brine'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        // Production Order (PROCESSING)
        const procOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-PROC-SCRAP-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, $5, $6, 500.0, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        // Main Processing Batch in PROCESSING status
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id,
        batch_number, status, target_volume, actual_volume, uom,
        started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4,
        'PB-SCRAP-${rnd}', 'PROCESSING', 500.0, 480.0, 'KG',
        NOW()
      ) RETURNING id, batch_number, status, uom;
    `, [tenantId, plantId, procOrder.id, fgSku.id])).rows[0];
        // Generate batch steps for batch (Task 22)
        const genStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        const stepsList = genStepsRes.steps;
        const step1 = stepsList[0];
        const step2 = stepsList[1];
        // Another batch in COMPLETED status (for testing status validation)
        const completedBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id,
        batch_number, status, target_volume, actual_volume, uom,
        started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4,
        'PB-COMPLETED-${rnd}', 'COMPLETED', 300.0, 290.0, 'KG',
        NOW()
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, procOrder.id, fgSku.id])).rows[0];
        // Generate steps for completedBatch (for step isolation testing)
        const completedStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, completedBatch.id);
        const otherStep = completedStepsRes.steps[0];
        // Another batch belonging to a PACKAGING order (for orderType validation)
        const packOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, sku_id,
        target_quantity, uom, status, priority, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-PACK-SCRAP-${rnd}', 'PACKAGING', $4,
        300.0, 'UNITS', 'IN_PROGRESS', 'NORMAL', NOW(), NOW() + INTERVAL '4 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id])).rows[0];
        const packBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id,
        batch_number, status, target_volume, actual_volume, uom,
        started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4,
        'PB-PACK-${rnd}', 'PROCESSING', 300.0, 290.0, 'UNITS',
        NOW()
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, packOrder.id, fgSku.id])).rows[0];
        console.log(`Setup complete. Processing Batch ID: ${batch.id}, Number: ${batch.batch_number}`);
        // =========================================================================
        // TEST 1: Record Valid Scrap / Loss at Batch Level (no step specified)
        // =========================================================================
        console.log("\n--- TEST 1: Record Valid Scrap / Loss at Batch Level ---");
        const test1Payload = {
            lossCategory: "Trimming & Cutting Loss",
            quantity: 12.5,
            uom: "KG",
            reason: "Excess Fat / Bone Trim",
            notes: "Initial trimming loss before butchering",
            companyId,
            plantId
        };
        const res1 = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, test1Payload, {
            userId: "usr-operator-1",
            userName: "John Operator",
            role: "operator",
            companyId,
            plantId
        });
        assert(res1.success === true, "1.1", "recordBatchScrapLoss returns success=true");
        assert(res1.record.quantity === 12.5, "1.2", "Recorded quantity matches 12.5");
        assert(res1.record.uom === "KG", "1.3", "Recorded UOM matches KG");
        assert(res1.record.lossCategory === "Trimming & Cutting Loss", "1.4", "Loss category matches");
        assert(res1.record.reason === "Excess Fat / Bone Trim", "1.5", "Reason matches");
        assert(res1.record.processingBatchStepId === null, "1.6", "processingBatchStepId is null for batch-level scrap");
        assert(res1.record.recordedBy === "John Operator", "1.7", "Recorded by operator name preserved");
        // =========================================================================
        // TEST 2: Record Valid Scrap / Loss against Specific Batch Step
        // =========================================================================
        console.log("\n--- TEST 2: Record Valid Scrap / Loss against Specific Step ---");
        const test2Payload = {
            processingBatchStepId: step1.id,
            lossCategory: "Defective Raw Material",
            quantity: 4.25,
            uom: "KG",
            reason: "Foreign Matter Contamination",
            notes: "Cartilage and bruise excision during Step 1",
            companyId,
            plantId
        };
        const res2 = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, test2Payload, {
            userId: "usr-lead-1",
            userName: "Lead Tech Sarah",
            role: "production_lead",
            companyId,
            plantId
        });
        assert(res2.success === true, "2.1", "recordBatchScrapLoss returns success=true for step scrap");
        assert(res2.record.processingBatchStepId === step1.id, "2.2", "Record correctly linked to Step 1 ID");
        assert(res2.record.stepNumber === 1, "2.3", "Step number 1 populated in response");
        assert(res2.record.stepName === "Deboning & Trimming", "2.4", "Step name populated in response");
        assert(res2.record.quantity === 4.25, "2.5", "Recorded quantity matches 4.25");
        // =========================================================================
        // TEST 3: Support Multiple Legitimate Scrap / Loss Records
        // =========================================================================
        console.log("\n--- TEST 3: Support Multiple Legitimate Scrap / Loss Records ---");
        const test3Payload = {
            processingBatchStepId: step2.id,
            lossCategory: "Spillage / Transfer Leakage",
            quantity: 1.75,
            uom: "KG",
            reason: "Seal Failure / Container Leak",
            notes: "Small brine spill during tumbler load",
            companyId,
            plantId
        };
        const res3 = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, test3Payload, {
            userId: "usr-operator-2",
            userName: "Mark Operator",
            role: "operator",
            companyId,
            plantId
        });
        assert(res3.success === true, "3.1", "Third legitimate scrap record recorded successfully");
        assert(res3.record.processingBatchStepId === step2.id, "3.2", "Linked to Step 2");
        // Query list
        const listRes = await production_service_1.productionService.getBatchScrapLoss(tenantId, batch.id);
        assert(listRes.recordsCount >= 3, "3.3", `Multiple records supported (count = ${listRes.recordsCount})`);
        assert(listRes.totalScrapQuantity >= 18.5, "3.4", `Total scrap quantity aggregated correctly (${listRes.totalScrapQuantity} KG)`);
        // =========================================================================
        // TEST 4: Quantity Validation (Quantity must be > 0)
        // =========================================================================
        console.log("\n--- TEST 4: Quantity Validation (Quantity > 0) ---");
        let zeroQtyRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 0,
                uom: "KG",
                reason: "Excess Fat / Bone Trim"
            });
        }
        catch (err) {
            if (err.name === "ZodError" || err instanceof AppError_1.ValidationError) {
                zeroQtyRejected = true;
            }
        }
        assert(zeroQtyRejected, "4.1", "Quantity = 0 rejected by schema/validation");
        let negQtyRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: -5.0,
                uom: "KG",
                reason: "Excess Fat / Bone Trim"
            });
        }
        catch (err) {
            if (err.name === "ZodError" || err instanceof AppError_1.ValidationError) {
                negQtyRejected = true;
            }
        }
        assert(negQtyRejected, "4.2", "Negative quantity rejected by schema/validation");
        // =========================================================================
        // TEST 5: UOM Compatibility Validation
        // =========================================================================
        console.log("\n--- TEST 5: UOM Compatibility Validation ---");
        // Compatible mass UOM: grams (G) with KG batch
        const compatibleUomRes = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
            lossCategory: "Destructive QA Sampling",
            quantity: 500,
            uom: "G",
            reason: "Destructive QA Sampling",
            notes: "500 grams lab sample",
            companyId,
            plantId
        }, {
            role: "qa_technician",
            userName: "QA Tech"
        });
        assert(compatibleUomRes.success === true, "5.1", "Compatible UOM 'G' accepted for 'KG' batch");
        // Incompatible UOM: METERS with KG batch
        let incompatibleUomRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 10,
                uom: "METERS",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Incompatible UOM")) {
                incompatibleUomRejected = true;
            }
        }
        assert(incompatibleUomRejected, "5.2", "Incompatible UOM 'METERS' rejected with ValidationError");
        // Incompatible UOM: LITERS with KG batch
        let volMassIncompatibleRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 10,
                uom: "LITERS",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Incompatible UOM")) {
                volMassIncompatibleRejected = true;
            }
        }
        assert(volMassIncompatibleRejected, "5.3", "Incompatible UOM 'LITERS' rejected for 'KG' batch");
        // =========================================================================
        // TEST 6: Missing / Nonexistent Processing Batch
        // =========================================================================
        console.log("\n--- TEST 6: Nonexistent Processing Batch Validation ---");
        let missingBatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, "00000000-0000-0000-0000-000000000000", {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError) {
                missingBatchRejected = true;
            }
        }
        assert(missingBatchRejected, "6.1", "Nonexistent batch rejected with NotFoundError (404)");
        // =========================================================================
        // TEST 7: Invalid Batch Step (Step belongs to another batch)
        // =========================================================================
        console.log("\n--- TEST 7: Invalid Batch Step Validation ---");
        let stepMismatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                processingBatchStepId: otherStep.id,
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Batch step does not exist or does not belong")) {
                stepMismatchRejected = true;
            }
        }
        assert(stepMismatchRejected, "7.1", "Step belonging to another batch rejected with ValidationError");
        // Nonexistent Step ID
        let nonexistentStepRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                processingBatchStepId: "ffffffff-ffff-ffff-ffff-ffffffffffff",
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Batch step does not exist or does not belong")) {
                nonexistentStepRejected = true;
            }
        }
        assert(nonexistentStepRejected, "7.2", "Nonexistent Step ID rejected with ValidationError");
        // =========================================================================
        // TEST 8: Batch Status Validation (Batch must be in PROCESSING status)
        // =========================================================================
        console.log("\n--- TEST 8: Batch Status Validation ---");
        let completedBatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, completedBatch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("must be in PROCESSING status")) {
                completedBatchRejected = true;
            }
        }
        assert(completedBatchRejected, "8.1", "COMPLETED batch rejected from recording scrap/loss");
        // =========================================================================
        // TEST 9: Order Type Validation (Must be linked to PROCESSING order)
        // =========================================================================
        console.log("\n--- TEST 9: Order Type Validation ---");
        let packBatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, packBatch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("is not a PROCESSING batch")) {
                packBatchRejected = true;
            }
        }
        assert(packBatchRejected, "9.1", "PACKAGING order batch rejected from processing scrap/loss");
        // =========================================================================
        // TEST 10: Tenant / Company / Plant Isolation
        // =========================================================================
        console.log("\n--- TEST 10: Tenant, Company & Plant Isolation ---");
        // Other company mismatch
        let companyMismatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other",
                companyId: otherCompanyId
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Company mismatch")) {
                companyMismatchRejected = true;
            }
        }
        assert(companyMismatchRejected, "10.1", "Company mismatch rejected with ValidationError");
        // Other plant mismatch
        let plantMismatchRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other",
                plantId: otherPlantId
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("Plant mismatch")) {
                plantMismatchRejected = true;
            }
        }
        assert(plantMismatchRejected, "10.2", "Plant mismatch rejected with ValidationError");
        // Tenant isolation: Batch lookup with foreign tenant returns NotFound
        let foreignTenantRejected = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss("99999999-9999-9999-9999-999999999999", batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError) {
                foreignTenantRejected = true;
            }
        }
        assert(foreignTenantRejected, "10.3", "Foreign tenant rejected by tenant isolation");
        // =========================================================================
        // TEST 11: Authorization Enforcement
        // =========================================================================
        console.log("\n--- TEST 11: Authorization Enforcement ---");
        let viewerForbidden = false;
        try {
            await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
                lossCategory: "Trimming & Cutting Loss",
                quantity: 5,
                uom: "KG",
                reason: "Other"
            }, {
                role: "viewer",
                userName: "Guest Viewer"
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ForbiddenError) {
                viewerForbidden = true;
            }
        }
        assert(viewerForbidden, "11.1", "Viewer role rejected with ForbiddenError");
        // =========================================================================
        // TEST 12: Duplicate Prevention vs Legitimate Separate Loss Records
        // =========================================================================
        console.log("\n--- TEST 12: Duplicate Prevention vs Legitimate Separate Records ---");
        const dupTestPayload = {
            lossCategory: "Equipment Vessel Residue",
            quantity: 3.14,
            uom: "KG",
            reason: "Viscosity / Texture Failure",
            notes: "Wall residue in mixer",
            companyId,
            plantId
        };
        // First submission
        const firstSub = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, dupTestPayload, {
            userId: "usr-tech-1",
            userName: "Tech User"
        });
        assert(firstSub.success === true && !firstSub.duplicatePrevented, "12.1", "First submission creates new scrap record");
        // Immediate second identical submission (double click within 10s)
        const secondSub = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, dupTestPayload, {
            userId: "usr-tech-1",
            userName: "Tech User"
        });
        assert(secondSub.success === true && secondSub.duplicatePrevented === true, "12.2", "Rapid identical duplicate intercepted idempotently (duplicatePrevented=true)");
        assert(secondSub.record.id === firstSub.record.id, "12.3", "Same record ID returned without creating extra database row");
        // Legitimate separate loss record (different reason)
        const legitSeparateSub = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
            ...dupTestPayload,
            reason: "Machine Jam"
        }, {
            userId: "usr-tech-1",
            userName: "Tech User"
        });
        assert(legitSeparateSub.success === true && !legitSeparateSub.duplicatePrevented, "12.4", "Separate legitimate loss with different reason allowed");
        assert(legitSeparateSub.record.id !== firstSub.record.id, "12.5", "Distinct record created for separate loss event");
        // =========================================================================
        // TEST 13: GET /processing-batches/:batchId/scrap-loss Retrieval
        // =========================================================================
        console.log("\n--- TEST 13: GET Scrap / Loss Retrieval & Aggregation ---");
        const getRes = await production_service_1.productionService.getBatchScrapLoss(tenantId, batch.id);
        assert(getRes.success === true, "13.1", "getBatchScrapLoss returns success=true");
        assert(getRes.batchId === batch.id, "13.2", "Returns correct batchId");
        assert(getRes.batchNumber === batch.batch_number, "13.3", "Returns correct batchNumber");
        assert(getRes.batchUom === "KG", "13.4", "Returns batch UOM 'KG'");
        assert(Array.isArray(getRes.categories) && getRes.categories.length > 0, "13.5", "Categories list available");
        assert(Array.isArray(getRes.reasons) && getRes.reasons.length > 0, "13.6", "Reasons list available");
        assert(Array.isArray(getRes.steps) && getRes.steps.length >= 2, "13.7", "Batch steps listed for step picker");
        assert(Array.isArray(getRes.records) && getRes.records.length > 0, "13.8", "Saved scrap records returned");
        assert(typeof getRes.totalScrapQuantity === "number" && getRes.totalScrapQuantity > 0, "13.9", "Total scrap quantity calculated");
        // Lookup by batchNumber alias
        const getByNumRes = await production_service_1.productionService.getBatchScrapLoss(tenantId, batch.batch_number);
        assert(getByNumRes.batchId === batch.id, "13.10", "Lookup by batch_number string alias succeeds");
        // =========================================================================
        // TEST 14: Direct PostgreSQL Persistence Verification
        // =========================================================================
        console.log("\n--- TEST 14: Direct PostgreSQL Table Persistence ---");
        const dbRows = await client.query(`
      SELECT id, tenant_id, company_id, plant_id, processing_batch_id, processing_batch_step_id,
             loss_category, quantity, uom, reason, notes, recorded_by, status, created_at
      FROM public.batch_scrap_loss_records
      WHERE processing_batch_id = $1
      ORDER BY created_at ASC;
    `, [batch.id]);
        assert(dbRows.rows.length >= 5, "14.1", `All records persist in public.batch_scrap_loss_records (found ${dbRows.rows.length} rows)`);
        assert(dbRows.rows.some((r) => r.loss_category === "Trimming & Cutting Loss"), "14.2", "Category persisted in PostgreSQL");
        assert(dbRows.rows.some((r) => r.processing_batch_step_id === step1.id), "14.3", "Step reference persisted in PostgreSQL");
        assert(dbRows.rows.every((r) => r.status === "RECORDED"), "14.4", "Status persisted as RECORDED");
        // Verify database indexes
        const indexRes = await client.query(`
      SELECT indexname FROM pg_indexes 
      WHERE tablename = 'batch_scrap_loss_records';
    `);
        const indexNames = indexRes.rows.map((r) => r.indexname);
        assert(indexNames.includes("idx_batch_scrap_loss_batch"), "14.5", "idx_batch_scrap_loss_batch index exists");
        assert(indexNames.includes("idx_batch_scrap_loss_step"), "14.6", "idx_batch_scrap_loss_step index exists");
        // =========================================================================
        // TEST 15: Yield Integration & Zero Regression (Task 28 Intact)
        // =========================================================================
        console.log("\n--- TEST 15: Yield Integration & Task 28 Regression ---");
        // Record yield using Task 28
        const yieldRecordRes = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 500,
            actualGoodOutputQuantity: 475,
            inputUom: "KG",
            outputUom: "KG",
            expectedYieldPercent: 95.0,
            notes: "Testing yield alongside scrap"
        }, {
            userId: "usr-lead-1",
            userName: "Lead Tech Sarah",
            role: "production_lead",
            companyId,
            plantId
        });
        assert(yieldRecordRes.success === true, "15.1", "Task 28 recordBatchYield works flawlessly");
        assert(yieldRecordRes.yieldPercent === 95.0, "15.2", "Yield % correctly calculated as (475/500)*100 = 95.0%");
        assert(yieldRecordRes.variance === 0.0, "15.3", "Yield variance correctly calculated as 95.0 - 95.0 = 0.0%");
        // Retrieve yield via getBatchYield
        const getYieldRes = await production_service_1.productionService.getBatchYield(tenantId, batch.id);
        assert(getYieldRes.success === true, "15.4", "getBatchYield succeeds");
        assert(getYieldRes.latestYield?.yieldPercent === 95.0, "15.5", "Latest yield calculation unchanged");
        assert(getYieldRes.scrapLossSummary !== null, "15.6", "scrapLossSummary is included alongside yield");
        if (!getYieldRes.scrapLossSummary)
            throw new Error("scrapLossSummary is null");
        assert(getYieldRes.scrapLossSummary.recordsCount >= 5, "15.7", "scrapLossSummary recordsCount reflects scrap loss records");
        assert(getYieldRes.scrapLossSummary.totalScrapQuantity > 0, "15.8", "scrapLossSummary totalScrapQuantity displayed");
        // Verify zero inventory deductions occurred
        const invDeductions = await client.query(`
      SELECT COUNT(*)::int as count FROM public.inventory_transactions 
      WHERE reference_id = $1::text;
    `, [batch.id]);
        assert(invDeductions.rows[0].count === 0, "15.9", "Strict Scope: Zero inventory deduction transactions created");
        console.log("\n================================================================================");
        console.log(`   TASK 29 TEST SUITE SUMMARY: ${passedTests} / ${totalTests} TESTS PASSED`);
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask29Tests()
    .then(() => {
    console.log("Task 29 test suite completed successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 29 test suite failed with error:", err);
    process.exit(1);
});
