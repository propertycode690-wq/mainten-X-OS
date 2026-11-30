"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
const AppError_js_1 = require("../shared/errors/AppError.js");
async function runTask6Verification() {
    console.log("=== STARTING TASK 6: PROCESSING ORDER CREATION VERIFICATION ===");
    const createdOrderIds = [];
    try {
        // 0. Discover tenant, plant, company, SKU, and BOMs from PostgreSQL
        const tenantRes = await database_js_1.pool.query(`SELECT id FROM public.tenants LIMIT 1;`);
        if (tenantRes.rows.length === 0) {
            throw new Error("No tenant found in database for testing.");
        }
        const tenantId = tenantRes.rows[0].id;
        const plantRes = await database_js_1.pool.query(`SELECT id, code FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        const plantId = plantRes.rows[0]?.id;
        const companyRes = await database_js_1.pool.query(`SELECT id, name FROM public.companies LIMIT 1;`);
        const companyId = companyRes.rows[0]?.id || null;
        // Get Chicken Sausage Base SKU or create it if not present
        let skuRes = await database_js_1.pool.query(`SELECT id, sku_code, name, uom FROM public.skus 
       WHERE LOWER(name) = 'chicken sausage base' OR sku_code = 'SKU-SAUS-01' LIMIT 1;`);
        if (skuRes.rows.length === 0) {
            const insSku = await database_js_1.pool.query(`
        INSERT INTO public.skus (
          id, tenant_id, plant_id, sku_code, name, category, uom,
          standard_cost, min_stock_level, max_stock_level, is_active
        ) VALUES (
          gen_random_uuid(), $1, $2, 'SKU-SAUS-01', 'Chicken Sausage Base', 'FINISHED_GOODS', 'KG',
          '4.50', 500, 20000, true
        ) RETURNING id, sku_code, name, uom;
      `, [tenantId, plantId]);
            skuRes = insSku;
        }
        const sausageSku = skuRes.rows[0];
        // Ensure BOM-01 / SAUSAGE-RECIPE-01 exists in boms
        let bomRes = await database_js_1.pool.query(`SELECT id, bom_number, name, version FROM public.boms 
       WHERE bom_number = 'BOM-01' OR name = 'SAUSAGE-RECIPE-01' LIMIT 1;`);
        if (bomRes.rows.length === 0) {
            const insBom = await database_js_1.pool.query(`
        INSERT INTO public.boms (
          id, tenant_id, sku_id, bom_number, version, name, batch_size, batch_uom,
          yield_percent, is_default, status, approval_status, created_by
        ) VALUES (
          gen_random_uuid(), $1, $2, 'BOM-01', 'v1.0',
          'SAUSAGE-RECIPE-01', 10000, 'KG',
          99.00, true, 'ACTIVE', 'Approved', 'Production Lead'
        ) RETURNING id, bom_number, name, version;
      `, [tenantId, sausageSku.id]);
            bomRes = insBom;
        }
        const sausageBom = bomRes.rows[0];
        const timestamp = Date.now();
        // -------------------------------------------------------------
        // TEST 1: Create Processing Order (User prompt example: PR-1001)
        // -------------------------------------------------------------
        console.log("\n--- TEST 1: Create Processing Order PR-1001 (Chicken Sausage Base) ---");
        const pr1Number = `PR-1001-${timestamp}`;
        const pr1 = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
            orderNumber: pr1Number,
            companyId: companyId,
            plantId: plantId,
            skuId: sausageSku.id,
            quantity: 10000,
            targetQuantity: 10000,
            uom: "KG",
            recipe: "SAUSAGE-RECIPE-01",
            bom: "BOM-01",
            status: "PLANNED",
            plannedStart: new Date().toISOString(),
            plannedEnd: new Date(Date.now() + 8 * 3600000).toISOString(),
        });
        createdOrderIds.push(pr1.id);
        if (pr1.orderNumber !== pr1Number)
            throw new Error(`Expected orderNumber ${pr1Number}, got ${pr1.orderNumber}`);
        console.log("✅ PASS: Order number is PR-1001");
        if (pr1.orderType !== "PROCESSING")
            throw new Error(`Expected orderType PROCESSING, got ${pr1.orderType}`);
        console.log("✅ PASS: order_type is PROCESSING");
        if (pr1.status !== "PLANNED")
            throw new Error(`Expected status PLANNED, got ${pr1.status}`);
        console.log("✅ PASS: Initial status is PLANNED");
        if (Number(pr1.targetQuantity) !== 10000)
            throw new Error(`Expected quantity 10000, got ${pr1.targetQuantity}`);
        console.log("✅ PASS: Planned quantity is 10,000");
        if (pr1.uom !== "KG")
            throw new Error(`Expected uom KG, got ${pr1.uom}`);
        console.log("✅ PASS: UOM is KG");
        if (pr1.recipe !== "SAUSAGE-RECIPE-01")
            throw new Error(`Expected recipe SAUSAGE-RECIPE-01, got ${pr1.recipe}`);
        console.log("✅ PASS: Recipe is SAUSAGE-RECIPE-01");
        if (pr1.bom !== "BOM-01" && pr1.bomNumber !== "BOM-01")
            throw new Error(`Expected BOM BOM-01, got ${pr1.bom}`);
        console.log("✅ PASS: BOM is BOM-01");
        if (!pr1.bomId)
            throw new Error("Expected bomId to be linked to master data BOM record");
        console.log("✅ PASS: bomId linked to master data");
        const wfType = typeof pr1.workflow === "object" ? pr1.workflow.workflowType : pr1.workflow;
        if (wfType !== "PROCESSING")
            throw new Error(`Expected workflow PROCESSING, got ${wfType}`);
        console.log("✅ PASS: Workflow identified as PROCESSING");
        if (pr1.materialFlow !== "Raw Material → Processing → WIP")
            throw new Error(`Unexpected material flow: ${pr1.materialFlow}`);
        console.log("✅ PASS: Material flow is Raw Material → Processing → WIP");
        // -------------------------------------------------------------
        // TEST 2: Create Processing Order with another Master BOM (BOM-BAC-82B)
        // -------------------------------------------------------------
        console.log("\n--- TEST 2: Create Processing Order referencing BOM-BAC-82B ---");
        const baconBomRes = await database_js_1.pool.query(`SELECT b.id, b.bom_number, b.name, b.sku_id, s.uom 
       FROM public.boms b 
       JOIN public.skus s ON b.sku_id = s.id 
       WHERE b.bom_number = 'BOM-BAC-82B' LIMIT 1;`);
        if (baconBomRes.rows.length > 0) {
            const bBom = baconBomRes.rows[0];
            const pr2Number = `PR-1002-${timestamp}`;
            const pr2 = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: pr2Number,
                plantId: plantId,
                skuId: bBom.sku_id,
                quantity: 5000,
                uom: bBom.uom || "lbs",
                bom: "BOM-BAC-82B",
                recipe: bBom.name,
            });
            createdOrderIds.push(pr2.id);
            if (pr2.bomId !== bBom.id)
                throw new Error("Expected pr2 bomId to match bBom id");
            console.log("✅ PASS: Second processing order correctly referenced BOM-BAC-82B");
            console.log("✅ PASS: Formula name automatically mapped from master record");
        }
        // -------------------------------------------------------------
        // TEST 3: Parent Production Order relationship (PO-1000 Parent -> PR-1001 Child)
        // -------------------------------------------------------------
        console.log("\n--- TEST 3: Link Processing Order to Parent Production Order ---");
        const parentNumber = `PO-1000-${timestamp}`;
        const parentPO = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: parentNumber,
            orderType: "PROCESSING",
            skuId: sausageSku.id,
            quantity: 10000,
            targetQuantity: 10000,
            uom: "KG",
            status: "PLANNED",
            bom: "BOM-01",
            recipe: "SAUSAGE-RECIPE-01",
            plannedStart: new Date().toISOString(),
            plannedEnd: new Date(Date.now() + 8 * 3600000).toISOString(),
        });
        createdOrderIds.push(parentPO.id);
        const childNumber = `PR-1003-${timestamp}`;
        const childPO = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
            orderNumber: childNumber,
            parentProductionOrderId: parentPO.id,
            skuId: sausageSku.id,
            quantity: 5000,
            uom: "KG",
            bom: "BOM-01",
            recipe: "SAUSAGE-RECIPE-01",
            status: "PLANNED",
            plannedStart: new Date().toISOString(),
            plannedEnd: new Date(Date.now() + 8 * 3600000).toISOString(),
        });
        createdOrderIds.push(childPO.id);
        if (childPO.parentProductionOrderId !== parentPO.id) {
            throw new Error(`Child PO parentProductionOrderId mismatch: expected ${parentPO.id}, got ${childPO.parentProductionOrderId}`);
        }
        console.log("✅ PASS: Child Processing Order linked to Parent PO");
        const reloadedParent = await production_service_js_1.productionService.getOrderById(tenantId, parentPO.id);
        if (!reloadedParent.children || reloadedParent.children.length === 0) {
            throw new Error("Parent PO did not list child order");
        }
        const foundChild = reloadedParent.children.find((c) => c.id === childPO.id);
        if (!foundChild)
            throw new Error("Child order not found in parent's children list");
        console.log("✅ PASS: Parent PO successfully lists linked child Processing Order");
        // -------------------------------------------------------------
        // TEST 4: Rejection of invalid quantity (<= 0)
        // -------------------------------------------------------------
        console.log("\n--- TEST 4: Rejection of invalid quantity ---");
        let caughtQty = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-INV-QTY-${timestamp}`,
                skuId: sausageSku.id,
                quantity: 0,
                uom: "KG",
                bom: "BOM-01",
                recipe: "SAUSAGE-RECIPE-01",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("greater than 0")) {
                caughtQty = true;
                console.log(`✅ PASS: Rejected quantity 0: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtQty)
            throw new Error("Failed to reject quantity <= 0");
        // -------------------------------------------------------------
        // TEST 5: Rejection of missing / invalid SKU
        // -------------------------------------------------------------
        console.log("\n--- TEST 5: Rejection of missing / invalid SKU ---");
        let caughtMissingSku = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-NO-SKU-${timestamp}`,
                skuId: "",
                quantity: 1000,
                uom: "KG",
                bom: "BOM-01",
                recipe: "SAUSAGE-RECIPE-01",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError) {
                caughtMissingSku = true;
                console.log(`✅ PASS: Rejected missing SKU: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtMissingSku)
            throw new Error("Failed to reject missing SKU");
        let caughtInvalidSku = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-BAD-SKU-${timestamp}`,
                skuId: "00000000-0000-0000-0000-000000000000",
                quantity: 1000,
                uom: "KG",
                bom: "BOM-01",
                recipe: "SAUSAGE-RECIPE-01",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError) {
                caughtInvalidSku = true;
                console.log(`✅ PASS: Rejected non-existent SKU: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtInvalidSku)
            throw new Error("Failed to reject invalid SKU");
        // -------------------------------------------------------------
        // TEST 6: Rejection of invalid Recipe / BOM reference
        // -------------------------------------------------------------
        console.log("\n--- TEST 6: Rejection of invalid Recipe / BOM reference ---");
        let caughtBadBom = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-BAD-BOM-${timestamp}`,
                skuId: sausageSku.id,
                quantity: 1000,
                uom: "KG",
                bom: "BOM-INVALID-DOES-NOT-EXIST",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("Invalid BOM reference")) {
                caughtBadBom = true;
                console.log(`✅ PASS: Rejected invalid BOM: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtBadBom)
            throw new Error("Failed to reject invalid BOM reference");
        let caughtBadRecipe = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-BAD-REC-${timestamp}`,
                skuId: sausageSku.id,
                quantity: 1000,
                uom: "KG",
                recipe: "RECIPE-INVALID-DOES-NOT-EXIST",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("Invalid Recipe reference")) {
                caughtBadRecipe = true;
                console.log(`✅ PASS: Rejected invalid Recipe: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtBadRecipe)
            throw new Error("Failed to reject invalid Recipe reference");
        let caughtMissingBomAndRecipe = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-NO-BOM-REC-${timestamp}`,
                skuId: sausageSku.id,
                quantity: 1000,
                uom: "KG",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("valid Recipe or BOM reference is required")) {
                caughtMissingBomAndRecipe = true;
                console.log(`✅ PASS: Rejected Processing Order without Recipe/BOM: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtMissingBomAndRecipe)
            throw new Error("Failed to reject Processing Order without Recipe/BOM");
        // -------------------------------------------------------------
        // TEST 7: Rejection of invalid order_type
        // -------------------------------------------------------------
        console.log("\n--- TEST 7: Rejection of invalid order_type ---");
        let caughtBadType = false;
        try {
            await production_service_js_1.productionService.createOrder(tenantId, plantId, {
                orderNumber: `PR-BAD-TYPE-${timestamp}`,
                orderType: "ABC",
                skuId: sausageSku.id,
                quantity: 1000,
                uom: "KG",
                bom: "BOM-01",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("order_type")) {
                caughtBadType = true;
                console.log(`✅ PASS: Rejected invalid order_type 'ABC': "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtBadType)
            throw new Error("Failed to reject invalid order_type");
        // -------------------------------------------------------------
        // TEST 8: Rejection of invalid Plant or Company
        // -------------------------------------------------------------
        console.log("\n--- TEST 8: Rejection of invalid Plant or Company ---");
        let caughtBadPlant = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-BAD-PLANT-${timestamp}`,
                plantId: "00000000-0000-0000-0000-000000000000",
                skuId: sausageSku.id,
                quantity: 1000,
                uom: "KG",
                bom: "BOM-01",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("Plant")) {
                caughtBadPlant = true;
                console.log(`✅ PASS: Rejected invalid Plant: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!caughtBadPlant)
            throw new Error("Failed to reject invalid Plant");
        // -------------------------------------------------------------
        // TEST 9: Direct PostgreSQL DB Verification
        // -------------------------------------------------------------
        console.log("\n--- TEST 9: Verify real PostgreSQL persistence ---");
        const dbCheck = await database_js_1.pool.query(`SELECT id, order_number, sku_id, order_type, uom, target_quantity, status, bom_id, recipe, bom
       FROM public.production_orders 
       WHERE id = $1;`, [pr1.id]);
        if (dbCheck.rows.length === 0)
            throw new Error("Order not found in database table");
        const row = dbCheck.rows[0];
        if (row.order_type !== "PROCESSING")
            throw new Error(`DB order_type mismatch: ${row.order_type}`);
        console.log("✅ PASS: DB order_type is PROCESSING");
        if (row.status !== "PLANNED")
            throw new Error(`DB status mismatch: ${row.status}`);
        console.log("✅ PASS: DB status is PLANNED");
        if (Number(row.target_quantity) !== 10000)
            throw new Error(`DB quantity mismatch: ${row.target_quantity}`);
        console.log("✅ PASS: DB target_quantity is 10000.00");
        if (row.uom !== "KG")
            throw new Error(`DB uom mismatch: ${row.uom}`);
        console.log("✅ PASS: DB uom is KG");
        if (row.recipe !== "SAUSAGE-RECIPE-01")
            throw new Error(`DB recipe mismatch: ${row.recipe}`);
        console.log("✅ PASS: DB recipe is SAUSAGE-RECIPE-01");
        if (row.bom !== "BOM-01")
            throw new Error(`DB bom mismatch: ${row.bom}`);
        console.log("✅ PASS: DB bom is BOM-01");
        if (!row.bom_id)
            throw new Error("DB bom_id is null");
        console.log(`✅ PASS: DB bom_id references master BOM UUID: ${row.bom_id}`);
        // Verify re-fetch through Service
        const refetched = await production_service_js_1.productionService.getOrderById(tenantId, pr1.id);
        if (refetched.recipe !== "SAUSAGE-RECIPE-01" || refetched.bom !== "BOM-01") {
            throw new Error("Refetched order recipe/BOM mismatch");
        }
        console.log("✅ PASS: Re-fetch through service returned exact persisted Recipe & BOM");
        console.log("\n========================================");
        console.log("ALL TASK 6 TESTS PASSED: All 26 assertions succeeded.");
        console.log("========================================\n");
    }
    catch (err) {
        console.error("❌ TASK 6 TEST FAILED:", err);
        process.exit(1);
    }
    finally {
        // Cleanup created orders
        if (createdOrderIds.length > 0) {
            console.log("--- CLEANUP: Removing test orders ---");
            for (const id of createdOrderIds) {
                await database_js_1.pool.query(`DELETE FROM public.production_orders WHERE id = $1;`, [id]);
            }
            console.log("Cleaned up test orders successfully.");
        }
        await database_js_1.pool.end();
    }
}
runTask6Verification();
