"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
const AppError_js_1 = require("../shared/errors/AppError.js");
async function runTask7Verification() {
    console.log("=== STARTING TASK 7: APS -> PROCESSING ORDER LINKAGE VERIFICATION ===");
    const createdOrderIds = [];
    const createdApsScheduleIds = [];
    const createdPlantIds = [];
    const createdCompanyIds = [];
    try {
        // 0. Discover tenant, plants, companies, SKU, BOM, and line from PostgreSQL
        const tenantRes = await database_js_1.pool.query(`SELECT id FROM public.tenants LIMIT 1;`);
        if (tenantRes.rows.length === 0) {
            throw new Error("No tenant found in database for testing.");
        }
        const tenantId = tenantRes.rows[0].id;
        // Discover or seed Chicken Sausage Base SKU and Recipe/BOM
        let skuRes = await database_js_1.pool.query(`SELECT id, sku_code, name, uom FROM public.skus 
       WHERE sku_code = 'SKU-SAUS-01' AND (tenant_id = $1 OR tenant_id IS NULL) LIMIT 1;`, [tenantId]);
        let skuId;
        if (skuRes.rows.length === 0) {
            const insSku = await database_js_1.pool.query(`INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, is_active)
         VALUES ($1, 'SKU-SAUS-01', 'Chicken Sausage Base', 'WIP', 'KG', true)
         RETURNING id;`, [tenantId]);
            skuId = insSku.rows[0].id;
        }
        else {
            skuId = skuRes.rows[0].id;
        }
        let bomRes = await database_js_1.pool.query(`SELECT id, bom_number, name FROM public.boms 
       WHERE bom_number = 'BOM-01' AND (tenant_id = $1 OR tenant_id IS NULL) LIMIT 1;`, [tenantId]);
        let bomId;
        if (bomRes.rows.length === 0) {
            const insBom = await database_js_1.pool.query(`INSERT INTO public.boms (tenant_id, sku_id, bom_number, name, version, base_quantity, batch_uom, yield_percent, is_default, status)
         VALUES ($1, $2, 'BOM-01', 'SAUSAGE-RECIPE-01', 'v1.0', 10000, 'KG', 99.00, true, 'ACTIVE')
         RETURNING id;`, [tenantId, skuId]);
            bomId = insBom.rows[0].id;
        }
        else {
            bomId = bomRes.rows[0].id;
        }
        // Discover or create Line 2
        let lineRes = await database_js_1.pool.query(`SELECT id, name FROM public.production_lines 
       WHERE (LOWER(name) LIKE '%line 2%' OR code = 'LINE-02' OR code = 'LIN-02') AND tenant_id = $1 LIMIT 1;`, [tenantId]);
        let line2Id;
        if (lineRes.rows.length === 0) {
            const plantRes = await database_js_1.pool.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
            const anyPlantId = plantRes.rows[0]?.id;
            const insLine = await database_js_1.pool.query(`INSERT INTO public.production_lines (tenant_id, plant_id, code, name, line_type, target_rate_per_hour, is_active)
         VALUES ($1, $2, 'LINE-02', 'Canning & Processing Line 2', 'PROCESSING', 1500, true)
         RETURNING id;`, [tenantId, anyPlantId]);
            line2Id = insLine.rows[0].id;
        }
        else {
            line2Id = lineRes.rows[0].id;
        }
        // Discover primary plant and company
        const plant1Res = await database_js_1.pool.query(`SELECT id, code FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        const primaryPlantId = plant1Res.rows[0].id;
        const comp1Res = await database_js_1.pool.query(`SELECT id, name FROM public.companies LIMIT 1;`);
        let primaryCompanyId = comp1Res.rows[0]?.id;
        if (!primaryCompanyId) {
            const insComp1 = await database_js_1.pool.query(`INSERT INTO public.companies (name, code, industry, status)
         VALUES ('Primary Enterprise Co', 'COMP-01', 'Food Processing', 'Active')
         RETURNING id;`);
            primaryCompanyId = insComp1.rows[0].id;
            createdCompanyIds.push(primaryCompanyId);
        }
        // Create a secondary Plant for mismatch testing
        const insPlant2 = await database_js_1.pool.query(`INSERT INTO public.plants (tenant_id, code, name, city, state, country)
       VALUES ($1, 'PLT-TEST-MISMATCH', 'Mismatch Secondary Facility', 'Pune', 'MH', 'India')
       RETURNING id;`, [tenantId]);
        const mismatchPlantId = insPlant2.rows[0].id;
        createdPlantIds.push(mismatchPlantId);
        // Create a secondary Company for mismatch testing
        const insComp2 = await database_js_1.pool.query(`INSERT INTO public.companies (name, code, industry, status)
       VALUES ('Mismatch Subsidiary Ltd', 'COMP-MISMATCH', 'Food Processing', 'Active')
       RETURNING id;`);
        const mismatchCompanyId = insComp2.rows[0].id;
        createdCompanyIds.push(mismatchCompanyId);
        console.log(`✓ Setup master records: SKU=${skuId}, BOM=${bomId}, Line2=${line2Id}, Plant=${primaryPlantId}, Company=${primaryCompanyId}`);
        // =========================================================================
        // TEST 1: Seed real APS Schedule (Line 2, Chicken Sausage, 10,000 KG, 08:00 - 14:00)
        // =========================================================================
        console.log("\n--- TEST 1: Create APS Schedule in PostgreSQL ---");
        const startTime1 = new Date("2026-10-01T08:00:00.000Z");
        const endTime1 = new Date("2026-10-01T14:00:00.000Z");
        const apsInsert = await database_js_1.pool.query(`INSERT INTO public.aps_schedules (
         tenant_id, company_id, plant_id, line_id, sku_id,
         start_time, end_time, quantity, changeover_minutes, cip_required, status
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, '10000.00', 30, false, 'PUBLISHED'
       ) RETURNING id;`, [tenantId, primaryCompanyId, primaryPlantId, line2Id, skuId, startTime1, endTime1]);
        const apsScheduleId = apsInsert.rows[0].id;
        createdApsScheduleIds.push(apsScheduleId);
        console.log(`✓ Created APS Schedule: ${apsScheduleId} (Line 2, 10,000 KG, 08:00-14:00)`);
        // =========================================================================
        // TEST 2: Create Processing Order from APS Schedule
        // =========================================================================
        console.log("\n--- TEST 2: Create Processing Order with APS Schedule Linkage ---");
        const poNumber = `PR-APS-${Math.floor(1000 + Math.random() * 9000)}`;
        const procOrder = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
            orderNumber: poNumber,
            companyId: primaryCompanyId,
            plantId: primaryPlantId,
            apsScheduleId: apsScheduleId,
            skuId: skuId,
            bomId: bomId,
            recipe: "SAUSAGE-RECIPE-01",
            bom: "BOM-01",
            orderType: "PROCESSING",
            quantity: 10000,
            uom: "KG",
            lineId: line2Id,
            plannedStart: startTime1.toISOString(),
            plannedEnd: endTime1.toISOString(),
        });
        createdOrderIds.push(procOrder.id);
        if (procOrder.apsScheduleId !== apsScheduleId) {
            throw new Error(`Expected apsScheduleId=${apsScheduleId}, got=${procOrder.apsScheduleId}`);
        }
        if (procOrder.orderType !== "PROCESSING") {
            throw new Error(`Expected orderType=PROCESSING, got=${procOrder.orderType}`);
        }
        if (procOrder.status !== "PLANNED") {
            throw new Error(`Expected status=PLANNED, got=${procOrder.status}`);
        }
        console.log(`✓ Processing Order "${procOrder.orderNumber}" linked to APS Schedule "${apsScheduleId}"`);
        // =========================================================================
        // TEST 3: Direct Database Foreign Key Persistence Verification
        // =========================================================================
        console.log("\n--- TEST 3: Verify Persistence in PostgreSQL DB ---");
        const dbOrderRes = await database_js_1.pool.query(`SELECT id, order_number, order_type, aps_schedule_id, line_id, target_quantity 
       FROM public.production_orders WHERE id = $1;`, [procOrder.id]);
        const dbOrder = dbOrderRes.rows[0];
        if (dbOrder.aps_schedule_id !== apsScheduleId) {
            throw new Error(`DB verification failed: aps_schedule_id is ${dbOrder.aps_schedule_id}`);
        }
        if (dbOrder.order_type !== "PROCESSING") {
            throw new Error(`DB verification failed: order_type is ${dbOrder.order_type}`);
        }
        console.log(`✓ Direct DB check confirmed: aps_schedule_id=${dbOrder.aps_schedule_id}`);
        // =========================================================================
        // TEST 4: Get Order Details (Enriched with APS metadata)
        // =========================================================================
        console.log("\n--- TEST 4: Get Order Details (Enriched with APS Schedule Info) ---");
        const orderDetails = await production_service_js_1.productionService.getOrderById(tenantId, procOrder.id);
        if (!orderDetails.apsSchedule) {
            throw new Error("Expected orderDetails.apsSchedule object to be present");
        }
        if (orderDetails.apsSchedule.id !== apsScheduleId) {
            throw new Error(`APS object id mismatch: ${orderDetails.apsSchedule.id}`);
        }
        if (Number(orderDetails.apsSchedule.quantity) !== 10000) {
            throw new Error(`APS schedule quantity mismatch: ${orderDetails.apsSchedule.quantity}`);
        }
        if (orderDetails.apsSchedule.status !== "PUBLISHED") {
            throw new Error(`APS schedule status mismatch: ${orderDetails.apsSchedule.status}`);
        }
        console.log(`✓ Order details retrieved with enriched APS schedule:`, {
            apsScheduleId: orderDetails.apsScheduleId,
            lineName: orderDetails.apsSchedule.lineName,
            quantity: orderDetails.apsSchedule.quantity,
            status: orderDetails.apsSchedule.status
        });
        // =========================================================================
        // TEST 5: Inherit defaults directly from APS Schedule (Quantity, Line, Times)
        // =========================================================================
        console.log("\n--- TEST 5: Inherit Line, Quantity, Dates from APS Schedule when not specified ---");
        const inheritOrderNumber = `PR-APS-INH-${Math.floor(1000 + Math.random() * 9000)}`;
        const inheritedOrder = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
            orderNumber: inheritOrderNumber,
            companyId: primaryCompanyId,
            plantId: primaryPlantId,
            apsScheduleId: apsScheduleId,
            skuId: skuId,
            bomId: bomId,
            recipe: "SAUSAGE-RECIPE-01",
            bom: "BOM-01",
            orderType: "PROCESSING",
            uom: "KG",
            // Intentionally omit quantity, lineId, plannedStart, plannedEnd
        });
        createdOrderIds.push(inheritedOrder.id);
        if (Number(inheritedOrder.targetQuantity) !== 10000) {
            throw new Error(`Expected inherited quantity 10000, got ${inheritedOrder.targetQuantity}`);
        }
        if (inheritedOrder.lineId !== line2Id) {
            throw new Error(`Expected inherited lineId ${line2Id}, got ${inheritedOrder.lineId}`);
        }
        console.log(`✓ Successfully inherited Line 2, Quantity 10,000 KG from APS Schedule`);
        // =========================================================================
        // TEST 6: Reject Invalid / Non-existent APS Schedule ID
        // =========================================================================
        console.log("\n--- TEST 6: Reject Non-Existent APS Schedule ID ---");
        let fakeApsRejected = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-ERR-FAKEAPS-${Math.floor(1000 + Math.random() * 9000)}`,
                companyId: primaryCompanyId,
                plantId: primaryPlantId,
                apsScheduleId: "99999999-9999-9999-9999-999999999999",
                skuId: skuId,
                bomId: bomId,
                recipe: "SAUSAGE-RECIPE-01",
                bom: "BOM-01",
                orderType: "PROCESSING",
                quantity: 1000,
                uom: "KG",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("does not exist")) {
                fakeApsRejected = true;
                console.log(`✓ Correctly rejected non-existent APS Schedule ID: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!fakeApsRejected) {
            throw new Error("Expected non-existent APS schedule ID to be rejected with ValidationError");
        }
        // =========================================================================
        // TEST 7: Reject Plant Mismatch
        // =========================================================================
        console.log("\n--- TEST 7: Reject Plant Mismatch between APS and Processing Order ---");
        let plantMismatchRejected = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-ERR-PLTMIS-${Math.floor(1000 + Math.random() * 9000)}`,
                companyId: primaryCompanyId,
                plantId: mismatchPlantId, // Order has mismatch plant, but APS is in primary plant
                apsScheduleId: apsScheduleId,
                skuId: skuId,
                bomId: bomId,
                recipe: "SAUSAGE-RECIPE-01",
                bom: "BOM-01",
                orderType: "PROCESSING",
                quantity: 1000,
                uom: "KG",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.toLowerCase().includes("plant")) {
                plantMismatchRejected = true;
                console.log(`✓ Correctly rejected Plant mismatch: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!plantMismatchRejected) {
            throw new Error("Expected Plant mismatch to be rejected with ValidationError");
        }
        // =========================================================================
        // TEST 8: Reject Company Mismatch
        // =========================================================================
        console.log("\n--- TEST 8: Reject Company Mismatch between APS and Processing Order ---");
        let compMismatchRejected = false;
        try {
            await production_service_js_1.productionService.createProcessingOrder(tenantId, {
                orderNumber: `PR-ERR-COMPMIS-${Math.floor(1000 + Math.random() * 9000)}`,
                companyId: mismatchCompanyId, // Order has mismatch company, but APS is in primary company
                plantId: primaryPlantId,
                apsScheduleId: apsScheduleId,
                skuId: skuId,
                bomId: bomId,
                recipe: "SAUSAGE-RECIPE-01",
                bom: "BOM-01",
                orderType: "PROCESSING",
                quantity: 1000,
                uom: "KG",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.toLowerCase().includes("company")) {
                compMismatchRejected = true;
                console.log(`✓ Correctly rejected Company mismatch: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!compMismatchRejected) {
            throw new Error("Expected Company mismatch to be rejected with ValidationError");
        }
        // =========================================================================
        // TEST 9: Reject Linking PACKAGING Order to APS Schedule
        // =========================================================================
        console.log("\n--- TEST 9: Reject PACKAGING Order Linking to APS Schedule ---");
        let pkgRejected = false;
        try {
            await production_service_js_1.productionService.createOrder(tenantId, primaryPlantId, {
                orderNumber: `PO-PKG-APS-${Math.floor(1000 + Math.random() * 9000)}`,
                companyId: primaryCompanyId,
                plantId: primaryPlantId,
                apsScheduleId: apsScheduleId,
                skuId: skuId,
                orderType: "PACKAGING", // PACKAGING order must be rejected from APS linkage
                quantity: 5000,
                uom: "Cases",
            });
        }
        catch (err) {
            if (err instanceof AppError_js_1.ValidationError && err.message.includes("PROCESSING")) {
                pkgRejected = true;
                console.log(`✓ Correctly rejected PACKAGING order linking: "${err.message}"`);
            }
            else {
                throw err;
            }
        }
        if (!pkgRejected) {
            throw new Error("Expected PACKAGING order linking to be rejected with ValidationError");
        }
        // =========================================================================
        // TEST 10: Update Processing Order with APS Schedule Linkage
        // =========================================================================
        console.log("\n--- TEST 10: Update Processing Order to Link APS Schedule ---");
        // Create an unlinked processing order first
        const unlinkedOrder = await production_service_js_1.productionService.createProcessingOrder(tenantId, {
            orderNumber: `PR-UNLINKED-${Math.floor(1000 + Math.random() * 9000)}`,
            companyId: primaryCompanyId,
            plantId: primaryPlantId,
            skuId: skuId,
            bomId: bomId,
            recipe: "SAUSAGE-RECIPE-01",
            bom: "BOM-01",
            orderType: "PROCESSING",
            quantity: 8000,
            uom: "KG",
        });
        createdOrderIds.push(unlinkedOrder.id);
        if (unlinkedOrder.apsScheduleId !== null) {
            throw new Error(`Expected initially null apsScheduleId, got ${unlinkedOrder.apsScheduleId}`);
        }
        // Now update it to link apsScheduleId
        const updatedOrder = await production_service_js_1.productionService.updateOrder(tenantId, unlinkedOrder.id, {
            apsScheduleId: apsScheduleId,
        });
        if (updatedOrder.apsScheduleId !== apsScheduleId) {
            throw new Error(`Expected updated apsScheduleId ${apsScheduleId}, got ${updatedOrder.apsScheduleId}`);
        }
        console.log(`✓ Successfully updated existing order to link APS Schedule`);
        console.log("\n========================================================");
        console.log("🎉 ALL 10 TESTS PASSED CLEANLY FOR TASK 7 APS LINKAGE!");
        console.log("========================================================");
    }
    finally {
        // Cleanup created test records
        console.log("\nCleaning up test records...");
        for (const orderId of createdOrderIds) {
            try {
                await database_js_1.pool.query(`DELETE FROM public.production_orders WHERE id = $1;`, [orderId]);
            }
            catch (_) { }
        }
        for (const apsId of createdApsScheduleIds) {
            try {
                await database_js_1.pool.query(`DELETE FROM public.aps_schedules WHERE id = $1;`, [apsId]);
            }
            catch (_) { }
        }
        for (const pId of createdPlantIds) {
            try {
                await database_js_1.pool.query(`DELETE FROM public.plants WHERE id = $1;`, [pId]);
            }
            catch (_) { }
        }
        for (const cId of createdCompanyIds) {
            try {
                await database_js_1.pool.query(`DELETE FROM public.companies WHERE id = $1;`, [cId]);
            }
            catch (_) { }
        }
        console.log("✓ Cleanup finished.");
        await database_js_1.pool.end();
    }
}
runTask7Verification()
    .then(() => process.exit(0))
    .catch((err) => {
    console.error("❌ TEST FAILURE:", err);
    process.exit(1);
});
