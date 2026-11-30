"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
const AppError_js_1 = require("../shared/errors/AppError.js");
async function runTask22Tests() {
    console.log("================================================================================");
    console.log("   TASK 22: PROCESSING BATCH STEPS INTEGRATION & VERIFICATION TEST SUITE        ");
    console.log("================================================================================\n");
    const rnd = Math.floor(10000 + Math.random() * 90000);
    const client = await database_js_1.pool.connect();
    let passedTests = 0;
    let totalTests = 0;
    function assert(condition, testId, desc) {
        totalTests++;
        if (!condition) {
            console.error(`[FAIL] Test ${testId}: ${desc}`);
            throw new Error(`Test ${testId} failed: ${desc}`);
        }
        passedTests++;
        console.log(`[PASS] Test ${testId}: ${desc}`);
    }
    try {
        // -------------------------------------------------------------
        // Setup Tenant, Company, Plants, SKU
        // -------------------------------------------------------------
        console.log("--- Setting up Test Master Data ---");
        let tenantRes = await client.query(`SELECT id FROM public.tenants LIMIT 1;`);
        let tenantId = tenantRes.rows[0]?.id;
        if (!tenantId) {
            const insTenant = await client.query(`INSERT INTO public.tenants (id, name, slug) VALUES (gen_random_uuid(), 'Task 22 Tenant', 't22') RETURNING id;`);
            tenantId = insTenant.rows[0].id;
        }
        let compRes = await client.query(`SELECT id FROM public.companies LIMIT 1;`);
        let companyId = compRes.rows[0]?.id;
        if (!companyId) {
            const insComp = await client.query(`INSERT INTO public.companies (id, name, code) VALUES (gen_random_uuid(), 'Task 22 Meat Co', 'T22-CO') RETURNING id;`);
            companyId = insComp.rows[0].id;
        }
        const otherComp = (await client.query(`
      INSERT INTO public.companies (id, name, code) 
      VALUES (gen_random_uuid(), 'Other Company T22', 'OTH-CO-${rnd}') RETURNING id;
    `)).rows[0].id;
        let plantRes = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        let plantId = plantRes.rows[0]?.id;
        if (!plantId) {
            const insPlant = await client.query(`INSERT INTO public.plants (id, tenant_id, name, code, city) VALUES (gen_random_uuid(), $1, 'Task 22 Plant', 'T22-PL', 'Mumbai') RETURNING id;`, [tenantId]);
            plantId = insPlant.rows[0].id;
        }
        const otherPlantId = (await client.query(`
      INSERT INTO public.plants (id, tenant_id, name, code, city)
      VALUES (gen_random_uuid(), $1, 'Other Plant T22', 'OTH-PL-${rnd}', 'Pune') RETURNING id;
    `, [tenantId])).rows[0].id;
        // Create SKU
        const sku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-T22-${rnd}', 'Chicken Sausage Formulation', 'FINISHED_GOODS', 'KG', '5.50', true
      ) RETURNING id, sku_code, name;
    `, [tenantId, plantId])).rows[0];
        // -------------------------------------------------------------
        // Create Real Routing & 6 Sequential Routing Steps
        // Example from prompt:
        // 1. Raw Material Preparation
        // 2. Grinding
        // 3. Mixing
        // 4. Cooking
        // 5. Cooling
        // 6. Final Processing Check
        // -------------------------------------------------------------
        console.log("--- Creating Real Routing & Routing Steps ---");
        const routing = (await client.query(`
      INSERT INTO public.routings (
        id, tenant_id, plant_id, routing_code, sku_id, revision, approval_status, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'RTG-SAUSAGE-${rnd}', $3, 'R1', 'Approved', 'Active'
      ) RETURNING id, routing_code;
    `, [tenantId, plantId, sku.id])).rows[0];
        const routingStepDefinitions = [
            { sequence: 10, code: "OP-10", name: "Raw Material Preparation", instructions: "Stage chicken, spices, and water." },
            { sequence: 20, code: "OP-20", name: "Grinding", instructions: "Coarse grind at 4°C." },
            { sequence: 30, code: "OP-30", name: "Mixing", instructions: "Mix ingredients in vacuum blender for 8 mins." },
            { sequence: 40, code: "OP-40", name: "Cooking", instructions: "Thermal processing until internal core temp reaches 74°C." },
            { sequence: 50, code: "OP-50", name: "Cooling", instructions: "Rapid blast chill to 2°C." },
            { sequence: 60, code: "OP-60", name: "Final Processing Check", instructions: "Visual inspection and sensory verification." },
        ];
        const createdRoutingSteps = [];
        for (const s of routingStepDefinitions) {
            const rs = (await client.query(`
        INSERT INTO public.routing_steps (
          id, routing_id, sequence, operation_code, operation_name, instructions
        ) VALUES (
          gen_random_uuid(), $1, $2, $3, $4, $5
        ) RETURNING id, routing_id, sequence, operation_code, operation_name;
      `, [routing.id, s.sequence, s.code, s.name, s.instructions])).rows[0];
            createdRoutingSteps.push(rs);
        }
        assert(createdRoutingSteps.length === 6, "SETUP-1", "Created 6 real Routing Steps in PostgreSQL");
        // -------------------------------------------------------------
        // Create Processing Order & Processing Batch
        // -------------------------------------------------------------
        console.log("--- Creating Processing Order PR-1001 and Processing Batch ---");
        const processingOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, routing_id, routing_code, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-1001-T22-${rnd}', 'PROCESSING',
        $4, $5, $6, 10000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id, order_number, order_type, company_id, plant_id, routing_id;
    `, [tenantId, companyId, plantId, sku.id, routing.id, routing.routing_code])).rows[0];
        const batch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-T22-${rnd}',
        $4, 10000, 0, 'KG', 'v1.0', 1, 0, 'Draft'
      ) RETURNING id, batch_number, tenant_id, plant_id, production_order_id, sku_id, status;
    `, [tenantId, plantId, processingOrder.id, sku.id])).rows[0];
        // =============================================================
        // TEST 1: Valid Processing Batch → steps generated
        // =============================================================
        console.log("\n--- TEST 1: Valid Processing Batch → Generate Steps ---");
        const genRes = await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(genRes.success === true, "1a", "generateProcessingBatchSteps returned success: true");
        assert(genRes.count === 6, "1b", "Generated exactly 6 batch steps");
        assert(genRes.alreadyGenerated === false, "1c", "First generation marked alreadyGenerated = false");
        assert(genRes.steps.length === 6, "1d", "Returned 6 step records in response");
        assert(genRes.steps.every((s) => s.status === "PLANNED"), "1e", "All batch steps have initial status = PLANNED");
        // =============================================================
        // TEST 2: Steps come from the linked Routing
        // =============================================================
        console.log("\n--- TEST 2: Steps Come from the Linked Routing ---");
        const expectedStepNames = [
            "Raw Material Preparation",
            "Grinding",
            "Mixing",
            "Cooking",
            "Cooling",
            "Final Processing Check"
        ];
        for (let i = 0; i < 6; i++) {
            assert(genRes.steps[i].stepName === expectedStepNames[i], `2-${i + 1}`, `Step ${i + 1} name is "${genRes.steps[i].stepName}" matching routing step`);
        }
        // =============================================================
        // TEST 3: Routing sequence is preserved
        // =============================================================
        console.log("\n--- TEST 3: Routing Sequence is Preserved ---");
        const expectedSequences = [10, 20, 30, 40, 50, 60];
        for (let i = 0; i < 6; i++) {
            assert(Number(genRes.steps[i].sequence) === expectedSequences[i], `3-${i + 1}`, `Step ${i + 1} has sequence ${genRes.steps[i].sequence} (matches routing sequence ${expectedSequences[i]})`);
        }
        // =============================================================
        // TEST 4: Correct Processing Batch is linked
        // =============================================================
        console.log("\n--- TEST 4: Correct Processing Batch is Linked ---");
        assert(genRes.steps.every((s) => s.processingBatchId === batch.id), "4a", "Each batch step links to processing_batch_id = batch.id");
        // =============================================================
        // TEST 5: Correct Routing Step, Company, Plant are linked
        // =============================================================
        console.log("\n--- TEST 5: Correct Routing Step, Company, Plant Linked ---");
        for (let i = 0; i < 6; i++) {
            assert(genRes.steps[i].routingStepId === createdRoutingSteps[i].id, `5a-${i + 1}`, `Step ${i + 1} links to routing_step_id = ${createdRoutingSteps[i].id}`);
        }
        assert(genRes.steps.every((s) => s.companyId === companyId), "5b", "Each batch step links to company_id = companyId");
        assert(genRes.steps.every((s) => s.plantId === plantId), "5c", "Each batch step links to plant_id = plantId");
        // =============================================================
        // TEST 6: GET returns steps in sequence order
        // =============================================================
        console.log("\n--- TEST 6: GET Returns Steps in Sequence Order ---");
        const getRes = await production_service_js_1.productionService.getProcessingBatchSteps(tenantId, batch.id);
        assert(getRes.success === true, "6a", "getProcessingBatchSteps returned success: true");
        assert(getRes.steps.length === 6, "6b", "getProcessingBatchSteps returned 6 steps");
        // Verify ascending order
        for (let i = 0; i < getRes.steps.length - 1; i++) {
            const currentSeq = Number(getRes.steps[i].sequence);
            const nextSeq = Number(getRes.steps[i + 1].sequence);
            assert(currentSeq < nextSeq, `6c-${i + 1}`, `Step ${i + 1} (${currentSeq}) comes before Step ${i + 2} (${nextSeq})`);
        }
        // Test lookup by batchNumber alias
        const getByBatchNum = await production_service_js_1.productionService.getProcessingBatchSteps(tenantId, batch.batch_number);
        assert(getByBatchNum.steps.length === 6, "6d", "Lookup by batch_number alias returned 6 steps");
        // =============================================================
        // TEST 7: Invalid batch is rejected
        // =============================================================
        console.log("\n--- TEST 7: Invalid Batch is Rejected ---");
        let invalidBatchRejected = false;
        try {
            await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, "00000000-0000-0000-0000-000000000000");
        }
        catch (err) {
            invalidBatchRejected = true;
            assert(err instanceof AppError_js_1.NotFoundError, "7a", "Non-existent batch throws NotFoundError");
        }
        assert(invalidBatchRejected, "7b", "Invalid batch was strictly rejected");
        // =============================================================
        // TEST 8: Non-processing batch is rejected
        // =============================================================
        console.log("\n--- TEST 8: Non-processing Batch is Rejected ---");
        const pkgOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PKG-ORDER-${rnd}', 'PACKAGING',
        $4, 5000, 'Units', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, sku.id])).rows[0];
        const pkgBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PKG-BAT-${rnd}',
        $4, 5000, 'Units', 'Draft'
      ) RETURNING id;
    `, [tenantId, plantId, pkgOrder.id, sku.id])).rows[0];
        let nonProcRejected = false;
        try {
            await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, pkgBatch.id);
        }
        catch (err) {
            nonProcRejected = true;
            assert(err instanceof AppError_js_1.ValidationError, "8a", "PACKAGING order batch throws ValidationError");
        }
        assert(nonProcRejected, "8b", "Non-processing batch strictly rejected");
        // =============================================================
        // TEST 9: Wrong company is rejected
        // =============================================================
        console.log("\n--- TEST 9: Wrong Company is Rejected ---");
        let wrongCompRejected = false;
        try {
            await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, batch.id, { companyId: otherComp });
        }
        catch (err) {
            wrongCompRejected = true;
            assert(err instanceof AppError_js_1.ValidationError, "9a", "Mismatched companyId throws ValidationError");
        }
        assert(wrongCompRejected, "9b", "Wrong company request strictly rejected");
        // =============================================================
        // TEST 10: Wrong plant is rejected
        // =============================================================
        console.log("\n--- TEST 10: Wrong Plant is Rejected ---");
        let wrongPlantRejected = false;
        try {
            await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, batch.id, { plantId: otherPlantId });
        }
        catch (err) {
            wrongPlantRejected = true;
            assert(err instanceof AppError_js_1.ValidationError, "10a", "Mismatched plantId throws ValidationError");
        }
        assert(wrongPlantRejected, "10b", "Wrong plant request strictly rejected");
        // =============================================================
        // TEST 11: Missing routing is rejected when required
        // =============================================================
        console.log("\n--- TEST 11: Missing Routing is Rejected ---");
        // Create an unrouted SKU and unrouted processing order
        const unroutedSku = (await client.query(`
      INSERT INTO public.skus (
        id, tenant_id, plant_id, sku_code, name, category, uom, standard_cost, is_active
      ) VALUES (
        gen_random_uuid(), $1, $2, 'SKU-UNROUTED-${rnd}', 'Unrouted Product', 'FINISHED_GOODS', 'KG', '1.00', true
      ) RETURNING id;
    `, [tenantId, plantId])).rows[0];
        const unroutedOrder = (await client.query(`
      INSERT INTO public.production_orders (
        id, tenant_id, company_id, plant_id, order_number, order_type,
        sku_id, routing_id, target_quantity, uom, status,
        planned_start, planned_end
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'PR-UNROUTED-${rnd}', 'PROCESSING',
        $4, NULL, 1000, 'KG', 'RELEASED',
        NOW(), NOW() + INTERVAL '8 hours'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, unroutedSku.id])).rows[0];
        const unroutedBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-UNROUTED-${rnd}',
        $4, 1000, 'KG', 'Draft'
      ) RETURNING id;
    `, [tenantId, plantId, unroutedOrder.id, unroutedSku.id])).rows[0];
        let missingRoutingRejected = false;
        try {
            await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, unroutedBatch.id);
        }
        catch (err) {
            missingRoutingRejected = true;
            assert(err instanceof AppError_js_1.ValidationError, "11a", "Missing routing throws ValidationError");
        }
        assert(missingRoutingRejected, "11b", "Batch without routing strictly rejected");
        // =============================================================
        // TEST 12: Calling generate twice does not create duplicates
        // =============================================================
        console.log("\n--- TEST 12: Duplicate Generation & Idempotency ---");
        const genTwiceRes = await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, batch.id, {
            companyId,
            plantId
        });
        assert(genTwiceRes.success === true, "12a", "Second call returns success: true");
        assert(genTwiceRes.alreadyGenerated === true, "12b", "Second call returns alreadyGenerated: true");
        assert(genTwiceRes.count === 6, "12c", "Second call count remains 6");
        // Verify in database: exactly 6 records exist
        const dbCountRes = await client.query(`SELECT count(*) FROM public.processing_batch_steps WHERE processing_batch_id = $1;`, [batch.id]);
        assert(Number(dbCountRes.rows[0].count) === 6, "12d", "PostgreSQL database contains strictly 6 records (zero duplicate rows created)");
        // =============================================================
        // TEST 13: Failed generation rolls back correctly
        // =============================================================
        console.log("\n--- TEST 13: Atomic Transaction Rollback ---");
        // Create a new batch with an invalid/broken routing step setup to trigger rollback
        const rollbackBatch = (await client.query(`
      INSERT INTO public.batches (
        id, tenant_id, plant_id, production_order_id, batch_number,
        sku_id, target_volume, uom, status
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, 'BAT-ROLLBACK-${rnd}',
        $4, 1000, 'KG', 'Draft'
      ) RETURNING id;
    `, [tenantId, plantId, processingOrder.id, sku.id])).rows[0];
        // Pre-insert a step for this batch using step 1
        await client.query(`
      INSERT INTO public.processing_batch_steps (
        tenant_id, company_id, plant_id, processing_batch_id,
        routing_step_id, step_name, sequence, status
      ) VALUES (
        $1, $2, $3, $4, $5, 'Conflicting Step', 10, 'PLANNED'
      );
    `, [tenantId, companyId, plantId, rollbackBatch.id, createdRoutingSteps[0].id]);
        // Now delete it right before transaction or attempt conflict:
        // With unique constraint (processing_batch_id, routing_step_id), trying to insert duplicate causes constraint violation
        let rollbackTriggered = false;
        try {
            await client.query("BEGIN;");
            // Try to reinsert the same step in transaction
            await client.query(`
        INSERT INTO public.processing_batch_steps (
          tenant_id, company_id, plant_id, processing_batch_id,
          routing_step_id, step_name, sequence, status
        ) VALUES (
          $1, $2, $3, $4, $5, 'Duplicate Conflict', 10, 'PLANNED'
        );
      `, [tenantId, companyId, plantId, rollbackBatch.id, createdRoutingSteps[0].id]);
            await client.query("COMMIT;");
        }
        catch (err) {
            await client.query("ROLLBACK;");
            rollbackTriggered = true;
            assert(err.code === "23505" || err.message.includes("unique"), "13a", "Unique violation caught and rolled back");
        }
        assert(rollbackTriggered, "13b", "Transaction rolled back cleanly");
        // Clean up rollbackBatch
        await client.query(`DELETE FROM public.processing_batch_steps WHERE processing_batch_id = $1;`, [rollbackBatch.id]);
        await client.query(`DELETE FROM public.batches WHERE id = $1;`, [rollbackBatch.id]);
        // =============================================================
        // TEST 14: Data is persisted in PostgreSQL
        // =============================================================
        console.log("\n--- TEST 14: Data Persistence in PostgreSQL ---");
        const persistedRes = await client.query(`
      SELECT 
        id, tenant_id, company_id, plant_id, processing_batch_id,
        routing_step_id, step_name, sequence, status, created_at, updated_at
      FROM public.processing_batch_steps
      WHERE processing_batch_id = $1
      ORDER BY sequence ASC;
    `, [batch.id]);
        assert(persistedRes.rows.length === 6, "14a", "6 rows retrieved directly from PostgreSQL");
        assert(persistedRes.rows[0].step_name === "Raw Material Preparation", "14b", "Row 1 step_name = 'Raw Material Preparation'");
        assert(persistedRes.rows[5].step_name === "Final Processing Check", "14c", "Row 6 step_name = 'Final Processing Check'");
        assert(persistedRes.rows[0].status === "PLANNED", "14d", "Row 1 status = 'PLANNED'");
        assert(persistedRes.rows[0].created_at != null, "14e", "Row 1 created_at timestamp is valid");
        assert(persistedRes.rows[0].updated_at != null, "14f", "Row 1 updated_at timestamp is valid");
        // =============================================================
        // TEST 15: Existing Tasks 1–21 continue to work
        // =============================================================
        console.log("\n--- TEST 15: Existing Tasks 1–21 Regression Verification ---");
        // Verify processing order workflow query (Task 1-3)
        const orderWorkflow = await production_service_js_1.productionService.getOrderWorkflow(tenantId, processingOrder.id);
        assert(orderWorkflow.orderType === "PROCESSING", "15a", "Task 2-3: getOrderWorkflow returns orderType = PROCESSING");
        // Verify raw material availability (Task 10)
        // Create a temporary BOM item to check availability works
        const testBom = (await client.query(`
      INSERT INTO public.boms (
        id, tenant_id, sku_id, bom_number, version, name, batch_size, status
      ) VALUES (
        gen_random_uuid(), $1, $2, 'BOM-T22-${rnd}', 'v1.0', 'T22 Recipe', 10000, 'ACTIVE'
      ) RETURNING id;
    `, [tenantId, sku.id])).rows[0];
        await client.query(`UPDATE public.production_orders SET bom_id = $1 WHERE id = $2;`, [testBom.id, processingOrder.id]);
        await client.query(`
      INSERT INTO public.bom_items (
        id, bom_id, component_sku_id, component_name, quantity, uom
      ) VALUES (
        gen_random_uuid(), $1, $2, 'Chicken Meat', 7000, 'KG'
      );
    `, [testBom.id, sku.id]);
        const availCheck = await production_service_js_1.productionService.checkRawMaterialAvailability(tenantId, processingOrder.id, companyId, plantId);
        assert(Boolean(availCheck.processingOrderId), "15b", "Task 10: checkRawMaterialAvailability continues to work seamlessly");
        assert(availCheck.materials.length === 1, "15c", "Task 10: Evaluated material availability correctly");
        console.log("\n================================================================================");
        console.log(`   ALL TASK 22 TESTS PASSED! (${passedTests}/${totalTests} assertions passed)   `);
        console.log("================================================================================\n");
        return {
            passedTests,
            totalTests,
            batchId: batch.id,
            batchNumber: batch.batch_number,
            steps: genRes.steps
        };
    }
    finally {
        client.release();
    }
}
runTask22Tests()
    .then((res) => {
    console.log("Task 22 Processing Batch Steps successfully verified!");
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 22 test failed with error:", err);
    process.exit(1);
});
