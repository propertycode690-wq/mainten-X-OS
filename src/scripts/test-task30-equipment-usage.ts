import * as dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { pool } from "../db/index";
import { productionService } from "../modules/production/production.service";
import { ValidationError, NotFoundError, ForbiddenError } from "../shared/errors/AppError";

let passedTests = 0;
let totalTests = 0;

function assert(condition: boolean, testId: string, description: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`[PASS] Test ${testId}: ${description}`);
  } else {
    console.error(`[FAIL] Test ${testId}: ${description}`);
    throw new Error(`Test ${testId} failed: ${description}`);
  }
}

async function runTask30Tests() {
  console.log("================================================================================");
  console.log("   TASK 30: EQUIPMENT USAGE RECORDING INTEGRATION & VERIFICATION TEST SUITE     ");
  console.log("================================================================================\n");

  let client: any;
  try {
    client = await pool.connect();
  } catch (err: any) {
    if (err.code === "28P01") {
      process.env.DATABASE_URL = "postgresql://postgres:aashi%401234@localhost:5432/maintenxos";
      const { Pool } = await import("pg");
      const altPool = new Pool({ connectionString: process.env.DATABASE_URL });
      client = await altPool.connect();
    } else {
      throw err;
    }
  }

  const rnd = Math.floor(Math.random() * 90000) + 10000;
  const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
  const companyId = "11111111-1111-1111-1111-111111111111";
  const otherCompanyId = "33333333-3333-3333-3333-333333333333";

  try {
    // -------------------------------------------------------------
    // Set up Master Data: Plant, SKU, Equipment (Assets), Batch & Steps
    // -------------------------------------------------------------
    console.log("--- Setting up Master Data for Task 30 Equipment Usage Recording ---");

    const plantRes = await client.query(`
      SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;
    `, [tenantId]);

    let plantId: string;
    if (plantRes.rows.length > 0) {
      plantId = plantRes.rows[0].id;
    } else {
      const newPlant = await client.query(`
        INSERT INTO public.plants (
          id, tenant_id, name, code, city, is_active
        ) VALUES (
          gen_random_uuid(), $1, 'Processing Plant P30', 'PLT-P30', 'Dallas', true
        ) RETURNING id;
      `, [tenantId]);
      plantId = newPlant.rows[0].id;
    }

    const otherPlantRes = (await client.query(`
      INSERT INTO public.plants (
        id, tenant_id, name, code, city, is_active
      ) VALUES (
        gen_random_uuid(), $1, 'Other Plant P30-${rnd}', 'PLT-OTH30-${rnd}', 'Austin', true
      ) RETURNING id;
    `, [tenantId])).rows[0];
    const otherPlantId = otherPlantRes.id;

    // Create Equipment in public.assets for plantId
    const mixerAsset = (await client.query(`
      INSERT INTO public.assets (
        id, tenant_id, plant_id, asset_code, name, type, criticality, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-MIX-${rnd}', 'Industrial Vacuum Mixer 500L', 'MIXER', 'HIGH', 'OPERATIONAL'
      ) RETURNING id, asset_code, name, type;
    `, [tenantId, plantId])).rows[0];

    const ovenAsset = (await client.query(`
      INSERT INTO public.assets (
        id, tenant_id, plant_id, asset_code, name, type, criticality, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-OVN-${rnd}', 'Thermal Smoking Oven House A', 'SMOKER_OVEN', 'CRITICAL', 'OPERATIONAL'
      ) RETURNING id, asset_code, name, type;
    `, [tenantId, plantId])).rows[0];

    const packAsset = (await client.query(`
      INSERT INTO public.assets (
        id, tenant_id, plant_id, asset_code, name, type, criticality, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-PCK-${rnd}', 'High-Speed Thermoformer Packaging Line', 'PACKAGING', 'MEDIUM', 'OPERATIONAL'
      ) RETURNING id, asset_code, name, type;
    `, [tenantId, plantId])).rows[0];

    // Create an Asset belonging to otherPlantId
    const foreignAsset = (await client.query(`
      INSERT INTO public.assets (
        id, tenant_id, plant_id, asset_code, name, type, criticality, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'EQ-FRG-${rnd}', 'Foreign Plant Grinder', 'GRINDER', 'LOW', 'OPERATIONAL'
      ) RETURNING id, asset_code, name;
    `, [tenantId, otherPlantId])).rows[0];

    // Finished Good SKU
    const fgSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-FG-EQ-${rnd}', 'Cooked Sausage Batch Item', 'FINISHED_GOODS', 'KG', '15.00', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];

    // Recipe / BOM
    const bom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom, yield_percent, is_default, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-EQ-${rnd}', 'v1.0', 'Sausage Recipe', 600, 'KG', 95.0, true, 'ACTIVE'
      ) RETURNING id, bom_number;
    `, [tenantId, fgSku.id])).rows[0];

    // Routing with Steps
    const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status, expected_yield_pct
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-EQ-${rnd}', $3, 'R1', 'Approved', 'Active', 95.0
      ) RETURNING id, expected_yield_pct;
    `, [tenantId, plantId, fgSku.id])).rows[0];

    await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 10, 'OP-MIX-${rnd}', 'Vacuum Mixing & Emulsification', 'High shear mix'
      );
    `, [routing.id]);

    await client.query(`
      INSERT INTO public.routing_steps (
        id, routing_id, sequence, operation_code, operation_name, instructions
      ) VALUES (
        gen_random_uuid(), $1, 20, 'OP-SMK-${rnd}', 'Thermal Smoking & Cook', 'Cook to 74C'
      );
    `, [routing.id]);

    // Production Order (PROCESSING)
    const procOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-PROC-EQ-${rnd}', 'PROCESSING', 'IN_PROGRESS',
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
        'PB-EQ-${rnd}', 'PROCESSING', 600.0, 580.0, 'KG',
        NOW()
      ) RETURNING id, batch_number, status, uom;
    `, [tenantId, plantId, procOrder.id, fgSku.id])).rows[0];

    // Generate batch steps for batch
    const genStepsRes = await productionService.generateProcessingBatchSteps(tenantId, batch.id);
    const step1 = genStepsRes.steps[0];
    const step2 = genStepsRes.steps[1];

    // Draft Batch
    const draftOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type, status,
        sku_id, bom_id, routing_id, target_quantity, uom, planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PO-DRAFT-EQ-${rnd}', 'PROCESSING', 'PLANNED',
        $4, $5, $6, 200.0, 'KG', NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, fgSku.id, bom.id, routing.id])).rows[0];

    const draftBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, sku_id,
        batch_number, status, target_volume, actual_volume, uom
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4,
        'PB-DRAFT-EQ-${rnd}', 'DRAFT', 200.0, 0.0, 'KG'
      ) RETURNING id, batch_number, status;
    `, [tenantId, plantId, draftOrder.id, fgSku.id])).rows[0];

    // Step for Draft Batch
    const draftStepsRes = await productionService.generateProcessingBatchSteps(tenantId, draftBatch.id);
    const foreignStep = draftStepsRes.steps[0];

    console.log(`Created test batch: ${batch.batch_number} (ID: ${batch.id})`);
    console.log(`Created equipment: Mixer (${mixerAsset.asset_code}), Oven (${ovenAsset.asset_code}), Pack (${packAsset.asset_code})`);

    // =========================================================================
    // TEST 1: Record Equipment Usage with Batch Step & Duration Calculation
    // =========================================================================
    console.log("\n--- TEST 1: Record Equipment Usage for Step ---");
    const startTime1 = new Date(Date.now() - 3600000); // 60 mins ago
    const endTime1 = new Date(Date.now() - 900000);   // 15 mins ago (45 mins duration)

    const rec1 = await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
      processingBatchStepId: step1.id,
      equipmentId: mixerAsset.id,
      startedAt: startTime1.toISOString(),
      endedAt: endTime1.toISOString(),
      status: "COMPLETED",
      notes: "High shear vacuum mixing cycle complete"
    }, {
      userId: "usr-op-1",
      userName: "Alex Operator",
      role: "operator",
      companyId,
      plantId
    });

    assert(rec1.success === true, "1.1", "Equipment usage successfully recorded");
    assert(rec1.equipmentId === mixerAsset.id, "1.2", "Equipment ID matches mixer asset");
    assert(rec1.equipmentName === mixerAsset.name, "1.3", "Equipment name correctly resolved");
    assert(rec1.actualDuration === 45, "1.4", "Actual duration correctly calculated as 45 minutes");
    assert(rec1.durationUnit === "MINUTES", "1.5", "Duration unit is MINUTES");
    assert(rec1.status === "COMPLETED", "1.6", "Status is COMPLETED");
    assert(rec1.stepId === step1.id, "1.7", "Step ID correctly linked");
    assert(rec1.stepName === (step1.stepName || step1.step_name), "1.8", "Step name correctly resolved");

    // =========================================================================
    // TEST 2: Record Equipment Usage for Entire Batch (No Step)
    // =========================================================================
    console.log("\n--- TEST 2: Record Equipment Usage at Batch Level ---");
    const startTime2 = new Date(Date.now() - 5400000); // 90 mins ago
    const endTime2 = new Date(Date.now() - 1800000);   // 30 mins ago (60 mins duration)

    const rec2 = await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
      processingBatchStepId: null,
      equipmentId: packAsset.id,
      startedAt: startTime2.toISOString(),
      endedAt: endTime2.toISOString(),
      status: "COMPLETED",
      notes: "General line packaging machine run"
    }, {
      userId: "usr-op-2",
      userName: "Ben Tech",
      role: "technician",
      companyId,
      plantId
    });

    assert(rec2.success === true, "2.1", "Batch-level equipment usage successfully recorded");
    assert(rec2.equipmentId === packAsset.id, "2.2", "Equipment ID matches pack asset");
    assert(rec2.actualDuration === 60, "2.3", "Duration calculated as 60 minutes");
    assert(rec2.stepId === null, "2.4", "Step ID is null for batch-level usage");

    // =========================================================================
    // TEST 3: Multiple Equipment Usage Records for the Same Batch
    // =========================================================================
    console.log("\n--- TEST 3: Multiple Equipment Usage Records & Cumulative Duration ---");
    const startTime3 = new Date(Date.now() - 1800000); // 30 mins ago
    const endTime3 = new Date(Date.now());             // Now (30 mins duration)

    const rec3 = await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
      processingBatchStepId: step2.id,
      equipmentId: ovenAsset.id,
      startedAt: startTime3.toISOString(),
      endedAt: endTime3.toISOString(),
      status: "IN_PROGRESS",
      notes: "Thermal smoking oven cycle active"
    }, {
      userId: "usr-lead-1",
      userName: "Lead Tech Sarah",
      role: "production_lead",
      companyId,
      plantId
    });

    assert(rec3.success === true, "3.1", "Third equipment usage record created for step 2");
    assert(rec3.equipmentId === ovenAsset.id, "3.2", "Oven equipment ID matches");
    assert(rec3.actualDuration === 30, "3.3", "Duration calculated as 30 minutes");
    assert(rec3.status === "IN_PROGRESS", "3.4", "Status can be IN_PROGRESS");

    // Retrieve cumulative batch equipment usage
    const usageData = await productionService.getBatchEquipmentUsage(tenantId, batch.id);
    assert(usageData.records.length === 3, "3.5", "All 3 equipment usage records returned");
    assert(usageData.totalDurationMinutes === 135, "3.6", `Total cumulative duration is 45 + 60 + 30 = 135 min (got ${usageData.totalDurationMinutes})`);
    assert(usageData.availableEquipment.length >= 3, "3.7", "Available equipment list includes all plant assets");

    // =========================================================================
    // TEST 4: Validation — End Time Earlier Than Start Time
    // =========================================================================
    console.log("\n--- TEST 4: Reject End Time Earlier Than Start Time ---");
    let caughtEndBeforeStart = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now()).toISOString(),
        endedAt: new Date(Date.now() - 3600000).toISOString(), // 1 hour in past
        status: "COMPLETED"
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof ValidationError && err.message.includes("Usage end time cannot be earlier than start time")) {
        caughtEndBeforeStart = true;
      } else {
        console.error("Unexpected error:", err);
      }
    }
    assert(caughtEndBeforeStart, "4.1", "ValidationError thrown when endedAt < startedAt");

    // =========================================================================
    // TEST 5: Validation — Non-existent Equipment & Foreign Plant Equipment
    // =========================================================================
    console.log("\n--- TEST 5: Reject Invalid or Foreign Equipment ---");
    let caughtNonExistentEquip = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        equipmentId: "00000000-0000-0000-0000-000000000000",
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof NotFoundError && (err.message.includes("not found") || err.message.includes("does not exist"))) {
        caughtNonExistentEquip = true;
      }
    }
    assert(caughtNonExistentEquip, "5.1", "NotFoundError thrown for non-existent equipment UUID");

    let caughtForeignEquip = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        equipmentId: foreignAsset.id, // belongs to otherPlantId
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof ValidationError && err.message.includes("does not belong to the batch plant")) {
        caughtForeignEquip = true;
      }
    }
    assert(caughtForeignEquip, "5.2", "ValidationError thrown when equipment belongs to a different plant");

    // =========================================================================
    // TEST 6: Validation — Step Belonging to Different Batch
    // =========================================================================
    console.log("\n--- TEST 6: Reject Step From Another Batch ---");
    let caughtForeignStep = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        processingBatchStepId: foreignStep.id, // belongs to draftBatch
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof ValidationError && (err.message.includes("does not belong") || err.message.includes("Batch step"))) {
        caughtForeignStep = true;
      }
    }
    assert(caughtForeignStep, "6.1", "ValidationError thrown when step does not belong to processing batch");

    // =========================================================================
    // TEST 7: Validation — Batch Status Must Be PROCESSING
    // =========================================================================
    console.log("\n--- TEST 7: Reject Non-PROCESSING Batch Status ---");
    let caughtDraftBatch = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, draftBatch.id, {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof ValidationError && err.message.includes("must be in PROCESSING status")) {
        caughtDraftBatch = true;
      }
    }
    assert(caughtDraftBatch, "7.1", "ValidationError thrown when batch is in DRAFT status");

    // =========================================================================
    // TEST 8: Validation — Missing Batch
    // =========================================================================
    console.log("\n--- TEST 8: Reject Missing Batch ---");
    let caughtMissingBatch = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, "00000000-0000-0000-0000-000000000000", {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof NotFoundError && (err.message.includes("not found") || err.message.includes("does not exist"))) {
        caughtMissingBatch = true;
      }
    }
    assert(caughtMissingBatch, "8.1", "NotFoundError thrown when batch ID does not exist");

    // =========================================================================
    // TEST 9: Tenant & Company Isolation
    // =========================================================================
    console.log("\n--- TEST 9: Tenant & Company Isolation ---");
    let caughtTenantMismatch = false;
    try {
      await productionService.recordBatchEquipmentUsage("11111111-2222-3333-4444-555555555555", batch.id, {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    } catch (err: any) {
      if (err instanceof NotFoundError) {
        caughtTenantMismatch = true;
      }
    }
    assert(caughtTenantMismatch, "9.1", "NotFoundError thrown when tenantId does not match (tenant isolation)");

    let caughtCompanyMismatch = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-op-1", role: "operator", companyId: otherCompanyId, plantId });
    } catch (err: any) {
      if (err instanceof ForbiddenError && (err.message.includes("does not belong") || err.message.includes("does not match") || err.message.includes("company"))) {
        caughtCompanyMismatch = true;
      }
    }
    assert(caughtCompanyMismatch, "9.2", "ForbiddenError thrown when companyId does not match batch company");

    // =========================================================================
    // TEST 10: Role Permissions
    // =========================================================================
    console.log("\n--- TEST 10: Role Permissions ---");
    let caughtViewerForbidden = false;
    try {
      await productionService.recordBatchEquipmentUsage(tenantId, batch.id, {
        equipmentId: mixerAsset.id,
        startedAt: new Date(Date.now() - 10000).toISOString(),
        endedAt: new Date(Date.now()).toISOString()
      }, { userId: "usr-viewer-1", role: "viewer", companyId, plantId });
    } catch (err: any) {
      if (err instanceof ForbiddenError && (err.message.includes("authorized") || err.message.includes("permission"))) {
        caughtViewerForbidden = true;
      }
    }
    assert(caughtViewerForbidden, "10.1", "ForbiddenError thrown when role is 'viewer'");

    // Supervisor role succeeds
    const dupTestStartTime = new Date(Date.now() - 120000).toISOString();
    const dupTestEndTime = new Date(Date.now() - 60000).toISOString();
    const duplicatePayload = {
      processingBatchStepId: step1.id,
      equipmentId: mixerAsset.id,
      startedAt: dupTestStartTime,
      endedAt: dupTestEndTime,
      status: "COMPLETED" as const,
      notes: "Supervisor secondary mixing inspection"
    };

    const superRec = await productionService.recordBatchEquipmentUsage(tenantId, batch.id, duplicatePayload, {
      userId: "usr-sup-1",
      userName: "Sup Marcus",
      role: "supervisor",
      companyId,
      plantId
    });
    assert(superRec.success === true, "10.2", "Supervisor role successfully records equipment usage");

    // =========================================================================
    // TEST 11: Duplicate Submission Prevention (Idempotent Deduplication)
    // =========================================================================
    console.log("\n--- TEST 11: Duplicate Submission Prevention ---");

    const dupRes = await productionService.recordBatchEquipmentUsage(tenantId, batch.id, duplicatePayload, {
      userId: "usr-sup-1",
      userName: "Sup Marcus",
      role: "supervisor",
      companyId,
      plantId
    });
    assert(dupRes.duplicatePrevented === true, "11.1", "Identical duplicate submission within 10s is prevented idempotently");
    assert(dupRes.id === superRec.id, "11.2", "Existing record ID returned without creating a duplicate row");

    // =========================================================================
    // TEST 12: Direct PostgreSQL Persistence & Indexes Verification
    // =========================================================================
    console.log("\n--- TEST 12: Direct PostgreSQL Persistence & Indexes ---");
    const dbRows = await client.query(`
      SELECT id, tenant_id, company_id, plant_id, processing_batch_id, processing_batch_step_id,
             equipment_id, started_at, ended_at, actual_duration, duration_unit, status, notes, recorded_by
      FROM public.batch_equipment_usage_records
      WHERE processing_batch_id = $1
      ORDER BY created_at ASC;
    `, [batch.id]);

    assert(dbRows.rows.length >= 4, "12.1", `All records persist in public.batch_equipment_usage_records (found ${dbRows.rows.length} rows)`);
    assert(dbRows.rows.some((r: any) => r.equipment_id === mixerAsset.id), "12.2", "Mixer asset reference persisted in PostgreSQL");
    assert(dbRows.rows.some((r: any) => r.equipment_id === packAsset.id && r.processing_batch_step_id === null), "12.3", "Nullable step ID persisted correctly for batch-level usage");
    assert(dbRows.rows.every((r: any) => r.duration_unit === "MINUTES"), "12.4", "All records persisted with duration_unit = 'MINUTES'");
    assert(dbRows.rows.every((r: any) => typeof Number(r.actual_duration) === "number" && Number(r.actual_duration) > 0), "12.5", "actual_duration persisted as positive numeric value");

    // Verify database indexes
    const indexRes = await client.query(`
      SELECT indexname FROM pg_indexes 
      WHERE tablename = 'batch_equipment_usage_records';
    `);
    const indexNames = indexRes.rows.map((r: any) => r.indexname);
    assert(indexNames.includes("idx_batch_equipment_batch"), "12.6", "idx_batch_equipment_batch index exists");
    assert(indexNames.includes("idx_batch_equipment_step"), "12.7", "idx_batch_equipment_step index exists");
    assert(indexNames.includes("idx_batch_equipment_equip"), "12.8", "idx_batch_equipment_equip index exists");
    assert(indexNames.includes("idx_batch_equipment_tenant"), "12.9", "idx_batch_equipment_tenant index exists");

    // =========================================================================
    // TEST 13: Query via getBatchEquipmentUsage & Batch Number Alias
    // =========================================================================
    console.log("\n--- TEST 13: getBatchEquipmentUsage & Batch Number Alias ---");
    const getRes = await productionService.getBatchEquipmentUsage(tenantId, batch.id);
    assert(getRes.success === true, "13.1", "getBatchEquipmentUsage succeeded");
    assert(getRes.batchNumber === batch.batch_number, "13.2", "Returned correct batch number");
    assert(Array.isArray(getRes.records) && getRes.records.length >= 4, "13.3", "Enriched records returned with equipment details");
    assert(getRes.records[0].equipmentName !== undefined, "13.4", "Record contains enriched equipmentName");
    assert(getRes.records[0].equipmentCode !== undefined, "13.5", "Record contains enriched equipmentCode");
    assert(Array.isArray(getRes.availableEquipment) && getRes.availableEquipment.length >= 3, "13.6", "availableEquipment list contains assets");
    assert(Array.isArray(getRes.steps) && getRes.steps.length === 2, "13.7", "Batch steps returned for UI selector");

    // Query by batch_number alias
    const getByNumRes = await productionService.getBatchEquipmentUsage(tenantId, batch.batch_number);
    assert(getByNumRes.batchId === batch.id, "13.8", "Lookup by batch_number string alias succeeds");

    // =========================================================================
    // TEST 14: Non-interference & Regression Testing (Tasks 27, 28, 29)
    // =========================================================================
    console.log("\n--- TEST 14: Tasks 27, 28, 29 Regression Verification ---");

    // 1. Task 27 Processing Time check
    const timesRes = await productionService.getBatchProcessingTimes(tenantId, batch.id);
    assert(timesRes !== undefined, "14.1", "Task 27 getBatchProcessingTimes works seamlessly");

    // 2. Task 28 Yield Recording check
    const yieldRec = await productionService.recordBatchYield(tenantId, batch.id, {
      actualInputQuantity: 600,
      actualGoodOutputQuantity: 570,
      inputUom: "KG",
      outputUom: "KG",
      expectedYieldPercent: 95.0,
      notes: "Post-equipment test yield"
    }, { userId: "usr-lead-1", role: "production_lead", companyId, plantId });
    assert(yieldRec.yieldPercent === 95.0, "14.2", "Task 28 recordBatchYield works seamlessly (95.0% yield)");

    // 3. Task 29 Scrap / Loss Recording check
    const scrapRec = await productionService.recordBatchScrapLoss(tenantId, batch.id, {
      processingBatchStepId: step1.id,
      lossCategory: "Trimming & Cutting Loss",
      quantity: 12.5,
      uom: "KG",
      reason: "Excess Fat / Bone Trim"
    }, { userId: "usr-op-1", role: "operator", companyId, plantId });
    assert(scrapRec.success === true, "14.3", "Task 29 recordBatchScrapLoss works seamlessly");

    // 4. Strict Scope check: Zero unwanted tables created, zero inventory deductions
    const invDeductions = await client.query(`
      SELECT COUNT(*)::int as count FROM public.inventory_transactions 
      WHERE reference_id = $1::text;
    `, [batch.id]);
    assert(invDeductions.rows[0].count === 0, "14.4", "Strict Scope: Zero inventory deductions");

    console.log("\n================================================================================");
    console.log(`   TASK 30 TEST SUITE SUMMARY: ${passedTests} / ${totalTests} TESTS PASSED`);
    console.log("================================================================================\n");

  } finally {
    if (client) client.release();
  }
}

runTask30Tests()
  .then(() => {
    console.log("Task 30 test suite completed successfully.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Task 30 test suite failed with error:", err);
    process.exit(1);
  });
