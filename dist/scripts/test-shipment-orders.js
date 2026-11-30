"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const planning_js_1 = require("../db/schema/planning.js");
const masterData_js_1 = require("../db/schema/masterData.js");
const tenants_js_1 = require("../db/schema/tenants.js");
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runShipmentOrdersTests() {
    console.log("==================================================================");
    console.log("STARTING DEVELOPER 3 SHIPPING → SHIPMENT ORDERS TEST SUITE (POSTGRESQL)");
    console.log("==================================================================");
    let passedTests = 0;
    const totalTests = 12;
    // 1. Setup Tenant A & Tenant B, Plants, Warehouses, Location Bins, SKUs, and Customer Orders
    const [testTenantA] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "Shipment Test Tenant A",
        slug: `ship-tenant-a-${Date.now()}`,
    })
        .returning();
    const [testTenantB] = await database_js_1.db
        .insert(tenants_js_1.tenants)
        .values({
        name: "Shipment Test Tenant B",
        slug: `ship-tenant-b-${Date.now()}`,
    })
        .returning();
    const [testPlantA] = await database_js_1.db
        .insert(tenants_js_1.plants)
        .values({
        tenantId: testTenantA.id,
        name: "Mumbai Meat Processing Plant",
        code: `PLT-MUM-${Date.now().toString().slice(-4)}`,
        city: "Mumbai",
    })
        .returning();
    const [testPlantB] = await database_js_1.db
        .insert(tenants_js_1.plants)
        .values({
        tenantId: testTenantB.id,
        name: "Delhi Processing Plant",
        code: `PLT-DEL-${Date.now().toString().slice(-4)}`,
        city: "Delhi",
    })
        .returning();
    const [testWarehouseA] = await database_js_1.db
        .insert(warehouse_js_1.warehouses)
        .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        code: `WH-MUM-${Date.now().toString().slice(-4)}`,
        name: "Mumbai Cold Distribution Center",
    })
        .returning();
    const [testBinA] = await database_js_1.db
        .insert(warehouse_js_1.locationBins)
        .values({
        warehouseId: testWarehouseA.id,
        binCode: "BIN-SHIP-01",
        zone: "COLD_FG",
        rack: "R-01",
        shelf: "S-01",
        bin: "B-01",
    })
        .returning();
    const [testSkuA] = await database_js_1.db
        .insert(masterData_js_1.skus)
        .values({
        tenantId: testTenantA.id,
        skuCode: `SKU-BEEF-TEND-${Date.now().toString().slice(-4)}`,
        name: "Halal Angus Beef Tenderloin 8oz",
        category: "FINISHED_GOOD",
        uom: "Cases",
    })
        .returning();
    const [testSkuB] = await database_js_1.db
        .insert(masterData_js_1.skus)
        .values({
        tenantId: testTenantB.id,
        skuCode: `SKU-TENANT-B-${Date.now().toString().slice(-4)}`,
        name: "Tenant B Secret Beef",
        category: "FINISHED_GOOD",
        uom: "Cases",
    })
        .returning();
    // Create Customer Orders for Tenant A and Tenant B
    const orderNumA = `PO-KR-${Date.now().toString().slice(-5)}`;
    const [custOrderA] = await database_js_1.db
        .insert(planning_js_1.customerOrders)
        .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        orderNumber: orderNumA,
        customerName: "Kroger Supermarkets Central",
        skuId: testSkuA.id,
        quantity: "150.00",
        priority: "NORMAL",
        requestedDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "CONFIRMED",
        deliveryAddress: "Kroger Cold Logistics Hub, Bay 14, Dallas TX",
    })
        .returning();
    const orderNumB = `PO-TB-${Date.now().toString().slice(-5)}`;
    const [custOrderB] = await database_js_1.db
        .insert(planning_js_1.customerOrders)
        .values({
        tenantId: testTenantB.id,
        plantId: testPlantB.id,
        orderNumber: orderNumB,
        customerName: "Tenant B Customer Depot",
        skuId: testSkuB.id,
        quantity: "200.00",
        priority: "URGENT",
        requestedDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        status: "CONFIRMED",
        deliveryAddress: "Delhi Regional Hub, India",
    })
        .returning();
    // Create an allocated FG lot for Tenant A to test allocation linkage
    const [allocatedLotA] = await database_js_1.db
        .insert(warehouse_js_1.inventoryLots)
        .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        lotNumber: `LOT-FG-ALLOC-${Date.now().toString().slice(-4)}`,
        skuId: testSkuA.id,
        lotType: "FINISHED_GOOD",
        status: "RELEASED",
        initialQuantity: "150.00",
        currentQuantity: "150.00",
        reservedQuantity: "50.00", // 50 cases reserved
        uom: "Cases",
        locationBinId: testBinA.id,
        expiryDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        mfgDate: new Date(),
    })
        .returning();
    try {
        // -------------------------------------------------------------
        // Test 1: Shipment Order list with Tenant Isolation
        // -------------------------------------------------------------
        console.log("\n[Test 1] Shipment Order List: Query shipments for authenticated tenant");
        const listRes = await warehouse_service_js_1.warehouseService.listShipmentOrders(testTenantA.id);
        if (Array.isArray(listRes.shipmentOrders) && listRes.shipmentOrders.length === 0) {
            console.log("  PASS: Tenant A initial shipment list is clean and isolated.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Unexpected initial shipment list:", listRes);
        }
        // -------------------------------------------------------------
        // Test 2: Valid Shipment Creation through PostgreSQL Service
        // -------------------------------------------------------------
        console.log("\n[Test 2] Shipment Creation: Create valid shipment order linked to customer order & plant");
        const createdShipment = await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
            shipmentNumber: `SHP-TEST-001-${Date.now().toString().slice(-4)}`,
            customer: custOrderA.customerName,
            orderNumber: custOrderA.orderNumber,
            skuCode: testSkuA.skuCode,
            quantity: "50 Cases",
            plantId: testPlantA.id,
            carrier: "Challenger Freight Lines",
            trailerNo: "TR-8812",
            sealNo: "SL-99120",
            bolNumber: "BOL-2026-901",
            destination: custOrderA.deliveryAddress,
            batchLot: allocatedLotA.lotNumber,
            status: "Scheduled"
        });
        if (createdShipment.id &&
            createdShipment.customer === custOrderA.customerName &&
            createdShipment.orderNumber === custOrderA.orderNumber &&
            createdShipment.quantity === "50 Cases" &&
            createdShipment.status === "Scheduled" &&
            createdShipment.batchLot === allocatedLotA.lotNumber) {
            console.log("  PASS: Shipment order successfully created and returned.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Shipment creation returned unexpected structure:", createdShipment);
        }
        // -------------------------------------------------------------
        // Test 3: PostgreSQL Database Persistence & Re-query
        // -------------------------------------------------------------
        console.log("\n[Test 3] Persistence Verification: Re-query PostgreSQL database directly");
        const [dbShipment] = await database_js_1.db
            .select()
            .from(warehouse_js_1.shipmentOrders)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.shipmentOrders.id, createdShipment.id));
        if (dbShipment &&
            dbShipment.tenantId === testTenantA.id &&
            dbShipment.shipmentNumber === createdShipment.shipmentNumber &&
            dbShipment.orderNumber === custOrderA.orderNumber &&
            dbShipment.batchLot === allocatedLotA.lotNumber) {
            console.log("  PASS: Record directly persisted and verified in PostgreSQL shipment_orders table.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Database persistence verification failed:", dbShipment);
        }
        // -------------------------------------------------------------
        // Test 4: Invalid Quantity Rejection (0, negative, invalid)
        // -------------------------------------------------------------
        console.log("\n[Test 4] Quantity Validation: Reject 0, negative, and invalid quantities");
        let zeroQtyError = false;
        let negQtyError = false;
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                customer: "Acme Groceries",
                quantity: "0 Cases"
            });
        }
        catch (e) {
            if (e.message?.includes("greater than zero"))
                zeroQtyError = true;
        }
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                customer: "Acme Groceries",
                quantity: "-15 Cases"
            });
        }
        catch (e) {
            if (e.message?.includes("greater than zero"))
                negQtyError = true;
        }
        if (zeroQtyError && negQtyError) {
            console.log("  PASS: 0 and negative quantities properly rejected.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Quantity validation failed: zeroQtyError=", zeroQtyError, "negQtyError=", negQtyError);
        }
        // -------------------------------------------------------------
        // Test 5: Invalid SKU Rejection
        // -------------------------------------------------------------
        console.log("\n[Test 5] SKU Validation: Reject non-existent SKU code");
        let invalidSkuError = false;
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                customer: "Acme Groceries",
                skuCode: "SKU-DOES-NOT-EXIST-9999",
                quantity: "20 Cases"
            });
        }
        catch (e) {
            if (e.message?.includes("not found"))
                invalidSkuError = true;
        }
        if (invalidSkuError) {
            console.log("  PASS: Non-existent SKU rejected cleanly.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Invalid SKU was not rejected.");
        }
        // -------------------------------------------------------------
        // Test 6: Cross-Tenant Customer Order Reference Rejection
        // -------------------------------------------------------------
        console.log("\n[Test 6] Cross-Tenant Customer Order Rejection: Tenant A referencing Tenant B's Customer Order");
        let crossOrderError = false;
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                customer: "Infiltrator Corp",
                orderNumber: custOrderB.orderNumber, // Belongs to Tenant B!
                quantity: "30 Cases"
            });
        }
        catch (e) {
            if (e.message?.includes("Cross-tenant") || e.message?.includes("not found")) {
                crossOrderError = true;
            }
        }
        if (crossOrderError) {
            console.log("  PASS: Cross-tenant customer order reference successfully blocked.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Cross-tenant customer order was accepted!");
        }
        // -------------------------------------------------------------
        // Test 7: Strict Cross-Tenant Read / Modify Isolation
        // -------------------------------------------------------------
        console.log("\n[Test 7] Tenant Isolation: Tenant B cannot list or modify Tenant A's shipment");
        const listB = await warehouse_service_js_1.warehouseService.listShipmentOrders(testTenantB.id);
        const tenantBHasTenantAShipment = listB.shipmentOrders.some((s) => s.id === createdShipment.id);
        let tenantBUpdateError = false;
        try {
            await warehouse_service_js_1.warehouseService.updateShipmentOrder(testTenantB.id, createdShipment.id, {
                status: "Dispatched"
            });
        }
        catch (e) {
            tenantBUpdateError = true;
        }
        if (!tenantBHasTenantAShipment && tenantBUpdateError) {
            console.log("  PASS: Tenant B cannot see or modify Tenant A's shipment order.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Tenant isolation failed:", { tenantBHasTenantAShipment, tenantBUpdateError });
        }
        // -------------------------------------------------------------
        // Test 8: Invalid Plant Rejection
        // -------------------------------------------------------------
        console.log("\n[Test 8] Plant Validation: Reject plant belonging to another tenant");
        let invalidPlantError = false;
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                customer: "Valid Customer",
                quantity: "10 Cases",
                plantId: testPlantB.id // Belongs to Tenant B!
            });
        }
        catch (e) {
            if (e.message?.includes("Plant") || e.message?.includes("tenant"))
                invalidPlantError = true;
        }
        if (invalidPlantError) {
            console.log("  PASS: Cross-tenant / invalid plant rejected.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Invalid plant was accepted.");
        }
        // -------------------------------------------------------------
        // Test 9: Duplicate Shipment Number Protection
        // -------------------------------------------------------------
        console.log("\n[Test 9] Duplicate Protection: Reject duplicate shipment number");
        let duplicateError = false;
        try {
            await warehouse_service_js_1.warehouseService.createShipmentOrder(testTenantA.id, {
                shipmentNumber: createdShipment.shipmentNumber, // Same shipmentNumber
                customer: custOrderA.customerName,
                quantity: "50 Cases",
                preventDuplicate: true
            });
        }
        catch (e) {
            if (e.message?.includes("Duplicate") || e.message?.includes("already exists")) {
                duplicateError = true;
            }
        }
        if (duplicateError) {
            console.log("  PASS: Duplicate shipment submission prevented cleanly.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Duplicate shipment submission was allowed.");
        }
        // -------------------------------------------------------------
        // Test 10: Customer Order Linkage & Metadata Enrichment
        // -------------------------------------------------------------
        console.log("\n[Test 10] Customer Order Linkage: Verify shipment order is linked to Customer Order");
        const listAAfter = await warehouse_service_js_1.warehouseService.listShipmentOrders(testTenantA.id);
        const foundShipment = listAAfter.shipmentOrders.find((s) => s.id === createdShipment.id);
        if (foundShipment &&
            foundShipment.orderNumber === custOrderA.orderNumber &&
            foundShipment.destination === custOrderA.deliveryAddress &&
            foundShipment.customerOrderPriority === "NORMAL") {
            console.log("  PASS: Shipment correctly enriched with originating Customer Order metadata.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Customer order linkage check failed:", foundShipment);
        }
        // -------------------------------------------------------------
        // Test 11: Existing FG Allocation Linkage (No New Allocation)
        // -------------------------------------------------------------
        console.log("\n[Test 11] FG Allocation Linkage: Verify shipment order references existing allocated lot");
        if (foundShipment && foundShipment.batchLot === allocatedLotA.lotNumber) {
            console.log("  PASS: Shipment correctly references existing allocated FG lot without re-running FEFO.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Allocated lot linkage check failed:", foundShipment);
        }
        // -------------------------------------------------------------
        // Test 12: Zero Inventory Deduction & Zero Customer Order Fulfillment
        // -------------------------------------------------------------
        console.log("\n[Test 12] Zero Inventory Deduction & Zero Customer Fulfillment Verification");
        // 1. Verify inventory_lots is untouched
        const [reloadedLot] = await database_js_1.db
            .select()
            .from(warehouse_js_1.inventoryLots)
            .where((0, drizzle_orm_1.eq)(warehouse_js_1.inventoryLots.id, allocatedLotA.id));
        // 2. Verify customer_orders is untouched (NOT FULFILLED)
        const [reloadedCustOrder] = await database_js_1.db
            .select()
            .from(planning_js_1.customerOrders)
            .where((0, drizzle_orm_1.eq)(planning_js_1.customerOrders.id, custOrderA.id));
        const lotUntouched = Number(reloadedLot.currentQuantity) === 150 && reloadedLot.status === "RELEASED";
        const orderNotFulfilled = reloadedCustOrder.status === "CONFIRMED"; // Untouched!
        if (lotUntouched && orderNotFulfilled) {
            console.log("  PASS: Finished Goods inventory quantity (150.00) & status (RELEASED) untouched, and Customer Order status (CONFIRMED) untouched.");
            passedTests++;
        }
        else {
            console.error("  FAIL: Unexpected mutation detected:", { reloadedLot, reloadedCustOrder });
        }
    }
    catch (error) {
        console.error("FATAL ERROR in test execution:", error);
    }
    console.log("\n==================================================================");
    console.log(`TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED`);
    console.log("==================================================================");
    if (passedTests === totalTests) {
        console.log("ALL DEVELOPER 3 SHIPPING → SHIPMENT ORDERS TESTS PASSED PERFECTLY!");
        process.exit(0);
    }
    else {
        console.error("SOME TESTS FAILED! Please review logs above.");
        process.exit(1);
    }
}
runShipmentOrdersTests().catch((err) => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
});
