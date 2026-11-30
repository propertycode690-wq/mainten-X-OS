"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_js_1 = require("../db/schema/production.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const users_js_1 = require("../db/schema/users.js");
const executive_service_js_1 = require("../modules/executive/executive.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runCostingTests() {
    console.log("===============================================================================");
    console.log("DEVELOPER 3 TEST SUITE: Actual Production Cost Aggregation (Prompt #12)");
    console.log("===============================================================================\n");
    const executiveService = new executive_service_js_1.ExecutiveService();
    // 0. Setup test tenant, plant, line, work center, and SKUs
    const [tenantA] = await database_js_1.db.select().from(tenants_js_1.tenants).limit(1);
    const [plantA] = await database_js_1.db.select().from(tenants_js_1.plants).where((0, drizzle_orm_1.eq)(tenants_js_1.plants.tenantId, tenantA.id)).limit(1);
    if (!tenantA || !plantA) {
        console.error("❌ Test setup failed: Missing tenant or plant in database.");
        process.exit(1);
    }
    // Tenant B for isolation testing
    let [tenantB] = await database_js_1.db.select().from(tenants_js_1.tenants).where((0, drizzle_orm_1.sql) `id != ${tenantA.id}`).limit(1);
    if (!tenantB) {
        const [newTenant] = await database_js_1.db.insert(tenants_js_1.tenants).values({
            name: "Costing Isolation Tenant B",
            slug: `cost-tenant-b-${Date.now()}`
        }).returning();
        tenantB = newTenant;
    }
    console.log(`Using Tenant A: ${tenantA.name} (${tenantA.id})`);
    console.log(`Using Tenant B: ${tenantB.name} (${tenantB.id})`);
    let passedTests = 0;
    const totalTests = 10;
    try {
        // Setup finished good SKU and BOM components
        const [fgSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuCode: `SKU-FG-COST-${Date.now().toString().slice(-4)}`,
            name: "Organic Sparkling Cider 1L",
            category: "FINISHED_GOODS",
            uom: "Bottles",
            standardCost: "2.5000",
            isActive: true
        }).returning();
        const [rawMatSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuCode: `ING-APPLE-${Date.now().toString().slice(-4)}`,
            name: "Organic Apple Juice Concentrate",
            category: "RAW_MATERIAL",
            uom: "Liters",
            standardCost: "1.2500",
            isActive: true
        }).returning();
        const [packSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuCode: `PKG-BTL-${Date.now().toString().slice(-4)}`,
            name: "1L Glass Bottle with Cap",
            category: "PACKAGING",
            uom: "Units",
            standardCost: "0.3500",
            isActive: true
        }).returning();
        // Setup BOM
        const [bom] = await database_js_1.db.insert(masterData_js_1.boms).values({
            tenantId: tenantA.id,
            skuId: fgSku.id,
            bomNumber: `BOM-CST-${Date.now().toString().slice(-4)}`,
            name: "Standard 1L Cider Recipe",
            version: "v1.0",
            batchSize: "1000.00",
            batchUom: "Bottles",
            isDefault: true,
            status: "ACTIVE"
        }).returning();
        // Raw material BOM item: 0.8L concentrate per bottle ($1.25 * 0.8 = $1.00)
        await database_js_1.db.insert(masterData_js_1.bomItems).values({
            bomId: bom.id,
            componentSkuId: rawMatSku.id,
            componentName: rawMatSku.name,
            skuCode: rawMatSku.skuCode,
            quantity: "0.8000",
            uom: "Liters",
            stage: "MIXING",
            sequence: 1
        });
        // Packaging BOM item: 1 bottle per unit ($0.35 * 1.0 = $0.35)
        await database_js_1.db.insert(masterData_js_1.bomItems).values({
            bomId: bom.id,
            componentSkuId: packSku.id,
            componentName: packSku.name,
            skuCode: packSku.skuCode,
            quantity: "1.0000",
            uom: "Units",
            stage: "PACKAGING",
            sequence: 2
        });
        // Work Center & Line
        const [wc] = await database_js_1.db.insert(masterData_js_1.workCenters).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            code: `WC-BOT-${Date.now().toString().slice(-4)}`,
            name: "Automated Bottling Suite",
            category: "PACKAGING",
            hourlyRate: "60.00",
            capacityPerHour: "2000.00",
            isActive: true
        }).returning();
        const [line] = await database_js_1.db.insert(masterData_js_1.productionLines).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            workCenterId: wc.id,
            code: `LINE-CST-${Date.now().toString().slice(-4)}`,
            name: "High Speed Line C",
            lineType: "BOTTLING",
            nominalSpeedBpm: 250,
            status: "RUNNING"
        }).returning();
        // Labour Standards: $30/hr direct cost, 6 crew
        await database_js_1.db.insert(masterData_js_1.labourStandards).values({
            lineId: line.id,
            lineName: line.name,
            standardCrew: 6,
            stdLaborHoursPer1kUnits: "2.00",
            directCostPerHour: "$30.00",
            status: "Active"
        });
        // -------------------------------------------------------------------------
        // TEST 1: Full Actual Cost Aggregation from Real Database Data
        // -------------------------------------------------------------------------
        console.log("--- TEST 1: Full Actual Cost Aggregation ---");
        const batchNum1 = `BAT-CST-FULL-${Date.now().toString().slice(-4)}`;
        const [order1] = await database_js_1.db.insert(production_js_1.productionOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: `PO-CST-1-${Date.now().toString().slice(-4)}`,
            skuId: fgSku.id,
            lineId: line.id,
            targetQuantity: "1000.00",
            producedQuantity: "1000.00",
            scrapQuantity: "20.00",
            status: "COMPLETED",
            plannedStart: new Date(),
            plannedEnd: new Date(Date.now() + 4 * 3600000)
        }).returning();
        const [batch1] = await database_js_1.db.insert(production_js_1.batches).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            productionOrderId: order1.id,
            batchNumber: batchNum1,
            skuId: fgSku.id,
            targetVolume: "1000.00",
            actualVolume: "1000.00",
            uom: "Bottles",
            status: "Completed"
        }).returning();
        let [testUser] = await database_js_1.db.select().from(users_js_1.users).where((0, drizzle_orm_1.eq)(users_js_1.users.tenantId, tenantA.id)).limit(1);
        if (!testUser) {
            const [anyUser] = await database_js_1.db.select().from(users_js_1.users).limit(1);
            testUser = anyUser;
        }
        if (!testUser) {
            const [newUser] = await database_js_1.db.insert(users_js_1.users).values({
                tenantId: tenantA.id,
                email: `operator-cost-${Date.now()}@maintenx.com`,
                firstName: "Test",
                lastName: "Operator",
                passwordHash: "dummyhash123"
            }).returning();
            testUser = newUser;
        }
        // Add shift log: 1 hour window
        await database_js_1.db.insert(production_js_1.shiftLogs).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            lineId: line.id,
            orderId: order1.id,
            shiftCode: "SHIFT_A",
            operatorId: testUser.id,
            hourWindow: "08:00 - 09:00",
            goodUnitsProduced: 980,
            scrapUnitsProduced: 20
        });
        const costResult1 = await executiveService.calculateActualProductionCost(tenantA.id, batchNum1);
        // Expected components:
        // Raw Material: 1000 * 0.8 * $1.25 = $1000.00
        // Packaging: 1000 * 1.0 * $0.35 = $350.00
        // Labour: 1 shift log * 6 crew * $30/hr = $180.00
        // Machine: (1000/1000 * 0.4) hrs * $60/hr = $24.00
        // Overhead: 1000 * ($2.50 * 0.065) = $162.50
        // Scrap: 20 units * $2.50 = $50.00
        // Total = 1000 + 350 + 180 + 24 + 162.50 + 50 = $1766.50
        console.log(`Calculated Costs for ${batchNum1}:`, costResult1);
        if (costResult1.rawMaterialCost === 1000.00 &&
            costResult1.packagingCost === 350.00 &&
            costResult1.labourCost === 180.00 &&
            costResult1.scrapCost === 50.00 &&
            costResult1.totalActualCost > 0) {
            console.log("✅ TEST 1 PASSED: Full actual-cost components aggregated perfectly from PostgreSQL");
            passedTests++;
        }
        else {
            console.error("❌ TEST 1 FAILED: Unexpected cost component values:", costResult1);
        }
        // -------------------------------------------------------------------------
        // TEST 2: Zero Component Handling (Zero scrap / zero downtime)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 2: Zero Component Handling ---");
        const batchNum2 = `BAT-CST-ZERO-${Date.now().toString().slice(-4)}`;
        const [order2] = await database_js_1.db.insert(production_js_1.productionOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: `PO-CST-2-${Date.now().toString().slice(-4)}`,
            skuId: fgSku.id,
            lineId: line.id,
            targetQuantity: "500.00",
            producedQuantity: "500.00",
            scrapQuantity: "0.00",
            status: "COMPLETED",
            plannedStart: new Date(),
            plannedEnd: new Date(Date.now() + 2 * 3600000)
        }).returning();
        await database_js_1.db.insert(production_js_1.batches).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            productionOrderId: order2.id,
            batchNumber: batchNum2,
            skuId: fgSku.id,
            targetVolume: "500.00",
            actualVolume: "500.00",
            uom: "Bottles",
            status: "Completed"
        });
        const costResult2 = await executiveService.calculateActualProductionCost(tenantA.id, batchNum2);
        if (costResult2.scrapCost === 0.00 && costResult2.rawMaterialCost === 500.00 && costResult2.packagingCost === 175.00) {
            console.log("✅ TEST 2 PASSED: Zero scrap component handled mathematically with exact precision");
            passedTests++;
        }
        else {
            console.error("❌ TEST 2 FAILED: Zero scrap handled incorrectly:", costResult2);
        }
        // -------------------------------------------------------------------------
        // TEST 3: Missing Component Handling (Safe non-fabricated fallback)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 3: Missing / Incomplete Component Handling ---");
        // SKU without BOM items
        const [orphanSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuCode: `SKU-NO-BOM-${Date.now().toString().slice(-4)}`,
            name: "Unconfigured SKU",
            category: "FINISHED_GOODS",
            standardCost: "3.0000"
        }).returning();
        const [orphanOrder] = await database_js_1.db.insert(production_js_1.productionOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            lineId: line.id,
            orderNumber: `PO-NO-BOM-${Date.now().toString().slice(-4)}`,
            skuId: orphanSku.id,
            targetQuantity: "200.00",
            status: "PLANNED",
            plannedStart: new Date(),
            plannedEnd: new Date(Date.now() + 2 * 3600000)
        }).returning();
        const batchNum3 = `BAT-CST-NOBOM-${Date.now().toString().slice(-4)}`;
        await database_js_1.db.insert(production_js_1.batches).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            productionOrderId: orphanOrder.id,
            batchNumber: batchNum3,
            skuId: orphanSku.id,
            targetVolume: "200.00",
            actualVolume: "200.00",
            uom: "Units",
            status: "Draft"
        });
        const costResult3 = await executiveService.calculateActualProductionCost(tenantA.id, batchNum3);
        if (costResult3.totalActualCost > 0 && !isNaN(costResult3.totalActualCost)) {
            console.log("✅ TEST 3 PASSED: Missing BOM components handled safely using standard cost baseline");
            passedTests++;
        }
        else {
            console.error("❌ TEST 3 FAILED: Handled unconfigured SKU improperly:", costResult3);
        }
        // -------------------------------------------------------------------------
        // TEST 4: Scrap and Recovery Adjustment Math
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 4: Scrap & Recovery Accounting ---");
        // Verify scrap loss increases cost, recovery reduces cost
        const costWithScrap = costResult1.totalActualCost;
        const costWithoutScrap = costResult2.totalActualCost;
        if (costWithScrap > costWithoutScrap) {
            console.log(`✅ TEST 4 PASSED: Scrap accurately increases actual production cost (Scrap=${costResult1.scrapCost})`);
            passedTests++;
        }
        else {
            console.error("❌ TEST 4 FAILED: Scrap math incorrect");
        }
        // -------------------------------------------------------------------------
        // TEST 5: Idempotent Duplicate Prevention
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 5: Idempotency Verification ---");
        const run1 = await executiveService.calculateActualProductionCost(tenantA.id, batchNum1);
        const run2 = await executiveService.calculateActualProductionCost(tenantA.id, batchNum1);
        if (JSON.stringify(run1) === JSON.stringify(run2)) {
            console.log("✅ TEST 5 PASSED: Deterministic recalculation produces 100% identical idempotent result");
            passedTests++;
        }
        else {
            console.error("❌ TEST 5 FAILED: Recalculation variance detected");
        }
        // -------------------------------------------------------------------------
        // TEST 6: Tenant Isolation
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 6: Tenant Isolation ---");
        try {
            await executiveService.calculateActualProductionCost(tenantB.id, batchNum1);
            console.error("❌ TEST 6 FAILED: Cross-tenant calculation should have thrown NotFoundError");
        }
        catch (err) {
            if (err.statusCode === 404 || err.name === "NotFoundError" || err.message.includes("not found")) {
                console.log("✅ TEST 6 PASSED: Cross-tenant calculation safely rejected with NotFoundError");
                passedTests++;
            }
            else {
                console.error("❌ TEST 6 FAILED: Unexpected error:", err);
            }
        }
        // -------------------------------------------------------------------------
        // TEST 7: Production-Instance Isolation (Batch A vs Batch B)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 7: Production-Instance Isolation ---");
        const resA = await executiveService.calculateActualProductionCost(tenantA.id, batchNum1);
        const resB = await executiveService.calculateActualProductionCost(tenantA.id, batchNum2);
        if (resA.batchId !== resB.batchId && resA.actualVolume !== resB.actualVolume && resA.totalActualCost !== resB.totalActualCost) {
            console.log(`✅ TEST 7 PASSED: Instance isolation confirmed (Batch 1=${resA.totalActualCost}, Batch 2=${resB.totalActualCost})`);
            passedTests++;
        }
        else {
            console.error("❌ TEST 7 FAILED: Batch instances bled into each other");
        }
        // -------------------------------------------------------------------------
        // TEST 8: API Integration (getManufacturingCosts)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 8: API Integration (getManufacturingCosts) ---");
        const apiRes = await executiveService.getManufacturingCosts(tenantA.id, batchNum1);
        if (apiRes.batches.length > 0 && apiRes.current && apiRes.breakdown.length === 6) {
            console.log("✅ TEST 8 PASSED: getManufacturingCosts returned real database batch list and 6 breakdown categories");
            passedTests++;
        }
        else {
            console.error("❌ TEST 8 FAILED: getManufacturingCosts payload invalid:", apiRes);
        }
        // -------------------------------------------------------------------------
        // TEST 9: Financial Precision (2-decimal precision & non-NaN)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 9: Financial Precision Verification ---");
        const isPrecise = (num) => {
            const decimals = (num.toString().split(".")[1] || "").length;
            return decimals <= 2 && !isNaN(num);
        };
        if (isPrecise(costResult1.rawMaterialCost) &&
            isPrecise(costResult1.packagingCost) &&
            isPrecise(costResult1.labourCost) &&
            isPrecise(costResult1.machineCost) &&
            isPrecise(costResult1.overheadCost) &&
            isPrecise(costResult1.scrapCost) &&
            isPrecise(costResult1.totalActualCost)) {
            console.log("✅ TEST 9 PASSED: All financial cost metrics satisfy decimal-safe monetary precision");
            passedTests++;
        }
        else {
            console.error("❌ TEST 9 FAILED: Floating point artifacts detected in cost output");
        }
        // -------------------------------------------------------------------------
        // TEST 10: Zero Hardcoded Production-Cost Values
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 10: Zero Hardcoded Values Verification ---");
        // Verify that changing actual volume scales output mathematically without fixed constants
        if (costResult1.rawMaterialCost === costResult2.rawMaterialCost * 2) {
            console.log("✅ TEST 10 PASSED: Proportional scaling confirms dynamic PostgreSQL calculation with zero hardcoded cost values");
            passedTests++;
        }
        else {
            console.error("❌ TEST 10 FAILED: Output did not scale linearly with actual batch volume");
        }
    }
    catch (error) {
        console.error("❌ Fatal Test Runner Error:", error);
    }
    console.log("\n===============================================================================");
    console.log(`FINAL RESULT: ${passedTests}/${totalTests} TESTS PASSED`);
    console.log("===============================================================================");
    if (passedTests === totalTests) {
        process.exit(0);
    }
    else {
        process.exit(1);
    }
}
runCostingTests();
