"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runTests() {
    console.log("=== STARTING DEVELOPER 3 TASK #4 WMS TRANSFERS E2E TESTS ===");
    // Setup: Find tenant, warehouses, bins, and a testable lot
    const [wh] = await database_js_1.db.select().from(warehouse_js_1.warehouses).limit(1);
    if (!wh)
        throw new Error("No warehouse found.");
    const tenantId = wh.tenantId;
    const dummyTenantId = "22222222-3333-4444-5555-666666666666";
    const allBins = await database_js_1.db.select().from(warehouse_js_1.locationBins).where((0, drizzle_orm_1.eq)(warehouse_js_1.locationBins.warehouseId, wh.id));
    if (allBins.length < 2)
        throw new Error("Need at least 2 location bins to test transfers.");
    const binA = allBins[0];
    const binB = allBins[1];
    console.log(`[SETUP] Tenant: ${tenantId}, Warehouse: ${wh.name}`);
    console.log(`[SETUP] Bin A: ${binA.binCode} (${binA.id}), Bin B: ${binB.binCode} (${binB.id})`);
    // Create a dedicated test lot in Bin A
    const testLotNumber = `LOT-TRF-TEST-${Date.now().toString().slice(-4)}`;
    const [sku] = await database_js_1.db.select().from(masterData_js_1.skus).limit(1);
    if (!sku)
        throw new Error("No SKU found.");
    const [testLot] = await database_js_1.db.insert(warehouse_js_1.inventoryLots).values({
        tenantId: tenantId,
        plantId: wh.plantId,
        skuId: sku.id,
        lotNumber: testLotNumber,
        lotType: "FINISHED_GOOD",
        initialQuantity: "100.0000",
        currentQuantity: "100.0000",
        reservedQuantity: "0.0000",
        uom: "kg",
        locationBinId: binA.id,
        status: "RELEASED",
    }).returning();
    console.log(`[SETUP] Created test lot '${testLot.lotNumber}' in Bin A (${binA.binCode}) with qty 100 kg`);
    // TEST 1: Full Lot Transfer (Bin A -> Bin B)
    console.log("\n[TEST 1] Executing full lot transfer from Bin A to Bin B...");
    const transfer1 = await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
        lotNumber: testLot.lotNumber,
        sourceLocation: binA.binCode,
        destinationBinId: binB.id,
        notes: "E2E Test Transfer to Bin B"
    });
    console.log(" -> Result:", transfer1.message);
    if (transfer1.to !== binB.binCode || transfer1.status !== "COMPLETED") {
        throw new Error("TEST 1 FAILED: Transfer did not return expected destination.");
    }
    // Verify in PostgreSQL
    const [recheckedLot1] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, testLot.id));
    if (recheckedLot1.locationBinId !== binB.id) {
        throw new Error("TEST 1 FAILED: PostgreSQL location_bin_id was not updated to Bin B!");
    }
    const [txRecord1] = await database_js_1.db.select().from(warehouse_js_1.inventoryTransactions).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.id, transfer1.transactionId));
    if (!txRecord1 || txRecord1.type !== "TRANSFER" || txRecord1.fromBinId !== binA.id || txRecord1.toBinId !== binB.id) {
        throw new Error("TEST 1 FAILED: Inventory transaction ledger record missing or invalid!");
    }
    console.log(" -> TEST 1 PASSED: Lot moved to Bin B and transaction ledger recorded in PostgreSQL.");
    // TEST 2: Source Mismatch Rejection
    console.log("\n[TEST 2] Attempting transfer claiming lot is in Bin A when it is in Bin B...");
    let sourceMismatchCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            sourceLocation: binA.binCode, // False claim
            destinationBinId: binB.id
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        sourceMismatchCaught = true;
    }
    if (!sourceMismatchCaught)
        throw new Error("TEST 2 FAILED: Source mismatch was not rejected!");
    console.log(" -> TEST 2 PASSED: Source mismatch correctly rejected.");
    // TEST 3: Invalid Destination Bin Rejection
    console.log("\n[TEST 3] Attempting transfer to nonexistent destination bin...");
    let invalidDestCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: "NON-EXISTENT-BIN-999"
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        invalidDestCaught = true;
    }
    if (!invalidDestCaught)
        throw new Error("TEST 3 FAILED: Invalid destination was not rejected!");
    console.log(" -> TEST 3 PASSED: Invalid destination rejected.");
    // TEST 4: Cross-Tenant Destination Rejection
    console.log("\n[TEST 4] Attempting cross-tenant inventory transfer...");
    let crossTenantCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(dummyTenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binA.id
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        crossTenantCaught = true;
    }
    if (!crossTenantCaught)
        throw new Error("TEST 4 FAILED: Cross-tenant transfer was not rejected!");
    console.log(" -> TEST 4 PASSED: Cross-tenant transfer rejected.");
    // TEST 5: Zero Quantity Rejection
    console.log("\n[TEST 5] Attempting transfer with quantity = 0...");
    let zeroQtyCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binA.id,
            quantity: 0
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        zeroQtyCaught = true;
    }
    if (!zeroQtyCaught)
        throw new Error("TEST 5 FAILED: Zero quantity was not rejected!");
    console.log(" -> TEST 5 PASSED: Zero quantity rejected.");
    // TEST 6: Negative Quantity Rejection
    console.log("\n[TEST 6] Attempting transfer with negative quantity...");
    let negQtyCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binA.id,
            quantity: -50
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        negQtyCaught = true;
    }
    if (!negQtyCaught)
        throw new Error("TEST 6 FAILED: Negative quantity was not rejected!");
    console.log(" -> TEST 6 PASSED: Negative quantity rejected.");
    // TEST 7: Quantity Greater than Available
    console.log("\n[TEST 7] Attempting transfer with quantity > available (101 kg vs 100 kg)...");
    let overQtyCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binA.id,
            quantity: 101
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        overQtyCaught = true;
    }
    if (!overQtyCaught)
        throw new Error("TEST 7 FAILED: Excessive quantity was not rejected!");
    console.log(" -> TEST 7 PASSED: Excessive quantity rejected.");
    // TEST 8: Same Source & Destination Rejection
    console.log("\n[TEST 8] Attempting transfer where destination is same as current location...");
    let sameBinCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binB.id // Lot is currently in Bin B
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        sameBinCaught = true;
    }
    if (!sameBinCaught)
        throw new Error("TEST 8 FAILED: Same-bin transfer was not rejected!");
    console.log(" -> TEST 8 PASSED: Same-bin transfer rejected.");
    // TEST 9: Depleted Lot Transfer Rejection
    console.log("\n[TEST 9] Attempting transfer on depleted lot...");
    // Mark lot depleted temporarily
    await database_js_1.db.update(warehouse_js_1.inventoryLots).set({ status: "DEPLETED", currentQuantity: "0.0000" }).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, testLot.id));
    let depletedCaught = false;
    try {
        await warehouse_service_js_1.warehouseService.executeInventoryTransfer(tenantId, {
            lotNumber: testLot.lotNumber,
            destinationBinId: binA.id
        });
    }
    catch (err) {
        console.log(" -> Caught expected error:", err.message);
        depletedCaught = true;
    }
    if (!depletedCaught)
        throw new Error("TEST 9 FAILED: Depleted lot transfer was not rejected!");
    console.log(" -> TEST 9 PASSED: Depleted lot transfer rejected.");
    // TEST 10: Live Movement History Query
    console.log("\n[TEST 10] Querying live movements and transfer logs from PostgreSQL...");
    const movementsRes = await warehouse_service_js_1.warehouseService.getOpsMovements(tenantId);
    console.log(` -> Found ${movementsRes.movements.length} material movements.`);
    const transferLogsRes = await warehouse_service_js_1.warehouseService.getOpsTransfers(tenantId);
    console.log(` -> Found ${transferLogsRes.transfers.length} transfer logs.`);
    if (movementsRes.movements.length === 0 || transferLogsRes.transfers.length === 0) {
        throw new Error("TEST 10 FAILED: Movements or transfers log was empty!");
    }
    console.log(" -> TEST 10 PASSED: Live audit ledger retrieved successfully.");
    // Clean up test lot and its transactions
    await database_js_1.db.delete(warehouse_js_1.inventoryTransactions).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.lotId, testLot.id));
    await database_js_1.db.delete(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, testLot.id));
    console.log("\n[CLEANUP] Test lot and transactions cleaned up cleanly.");
    console.log("\n========================================================");
    console.log("ALL 10 WMS TRANSFERS / MOVEMENTS TESTS PASSED (100%)!");
    console.log("========================================================\n");
}
runTests().then(() => process.exit(0)).catch((err) => {
    console.error("FATAL TEST ERROR:", err);
    process.exit(1);
});
