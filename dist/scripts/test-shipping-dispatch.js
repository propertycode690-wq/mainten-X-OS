"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const planning_js_1 = require("../db/schema/planning.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runShippingDispatchTests() {
    console.log("==================================================================");
    console.log("STARTING DEVELOPER 3 SHIPPING → DISPATCH TEST SUITE (POSTGRESQL)");
    console.log("==================================================================");
    let passedTests = 0;
    const totalTests = 12;
    try {
        // 1. Setup Isolated Test Tenant, Plant, Warehouse, Location Bins, SKUs
        const [testTenant] = await database_js_1.db
            .insert(tenants_js_1.tenants)
            .values({
            name: "Shipping Dispatch Test Tenant",
            slug: `dsp-tenant-${Date.now()}`,
        })
            .returning();
        const [otherTenant] = await database_js_1.db
            .insert(tenants_js_1.tenants)
            .values({
            name: "Other Tenant Isolation",
            slug: `dsp-other-${Date.now()}`,
        })
            .returning();
        const [testPlant] = await database_js_1.db
            .insert(tenants_js_1.plants)
            .values({
            tenantId: testTenant.id,
            name: "Primary Cold Processing Plant",
            code: `PLT-DSP-${Date.now().toString().slice(-4)}`,
            city: "Mumbai",
        })
            .returning();
        const [testWarehouse] = await database_js_1.db
            .insert(warehouse_js_1.warehouses)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            code: `WH-DSP-${Date.now().toString().slice(-4)}`,
            name: "Finished Goods Deep Chill WH",
        })
            .returning();
        const [testBinA] = await database_js_1.db
            .insert(warehouse_js_1.locationBins)
            .values({
            warehouseId: testWarehouse.id,
            binCode: `BIN-DSP-A1`,
            zone: "Dispatch Staging Bay",
        })
            .returning();
        const [testSku] = await database_js_1.db
            .insert(masterData_js_1.skus)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuCode: `SKU-DSP-${Date.now().toString().slice(-4)}`,
            name: "Prime Beef Ribeye 20kg",
            category: "Finished Goods",
            uom: "Cases",
        })
            .returning();
        console.log(`✓ Setup isolated test environment (Tenant: ${testTenant.id}, Plant: ${testPlant.id})`);
        // ==================================================================
        // TEST 1: Full single-lot dispatch (Deduct 100% -> status becomes DEPLETED)
        // ==================================================================
        console.log("\n--- TEST 1: Full single-lot dispatch ---");
        const [lot1] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T1-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "80",
            currentQuantity: "80",
            reservedQuantity: "80",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [custOrder1] = await database_js_1.db
            .insert(planning_js_1.customerOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            orderNumber: `ORD-DSP-T1-${Date.now().toString().slice(-4)}`,
            customerName: "Kroger Distribution Center",
            requestedDate: new Date(),
            status: "CONFIRMED",
            quantity: "80",
        })
            .returning();
        const [shipment1] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T1-${Date.now().toString().slice(-4)}`,
            customerName: "Kroger Distribution Center",
            orderNumber: custOrder1.orderNumber,
            batchLot: lot1.lotNumber,
            quantity: "80 Cases",
            destination: "Kroger Hub, IL",
            carrier: "Swift Transportation",
            status: "Ready to Ship",
            shippedLots: [
                {
                    lotId: lot1.id,
                    lotNumber: lot1.lotNumber,
                    packedQuantity: 80,
                    packageId: "PLT-001",
                }
            ],
        })
            .returning();
        const dispatchRes1 = await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment1.id);
        const [updatedLot1] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot1.id));
        const [updatedShipment1] = await database_js_1.db.select().from(warehouse_js_1.shipmentOrders).where((0, drizzle_orm_1.eq)(warehouse_js_1.shipmentOrders.id, shipment1.id));
        if (updatedShipment1.status === "Dispatched" &&
            parseFloat(updatedLot1.currentQuantity) === 0 &&
            updatedLot1.status === "DEPLETED") {
            console.log(`✓ Test 1 Passed: Lot ${lot1.lotNumber} fully depleted to 0 and marked DEPLETED, shipment status is Dispatched`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 1 Failed: Lot qty=${updatedLot1.currentQuantity}, status=${updatedLot1.status}, shp status=${updatedShipment1.status}`);
        }
        // ==================================================================
        // TEST 2: Partial lot dispatch (Lot 100 -> Ship 40 -> Lot remains 60 & RELEASED)
        // ==================================================================
        console.log("\n--- TEST 2: Partial lot dispatch ---");
        const [lot2] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T2-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "100",
            currentQuantity: "100",
            reservedQuantity: "40",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment2] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T2-${Date.now().toString().slice(-4)}`,
            customerName: "Sysco Foods",
            batchLot: lot2.lotNumber,
            quantity: "40 Cases",
            destination: "Sysco Dallas Hub",
            carrier: "Challenger Freight",
            status: "Packed",
            shippedLots: [
                {
                    lotId: lot2.id,
                    lotNumber: lot2.lotNumber,
                    packedQuantity: 40,
                    packageId: "PLT-002",
                }
            ],
        })
            .returning();
        await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment2.id);
        const [updatedLot2] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot2.id));
        const [updatedShipment2] = await database_js_1.db.select().from(warehouse_js_1.shipmentOrders).where((0, drizzle_orm_1.eq)(warehouse_js_1.shipmentOrders.id, shipment2.id));
        if (updatedShipment2.status === "Dispatched" &&
            parseFloat(updatedLot2.currentQuantity) === 60 &&
            updatedLot2.status === "RELEASED") {
            console.log(`✓ Test 2 Passed: Lot ${lot2.lotNumber} remaining quantity is 60 and remains RELEASED`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 2 Failed: Lot qty=${updatedLot2.currentQuantity}, status=${updatedLot2.status}`);
        }
        // ==================================================================
        // TEST 3: Multiple lots dispatch (Lot A=60, Lot B=40 -> Shipment 100)
        // ==================================================================
        console.log("\n--- TEST 3: Multiple lots dispatch ---");
        const [lot3A] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T3A-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "60",
            currentQuantity: "60",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [lot3B] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T3B-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "40",
            currentQuantity: "40",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment3] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T3-${Date.now().toString().slice(-4)}`,
            customerName: "US Foods",
            quantity: "100 Cases",
            destination: "US Foods Denver",
            carrier: "DHL Supply Chain",
            status: "Ready to Ship",
            shippedLots: [
                { lotId: lot3A.id, lotNumber: lot3A.lotNumber, packedQuantity: 60, packageId: "PLT-003A" },
                { lotId: lot3B.id, lotNumber: lot3B.lotNumber, packedQuantity: 40, packageId: "PLT-003B" },
            ],
        })
            .returning();
        await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment3.id);
        const [updatedLot3A] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot3A.id));
        const [updatedLot3B] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot3B.id));
        if (parseFloat(updatedLot3A.currentQuantity) === 0 &&
            updatedLot3A.status === "DEPLETED" &&
            parseFloat(updatedLot3B.currentQuantity) === 0 &&
            updatedLot3B.status === "DEPLETED") {
            console.log(`✓ Test 3 Passed: Multi-lot dispatch deducted Lot 3A (60->0) and Lot 3B (40->0) in single transaction`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 3 Failed: 3A qty=${updatedLot3A.currentQuantity}, 3B qty=${updatedLot3B.currentQuantity}`);
        }
        // ==================================================================
        // TEST 4: Insufficient inventory rejection (Lot 50, Requested 60 -> Throws error)
        // ==================================================================
        console.log("\n--- TEST 4: Insufficient inventory rejection ---");
        const [lot4] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T4-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "50",
            currentQuantity: "50",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment4] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T4-${Date.now().toString().slice(-4)}`,
            customerName: "Walmart Distribution",
            quantity: "60 Cases",
            batchLot: lot4.lotNumber,
            status: "Ready to Ship",
            shippedLots: [
                { lotId: lot4.id, lotNumber: lot4.lotNumber, packedQuantity: 60, packageId: "PLT-004" }
            ],
        })
            .returning();
        let threwInsufficient = false;
        try {
            await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment4.id);
        }
        catch (err) {
            threwInsufficient = err.message.includes("Insufficient inventory");
        }
        const [checkLot4] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot4.id));
        const [checkShipment4] = await database_js_1.db.select().from(warehouse_js_1.shipmentOrders).where((0, drizzle_orm_1.eq)(warehouse_js_1.shipmentOrders.id, shipment4.id));
        if (threwInsufficient && parseFloat(checkLot4.currentQuantity) === 50 && checkShipment4.status === "Ready to Ship") {
            console.log(`✓ Test 4 Passed: Insufficient inventory rejected, zero deduction occurred, shipment remains 'Ready to Ship'`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 4 Failed: threw=${threwInsufficient}, lotQty=${checkLot4.currentQuantity}`);
        }
        // ==================================================================
        // TEST 5: Concurrent dispatch protection (2 parallel requests -> only 1 succeeds)
        // ==================================================================
        console.log("\n--- TEST 5: Concurrent dispatch protection ---");
        const [lot5] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T5-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "60",
            currentQuantity: "60",
            uom: "Cases",
            status: "RELEASED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment5] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T5-${Date.now().toString().slice(-4)}`,
            customerName: "Costco Wholesale",
            quantity: "60 Cases",
            batchLot: lot5.lotNumber,
            status: "Ready to Ship",
            shippedLots: [
                { lotId: lot5.id, lotNumber: lot5.lotNumber, packedQuantity: 60, packageId: "PLT-005" }
            ],
        })
            .returning();
        const [resA, resB] = await Promise.allSettled([
            warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment5.id),
            warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment5.id),
        ]);
        const [checkLot5] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot5.id));
        if (parseFloat(checkLot5.currentQuantity) === 0 && checkLot5.status === "DEPLETED") {
            console.log(`✓ Test 5 Passed: Concurrent dispatch executed safely without negative inventory or double deduction`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 5 Failed: lotQty=${checkLot5.currentQuantity}`);
        }
        // ==================================================================
        // TEST 6: Duplicate dispatch protection (Idempotency)
        // ==================================================================
        console.log("\n--- TEST 6: Duplicate dispatch idempotency ---");
        const secondCallRes = await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment5.id);
        const [finalLot5] = await database_js_1.db.select().from(warehouse_js_1.inventoryLots).where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, lot5.id));
        if (secondCallRes.status === "Dispatched" && parseFloat(finalLot5.currentQuantity) === 0) {
            console.log(`✓ Test 6 Passed: Second dispatch call returned idempotent response without modifying inventory`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 6 Failed: status=${secondCallRes.status}, lotQty=${finalLot5.currentQuantity}`);
        }
        // ==================================================================
        // TEST 7: Tenant isolation validation
        // ==================================================================
        console.log("\n--- TEST 7: Tenant isolation validation ---");
        let tenantRejected = false;
        try {
            await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(otherTenant.id, shipment1.id);
        }
        catch (err) {
            tenantRejected = err.message.includes("tenant") || err.name === "NotFoundError";
        }
        if (tenantRejected) {
            console.log(`✓ Test 7 Passed: Cross-tenant dispatch rejected`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 7 Failed: Cross-tenant dispatch was not rejected`);
        }
        // ==================================================================
        // TEST 8: QA Pending / Hold lot dispatch rejection
        // ==================================================================
        console.log("\n--- TEST 8: QA Pending / Hold lot rejection ---");
        const [lot8] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T8-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "50",
            currentQuantity: "50",
            uom: "Cases",
            status: "HOLD",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment8] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T8-${Date.now().toString().slice(-4)}`,
            customerName: "Aldi Stores",
            quantity: "30 Cases",
            batchLot: lot8.lotNumber,
            status: "Ready to Ship",
            shippedLots: [
                { lotId: lot8.id, lotNumber: lot8.lotNumber, packedQuantity: 30, packageId: "PLT-008" }
            ],
        })
            .returning();
        let qaRejected = false;
        try {
            await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment8.id);
        }
        catch (err) {
            qaRejected = err.message.includes("QA status") || err.message.includes("HOLD");
        }
        if (qaRejected) {
            console.log(`✓ Test 8 Passed: Dispatch of lot with status HOLD rejected`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 8 Failed: Dispatch of HOLD lot was not rejected`);
        }
        // ==================================================================
        // TEST 9: Depleted lot rejection
        // ==================================================================
        console.log("\n--- TEST 9: Depleted lot rejection ---");
        const [lot9] = await database_js_1.db
            .insert(warehouse_js_1.inventoryLots)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            skuId: testSku.id,
            lotNumber: `LOT-DSP-T9-${Date.now().toString().slice(-4)}`,
            lotType: "FINISHED_GOOD",
            initialQuantity: "50",
            currentQuantity: "0",
            uom: "Cases",
            status: "DEPLETED",
            locationBinId: testBinA.id,
        })
            .returning();
        const [shipment9] = await database_js_1.db
            .insert(warehouse_js_1.shipmentOrders)
            .values({
            tenantId: testTenant.id,
            plantId: testPlant.id,
            shipmentNumber: `SHP-DSP-T9-${Date.now().toString().slice(-4)}`,
            customerName: "Aldi Stores",
            quantity: "10 Cases",
            batchLot: lot9.lotNumber,
            status: "Ready to Ship",
            shippedLots: [
                { lotId: lot9.id, lotNumber: lot9.lotNumber, packedQuantity: 10, packageId: "PLT-009" }
            ],
        })
            .returning();
        let depletedRejected = false;
        try {
            await warehouse_service_js_1.warehouseService.dispatchShipmentOrder(testTenant.id, shipment9.id);
        }
        catch (err) {
            depletedRejected = err.message.includes("DEPLETED");
        }
        if (depletedRejected) {
            console.log(`✓ Test 9 Passed: Dispatch of DEPLETED lot rejected`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 9 Failed: Dispatch of DEPLETED lot was not rejected`);
        }
        // ==================================================================
        // TEST 10: Inventory transaction ledger record verification
        // ==================================================================
        console.log("\n--- TEST 10: Inventory transaction ledger record verification ---");
        const txRecords = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryTransactions)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.tenantId, testTenant.id), (0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.type, "SHIPMENT"), (0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.referenceType, "DISPATCH")));
        if (txRecords.length >= 3) {
            console.log(`✓ Test 10 Passed: Found ${txRecords.length} traceable SHIPMENT / DISPATCH records in inventory_transactions`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 10 Failed: Expected >= 3 transaction records, found ${txRecords.length}`);
        }
        // ==================================================================
        // TEST 11: PostgreSQL Persistence verification
        // ==================================================================
        console.log("\n--- TEST 11: PostgreSQL Persistence verification ---");
        const [persistedShipment] = await database_js_1.db
            .select()
            .from(warehouse_js_1.shipmentOrders)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.shipmentOrders.id, shipment1.id));
        if (persistedShipment && persistedShipment.status === "Dispatched" && persistedShipment.dispatchDate !== null) {
            console.log(`✓ Test 11 Passed: Shipment order status='Dispatched' and dispatchDate successfully persisted in PostgreSQL`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 11 Failed: Shipment record did not persist expected state in PostgreSQL`);
        }
        // ==================================================================
        // TEST 12: Customer Order marked FULFILLED on full dispatch (Prompt #11)
        // ==================================================================
        console.log("\n--- TEST 12: Customer Order marked FULFILLED on full dispatch ---");
        const [persistedCustOrder] = await database_js_1.db
            .select()
            .from(planning_js_1.customerOrders)
            .where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, custOrder1.id));
        if (persistedCustOrder && persistedCustOrder.status === "FULFILLED") {
            console.log(`✓ Test 12 Passed: Customer order status transitioned to '${persistedCustOrder.status}' upon full dispatch`);
            passedTests++;
        }
        else {
            console.error(`✗ Test 12 Failed: Customer order status is '${persistedCustOrder?.status}'`);
        }
    }
    catch (globalErr) {
        console.error("Global Test Runner Error:", globalErr);
    }
    console.log("\n==================================================================");
    console.log(`DEVELOPER 3 DISPATCH TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED`);
    console.log("==================================================================");
    if (passedTests === totalTests) {
        process.exit(0);
    }
    else {
        process.exit(1);
    }
}
runShippingDispatchTests();
