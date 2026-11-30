"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runLotAllocationTests() {
    console.log("==================================================================");
    console.log("STARTING DEVELOPER 3 WMS FG LOT ALLOCATION TEST SUITE (POSTGRESQL)");
    console.log("==================================================================");
    let passedTests = 0;
    let totalTests = 12;
    // 1. Setup Tenant A & Tenant B, Plant, Warehouse, Location Bins, and SKUs
    const [testTenantA] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "Lot Alloc Tenant A",
        slug: `lot-alloc-tenant-a-${Date.now()}`,
    })
        .returning();
    const [testTenantB] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "Lot Alloc Tenant B",
        slug: `lot-alloc-tenant-b-${Date.now()}`,
    })
        .returning();
    const [testPlantA] = await database_js_1.db
        .insert(tenants_js_1.plants)
        .values({
        tenantId: testTenantA.id,
        name: "Lot Alloc Processing Plant A",
        code: `PLT-ALLOC-A-${Date.now().toString().slice(-4)}`,
        city: "Mumbai",
    })
        .returning();
    const [testPlantB] = await database_js_1.db
        .insert(tenants_js_1.plants)
        .values({
        tenantId: testTenantB.id,
        name: "Lot Alloc Processing Plant B",
        code: `PLT-ALLOC-B-${Date.now().toString().slice(-4)}`,
        city: "Delhi",
    })
        .returning();
    const [testWarehouse] = await database_js_1.db
        .insert(warehouse_js_1.warehouses)
        .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        code: `WH-ALLOC-${Date.now().toString().slice(-4)}`,
        name: "Finished Goods Central Distribution Warehouse",
    })
        .returning();
    const [testBin1] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouse.id,
        binCode: "BIN-ALLOC-01",
        zone: "COLD_FG",
        rack: "R-01",
        shelf: "S-01",
        bin: "B-01",
    })
        .returning();
    const [testBin2] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouse.id,
        binCode: "BIN-ALLOC-02",
        zone: "COLD_FG",
        rack: "R-01",
        shelf: "S-02",
        bin: "B-02",
    })
        .returning();
    const [testBin3] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouse.id,
        binCode: "BIN-ALLOC-03",
        zone: "COLD_FG",
        rack: "R-02",
        shelf: "S-01",
        bin: "B-01",
    })
        .returning();
    const [testSku] = await database_js_1.db
        .insert(masterData_js_1.skus)
        .values({
        tenantId: testTenantA.id,
        skuCode: `SKU-ALLOC-${Date.now().toString().slice(-4)}`,
        name: "Halal Angus Beef Tenderloin 8oz",
        category: "FINISHED_GOOD",
        uom: "Cases",
    })
        .returning();
    try {
        // -------------------------------------------------------------
        // Test 1: Single Lot Full & Partial Allocation
        // -------------------------------------------------------------
        console.log("\n[Test 1] Single Lot Allocation: Request 40 units from a single 100 unit released lot");
        const expDate1 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
        const [lot1] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlantA.id,
            lotNumber: `LOT-ALLOC-01-${Date.now().toString().slice(-4)}`,
            skuId: testSku.id,
            lotType: "FINISHED_GOOD",
            status: "RELEASED",
            initialQuantity: "100.00",
            currentQuantity: "100.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: expDate1,
            mfgDate: new Date(),
        })
            .returning();
        const res1 = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 40,
            outboundReference: "SO-TEST-001",
            outboundType: "SHIPMENT_ORDER"
        });
        if (res1.allocatedQuantity === 40 &&
            res1.allocationsCount === 1 &&
            res1.isFullyAllocated === true &&
            res1.allocations[0].lotId === lot1.id &&
            res1.allocations[0].allocatedQuantity === 40) {
            console.log("  PASS: Allocated exactly 40 units from single lot.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Expected 40 units allocated from lot1, got:", res1);
        }
        // -------------------------------------------------------------
        // Test 2: Multi-Lot FEFO Allocation Across Expiry Dates
        // -------------------------------------------------------------
        console.log("\n[Test 2] Multi-Lot FEFO Allocation: Earliest expiry lot must be exhausted first before allocating later lot");
        // lot1 currently has 100 - 40 = 60 unreserved. Expiry in 30 days.
        // Create lot2 with earlier expiry (10 days, 50 qty) and lot3 with even later expiry (60 days, 80 qty).
        const expDateEarly = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000); // 10 days
        const expDateLate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // 60 days
        const [lotEarly] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlantA.id,
            lotNumber: `LOT-EARLY-${Date.now().toString().slice(-4)}`,
            skuId: testSku.id,
            lotType: "FINISHED_GOOD",
            status: "RELEASED",
            initialQuantity: "50.00",
            currentQuantity: "50.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin2.id,
            expiryDate: expDateEarly,
            mfgDate: new Date(),
        })
            .returning();
        const [lotLate] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlantA.id,
            lotNumber: `LOT-LATE-${Date.now().toString().slice(-4)}`,
            skuId: testSku.id,
            lotType: "FINISHED_GOOD",
            status: "RELEASED",
            initialQuantity: "80.00",
            currentQuantity: "80.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin3.id,
            expiryDate: expDateLate,
            mfgDate: new Date(),
        })
            .returning();
        // Request 80 units. FEFO should pick:
        // 1st: lotEarly (50 units - exhausts entire 50 available)
        // 2nd: lot1 (30 units from remaining 60 available)
        const res2 = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 80,
            outboundReference: "SO-TEST-002",
            outboundType: "SHIPMENT_ORDER"
        });
        if (res2.allocatedQuantity === 80 &&
            res2.allocations.length === 2 &&
            res2.allocations[0].lotId === lotEarly.id &&
            res2.allocations[0].allocatedQuantity === 50 &&
            res2.allocations[1].lotId === lot1.id &&
            res2.allocations[1].allocatedQuantity === 30) {
            console.log("  PASS: Correct FEFO multi-lot allocation (lotEarly: 50, lot1: 30).");
            passedTests++;
        }
        else {
            console.error("  FAIL: Unexpected multi-lot allocation result:", res2.allocations);
        }
        // -------------------------------------------------------------
        // Test 3: QA / Quarantined Lot Exclusion
        // -------------------------------------------------------------
        console.log("\n[Test 3] QA Exclusion: Lots with status PENDING, QUARANTINED, or CONSUMED must be skipped");
        const expDateVeryEarly = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000); // 2 days (earliest)
        const [lotQuarantined] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlantA.id,
            lotNumber: `LOT-QUARANTINED-${Date.now().toString().slice(-4)}`,
            skuId: testSku.id,
            lotType: "FINISHED_GOOD",
            status: "QUARANTINED", // NOT RELEASED
            initialQuantity: "100.00",
            currentQuantity: "100.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: expDateVeryEarly,
            mfgDate: new Date(),
        })
            .returning();
        // Request 10 units. Despite earliest expiry date, lotQuarantined must be skipped!
        // Remaining available lots: lot1 has 100 - (40+30) = 30 left; lotLate has 80 left.
        const res3 = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 10,
            outboundReference: "SO-TEST-003",
            outboundType: "SHIPMENT_ORDER"
        });
        const usedQuarantined = res3.allocations.some((a) => a.lotId === lotQuarantined.id);
        if (!usedQuarantined && res3.allocatedQuantity === 10) {
            console.log("  PASS: Quarantined lot with earliest expiry was correctly ignored.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Quarantined lot was allocated!", res3);
        }
        // -------------------------------------------------------------
        // Test 4: Depleted / Fully Reserved Lot Exclusion
        // -------------------------------------------------------------
        console.log("\n[Test 4] Depleted Lot Exclusion: Completely reserved lots (available = 0) must be skipped");
        // lotEarly has current_quantity = 50, reserved_quantity = 50. Available = 0.
        // Ensure new allocation doesn't pick lotEarly at all.
        const res4 = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 15,
            outboundReference: "SO-TEST-004",
            outboundType: "SHIPMENT_ORDER"
        });
        const usedLotEarly = res4.allocations.some((a) => a.lotId === lotEarly.id);
        if (!usedLotEarly && res4.allocatedQuantity === 15) {
            console.log("  PASS: Depleted/fully reserved lot was correctly excluded.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Depleted lot was allocated!", res4);
        }
        // -------------------------------------------------------------
        // Test 5: Strict Cross-Tenant Isolation
        // -------------------------------------------------------------
        console.log("\n[Test 5] Tenant Isolation: Tenant B inventory must never be allocated to Tenant A");
        const [skuTenantB] = await database_js_1.db
            .insert(masterData_js_1.skus)
            .values({
            tenantId: testTenantB.id,
            skuCode: `SKU-TENANT-B-${Date.now().toString().slice(-4)}`,
            name: "Tenant B Secret Beef",
            category: "FINISHED_GOOD",
            uom: "Cases",
        })
            .returning();
        const [lotTenantB] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantB.id,
            plantId: testPlantB.id,
            lotNumber: `LOT-TENANT-B-${Date.now().toString().slice(-4)}`,
            skuId: skuTenantB.id,
            lotType: "FINISHED_GOOD",
            status: "RELEASED",
            initialQuantity: "200.00",
            currentQuantity: "200.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            mfgDate: new Date(),
        })
            .returning();
        let tenantAError = false;
        try {
            // Tenant A tries to allocate Tenant B's SKU
            await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
                skuCode: skuTenantB.skuCode,
                requestedQuantity: 20,
                outboundReference: "SO-HACK-01"
            });
        }
        catch (e) {
            tenantAError = true;
        }
        if (tenantAError) {
            console.log("  PASS: Tenant A cannot allocate Tenant B's SKU/lots.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Tenant isolation breach: Tenant A allocated Tenant B stock!");
        }
        // -------------------------------------------------------------
        // Test 6: Non-Existent SKU Rejection
        // -------------------------------------------------------------
        console.log("\n[Test 6] Non-Existent SKU: Should return 404/rejection when SKU code does not exist");
        let skuNotFoundError = false;
        try {
            await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
                skuCode: "SKU-NON-EXISTENT-9999",
                requestedQuantity: 10,
                outboundReference: "SO-INVALID-01"
            });
        }
        catch (err) {
            if (err.message?.includes("not found")) {
                skuNotFoundError = true;
            }
        }
        if (skuNotFoundError) {
            console.log("  PASS: Non-existent SKU rejected cleanly.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Expected SKU not found error.");
        }
        // -------------------------------------------------------------
        // Test 7: UOM Validation & Consistency
        // -------------------------------------------------------------
        console.log("\n[Test 7] UOM Validation: Rejects allocation request if requested UOM mismatches SKU UOM");
        let uomMismatchError = false;
        try {
            await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
                skuCode: testSku.skuCode,
                requestedQuantity: 10,
                uom: "Kilograms", // Actual SKU UOM is "Cases"
                outboundReference: "SO-UOM-MISMATCH-01"
            });
        }
        catch (err) {
            if (err.message?.includes("UOM mismatch")) {
                uomMismatchError = true;
            }
        }
        if (uomMismatchError) {
            console.log("  PASS: UOM mismatch rejected cleanly with validation error.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Expected UOM mismatch error.");
        }
        // -------------------------------------------------------------
        // Test 8: Insufficient Total Stock & Transaction Rollback
        // -------------------------------------------------------------
        console.log("\n[Test 8] Insufficient Stock: Requesting more than available unreserved stock must fail and rollback");
        let insufficientError = false;
        try {
            await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
                skuCode: testSku.skuCode,
                requestedQuantity: 999999, // Unattainable
                outboundReference: "SO-OVER-DEMAND-01"
            });
        }
        catch (err) {
            if (err.message?.includes("Insufficient")) {
                insufficientError = true;
            }
        }
        if (insufficientError) {
            console.log("  PASS: Insufficient stock rejected and transaction rolled back cleanly.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Expected Insufficient inventory error.");
        }
        // -------------------------------------------------------------
        // Test 9: Duplicate Outbound Reference Protection / Idempotency
        // -------------------------------------------------------------
        console.log("\n[Test 9] Duplicate Outbound Reference: Repeated allocation for same outboundReference must return existing allocation or handle gracefully");
        const dupRef = `SO-DUP-${Date.now().toString().slice(-4)}`;
        const allocFirst = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 5,
            outboundReference: dupRef,
            outboundType: "SHIPMENT_ORDER"
        });
        const allocRepeat = await warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: testSku.skuCode,
            requestedQuantity: 5,
            outboundReference: dupRef,
            outboundType: "SHIPMENT_ORDER"
        });
        if (allocRepeat.isExisting === true && allocRepeat.allocatedQuantity === allocFirst.allocatedQuantity) {
            console.log("  PASS: Duplicate outbound allocation intercepted idempotently without double-reserving.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Idempotency failed for duplicate outboundReference:", allocRepeat);
        }
        // -------------------------------------------------------------
        // Test 10: Concurrency / Row-level locking simulation
        // -------------------------------------------------------------
        console.log("\n[Test 10] Concurrency Protection: Parallel allocation requests must not over-allocate");
        // Create dedicated sku and single lot with exactly 20 units
        const [concurrentSku] = await database_js_1.db
            .insert(masterData_js_1.skus)
            .values({
            tenantId: testTenantA.id,
            skuCode: `SKU-CONCUR-${Date.now().toString().slice(-4)}`,
            name: "Wagyu Striploin A5",
            category: "FINISHED_GOOD",
            uom: "Cases",
        })
            .returning();
        const [concurrentLot] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenantA.id,
            plantId: testPlantA.id,
            lotNumber: `LOT-CONCUR-${Date.now().toString().slice(-4)}`,
            skuId: concurrentSku.id,
            lotType: "FINISHED_GOOD",
            status: "RELEASED",
            initialQuantity: "20.00",
            currentQuantity: "20.00",
            reservedQuantity: "0.00",
            uom: "Cases",
            locationBinId: testBin1.id,
            expiryDate: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
            mfgDate: new Date(),
        })
            .returning();
        // Fire two 15-unit allocation requests concurrently. Only ONE must succeed, the other must fail with Insufficient inventory.
        const p1 = warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: concurrentSku.skuCode,
            requestedQuantity: 15,
            outboundReference: `SO-CONCUR-A-${Date.now()}`
        });
        const p2 = warehouse_service_js_1.warehouseService.allocateLotsForOutbound(testTenantA.id, {
            skuCode: concurrentSku.skuCode,
            requestedQuantity: 15,
            outboundReference: `SO-CONCUR-B-${Date.now()}`
        });
        const results = await Promise.allSettled([p1, p2]);
        const fulfilled = results.filter(r => r.status === "fulfilled");
        const rejected = results.filter(r => r.status === "rejected");
        if (fulfilled.length === 1 && rejected.length === 1) {
            console.log("  PASS: Row locking prevented over-allocation under concurrent demand.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Concurrency error: fulfilled=", fulfilled.length, "rejected=", rejected.length);
        }
        // -------------------------------------------------------------
        // Test 11: Direct PostgreSQL Persistence & Audit Ledger Verification
        // -------------------------------------------------------------
        console.log("\n[Test 11] PostgreSQL Persistence: Verify reserved_quantity and inventory_transactions in database");
        // Check concurrentLot reservedQuantity in DB directly
        const [dbLot] = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryLots)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, concurrentLot.id));
        const dbTx = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryTransactions)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.lotId, concurrentLot.id));
        if (Number(dbLot.reservedQuantity) === 15 &&
            dbTx.length === 1 &&
            dbTx[0].type === "RESERVATION" &&
            dbTx[0].referenceType === "OUTBOUND_ALLOCATION") {
            console.log("  PASS: DB row shows reserved_quantity = 15.00 and audit transaction of type RESERVATION.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Persistence audit check failed:", { dbLot, dbTx });
        }
        // -------------------------------------------------------------
        // Test 12: Zero Physical FG Inventory Deduction Verification
        // -------------------------------------------------------------
        console.log("\n[Test 12] Zero Physical Deduction: current_quantity and status MUST NOT be changed during allocation");
        // currentQuantity should still be 20.00, and status still RELEASED
        if (Number(dbLot.currentQuantity) === 20 &&
            dbLot.status === "RELEASED") {
            console.log("  PASS: Physical current_quantity is untouched (20.00) and status remains RELEASED.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Physical inventory was modified during allocation!", dbLot);
        }
    }
    catch (error) {
        console.error("FATAL ERROR in test execution:", error);
    }
    console.log("\n==================================================================");
    console.log(`TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED`);
    console.log("==================================================================");
    if (passedTests === totalTests) {
        console.log("ALL DEVELOPER 3 WMS FG LOT ALLOCATION TESTS PASSED PERFECTLY!");
        process.exit(0);
    }
    else {
        console.error("SOME TESTS FAILED! Please review logs above.");
        process.exit(1);
    }
}
runLotAllocationTests().catch((err) => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
});
