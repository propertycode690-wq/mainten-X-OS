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
async function runTask31Tests() {
    console.log("================================================================================");
    console.log("       TASK 31: LABOUR RECORDING INTEGRATION & VERIFICATION TEST SUITE          ");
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
        // Set up Master Data: Plant, Staff, SKU, Batch & Steps
        // -------------------------------------------------------------
        console.log("--- Setting up Master Data for Task 31 Labour Recording ---");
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
          gen_random_uuid(), $1, 'Processing Plant P31', 'PLT-P31', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P31-${rnd}', 'PLT-OTH31-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Create Staff in public.staff
        // Employee 1 (Available, Plant 1)
        const emp1 = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-OP1-${rnd}', 'Carlos Mendoza', 'Senior Mixing Operator', 'Processing', true
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, plantId])).rows[0];
        // Employee 2 (Available, Plant 1)
        const emp2 = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-OP2-${rnd}', 'Sarah Jenkins', 'Thermal Chamber Specialist', 'Processing', true
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, plantId])).rows[0];
        // Employee 3 (Unavailable / On Leave, Plant 1)
        const empUnavailable = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-UNAV-${rnd}', 'Robert Taylor', 'Line Tech', 'Processing', false
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, plantId])).rows[0];
        // Employee 4 (Available, but at Other Plant)
        const empOtherPlant = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-OTH-${rnd}', 'Emily Watson', 'Production Lead', 'Processing', true
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, otherPlantId])).rows[0];
        // Finished Good SKU
        const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-LBR-${rnd}', 'Organic Smoked Sausage 500g', 'FINISHED_GOODS', 'KG', '15.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // Recipe / BOM
        const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-LBR-${rnd}', 'v1.0', 'Sausage Recipe', 600, 'KG', 95.0, true, 'ACTIVE'
      ) RETURNING id, bom_number;
    `, [tenantId, fgSku.id])).rows[0];
        // Routing with Steps
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status, expected_yield_pct
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-LBR-${rnd}', $3, 'R1', 'Approved', 'Active', 95.0
      ) RETURNING id, expected_yield_pct;
    `, [tenantId, plantId, fgSku.id])).rows[0];
        await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES 
        (gen_random_uuid(), $1, 10, 'OP-MIX-${rnd}', 'Mincing & Seasoning Mix', 'Mix thoroughly'),
        (gen_random_uuid(), $1, 20, 'OP-SMK-${rnd}', 'Thermal Smoke & Cure', 'Cook to standard');
    `, [routing.id]);
        // Production Order (PROCESSING)
        const procOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-PROC-LBR-${rnd}', 'PROCESSING', 'IN_PROGRESS',
        $4, $5, $6, 600.0, 'KG', NOW(), NOW() + INTERVAL '8 hours'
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
        'PB-LBR-${rnd}', 'PROCESSING', 600.0, 580.0, 'KG',
        NOW()
      ) RETURNING id, batch_number, status, uom;
    `, [tenantId, plantId, procOrder.id, fgSku.id])).rows[0];
        // Generate batch steps for batch
        const genStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, batch.id);
        const step1 = genStepsRes.steps[0];
        const step2 = genStepsRes.steps[1];
        // Draft Batch
        const draftOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-DRAFT-LBR-${rnd}', 'PROCESSING', 'PLANNED',
        $4, $5, $6, 200.0, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];
        const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id,
        batch_number, status, target_volume, actual_volume, uom
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4,
        'PB-DRAFT-LBR-${rnd}', 'DRAFT', 200.0, 0.0, 'KG'
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, draftOrder.id, fgSku.id])).rows[0];
        // Step for Draft Batch
        const draftStepsRes = await production_service_1.productionService.generateProcessingBatchSteps(tenantId, draftBatch.id);
        const foreignStep = draftStepsRes.steps[0];
        console.log(`Setup complete. Plant: ${plantId}, Batch: ${batch.batch_number}, Steps: ${step1.id}, ${step2.id}`);
        // Context for authorized user
        const operatorCtx = {
            userId: "usr-op-31",
            role: "operator",
            companyId,
            plantId
        };
        const supervisorCtx = {
            userId: "usr-sup-31",
            role: "production_supervisor",
            companyId,
            plantId
        };
        // =========================================================================
        // TEST 1: Record Labour Linked to Step
        // =========================================================================
        console.log("\n--- TEST 1: Record Labour Linked to Step ---");
        const t1Start = "2026-10-13T08:00:00.000Z";
        const t1End = "2026-10-13T10:30:00.000Z"; // 150 minutes
        const rec1 = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            processingBatchStepId: step1.id,
            employeeId: emp1.id,
            startedAt: t1Start,
            endedAt: t1End,
            activityRole: "Machine Operator",
            status: "COMPLETED",
            notes: "Setup and operated grinder and vacuum stuffer"
        }, operatorCtx);
        assert(rec1.success === true, "1.1", "recordBatchLabour returned success: true");
        assert(rec1.actualDuration === 150, "1.2", "Calculated actualDuration correctly: 150 minutes");
        assert(rec1.durationUnit === "MINUTES", "1.3", "Duration unit is MINUTES");
        assert(rec1.employeeName === emp1.name, "1.4", `Returned correct employee name: ${emp1.name}`);
        assert(rec1.employeeCode === emp1.employee_code, "1.5", `Returned correct employee code: ${emp1.employee_code}`);
        assert(rec1.stepName === step1.stepName, "1.6", `Returned correct step name: ${step1.stepName}`);
        assert(rec1.processingBatchStepId === step1.id, "1.7", "Linked to step 1 ID");
        assert(rec1.activityRole === "Machine Operator", "1.8", "Saved activity role: Machine Operator");
        // =========================================================================
        // TEST 2: Record Labour at Batch Level (No Step)
        // =========================================================================
        console.log("\n--- TEST 2: Record Labour at Batch Level (No Step) ---");
        const t2Start = "2026-10-13T07:30:00.000Z";
        const t2End = "2026-10-13T08:30:00.000Z"; // 60 minutes
        const rec2 = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            employeeId: emp2.id,
            startedAt: t2Start,
            endedAt: t2End,
            activityRole: "Lead Hand / Supervisor",
            status: "COMPLETED",
            notes: "Pre-operational line sanitation inspection and batch staging"
        }, supervisorCtx);
        assert(rec2.success === true, "2.1", "recordBatchLabour batch-level returned success: true");
        assert(rec2.actualDuration === 60, "2.2", "Calculated actualDuration: 60 minutes");
        assert(rec2.processingBatchStepId === null, "2.3", "Nullable processingBatchStepId is null");
        assert(rec2.employeeName === emp2.name, "2.4", `Returned correct employee name: ${emp2.name}`);
        // =========================================================================
        // TEST 3: Multiple Employees Concurrent Labour Recording
        // =========================================================================
        console.log("\n--- TEST 3: Multiple Employees Concurrent Labour Recording ---");
        const t3Start = "2026-10-13T10:30:00.000Z";
        const t3End = "2026-10-13T12:00:00.000Z"; // 90 minutes
        const rec3 = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            processingBatchStepId: step2.id,
            employeeId: emp2.id,
            startedAt: t3Start,
            endedAt: t3End,
            activityRole: "Thermal Chamber Specialist",
            status: "COMPLETED",
            notes: "Monitored smokehouse cycle"
        }, operatorCtx);
        assert(rec3.success === true, "3.1", "Recorded second employee for step 2");
        assert(rec3.actualDuration === 90, "3.2", "Calculated 90 minutes duration");
        // =========================================================================
        // TEST 4: Duration Calculation Accuracy (45 min)
        // =========================================================================
        console.log("\n--- TEST 4: Duration Calculation Accuracy ---");
        const t4Start = "2026-10-13T13:00:00.000Z";
        const t4End = "2026-10-13T13:45:00.000Z"; // 45 minutes
        const rec4 = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            processingBatchStepId: step2.id,
            employeeId: emp1.id,
            startedAt: t4Start,
            endedAt: t4End,
            activityRole: "Sanitation / Clean-Down",
            status: "COMPLETED",
            notes: "CIP cycle verification"
        }, operatorCtx);
        assert(rec4.actualDuration === 45, "4.1", "Calculated duration is exactly 45 minutes");
        // =========================================================================
        // TEST 5: Overlapping Interval Deduplication for Same Employee
        // =========================================================================
        console.log("\n--- TEST 5: Overlapping Interval Deduplication for Same Employee ---");
        // emp1 currently has:
        // Entry A: 08:00 - 10:30 (150 min)
        // Entry B: 13:00 - 13:45 (45 min)
        // Add overlapping entry for emp1:
        // Entry C: 09:30 - 11:30 (120 min)
        // Merged interval for emp1 morning work: 08:00 - 11:30 = 210 min (3.5 hrs)
        // Plus emp1 afternoon: 13:00 - 13:45 = 45 min
        // Total for emp1: 210 + 45 = 255 min (4.25 hrs)
        // Meanwhile, emp2 has:
        // 07:30 - 08:30 = 60 min
        // 10:30 - 12:00 = 90 min
        // Total for emp2 = 150 min (2.5 hrs)
        // Combined Net Labour = 255 + 150 = 405 min = 6.75 hrs!
        // Note: If NOT deduplicated, raw sum would be 465 min (7.75 hrs).
        const tOverlapStart = "2026-10-13T09:30:00.000Z";
        const tOverlapEnd = "2026-10-13T11:30:00.000Z";
        const recOverlap = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            processingBatchStepId: step1.id,
            employeeId: emp1.id,
            startedAt: tOverlapStart,
            endedAt: tOverlapEnd,
            activityRole: "Material Loader",
            status: "COMPLETED",
            notes: "Secondary task overlapping with main run"
        }, operatorCtx);
        assert(recOverlap.success === true, "5.1", "Overlapping labour record accepted");
        // Fetch aggregate via getBatchLabour
        const lbrAgg = await production_service_1.productionService.getBatchLabour(tenantId, batch.id);
        assert(lbrAgg.records.length === 5, "5.2", "5 individual records retained in history");
        assert(lbrAgg.totalLabourMinutes === 405, "5.3", `Net labour minutes correctly merged to 405 min (got ${lbrAgg.totalLabourMinutes} min)`);
        assert(lbrAgg.totalLabourHours === 6.75, "5.4", `Net labour hours correctly calculated as 6.75 hrs (got ${lbrAgg.totalLabourHours} hrs)`);
        // =========================================================================
        // TEST 6: Timestamp Validation (End < Start)
        // =========================================================================
        console.log("\n--- TEST 6: Timestamp Validation ---");
        let caughtInvalidTime = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: emp1.id,
                startedAt: "2026-10-13T15:00:00.000Z",
                endedAt: "2026-10-13T14:00:00.000Z", // Earlier than start
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("cannot be earlier")) {
                caughtInvalidTime = true;
            }
        }
        assert(caughtInvalidTime, "6.1", "ValidationError thrown when endedAt is earlier than startedAt");
        // =========================================================================
        // TEST 7: Employee Validations (Missing, Other Plant, Unavailable)
        // =========================================================================
        console.log("\n--- TEST 7: Employee Validations ---");
        // 7.1 Non-existent employee
        let caughtMissingEmp = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: "00000000-0000-0000-0000-000000000000",
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError && err.message.includes("not found")) {
                caughtMissingEmp = true;
            }
        }
        assert(caughtMissingEmp, "7.1", "NotFoundError thrown for non-existent employee");
        // 7.2 Employee from other plant
        let caughtOtherPlantEmp = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: empOtherPlant.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && (err.message.includes("does not belong") || err.message.includes("plant"))) {
                caughtOtherPlantEmp = true;
            }
        }
        assert(caughtOtherPlantEmp, "7.2", "ValidationError thrown when employee is assigned to a different plant");
        // 7.3 Unavailable employee
        let caughtUnavailableEmp = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: empUnavailable.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("marked as unavailable")) {
                caughtUnavailableEmp = true;
            }
        }
        assert(caughtUnavailableEmp, "7.3", "ValidationError thrown when employee is marked as unavailable");
        // =========================================================================
        // TEST 8: Batch Validations (Missing, Foreign Step, Non-PROCESSING status)
        // =========================================================================
        console.log("\n--- TEST 8: Batch Validations ---");
        // 8.1 Non-existent batch
        let caughtMissingBatch = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, "00000000-0000-0000-0000-000000000000", {
                employeeId: emp1.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.NotFoundError && (err.message.includes("not found") || err.message.includes("batch"))) {
                caughtMissingBatch = true;
            }
        }
        assert(caughtMissingBatch, "8.1", "NotFoundError thrown for non-existent batch");
        // 8.2 DRAFT batch status rejection
        let caughtDraftBatch = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, draftBatch.id, {
                employeeId: emp1.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && err.message.includes("must be in PROCESSING status")) {
                caughtDraftBatch = true;
            }
        }
        assert(caughtDraftBatch, "8.2", "ValidationError thrown when batch is in DRAFT status");
        // 8.3 Foreign batch step rejection
        let caughtForeignStep = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                processingBatchStepId: foreignStep.id,
                employeeId: emp1.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, operatorCtx);
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError && (err.message.includes("does not belong") || err.message.includes("batch"))) {
                caughtForeignStep = true;
            }
        }
        assert(caughtForeignStep, "8.3", "ValidationError thrown when step belongs to different batch");
        // =========================================================================
        // TEST 9: Security & Tenant/Company Isolation
        // =========================================================================
        console.log("\n--- TEST 9: Security & Tenant/Company Isolation ---");
        // 9.1 Foreign Company Batch
        let caughtForeignComp = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: emp1.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, {
                userId: "usr-other-co",
                role: "operator",
                companyId: otherCompanyId,
                plantId
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ForbiddenError && (err.message.includes("company") || err.message.includes("not belong"))) {
                caughtForeignComp = true;
            }
        }
        assert(caughtForeignComp, "9.1", "ForbiddenError thrown when user companyId does not match batch company");
        // 9.2 Viewer role forbidden
        let caughtViewer = false;
        try {
            await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
                employeeId: emp1.id,
                startedAt: "2026-10-13T14:00:00.000Z",
                endedAt: "2026-10-13T15:00:00.000Z"
            }, {
                userId: "usr-viewer",
                role: "viewer",
                companyId,
                plantId
            });
        }
        catch (err) {
            if (err instanceof AppError_1.ForbiddenError) {
                caughtViewer = true;
            }
        }
        assert(caughtViewer, "9.2", "ForbiddenError thrown when viewer attempts to record labour");
        // =========================================================================
        // TEST 10: Duplicate Submission Prevention (Idempotency within 10s)
        // =========================================================================
        console.log("\n--- TEST 10: Duplicate Submission Prevention ---");
        const dupStart = "2026-10-13T16:00:00.000Z";
        const dupEnd = "2026-10-13T17:00:00.000Z";
        const firstSub = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            employeeId: emp2.id,
            startedAt: dupStart,
            endedAt: dupEnd,
            activityRole: "Machine Operator",
            notes: "First submission"
        }, operatorCtx);
        assert(firstSub.duplicatePrevented === false, "10.1", "First submission recorded normally");
        // Immediate repeat submission with same parameters
        const secondSub = await production_service_1.productionService.recordBatchLabour(tenantId, batch.id, {
            employeeId: emp2.id,
            startedAt: dupStart,
            endedAt: dupEnd,
            activityRole: "Machine Operator",
            notes: "Accidental double-click submission"
        }, operatorCtx);
        assert(secondSub.duplicatePrevented === true, "10.2", "Second rapid identical submission flagged with duplicatePrevented: true");
        assert(secondSub.id === firstSub.id, "10.3", "Existing record returned idempotently");
        // =========================================================================
        // TEST 11: Direct PostgreSQL Persistence & Index Verification
        // =========================================================================
        console.log("\n--- TEST 11: Direct PostgreSQL Persistence & Indexes ---");
        const dbRows = await client.query(`
      SELECT id, tenant_id, company_id, plant_id, processing_batch_id, processing_batch_step_id,
             employee_id, started_at, ended_at, actual_duration, duration_unit, activity_role, status, notes, recorded_by
      FROM public.batch_labour_records
      WHERE processing_batch_id = $1
      ORDER BY created_at ASC;
    `, [batch.id]);
        assert(dbRows.rows.length >= 6, "11.1", `All records persist in public.batch_labour_records (found ${dbRows.rows.length} rows)`);
        assert(dbRows.rows.some((r) => r.employee_id === emp1.id), "11.2", "emp1 reference persisted in PostgreSQL");
        assert(dbRows.rows.some((r) => r.employee_id === emp2.id && r.processing_batch_step_id === null), "11.3", "Nullable step ID persisted correctly for batch-level labour");
        assert(dbRows.rows.every((r) => r.duration_unit === "MINUTES"), "11.4", "All records persisted with duration_unit = 'MINUTES'");
        assert(dbRows.rows.every((r) => typeof Number(r.actual_duration) === "number" && Number(r.actual_duration) > 0), "11.5", "actual_duration persisted as positive numeric value");
        // Verify database indexes
        const indexRes = await client.query(`
      SELECT indexname FROM pg_indexes 
      WHERE tablename = 'batch_labour_records';
    `);
        const indexNames = indexRes.rows.map((r) => r.indexname);
        assert(indexNames.includes("idx_batch_labour_batch"), "11.6", "idx_batch_labour_batch index exists");
        assert(indexNames.includes("idx_batch_labour_step"), "11.7", "idx_batch_labour_step index exists");
        assert(indexNames.includes("idx_batch_labour_employee"), "11.8", "idx_batch_labour_employee index exists");
        assert(indexNames.includes("idx_batch_labour_tenant"), "11.9", "idx_batch_labour_tenant index exists");
        // =========================================================================
        // TEST 12: Query via getBatchLabour & Batch Number Alias
        // =========================================================================
        console.log("\n--- TEST 12: getBatchLabour & Batch Number Alias ---");
        const getRes = await production_service_1.productionService.getBatchLabour(tenantId, batch.id);
        assert(getRes.success === true, "12.1", "getBatchLabour succeeded");
        assert(getRes.batchNumber === batch.batch_number, "12.2", "Returned correct batch number");
        assert(Array.isArray(getRes.records) && getRes.records.length >= 6, "12.3", "Enriched records returned with employee details");
        assert(getRes.records[0].employeeName !== undefined, "12.4", "Record contains enriched employeeName");
        assert(getRes.records[0].employeeCode !== undefined, "12.5", "Record contains enriched employeeCode");
        assert(Array.isArray(getRes.availableEmployees) && getRes.availableEmployees.length >= 2, "12.6", "availableEmployees list contains active staff");
        assert(getRes.availableEmployees.every((e) => e.plantId === plantId && e.isAvailable === true), "12.7", "availableEmployees only lists available staff for this plant");
        assert(Array.isArray(getRes.steps) && getRes.steps.length === 2, "12.8", "Batch steps returned for UI selector");
        // Query by batch_number alias
        const getByNumRes = await production_service_1.productionService.getBatchLabour(tenantId, batch.batch_number);
        assert(getByNumRes.batchId === batch.id, "12.9", "Lookup by batch_number string alias succeeds");
        // =========================================================================
        // TEST 13: Non-interference & Regression Testing (Tasks 27, 28, 29, 30)
        // =========================================================================
        console.log("\n--- TEST 13: Tasks 27, 28, 29, 30 Regression Verification ---");
        // 1. Task 27 Processing Time check
        const timesRes = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batch.id);
        assert(timesRes !== undefined, "13.1", "Task 27 getBatchProcessingTimes works seamlessly");
        // 2. Task 28 Yield Recording check
        const yieldRec = await production_service_1.productionService.recordBatchYield(tenantId, batch.id, {
            actualInputQuantity: 700,
            actualGoodOutputQuantity: 665,
            inputUom: "KG",
            outputUom: "KG",
            expectedYieldPercent: 95.0,
            notes: "Post-labour test yield"
        }, { userId: "usr-lead-1", role: "production_lead", companyId, plantId });
        assert(yieldRec.yieldPercent === 95.0, "13.2", "Task 28 recordBatchYield works seamlessly (95.0% yield)");
        // 3. Task 29 Scrap / Loss Recording check
        const scrapRec = await production_service_1.productionService.recordBatchScrapLoss(tenantId, batch.id, {
            processingBatchStepId: step1.id,
            lossCategory: "Trimming & Cutting Loss",
            quantity: 15.0,
            uom: "KG",
            reason: "Excess Fat / Bone Trim"
        }, { userId: "usr-op-1", role: "operator", companyId, plantId });
        assert(scrapRec.success === true, "13.3", "Task 29 recordBatchScrapLoss works seamlessly");
        // 4. Task 30 Equipment Usage check
        const mixerAsset = (await client.query(`
      INSERT INTO public.assets (
        id, tenant_id, plant_id, asset_code, name, type, criticality, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-MIX-LBR-${rnd}', 'Industrial Vacuum Mixer', 'MIXER', 'HIGH', 'OPERATIONAL'
      ) RETURNING id;
    `, [tenantId, plantId])).rows[0];
        const equipRec = await production_service_1.productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
            processingBatchStepId: step1.id,
            equipmentId: mixerAsset.id,
            startedAt: "2026-10-13T08:00:00.000Z",
            endedAt: "2026-10-13T09:30:00.000Z"
        }, operatorCtx);
        assert(equipRec.success === true && equipRec.actualDuration === 90, "13.4", "Task 30 recordBatchEquipmentUsage works seamlessly");
        // 5. Strict Scope check: Zero unwanted tables created, zero inventory deductions
        const invDeductions = await client.query(`
      SELECT COUNT(*)::int as count FROM public.inventory_transactions 
      WHERE reference_id = $1::text;
    `, [batch.id]);
        assert(invDeductions.rows[0].count === 0, "13.5", "Strict Scope: Zero inventory deductions");
        console.log("\n================================================================================");
        console.log(`   TASK 31 TEST SUITE SUMMARY: ${passedTests} / ${totalTests} TESTS PASSED`);
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
    }
}
runTask31Tests()
    .then(() => {
    console.log("Task 31 test suite completed successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 31 test suite failed with error:", err);
    process.exit(1);
});
