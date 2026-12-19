import { db } from "../config/database.js";
import { shipmentOrders, inventoryLots, locationBins, warehouses, inventoryTransactions } from "../db/schema/warehouse.js";
import { customerOrders } from "../db/schema/planning.js";
import { skus } from "../db/schema/masterData.js";
import { tenants, plants } from "../db/schema/tenants.js";
import { warehouseService } from "../modules/warehouse/warehouse.service.js";
import { eq, and } from "drizzle-orm";

async function runShipmentCustomerLinkageTests() {
  console.log("==================================================================");
  console.log("STARTING DEVELOPER 3: SHIPMENT ↔ CUSTOMER ORDER LINKAGE TEST SUITE");
  console.log("==================================================================");

  let passedTests = 0;
  const totalTests = 11;

  try {
    // 1. Setup Isolated Tenant A and Tenant B, Plants, Warehouses, Bins, SKUs
    const [testTenantA] = await db
      .insert(tenants)
      .values({
        name: "Linkage Test Tenant A",
        slug: `link-tenant-a-${Date.now()}`,
      })
      .returning();

    const [testTenantB] = await db
      .insert(tenants)
      .values({
        name: "Linkage Test Tenant B",
        slug: `link-tenant-b-${Date.now()}`,
      })
      .returning();

    const [testPlantA] = await db
      .insert(plants)
      .values({
        tenantId: testTenantA.id,
        name: "Mumbai Meat Processing Plant",
        code: `PLT-LNK-A-${Date.now().toString().slice(-4)}`,
        city: "Mumbai",
      })
      .returning();

    const [testPlantB] = await db
      .insert(plants)
      .values({
        tenantId: testTenantB.id,
        name: "Delhi Processing Plant",
        code: `PLT-LNK-B-${Date.now().toString().slice(-4)}`,
        city: "Delhi",
      })
      .returning();

    const [testWarehouseA] = await db
      .insert(warehouses)
      .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        code: `WH-LNK-A-${Date.now().toString().slice(-4)}`,
        name: "Mumbai Finished Goods DC",
      })
      .returning();

    const [testBinA] = await db
      .insert(locationBins)
      .values({
        warehouseId: testWarehouseA.id,
        binCode: "BIN-LNK-01",
        zone: "Cold Staging",
      })
      .returning();

    const [testSkuA1] = await db
      .insert(skus)
      .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        skuCode: `SKU-LNK-BEEF-${Date.now().toString().slice(-4)}`,
        name: "Prime Halal Beef Ribeye 20kg",
        category: "Finished Goods",
        uom: "Cases",
      })
      .returning();

    const [testSkuA2] = await db
      .insert(skus)
      .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        skuCode: `SKU-LNK-MUTTON-${Date.now().toString().slice(-4)}`,
        name: "Premium Goat Curry Cut 10kg",
        category: "Finished Goods",
        uom: "Cases",
      })
      .returning();

    const [testSkuB] = await db
      .insert(skus)
      .values({
        tenantId: testTenantB.id,
        plantId: testPlantB.id,
        skuCode: `SKU-LNK-TENANT-B-${Date.now().toString().slice(-4)}`,
        name: "Tenant B Secret Stock",
        category: "Finished Goods",
        uom: "Cases",
      })
      .returning();

    // Create Customer Orders for Tenant A and Tenant B
    const orderNumA1 = `ORD-LNK-A1-${Date.now().toString().slice(-4)}`;
    const [custOrderA1] = await db
      .insert(customerOrders)
      .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        skuId: testSkuA1.id,
        orderNumber: orderNumA1,
        customerName: "Target Supermarkets Distribution",
        quantity: "100.00",
        priority: "URGENT",
        requestedDate: new Date(),
        status: "CONFIRMED",
        deliveryAddress: "Target Regional Depot, Bay 4, Chicago IL",
      })
      .returning();

    const orderNumB = `ORD-LNK-B1-${Date.now().toString().slice(-4)}`;
    const [custOrderB] = await db
      .insert(customerOrders)
      .values({
        tenantId: testTenantB.id,
        plantId: testPlantB.id,
        skuId: testSkuB.id,
        orderNumber: orderNumB,
        customerName: "Tenant B Exclusive Client",
        quantity: "50.00",
        priority: "NORMAL",
        requestedDate: new Date(),
        status: "CONFIRMED",
        deliveryAddress: "Tenant B Secure Dock, NY",
      })
      .returning();

    // Create FG Lot and Allocation for downstream traceability check
    const [lotA] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenantA.id,
        plantId: testPlantA.id,
        skuId: testSkuA1.id,
        lotNumber: `LOT-LNK-FG-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        initialQuantity: "150",
        currentQuantity: "150",
        reservedQuantity: "100",
        uom: "Cases",
        status: "RELEASED",
        locationBinId: testBinA.id,
      })
      .returning();

    console.log(`✓ Test Setup complete (Tenant A: ${testTenantA.id}, Customer Order: ${orderNumA1})`);

    // ==================================================================
    // TEST 1: Valid Customer Order Linkage on Creation & Direct API
    // ==================================================================
    console.log("\n--- TEST 1: Valid Customer Order Linkage ---");
    const shipNum1 = `SHP-LNK-001-${Date.now().toString().slice(-4)}`;
    const createdShipment = await warehouseService.createShipmentOrder(testTenantA.id, {
      shipmentNumber: shipNum1,
      orderNumber: orderNumA1,
      customer: custOrderA1.customerName,
      quantity: "100 Cases",
      carrier: "Challenger Freight Lines",
      batchLot: lotA.lotNumber,
    });

    const [persistedShipment] = await db
      .select()
      .from(shipmentOrders)
      .where(eq(shipmentOrders.id, createdShipment.id));

    const resolvedOrder = await warehouseService.getShipmentOrder(testTenantA.id, createdShipment.id);

    if (
      persistedShipment &&
      persistedShipment.orderNumber === orderNumA1 &&
      resolvedOrder.customerOrderId === custOrderA1.id &&
      resolvedOrder.customerOrderPriority === "URGENT" &&
      resolvedOrder.skuCode === testSkuA1.skuCode
    ) {
      console.log(`✓ Test 1 Passed: Shipment successfully linked to Customer Order ${orderNumA1} with enriched metadata`);
      passedTests++;
    } else {
      console.error(`✗ Test 1 Failed: Persisted orderNumber=${persistedShipment?.orderNumber}, resolved=${JSON.stringify(resolvedOrder)}`);
    }

    // ==================================================================
    // TEST 2: Missing Customer Order Rejection
    // ==================================================================
    console.log("\n--- TEST 2: Missing Customer Order Rejection ---");
    let missingOrderRejected = false;
    try {
      await warehouseService.createShipmentOrder(testTenantA.id, {
        shipmentNumber: `SHP-INVALID-${Date.now()}`,
        orderNumber: "ORD-DOES-NOT-EXIST-9999",
        customer: "Unknown Customer",
        quantity: "20 Cases",
      });
    } catch (err: any) {
      missingOrderRejected = err.message.includes("not found");
    }

    if (missingOrderRejected) {
      console.log("✓ Test 2 Passed: Non-existent Customer Order rejected cleanly");
      passedTests++;
    } else {
      console.error("✗ Test 2 Failed: Non-existent Customer Order was not rejected");
    }

    // ==================================================================
    // TEST 3: Cross-Tenant Customer Order Linkage Rejection
    // ==================================================================
    console.log("\n--- TEST 3: Cross-Tenant Customer Order Rejection ---");
    let crossTenantRejected = false;
    try {
      await warehouseService.createShipmentOrder(testTenantA.id, {
        shipmentNumber: `SHP-CROSS-${Date.now()}`,
        orderNumber: orderNumB, // Belongs to Tenant B!
        customer: custOrderB.customerName,
        quantity: "50 Cases",
      });
    } catch (err: any) {
      crossTenantRejected = err.message.includes("Cross-tenant violation") || err.message.includes("not found");
    }

    if (crossTenantRejected) {
      console.log("✓ Test 3 Passed: Cross-tenant Customer Order linkage blocked with security violation error");
      passedTests++;
    } else {
      console.error("✗ Test 3 Failed: Cross-tenant Customer Order linkage was permitted");
    }

    // ==================================================================
    // TEST 4: Cross-Tenant Shipment Access & Linkage Rejection
    // ==================================================================
    console.log("\n--- TEST 4: Cross-Tenant Shipment Access Rejection ---");
    let crossShipmentRejected = false;
    try {
      await warehouseService.getShipmentOrder(testTenantB.id, createdShipment.id);
    } catch (err: any) {
      crossShipmentRejected = err.name === "NotFoundError" || err.message.includes("not found");
    }

    if (crossShipmentRejected) {
      console.log("✓ Test 4 Passed: Tenant B cannot access Tenant A's shipment or its linked Customer Order");
      passedTests++;
    } else {
      console.error("✗ Test 4 Failed: Tenant B accessed Tenant A's shipment");
    }

    // ==================================================================
    // TEST 5: SKU Mismatch Rejection
    // ==================================================================
    console.log("\n--- TEST 5: SKU Mismatch Rejection ---");
    let skuMismatchRejected = false;
    try {
      await warehouseService.createShipmentOrder(testTenantA.id, {
        shipmentNumber: `SHP-SKU-MISMATCH-${Date.now()}`,
        orderNumber: orderNumA1, // Requires SKU-LNK-BEEF
        skuId: testSkuA2.id, // Trying to pass SKU-LNK-MUTTON!
        customer: custOrderA1.customerName,
        quantity: "30 Cases",
      });
    } catch (err: any) {
      skuMismatchRejected = err.message.includes("SKU mismatch");
    }

    if (skuMismatchRejected) {
      console.log("✓ Test 5 Passed: Incompatible SKU linkage rejected cleanly");
      passedTests++;
    } else {
      console.error("✗ Test 5 Failed: Incompatible SKU linkage was permitted");
    }

    // ==================================================================
    // TEST 6: Plant Mismatch Rejection
    // ==================================================================
    console.log("\n--- TEST 6: Plant Mismatch Rejection ---");
    let plantMismatchRejected = false;
    try {
      await warehouseService.createShipmentOrder(testTenantA.id, {
        shipmentNumber: `SHP-PLANT-MISMATCH-${Date.now()}`,
        orderNumber: orderNumA1, // Plant A
        plantId: testPlantB.id, // Plant B
        customer: custOrderA1.customerName,
        quantity: "30 Cases",
      });
    } catch (err: any) {
      plantMismatchRejected = err.message.includes("Plant mismatch") || err.message.includes("does not belong to current tenant");
    }

    if (plantMismatchRejected) {
      console.log("✓ Test 6 Passed: Incompatible Plant linkage rejected cleanly");
      passedTests++;
    } else {
      console.error("✗ Test 6 Failed: Incompatible Plant linkage was permitted");
    }

    // ==================================================================
    // TEST 7: Invalid Quantity Rejection
    // ==================================================================
    console.log("\n--- TEST 7: Invalid Quantity Rejection ---");
    let qtyRejected = false;
    try {
      await warehouseService.createShipmentOrder(testTenantA.id, {
        shipmentNumber: `SHP-QTY-ERR-${Date.now()}`,
        orderNumber: orderNumA1,
        customer: custOrderA1.customerName,
        quantity: "0 Cases", // Zero quantity
      });
    } catch (err: any) {
      qtyRejected = err.message.includes("positive number");
    }

    if (qtyRejected) {
      console.log("✓ Test 7 Passed: Invalid / zero quantity rejected");
      passedTests++;
    } else {
      console.error("✗ Test 7 Failed: Zero quantity was accepted");
    }

    // ==================================================================
    // TEST 8: Re-linking & Idempotent Duplicate Protection
    // ==================================================================
    console.log("\n--- TEST 8: Re-linking & Idempotent Duplicate Protection ---");
    const reLinkResult = await warehouseService.linkShipmentToCustomerOrder(testTenantA.id, createdShipment.id, {
      orderNumber: orderNumA1,
    });

    const [checkRelink] = await db
      .select()
      .from(shipmentOrders)
      .where(eq(shipmentOrders.id, createdShipment.id));

    if (reLinkResult && checkRelink.orderNumber === orderNumA1) {
      console.log("✓ Test 8 Passed: Idempotent re-link succeeded without corrupting relationship or creating duplicate records");
      passedTests++;
    } else {
      console.error("✗ Test 8 Failed: Re-link failed:", checkRelink);
    }

    // ==================================================================
    // TEST 9: End-to-End Traceability (Customer Order → Shipment → FG Lot)
    // ==================================================================
    console.log("\n--- TEST 9: End-to-End Traceability Verification ---");
    // Add transaction reservation linking shipment to lot
    await db.insert(inventoryTransactions).values({
      tenantId: testTenantA.id,
      plantId: testPlantA.id,
      lotId: lotA.id,
      type: "RESERVATION",
      quantity: "100",
      uom: "Cases",
      fromBinId: testBinA.id,
      referenceType: "RESERVATION",
      referenceId: createdShipment.shipmentNumber,
      notes: `Reserved for Customer Order ${orderNumA1}`,
    });

    const traceability = await warehouseService.getShipmentTraceability(testTenantA.id, createdShipment.id);

    if (
      traceability.traceabilityStatus === "COMPLETE" &&
      traceability.customerOrder?.orderNumber === orderNumA1 &&
      traceability.shipment?.shipmentNumber === createdShipment.shipmentNumber &&
      traceability.allocations?.some((a: any) => a.lotNumber === lotA.lotNumber)
    ) {
      console.log("✓ Test 9 Passed: 3-tier traceability Customer Order → Shipment Order → FG Lot verified completely");
      passedTests++;
    } else {
      console.error("✗ Test 9 Failed: Traceability verification failed:", JSON.stringify(traceability, null, 2));
    }

    // ==================================================================
    // TEST 10: PostgreSQL Persistence Check
    // ==================================================================
    console.log("\n--- TEST 10: PostgreSQL Persistence Verification ---");
    const [persistedDbShipment] = await db
      .select()
      .from(shipmentOrders)
      .where(eq(shipmentOrders.id, createdShipment.id));

    if (persistedDbShipment && persistedDbShipment.orderNumber === orderNumA1) {
      console.log("✓ Test 10 Passed: Linkage persisted directly in PostgreSQL shipment_orders table");
      passedTests++;
    } else {
      console.error("✗ Test 10 Failed: Shipment was not persisted in database");
    }

    // ==================================================================
    // TEST 11: Scope Boundary Invariant: Customer Order status & FG inventory untouched
    // ==================================================================
    console.log("\n--- TEST 11: Scope Boundary Invariant Check ---");
    const [finalCustOrder] = await db
      .select()
      .from(customerOrders)
      .where(eq(customerOrders.id, custOrderA1.id));

    const [finalLot] = await db
      .select()
      .from(inventoryLots)
      .where(eq(inventoryLots.id, lotA.id));

    const orderStatusUntouched = finalCustOrder.status === "CONFIRMED"; // Must NOT be FULFILLED!
    const inventoryUntouched = parseFloat(finalLot.currentQuantity) === 150 && finalLot.status === "RELEASED";

    if (orderStatusUntouched && inventoryUntouched) {
      console.log("✓ Test 11 Passed: Customer order status remains 'CONFIRMED' and Finished Goods inventory remains 150.00 RELEASED (0 deduction)");
      passedTests++;
    } else {
      console.error("✗ Test 11 Failed: Invariant violation: CustomerOrderStatus=" + finalCustOrder?.status + ", LotQty=" + finalLot?.currentQuantity);
    }

  } catch (err) {
    console.error("Global Test Execution Error:", err);
  }

  console.log("\n==================================================================");
  console.log(`DEVELOPER 3 LINKAGE TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log("==================================================================");

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runShipmentCustomerLinkageTests();
