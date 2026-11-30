"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const planning_js_1 = require("../db/schema/planning.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runTests() {
    console.log("===============================================================================");
    console.log("DEVELOPER 3 TEST SUITE: Customer Order Fulfillment on Dispatch (Prompt #11)");
    console.log("===============================================================================\n");
    const warehouseService = new warehouse_service_js_1.WarehouseService();
    // 0. Setup test tenant, plant, and SKU
    const [tenantA] = await database_js_1.db.select().from(tenants_js_1.tenants).limit(1);
    const [plantA] = await database_js_1.db.select().from(tenants_js_1.plants).where((0, drizzle_orm_1.eq)(tenants_js_1.plants.tenantId, tenantA.id)).limit(1);
    const [skuA] = await database_js_1.db.select().from(masterData_js_1.skus).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.tenantId, tenantA.id)).limit(1);
    if (!tenantA || !plantA || !skuA) {
        console.error("❌ Test setup failed: Missing tenant, plant, or SKU in database.");
        process.exit(1);
    }
    // Find or create Tenant B for cross-tenant testing
    let [tenantB] = await database_js_1.db.select().from(tenants_js_1.tenants).where((0, drizzle_orm_1.sql) `id != ${tenantA.id}`).limit(1);
    if (!tenantB) {
        const [newTenant] = await database_js_1.db.insert(tenants_js_1.tenants).values({
            name: "Tenant B Isolation Test",
            slug: `tenant-b-${Date.now()}`
        }).returning();
        tenantB = newTenant;
    }
    console.log(`Using Tenant A: ${tenantA.name} (${tenantA.id})`);
    console.log(`Using Tenant B: ${tenantB.name} (${tenantB.id})`);
    console.log(`Using Plant: ${plantA.name} (${plantA.id})`);
    console.log(`Using SKU: ${skuA.name} (${skuA.id})\n`);
    let passedTests = 0;
    let totalTests = 10;
    try {
        // -------------------------------------------------------------------------
        // TEST 1: Full Single Shipment Dispatch -> customer_orders.status = FULFILLED
        // -------------------------------------------------------------------------
        console.log("--- TEST 1: Full Single Shipment Dispatch -> FULFILLED ---");
        const orderNum1 = `PO-TEST-FULL-${Date.now()}`;
        const [order1] = await database_js_1.db.insert(planning_js_1.customerOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: orderNum1,
            customerName: "Kroger Supermarkets",
            skuId: skuA.id,
            quantity: "100.00",
            status: "CONFIRMED",
            requestedDate: new Date()
        }).returning();
        const [lot1] = await database_js_1.db.insert(warehouse_js_1.inventoryLots).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuId: skuA.id,
            lotNumber: `LOT-TEST1-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            uom: "Cases",
            initialQuantity: "500",
            currentQuantity: "500",
            status: "RELEASED",
            expiryDate: new Date(Date.now() + 90 * 86400000)
        }).returning();
        const [shipment1] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-TEST1-${Date.now()}`,
            orderNumber: orderNum1,
            customerName: "Kroger Supermarkets",
            finishedGoods: skuA.name,
            batchLot: lot1.lotNumber,
            quantity: "100 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 100 }]
        }).returning();
        // Dispatch shipment
        await warehouseService.dispatchShipmentOrder(tenantA.id, shipment1.id, {
            carrier: "Swift Freight",
            trailerNo: "TR-101",
            sealNo: "SL-999"
        });
        const [updatedOrder1] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order1.id));
        if (updatedOrder1.status === "FULFILLED") {
            console.log("✅ TEST 1 PASSED: customer_orders.status is now 'FULFILLED'");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 1 FAILED: Expected 'FULFILLED', got '${updatedOrder1.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 2: Undispatched Shipment -> Customer Order does NOT become FULFILLED
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 2: Undispatched Shipment -> Status Unchanged ---");
        const orderNum2 = `PO-TEST-UNDISP-${Date.now()}`;
        const [order2] = await database_js_1.db.insert(planning_js_1.customerOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: orderNum2,
            customerName: "Walmart Distribution",
            skuId: skuA.id,
            quantity: "200.00",
            status: "CONFIRMED",
            requestedDate: new Date()
        }).returning();
        await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-TEST2-${Date.now()}`,
            orderNumber: orderNum2,
            customerName: "Walmart Distribution",
            quantity: "200 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 200 }]
        });
        const [checkedOrder2] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order2.id));
        if (checkedOrder2.status === "CONFIRMED") {
            console.log("✅ TEST 2 PASSED: Undispatched shipment did NOT fulfill customer order (remains 'CONFIRMED')");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 2 FAILED: Expected 'CONFIRMED', got '${checkedOrder2.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 3: Dispatch Failure -> Customer Order Status Unchanged
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 3: Dispatch Failure -> Status Unchanged ---");
        const orderNum3 = `PO-TEST-FAIL-${Date.now()}`;
        const [order3] = await database_js_1.db.insert(planning_js_1.customerOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: orderNum3,
            customerName: "Target Logistics",
            skuId: skuA.id,
            quantity: "150.00",
            status: "CONFIRMED",
            requestedDate: new Date()
        }).returning();
        // Create lot with HOLD status to trigger failure
        const [holdLot] = await database_js_1.db.insert(warehouse_js_1.inventoryLots).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            skuId: skuA.id,
            lotNumber: `LOT-HOLD-${Date.now()}`,
            lotType: "FINISHED_GOOD",
            uom: "Cases",
            initialQuantity: "150",
            currentQuantity: "150",
            status: "HOLD"
        }).returning();
        const [shipment3] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-TEST3-${Date.now()}`,
            orderNumber: orderNum3,
            customerName: "Target Logistics",
            quantity: "150 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: holdLot.lotNumber, quantity: 150 }]
        }).returning();
        try {
            await warehouseService.dispatchShipmentOrder(tenantA.id, shipment3.id);
            console.error("❌ TEST 3 FAILED: Expected dispatch to throw an error due to QA hold");
        }
        catch (err) {
            const [checkedOrder3] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order3.id));
            if (checkedOrder3.status === "CONFIRMED") {
                console.log("✅ TEST 3 PASSED: Dispatch failure cleanly prevented order fulfillment (remains 'CONFIRMED')");
                passedTests++;
            }
            else {
                console.error(`❌ TEST 3 FAILED: Expected 'CONFIRMED', got '${checkedOrder3.status}'`);
            }
        }
        // -------------------------------------------------------------------------
        // TEST 4: Partial Shipment (40 / 100) -> Status = PARTIALLY_FULFILLED
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 4: Partial Shipment (40 / 100) -> PARTIALLY_FULFILLED ---");
        const orderNum4 = `PO-TEST-PARTIAL-${Date.now()}`;
        const [order4] = await database_js_1.db.insert(planning_js_1.customerOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            orderNumber: orderNum4,
            customerName: "Costco Wholesale",
            skuId: skuA.id,
            quantity: "100.00",
            status: "CONFIRMED",
            requestedDate: new Date()
        }).returning();
        const [partialShipment] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-PART1-${Date.now()}`,
            orderNumber: orderNum4,
            customerName: "Costco Wholesale",
            batchLot: lot1.lotNumber,
            quantity: "40 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 40 }]
        }).returning();
        await warehouseService.dispatchShipmentOrder(tenantA.id, partialShipment.id);
        const [checkedOrder4] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order4.id));
        if (checkedOrder4.status === "PARTIALLY_FULFILLED") {
            console.log("✅ TEST 4 PASSED: Partial shipment (40/100) transitioned order to 'PARTIALLY_FULFILLED'");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 4 FAILED: Expected 'PARTIALLY_FULFILLED', got '${checkedOrder4.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 5: Multiple Shipments (40 + 60 = 100) -> FULFILLED on Second Dispatch
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 5: Multiple Shipments Completing Order -> FULFILLED ---");
        const [secondShipment] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-PART2-${Date.now()}`,
            orderNumber: orderNum4,
            customerName: "Costco Wholesale",
            batchLot: lot1.lotNumber,
            quantity: "60 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 60 }]
        }).returning();
        await warehouseService.dispatchShipmentOrder(tenantA.id, secondShipment.id);
        const [checkedOrder5] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order4.id));
        if (checkedOrder5.status === "FULFILLED") {
            console.log("✅ TEST 5 PASSED: Second shipment completing 100 total quantity transitioned order to 'FULFILLED'");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 5 FAILED: Expected 'FULFILLED', got '${checkedOrder5.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 6: Cross-Tenant Isolation
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 6: Cross-Tenant Isolation ---");
        const orderNum6 = `PO-TEST-TENANT-${Date.now()}`;
        // Order in Tenant B
        const [orderTenantB] = await database_js_1.db.insert(planning_js_1.customerOrders).values({
            tenantId: tenantB.id,
            plantId: plantA.id,
            orderNumber: orderNum6,
            customerName: "Cross-Tenant Customer",
            skuId: skuA.id,
            quantity: "100.00",
            status: "CONFIRMED",
            requestedDate: new Date()
        }).returning();
        // Shipment attempted in Tenant A with matching orderNumber
        const [shipmentTenantA] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-TENANT-A-${Date.now()}`,
            orderNumber: orderNum6,
            customerName: "Cross-Tenant Customer",
            batchLot: lot1.lotNumber,
            quantity: "100 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 100 }]
        }).returning();
        await warehouseService.dispatchShipmentOrder(tenantA.id, shipmentTenantA.id);
        const [checkedTenantBOrder] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, orderTenantB.id));
        if (checkedTenantBOrder.status === "CONFIRMED") {
            console.log("✅ TEST 6 PASSED: Cross-tenant dispatch from Tenant A did NOT affect Tenant B Customer Order");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 6 FAILED: Tenant B Customer Order was improperly modified to '${checkedTenantBOrder.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 7: Unlinked Shipment (No matching Customer Order)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 7: Unlinked Shipment ---");
        const [unlinkedShipment] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-UNLINKED-${Date.now()}`,
            orderNumber: `PO-NON-EXISTENT-${Date.now()}`,
            customerName: "Generic Consignee",
            batchLot: lot1.lotNumber,
            quantity: "50 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 50 }]
        }).returning();
        const dispatchedUnlinked = await warehouseService.dispatchShipmentOrder(tenantA.id, unlinkedShipment.id);
        if (dispatchedUnlinked && dispatchedUnlinked.status === "Dispatched") {
            console.log("✅ TEST 7 PASSED: Unlinked shipment dispatched cleanly without side effects");
            passedTests++;
        }
        else {
            console.error("❌ TEST 7 FAILED: Unlinked shipment dispatch encountered error");
        }
        // -------------------------------------------------------------------------
        // TEST 8: Idempotency (Repeat fulfillment on already fulfilled order)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 8: Idempotency Protection ---");
        const [thirdShipment] = await database_js_1.db.insert(warehouse_js_1.shipmentOrders).values({
            tenantId: tenantA.id,
            plantId: plantA.id,
            shipmentNumber: `SH-EXTRA-${Date.now()}`,
            orderNumber: orderNum4, // Already fulfilled order
            customerName: "Costco Wholesale",
            batchLot: lot1.lotNumber,
            quantity: "100 Cases",
            status: "Allocated",
            shippedLots: [{ lotNumber: lot1.lotNumber, quantity: 100 }]
        }).returning();
        await warehouseService.dispatchShipmentOrder(tenantA.id, thirdShipment.id);
        const [checkedIdempotentOrder] = await database_js_1.db.select().from(planning_js_1.customerOrders).where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, order4.id));
        if (checkedIdempotentOrder.status === "FULFILLED") {
            console.log("✅ TEST 8 PASSED: Repeated fulfillment safely preserved 'FULFILLED' status idempotently");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 8 FAILED: Status corrupted to '${checkedIdempotentOrder.status}'`);
        }
        // -------------------------------------------------------------------------
        // TEST 9: Persistence Verification via Direct SQL
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 9: PostgreSQL Persistence Verification ---");
        const rawQueryResult = await database_js_1.db.execute((0, drizzle_orm_1.sql) `SELECT id, order_number, status, updated_at FROM public.customer_orders WHERE id = ${order1.id}`);
        const persistedRow = (rawQueryResult.rows || [])[0];
        if (persistedRow && persistedRow.status === "FULFILLED") {
            console.log(`✅ TEST 9 PASSED: Direct PostgreSQL query confirmed status='${persistedRow.status}' persisted`);
            passedTests++;
        }
        else {
            console.error("❌ TEST 9 FAILED: PostgreSQL persistence check failed");
        }
        // -------------------------------------------------------------------------
        // TEST 10: Inventory Protection (Zero extra inventory transactions)
        // -------------------------------------------------------------------------
        console.log("\n--- TEST 10: Inventory Protection ---");
        // Verify inventory transactions only correspond to DISPATCH (from Prompt #9), no extra "FULFILLMENT" inventory mutation
        const txCount = await database_js_1.db
            .select({ count: (0, drizzle_orm_1.sql) `count(*)` })
            .from(warehouse_js_1.inventoryTransactions)
            .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.tenantId, tenantA.id), (0, drizzle_orm_1.eq)(warehouse_js_1.inventoryTransactions.referenceType, "FULFILLMENT")));
        const extraFulfillmentTxCount = Number(txCount[0]?.count || 0);
        if (extraFulfillmentTxCount === 0) {
            console.log("✅ TEST 10 PASSED: Customer Order fulfillment created 0 extra inventory transactions (inventory protected)");
            passedTests++;
        }
        else {
            console.error(`❌ TEST 10 FAILED: Found ${extraFulfillmentTxCount} unexpected inventory transactions`);
        }
    }
    catch (error) {
        console.error("❌ Fatal test error:", error);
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
runTests();
