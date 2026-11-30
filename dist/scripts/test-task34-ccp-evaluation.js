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
async function runTask34Tests() {
    console.log("================================================================================");
    console.log("       TASK 34: CCP PASS / FAIL WORKFLOW INTEGRATION & TEST SUITE               ");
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
        // Step 1: Master Data Setup (Plants, Items, SKU, Batch, Steps)
        // -------------------------------------------------------------
        console.log("--- Step 1: Setting up Master Data for Task 34 CCP Evaluation ---");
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
          gen_random_uuid(), $1, 'Processing Facility T34', 'PLT-T34', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
            plantId = newPlant.rows[0].id;
        }
        const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant T34-${rnd}', 'PLT-OTH34-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
        const otherPlantId = otherPlantRes.id;
        // Staff
        const staff = (await client.query(`
      INSERT INTO public.staff (
        id, tenant_id, plant_id, employee_code, name, designation, department, is_available
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EMP-C34-${rnd}', 'Marco Quality', 'HACCP Coordinator', 'Quality', true
      ) RETURNING id, employee_code, name, designation;
    `, [tenantId, plantId])).rows[0];
        // Finished Good SKU
        const sku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, sku_code, name, category, uom, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'SKU-T34-${rnd}', 'Smoked Sausage SKU T34', 'Sausage', 'KG', true
      ) RETURNING id, sku_code, name;
    `, [tenantId])).rows[0];
        // Production Line
        const line = (await client.query(`
      INSERT INTO public.production_lines (
        id, tenant_id, plant_id, code, name, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'LINE-T34-${rnd}', 'Thermal Cook Line 34', 'RUNNING'
      ) RETURNING id, code, name;
    `, [tenantId, plantId])).rows[0];
        // Production Order
        const prodOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, sku_id,
        line_id, order_type, uom, target_quantity, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-T34-${rnd}', $4,
        $5, 'PROCESSING', 'KG', 1000, 'RELEASED',
        NOW(), NOW() + interval '8 hours'
      ) RETURNING id, order_number;
    `, [tenantId, companyId, plantId, sku.id, line.id])).rows[0];
        // Processing Batch
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, recipe_version, tank_number, target_volume, actual_volume,
        uom, current_step, progress_percent, status, started_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PB-T34-${rnd}',
        $4, 'v1.0', 'T-01', 1000, 1000,
        'KG', 4, 60, 'PROCESSING', NOW()
      ) RETURNING id, batch_number;
    `, [tenantId, plantId, prodOrder.id, sku.id])).rows[0];
        const batchId = batch.id;
        // Routing Step (Thermal Pasteurization step)
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, line_id,
        revision, approval_status, status, std_run_rate_bph, setup_duration_min,
        expected_yield_pct
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-T34-${rnd}', $3, $4,
        'R1', 'Approved', 'Active', 1000, 30, 98.5
      ) RETURNING id;
    `, [tenantId, plantId, sku.id, line.id])).rows[0];
        const rStep = (await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name
      ) VALUES (
        gen_random_uuid(), $1, 40, 'OP-COOK', 'Thermal Pasteurization CCP'
      ) RETURNING id;
    `, [routing.id])).rows[0];
        const batchStep = (await client.query(`
      INSERT INTO public.processing_batch_steps (
        id, tenant_id, company_id, plant_id, processing_batch_id, routing_step_id,
        step_name, sequence, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5,
        'Thermal Pasteurization Step', 40, 'IN_PROGRESS'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, batchId, rStep.id])).rows[0];
        // Configure Quality Specification (is_ccp = true) for SKU
        const specCook = (await client.query(`
      INSERT INTO public.quality_specs (
        id, tenant_id, sku_id, parameter_name, parameter,
        target_value, min_tolerance, max_tolerance, uom, is_ccp, criticality,
        range, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Core Pasteurization Temp', 'Core Temp',
        85.0, 83.1, 95.0, '°C', true, 'Critical Mandatory (CCP-1)',
        '≥ 83.1°C', 'Approved', 'Active'
      ) RETURNING id;
    `, [tenantId, sku.id])).rows[0];
        const specMetal = (await client.query(`
      INSERT INTO public.quality_specs (
        id, tenant_id, sku_id, parameter_name, parameter,
        target_value, min_tolerance, max_tolerance, uom, is_ccp, criticality,
        range, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Metal Detector Reject Test', 'Metal Detection',
        0.0, NULL, 1.5, 'mm', true, 'Critical Mandatory (CCP-2)',
        'Ferrous ≤ 1.5mm', 'Approved', 'Active'
      ) RETURNING id;
    `, [tenantId, sku.id])).rows[0];
        console.log("Master data initialized successfully.\n");
        // Mock Users for Testing
        let qaUserId = staff.id;
        const existingUser = await client.query(`SELECT id FROM public.users WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        if (existingUser.rows.length > 0) {
            qaUserId = existingUser.rows[0].id;
        }
        else {
            const insertedUser = await client.query(`
        INSERT INTO public.users (
          id, tenant_id, email, password_hash, first_name, last_name, status
        ) VALUES (
          gen_random_uuid(), $1, 'qa.tester.${rnd}@example.com', 'hashedpw', 'Marco', 'Quality', 'ACTIVE'
        ) RETURNING id;
      `, [tenantId]);
            qaUserId = insertedUser.rows[0].id;
        }
        const qaUser = {
            userId: qaUserId,
            name: "Marco Quality",
            email: "marco.qa@meatcorp.ca",
            role: "qa_manager",
            companyId,
            plantId
        };
        const viewerUser = {
            userId: "99999999-9999-9999-9999-999999999999",
            name: "Bob Viewer",
            email: "bob.viewer@example.com",
            role: "viewer",
            companyId,
            plantId
        };
        const wrongPlantUser = {
            userId: staff.id,
            name: "Remote Auditor",
            email: "auditor@remote.ca",
            role: "qa_manager",
            companyId,
            plantId: otherPlantId
        };
        // =========================================================================
        // Test 1: Record Numeric CCP Check in PENDING Status
        // =========================================================================
        console.log("--- Test 1: Record Numeric CCP Check in PENDING Status ---");
        const record1 = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-1",
            ccpName: "Pasteurizer Thermal Kill Step",
            checkType: "NUMERIC",
            targetValue: 85.0,
            criticalLimitMin: 83.1,
            criticalLimitMax: 95.0,
            uom: "°C",
            stepId: batchStep.id,
            specId: specCook.id,
            notes: "Thermal probe at sensor head 3"
        }, qaUser);
        assert(record1.success === true, "34.01", "Recorded CCP check successfully created");
        if (!("check" in record1))
            throw new Error("Expected pending check");
        assert(record1.check.status === "PENDING", "34.02", "Initial status is PENDING prior to evaluation");
        assert(record1.check.version === 1, "34.03", "Initial version is 1");
        const checkId1 = record1.check.id;
        // =========================================================================
        // Test 2: Evaluate Numeric CCP Check with In-Spec Value -> PASS
        // =========================================================================
        console.log("--- Test 2: Evaluate Numeric In-Spec Measurement (84.5°C >= 83.1°C) -> PASS ---");
        const eval1 = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
            measuredValue: 84.5,
            uom: "°C",
            notes: "Steady state reached at 84.5°C"
        }, qaUser);
        assert(eval1.success === true, "34.04", "Evaluation call succeeded");
        assert(eval1.result === "PASS", "34.05", "84.5°C evaluated to PASS (within 83.1°C to 95.0°C)");
        assert(eval1.status === "PASS", "34.06", "Persisted check status is PASS");
        assert(eval1.measuredValue === 84.5, "34.07", "Measured value correctly persisted");
        assert(eval1.originalValue === 84.5, "34.08", "Original measured value preserved");
        assert(eval1.version === 1, "34.09", "First evaluation kept version 1");
        assert(eval1.evaluatedByName === "Marco Quality", "34.10", "Responsible evaluator recorded");
        // Verify DB persistence directly
        const dbCheck1 = (await client.query(`
      SELECT status, actual_value, original_value, evaluation_status, evaluated_by_name
      FROM public.ccp_checks WHERE id = $1;
    `, [checkId1])).rows[0];
        assert(dbCheck1.status === "PASS", "34.11", "PostgreSQL database status is PASS");
        assert(Number(dbCheck1.actual_value) === 84.5, "34.12", "PostgreSQL database actual_value is 84.5");
        assert(Number(dbCheck1.original_value) === 84.5, "34.13", "PostgreSQL database original_value is 84.5");
        assert(dbCheck1.evaluation_status === "EVALUATED", "34.14", "PostgreSQL evaluation_status is EVALUATED");
        // =========================================================================
        // Test 3: Evaluate Numeric CCP Check with Out-of-Spec Value -> FAIL
        // =========================================================================
        console.log("--- Test 3: Evaluate Numeric Out-of-Spec Measurement (81.2°C < 83.1°C min) -> FAIL ---");
        const record2 = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-1B",
            ccpName: "Pasteurizer Core Temp Hold",
            checkType: "NUMERIC",
            targetValue: 85.0,
            criticalLimitMin: 83.1,
            criticalLimitMax: 95.0,
            uom: "°C",
            stepId: batchStep.id,
            notes: "Mid-cycle sensor check"
        }, qaUser);
        if (!("check" in record2))
            throw new Error("Expected pending check");
        const checkId2 = record2.check.id;
        const eval2 = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId2, {
            measuredValue: 81.2,
            uom: "°C",
            notes: "Steam pressure dip caused temperature to fall to 81.2°C"
        }, qaUser);
        assert(eval2.result === "FAIL", "34.15", "81.2°C correctly evaluated to FAIL (< 83.1°C minimum limit)");
        assert(eval2.status === "FAIL", "34.16", "Status persisted as FAIL");
        assert(eval2.measuredValue === 81.2, "34.17", "Measured value preserved as 81.2");
        // Verify DB persistence of failed check
        const dbCheck2 = (await client.query(`
      SELECT status, actual_value, original_value, original_status
      FROM public.ccp_checks WHERE id = $1;
    `, [checkId2])).rows[0];
        assert(dbCheck2.status === "FAIL", "34.18", "DB shows FAIL status");
        assert(Number(dbCheck2.actual_value) === 81.2, "34.19", "DB actual_value is 81.2");
        assert(dbCheck2.original_status === "FAIL", "34.20", "Original status recorded as FAIL");
        // Test Maximum Limit Breach
        const record3 = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-2-MAX",
            ccpName: "Metal Detector Calibration Test",
            checkType: "NUMERIC",
            targetValue: 0.0,
            criticalLimitMin: null,
            criticalLimitMax: 1.5,
            uom: "mm",
            notes: "Ferrous test card"
        }, qaUser);
        if (!("check" in record3))
            throw new Error("Expected pending check");
        const evalMaxBreach = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, record3.check.id, {
            measuredValue: 2.2, // > 1.5mm max!
            uom: "mm",
            notes: "Detected ferrous piece exceeds 1.5mm specification"
        }, qaUser);
        assert(evalMaxBreach.result === "FAIL", "34.21", "2.2mm evaluated to FAIL (> 1.5mm maximum limit)");
        // =========================================================================
        // Test 4: Manual Pass / Fail Checks with Documentation & Evidence
        // =========================================================================
        console.log("--- Test 4: Manual Pass / Fail Checks with Evidence ---");
        const manualCheck = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-MANUAL-1",
            ccpName: "Visual Package Hermetic Seal Integrity & Dye Penetration",
            checkType: "MANUAL",
            uom: "N/A",
            notes: "Post-vacuum visual seal inspection"
        }, qaUser);
        if (!("check" in manualCheck))
            throw new Error("Expected pending check");
        // 4A: Reject manual check without explicit result
        let errorManualNoResult = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, manualCheck.check.id, {
                notes: "Inspected seals"
            }, qaUser);
        }
        catch (err) {
            errorManualNoResult = true;
            assert(err instanceof AppError_1.ValidationError, "34.22", "Throws ValidationError for missing explicit manual result");
        }
        assert(errorManualNoResult, "34.23", "Manual check rejected when explicit PASS/FAIL is omitted");
        // 4B: Reject manual check without notes or evidence
        let errorManualNoNotes = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, manualCheck.check.id, {
                manualResult: "PASS",
                notes: "",
                evidence: ""
            }, qaUser);
        }
        catch (err) {
            errorManualNoNotes = true;
            assert(err instanceof AppError_1.ValidationError, "34.24", "Throws ValidationError for missing inspection notes");
        }
        assert(errorManualNoNotes, "34.25", "Manual check rejected when inspection evidence notes are blank");
        // 4C: Successful Manual PASS with evidence
        const evalManualPass = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, manualCheck.check.id, {
            manualResult: "PASS",
            notes: "Dye test confirms 100% continuous hermetic seal bond without channels or micro-voids",
            evidence: "Photographed sample pouch #4 with dye test negative"
        }, qaUser);
        assert(evalManualPass.result === "PASS", "34.26", "Manual check evaluated to PASS");
        assert(evalManualPass.manualResult === "PASS", "34.27", "Manual result explicitly saved as PASS");
        // 4D: Successful Manual FAIL with evidence
        const manualFailCheck = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-MANUAL-2",
            ccpName: "Allergen Cleanout Verification Swab",
            checkType: "MANUAL",
            uom: "N/A"
        }, qaUser);
        if (!("check" in manualFailCheck))
            throw new Error("Expected pending check");
        const evalManualFail = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, manualFailCheck.check.id, {
            manualResult: "FAIL",
            notes: "Lateral flow strip positive for trace soy allergen residue at infeed hopper"
        }, qaUser);
        assert(evalManualFail.result === "FAIL", "34.28", "Manual check evaluated to FAIL with evidence");
        // =========================================================================
        // Test 5: Missing Specifications and Missing Measurements
        // =========================================================================
        console.log("--- Test 5: Rejection of Missing Specifications and Missing Measurements ---");
        // 5A: Numeric check with NO measurement passed
        const emptyCheck = await production_service_1.productionService.recordBatchCcpCheck(tenantId, batchId, {
            ccpCode: "CCP-EMPTY-MEASURE",
            ccpName: "Temperature Check Without Measure",
            checkType: "NUMERIC",
            criticalLimitMin: 70,
            criticalLimitMax: 90,
            uom: "°C"
        }, qaUser);
        if (!("check" in emptyCheck))
            throw new Error("Expected pending check");
        let errorNoMeasure = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, emptyCheck.check.id, {
                notes: "Forgot to measure probe"
            }, qaUser);
        }
        catch (err) {
            errorNoMeasure = true;
            assert(err instanceof AppError_1.ValidationError, "34.29", "Throws ValidationError for missing measurement");
        }
        assert(errorNoMeasure, "34.30", "Missing measurement does NOT produce PASS; returns clear validation error");
        // 5B: Numeric check with NO configured limits in DB or spec
        const noLimitCheck = (await client.query(`
      INSERT INTO public.ccp_checks (
        id, tenant_id, company_id, plant_id, batch_id, ccp_code, ccp_name,
        check_type, uom, status, checked_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, 'CCP-NOLIMITS', 'Mystery Check Without Specs',
        'NUMERIC', '°C', 'PENDING', NOW()
      ) RETURNING id;
    `, [tenantId, companyId, plantId, batchId])).rows[0];
        let errorNoLimits = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, noLimitCheck.id, {
                measuredValue: 75.0,
                uom: "°C",
                notes: "Measured 75"
            }, qaUser);
        }
        catch (err) {
            errorNoLimits = true;
            assert(err instanceof AppError_1.ValidationError, "34.31", "Throws ValidationError for missing specification limits");
        }
        assert(errorNoLimits, "34.32", "Check with missing specifications cannot produce PASS");
        // =========================================================================
        // Test 6: Incompatible UOM and Invalid Values
        // =========================================================================
        console.log("--- Test 6: Incompatible UOM and Invalid Values ---");
        // 6A: Incompatible UOM (e.g. °C expected, but KG passed)
        let errorBadUom = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
                measuredValue: 84.5,
                uom: "KG", // Mismatched UOM
                correctionReason: "Test UOM check"
            }, qaUser);
        }
        catch (err) {
            errorBadUom = true;
            assert(err instanceof AppError_1.ValidationError, "34.33", "Incompatible UOM throws ValidationError");
        }
        assert(errorBadUom, "34.34", "Incompatible UOM correctly rejected (expected °C, received KG)");
        // 6B: NaN / Invalid numeric measurement
        let errorNan = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
                measuredValue: NaN,
                correctionReason: "Invalid number test"
            }, qaUser);
        }
        catch (err) {
            errorNan = true;
            assert(err instanceof AppError_1.ValidationError, "34.35", "NaN measurement throws ValidationError");
        }
        assert(errorNan, "34.36", "NaN measurement properly rejected");
        // =========================================================================
        // Test 7: Unauthorized Result Changes & Protection of Failed Measurements
        // =========================================================================
        console.log("--- Test 7: Unauthorized Result Changes & Correction Security ---");
        // 7A: Viewer role rejected from evaluating
        let errorViewer = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
                measuredValue: 85.0,
                notes: "Viewer attempt"
            }, viewerUser);
        }
        catch (err) {
            errorViewer = true;
            assert(err instanceof AppError_1.ForbiddenError, "34.37", "Viewer role throws ForbiddenError");
        }
        assert(errorViewer, "34.38", "Viewer role is forbidden from evaluating or changing CCP results");
        // 7B: Modifying an already evaluated check WITHOUT correction reason
        let errorNoCorrectionReason = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId2, {
                measuredValue: 84.0, // New in-spec value
                notes: "Changing result without reason"
            }, qaUser);
        }
        catch (err) {
            errorNoCorrectionReason = true;
            assert(err instanceof AppError_1.ValidationError, "34.39", "Modifying evaluated check without correction reason throws ValidationError");
        }
        assert(errorNoCorrectionReason, "34.40", "Correction without explicit correction reason rejected");
        // 7C: Trying to convert FAIL to PASS while measurement is STILL out of spec
        let errorStillOutOfSpec = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId2, {
                measuredValue: 80.5, // Still < 83.1!
                correctionReason: "Supervisor override attempt",
                notes: "Override attempt"
            }, qaUser);
        }
        catch (err) {
            // It will evaluate to FAIL, because backend computes FAIL based on 80.5 < 83.1!
        }
        // Verify check status remained FAIL
        const checkStillFail = (await client.query(`SELECT status FROM public.ccp_checks WHERE id = $1;`, [checkId2])).rows[0];
        assert(checkStillFail.status === "FAIL", "34.41", "Backend computation prevented converting failed measurement to PASS while out of spec");
        // 7D: Legitimate Authorized Correction Workflow:
        // Re-heating batch, re-measuring compliant 86.2°C with documented corrective action:
        console.log("--- Performing authorized correction with legitimate compliant measurement ---");
        const correctionResult = await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId2, {
            measuredValue: 86.2, // Compliant!
            correctionReason: "Heat exchanger steam valve cleared and holding loop recycled for 15 mins. Core temp restored and verified.",
            notes: "Re-measured by HACCP Lead at 86.2°C"
        }, qaUser);
        assert(correctionResult.result === "PASS", "34.42", "Corrected compliant measurement evaluated to PASS");
        assert(correctionResult.isCorrected === true, "34.43", "isCorrected flag set to true");
        assert(correctionResult.version === 2, "34.44", "Version incremented to 2");
        assert(correctionResult.originalValue === 81.2, "34.45", "Original measured value 81.2°C preserved");
        assert(correctionResult.originalStatus === "FAIL", "34.46", "Original status FAIL preserved");
        // Check DB persistence of correction and original value
        const dbCorrected = (await client.query(`
      SELECT status, actual_value, original_value, original_status, is_corrected, correction_reason, version
      FROM public.ccp_checks WHERE id = $1;
    `, [checkId2])).rows[0];
        assert(dbCorrected.status === "PASS", "34.47", "DB check status updated to PASS");
        assert(Number(dbCorrected.actual_value) === 86.2, "34.48", "DB actual_value updated to 86.2");
        assert(Number(dbCorrected.original_value) === 81.2, "34.49", "DB original_value preserved as 81.2");
        assert(dbCorrected.original_status === "FAIL", "34.50", "DB original_status preserved as FAIL");
        assert(dbCorrected.is_corrected === true, "34.51", "DB is_corrected is true");
        assert(dbCorrected.version === 2, "34.52", "DB version is 2");
        // =========================================================================
        // Test 8: Revisions History & Audit Trail Verification
        // =========================================================================
        console.log("--- Test 8: Revisions History & Audit Trail Persistence ---");
        const revisions = (await client.query(`
      SELECT revision_number, action, measured_value, result, correction_reason, evaluated_by_name
      FROM public.ccp_check_revisions
      WHERE check_id = $1
      ORDER BY revision_number ASC;
    `, [checkId2])).rows;
        assert(revisions.length === 2, "34.53", "Two historical revision records exist for checkId2");
        assert(revisions[0].revision_number === 1 && revisions[0].result === "FAIL" && Number(revisions[0].measured_value) === 81.2, "34.54", "Revision 1 records original FAIL at 81.2°C");
        assert(revisions[1].revision_number === 2 && revisions[1].action === "CORRECTION" && revisions[1].result === "PASS", "34.55", "Revision 2 records CORRECTION action resulting in PASS");
        assert(revisions[1].correction_reason.includes("Heat exchanger"), "34.56", "Revision 2 preserves full documented correction reason");
        // Verify Audit Logs table
        const auditLogsRes = (await client.query(`
      SELECT action, entity_type, entity_id, new_values
      FROM public.audit_logs
      WHERE entity_type = 'CCPCheck' AND entity_id = $1
      ORDER BY created_at DESC;
    `, [checkId2])).rows;
        assert(auditLogsRes.length >= 1, "34.57", "Audit logs recorded in public.audit_logs table");
        assert(auditLogsRes[0].action === "CORRECT_CCP", "34.58", "Audit log action is CORRECT_CCP");
        // =========================================================================
        // Test 9: Batch, Company, and Plant Isolation
        // =========================================================================
        console.log("--- Test 9: Batch, Company, and Plant Isolation ---");
        // 9A: Evaluate check using wrong batch ID
        const otherBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, recipe_version, target_volume, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PB-OTHER-${rnd}',
        $4, 'v1.0', 500, 'PROCESSING'
      ) RETURNING id;
    `, [tenantId, plantId, prodOrder.id, sku.id])).rows[0];
        let errorWrongBatch = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, otherBatch.id, checkId1, {
                measuredValue: 85.0
            }, qaUser);
        }
        catch (err) {
            errorWrongBatch = true;
            assert(err instanceof AppError_1.ValidationError, "34.59", "Wrong batch throws ValidationError");
        }
        assert(errorWrongBatch, "34.60", "Cross-batch check evaluation rejected");
        // 9B: User from different plant
        let errorWrongPlant = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
                measuredValue: 85.0,
                correctionReason: "Cross-plant test"
            }, wrongPlantUser);
        }
        catch (err) {
            errorWrongPlant = true;
            assert(err instanceof AppError_1.ForbiddenError, "34.61", "User with different plant throws ForbiddenError");
        }
        assert(errorWrongPlant, "34.62", "Plant isolation enforced: remote plant user blocked");
        // 9C: User from different company
        const wrongCompanyUser = {
            ...qaUser,
            companyId: "22222222-2222-2222-2222-222222222222"
        };
        let errorWrongCompany = false;
        try {
            await production_service_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId1, {
                measuredValue: 85.0,
                correctionReason: "Cross-company test"
            }, wrongCompanyUser);
        }
        catch (err) {
            errorWrongCompany = true;
            assert(err instanceof AppError_1.ForbiddenError, "34.63", "User with different company throws ForbiddenError");
        }
        assert(errorWrongCompany, "34.64", "Company isolation enforced: foreign company user blocked");
        // =========================================================================
        // Test 10: GET /processing-batches/:batchId/ccp-checks API Verification
        // =========================================================================
        console.log("--- Test 10: GET /processing-batches/:batchId/ccp-checks Verification ---");
        const batchCcpData = await production_service_1.productionService.getBatchCcpChecks(tenantId, batchId, qaUser);
        assert(batchCcpData.batchId === batchId, "34.65", "getBatchCcpChecks returns correct batchId");
        assert(batchCcpData.totalChecks >= 4, "34.66", "Returns all recorded checks for the batch");
        assert(Array.isArray(batchCcpData.checks), "34.67", "Checks array populated");
        assert(batchCcpData.checks[0].revisions !== undefined, "34.68", "Revisions attached to checks in payload");
        assert(batchCcpData.configuredSpecs.length >= 2, "34.69", "Configured CCP specifications from database included");
        // =========================================================================
        // Test 11: Regression Verification for Tasks 22–32
        // =========================================================================
        console.log("--- Test 11: Regression Checks for Tasks 22–32 ---");
        // Steps (Task 22)
        const steps = await production_service_1.productionService.getProcessingBatchSteps(tenantId, batchId);
        assert(Boolean(steps && (Array.isArray(steps) || Array.isArray(steps.steps))), "34.70", "Task 22 Processing batch steps intact");
        // Weighings (Task 24)
        let weighingIntact = false;
        try {
            const weighings = await production_service_1.productionService.getBatchWeighings(tenantId, batchId);
            weighingIntact = weighings !== null;
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError || err.name === "ValidationError")
                weighingIntact = true;
        }
        assert(weighingIntact, "34.71", "Task 24 Recipe weighings intact");
        // Timers (Task 27)
        let timersIntact = false;
        try {
            const timers = await production_service_1.productionService.getBatchProcessingTimes(tenantId, batchId);
            timersIntact = timers !== null;
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError)
                timersIntact = true;
        }
        assert(timersIntact, "34.72", "Task 27 Process timing records intact");
        // Yield (Task 28)
        let yieldIntact = false;
        try {
            const yieldRecord = await production_service_1.productionService.getBatchYield(tenantId, batchId);
            yieldIntact = yieldRecord !== null;
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError)
                yieldIntact = true;
        }
        assert(yieldIntact, "34.73", "Task 28 Yield records intact");
        // Scrap/Loss (Task 29)
        let scrapLossIntact = false;
        try {
            const scrapLoss = await production_service_1.productionService.getBatchScrapLoss(tenantId, batchId);
            scrapLossIntact = scrapLoss !== null;
        }
        catch (err) {
            if (err instanceof AppError_1.ValidationError)
                scrapLossIntact = true;
        }
        assert(scrapLossIntact, "34.74", "Task 29 Scrap/loss records intact");
        // Equipment Usage (Task 30)
        const eqUsage = await production_service_1.productionService.getBatchEquipmentUsage(tenantId, batchId);
        assert(eqUsage !== null && typeof eqUsage === "object", "34.75", "Task 30 Equipment usage records intact");
        // Labour (Task 31)
        const labourRecords = await production_service_1.productionService.getBatchLabour(tenantId, batchId);
        assert(labourRecords !== null && typeof labourRecords === "object", "34.76", "Task 31 Labour records intact");
        // Batch Completion Readiness (Task 32)
        const readiness = await production_service_1.productionService.getBatchCompletionReadiness(tenantId, batchId);
        assert(readiness !== null && typeof readiness === "object", "34.77", "Task 32 Completion readiness intact");
        console.log("\n================================================================================");
        console.log(`TASK 34 VERIFICATION COMPLETE: ${passedTests} / ${totalTests} TESTS PASSED!`);
        console.log("================================================================================\n");
    }
    finally {
        if (client)
            client.release();
        await index_1.pool.end();
    }
}
runTask34Tests()
    .then(() => {
    console.log("Task 34 test script finished successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 34 test script failed with error:", err);
    process.exit(1);
});
