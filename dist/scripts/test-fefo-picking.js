"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runFefoTests() {
    console.log("==================================================================");
    console.log("STARTING DEVELOPER 3 WMS FEFO PICKING TEST SUITE (POSTGRESQL)");
    console.log("==================================================================");
    let passedTests = 0;
    let totalTests = 11;
    // 1. Setup Tenant, Plant, Warehouse, Location Bin, and SKU
    const [testTenantA] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "FEFO Test Tenant A",
        slug: `fefo-tenant-a-${Date.now()}`,
    })
        .returning();
    const [testTenantB] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "FEFO Test Tenant B",
        slug: `fefo-tenant-b-${Date.now()}`,
    })
        .returning();
    const [testPlant] = await database_js_1.db
        .insert(tenants_js_1.plants)
        .values({
        tenantId: testTenantA.id,
        name: "FEFO Processing Plant",
        code: `PLT-FEFO-${Date.now().toString().slice(-4)}`,
        city: "Mumbai",
    })
        .returning();
    const [testWarehouse] = await database_js_1.db
        .insert(warehouse_js_1.warehouses)
        .values({
        tenantId: testTenantA.id,
        plantId: testPlant.id,
        code: `WH-FEFO-${Date.now().toString().slice(-4)}`,
        name: "FEFO Test Central Warehouse",
    })
        .returning();
    const [testBin1] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouse.id,
        binCode: "BIN-FEFO-01",
        zone: "COLD_CHAIN",
        rack: "R-01",
        shelf: "S-01",
        bin: "B-01",
    })
        .returning();
    const [testBin2] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouse.id,
        binCode: "BIN-FEFO-02",
        zone: "COLD_CHAIN",
        rack: "R-01",
        shelf: "S-02",
        bin: "B-02",
    })
        .returning();
    const [testSku] = await database_js_1.db
        .insert(masterData_js_1.skus)
        .values({
        tenantId: testTenantA.id,
        skuCode: `SKU-FEFO-TEST-${Date.now().toString().slice(-4)}`,
        name: "Premium Ribeye Steaks 12oz",
        category: "FINISHED_GOOD",
        uom: "Cases",
    })
        .returning();
    try {
        // -------------------------------------------------------------
        // Test 1: Basic FEFO — earliest expiry first
        // -------------------------------------------------------------
        console.log("\n[Test 1] Basic FEFO: Earliest expiry lot must be picked first");
        const expDate1 = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000); // 10 days
        const expDate2 = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000); // 20 days
        const expDate3 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
        const [lot1] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-T1-A-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "100.00",
            currentQuantity: "100.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: expDate2, // Later expiry (20 days)
            mfgDate: new Date(),
            status: "RELEASED",
        })
            .returning();
        const [lot2] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-T1-B-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "100.00",
            currentQuantity: "100.00",
            uom: "Cases",
            locationBinId: testBin2.id,
            expiryDate: expDate1, // Earliest expiry (10 days)
            mfgDate: new Date(),
            status: "RELEASED",
        })
            .returning();
        const res1 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 50,
        });
        if (res1.allocations[0].lotId === lot2.id && res1.allocations[0].allocatedQuantity === 50) {
            console.log("✓ PASS: Lot with earliest expiry (10 days) selected first.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Expected lot2 to be picked first. Result:", res1.allocations);
        }
        // -------------------------------------------------------------
        // Test 2: Multi-lot quantity allocation (Lot A: 60, Lot B: 40 -> Req: 100)
        // -------------------------------------------------------------
        console.log("\n[Test 2] Multi-lot allocation: requested 100 splits across 60 + 40");
        // Clean lots for fresh scenario
        await database_js_1.db.delete(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.skuId, testSku.id));
        const [lotMultiA] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-M-A-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "60.00",
            currentQuantity: "60.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: expDate1, // Earlier
            status: "RELEASED",
        })
            .returning();
        const [lotMultiB] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-M-B-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "40.00",
            currentQuantity: "40.00",
            uom: "Cases",
            locationBinId: testBin2.id,
            expiryDate: expDate2, // Later
            status: "RELEASED",
        })
            .returning();
        const [lotMultiC] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-M-C-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "100.00",
            currentQuantity: "100.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: expDate3, // Latest
            status: "RELEASED",
        })
            .returning();
        const res2 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 100,
        });
        if (res2.allocatedQuantity === 100 &&
            res2.allocations.length === 2 &&
            res2.allocations[0].lotId === lotMultiA.id &&
            res2.allocations[0].allocatedQuantity === 60 &&
            res2.allocations[1].lotId === lotMultiB.id &&
            res2.allocations[1].allocatedQuantity === 40) {
            console.log("✓ PASS: Multi-lot split exact: Lot A (60) + Lot B (40) = 100.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Multi-lot allocation mismatch:", res2);
        }
        // -------------------------------------------------------------
        // Test 3: Later lot consumption when earliest is smaller
        // -------------------------------------------------------------
        console.log("\n[Test 3] Later lot consumption: requested 70 consumes all of Lot A (60) and partial Lot B (10)");
        const res3 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 70,
        });
        if (res3.allocatedQuantity === 70 &&
            res3.allocations[0].allocatedQuantity === 60 &&
            res3.allocations[1].allocatedQuantity === 10) {
            console.log("✓ PASS: Consumed all of Lot A (60) and 10 from Lot B.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Partial lot consumption mismatch:", res3);
        }
        // -------------------------------------------------------------
        // Test 4: Insufficient inventory & honest shortage reporting
        // -------------------------------------------------------------
        console.log("\n[Test 4] Insufficient inventory: requested 500 when available is 200 (60+40+100)");
        const res4 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 500,
        });
        if (res4.requestedQuantity === 500 &&
            res4.allocatedQuantity === 200 &&
            res4.shortageQuantity === 300 &&
            res4.isFullyAllocated === false) {
            console.log("✓ PASS: Honest shortage reporting: allocated 200, shortfall 300, isFullyAllocated=false.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Insufficient inventory handling mismatch:", res4);
        }
        // -------------------------------------------------------------
        // Test 5: QA_PENDING_RELEASE exclusion
        // -------------------------------------------------------------
        console.log("\n[Test 5] Exclusion of QA_PENDING_RELEASE lots with earlier expiry");
        const urgentExp = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000); // 1 day expiry
        const [qaLot] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-QA-PEND-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "150.00",
            currentQuantity: "150.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: urgentExp,
            status: "QA_PENDING_RELEASE", // Must not be picked!
        })
            .returning();
        const res5 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 50,
        });
        const pickedQaLot = res5.allocations.some(a => a.lotId === qaLot.id);
        if (!pickedQaLot && res5.allocations[0].lotId === lotMultiA.id) {
            console.log("✓ PASS: QA_PENDING_RELEASE lot strictly ignored despite earlier expiry date.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: QA_PENDING_RELEASE lot was improperly picked!");
        }
        // -------------------------------------------------------------
        // Test 6: Depleted exclusion
        // -------------------------------------------------------------
        console.log("\n[Test 6] Exclusion of DEPLETED lots");
        const [depletedLot] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-DEPLETED-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "150.00",
            currentQuantity: "150.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: urgentExp,
            status: "DEPLETED", // Must not be picked!
        })
            .returning();
        const res6 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 50,
        });
        const pickedDepleted = res6.allocations.some(a => a.lotId === depletedLot.id);
        if (!pickedDepleted) {
            console.log("✓ PASS: DEPLETED lot strictly excluded.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: DEPLETED lot was improperly picked!");
        }
        // -------------------------------------------------------------
        // Test 7: Zero quantity exclusion
        // -------------------------------------------------------------
        console.log("\n[Test 7] Exclusion of 0-quantity lots");
        const [zeroLot] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-FEFO-ZERO-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "0.00",
            currentQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: urgentExp,
            status: "RELEASED",
        })
            .returning();
        const res7 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 50,
        });
        const pickedZero = res7.allocations.some(a => a.lotId === zeroLot.id);
        if (!pickedZero) {
            console.log("✓ PASS: Zero-quantity lot strictly excluded.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Zero-quantity lot was picked!");
        }
        // -------------------------------------------------------------
        // Test 8: Tenant isolation
        // -------------------------------------------------------------
        console.log("\n[Test 8] Strict tenant isolation");
        const [skuTenantB] = await database_js_1.db
            .insert(masterData_js_1.skus)
            .values({
            tenantId: testTenantB.id,
            skuCode: `SKU-TENANT-B-${Date.now().toString().slice(-4)}`,
            name: "Tenant B Finished Good",
            category: "FINISHED_GOOD",
            uom: "Cases",
        })
            .returning();
        const [lotTenantB] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantB.id,
            plantId: testPlant.id,
            skuId: skuTenantB.id,
            lotNumber: `LOT-TENANT-B-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "500.00",
            currentQuantity: "500.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: urgentExp,
            status: "RELEASED",
        })
            .returning();
        const res8 = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: skuTenantB.id,
            requestedQuantity: 50,
        });
        if (res8.allocatedQuantity === 0 && res8.allocations.length === 0) {
            console.log("✓ PASS: Tenant A cannot see or pick Tenant B's inventory.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Tenant isolation breached! Tenant A picked Tenant B lot:", res8);
        }
        // -------------------------------------------------------------
        // Test 9: Deterministic tie-breakers on identical expiry
        // -------------------------------------------------------------
        console.log("\n[Test 9] Deterministic tie-breakers for same expiry date");
        const sameExpDate = new Date("2027-01-01T00:00:00Z");
        const mfgEarlier = new Date("2026-01-01T00:00:00Z");
        const mfgLater = new Date("2026-02-01T00:00:00Z");
        const [lotTie2] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-TIE-2-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "10.00",
            currentQuantity: "10.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: sameExpDate,
            mfgDate: mfgLater,
            status: "RELEASED",
        })
            .returning();
        const [lotTie1] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-TIE-1-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "10.00",
            currentQuantity: "10.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: sameExpDate,
            mfgDate: mfgEarlier, // Earlier production date
            status: "RELEASED",
        })
            .returning();
        // Lot A (60) + Lot B (40) + Lot C (100) = 200. Total needed: 205
        const res9b = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 205,
        });
        const fourthLot = res9b.allocations[3];
        if (fourthLot && fourthLot.lotId === lotTie1.id) {
            console.log("✓ PASS: Earlier mfg_date correctly used as deterministic tie-breaker.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Tie breaker mismatch. Fourth lot was:", fourthLot);
        }
        // -------------------------------------------------------------
        // Test 10: Persistence / Live Database Re-query
        // -------------------------------------------------------------
        console.log("\n[Test 10] Persistence & Live Database Re-query");
        const res10a = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 30,
        });
        const res10b = await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 30,
        });
        if (res10a.allocations[0].lotNumber === res10b.allocations[0].lotNumber &&
            res10a.allocatedQuantity === res10b.allocatedQuantity) {
            console.log("✓ PASS: Deterministic identical PostgreSQL query output across multiple calls.");
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Inconsistent query results across calls.");
        }
        // -------------------------------------------------------------
        // Test 11: Zero accidental deduction (Preview is non-mutating)
        // -------------------------------------------------------------
        console.log("\n[Test 11] Zero inventory mutation during FEFO preview");
        const [lotBefore] = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryLots)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lotMultiA.id));
        // Run multiple FEFO allocations
        await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 50,
        });
        await warehouse_service_js_1.warehouseService.calculateFefoPicking(testTenantA.id, {
            skuId: testSku.id,
            requestedQuantity: 60,
        });
        const [lotAfter] = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryLots)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lotMultiA.id));
        if (lotBefore.currentQuantity === lotAfter.currentQuantity &&
            lotBefore.status === lotAfter.status) {
            console.log(`✓ PASS: Inventory quantity (${lotAfter.currentQuantity}) and status (${lotAfter.status}) strictly unchanged.`);
            passedTests++;
        }
        else {
            console.error("✗ FAIL: Inventory was mutated during preview! Before:", lotBefore, "After:", lotAfter);
        }
    }
    finally {
        // Cleanup test data
        console.log("\nCleaning up test records...");
        await database_js_1.db.delete(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.tenantId, testTenantA.id));
        await database_js_1.db.delete(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.tenantId, testTenantB.id));
        await database_js_1.db.delete(masterData_js_1.skus).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.tenantId, testTenantA.id));
        await database_js_1.db.delete(masterData_js_1.skus).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.tenantId, testTenantB.id));
        await database_js_1.db.delete(warehouse_js_1.locationBins).where((0, drizzle_orm_1.eq)(warehouse_js_1.locationBins.warehouseId, testWarehouse.id));
        await database_js_1.db.delete(warehouse_js_1.warehouses).where((0, drizzle_orm_1.eq)(warehouse_js_1.warehouses.id, testWarehouse.id));
        await database_js_1.db.delete(tenants_js_1.plants).where((0, drizzle_orm_1.eq)(tenants_js_1.plants.id, testPlant.id));
        await database_js_1.db.delete(tenants_js_1.tenants).where((0, drizzle_orm_1.eq)(tenants_js_1.tenants.id, testTenantA.id));
        await database_js_1.db.delete(tenants_js_1.tenants).where((0, drizzle_orm_1.eq)(tenants_js_1.tenants.id, testTenantB.id));
    }
    console.log("\n==================================================================");
    console.log(`FEFO PICKING TEST RESULTS: ${passedTests}/${totalTests} PASSED`);
    console.log("==================================================================");
    if (passedTests === totalTests) {
        process.exit(0);
    }
    else {
        process.exit(1);
    }
}
runFefoTests().catch((err) => {
    console.error("Fatal error running FEFO tests:", err);
    process.exit(1);
});
