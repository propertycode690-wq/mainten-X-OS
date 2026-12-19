import { db } from "../config/database.js";
import { shipmentOrders, inventoryLots, locationBins, warehouses, inventoryTransactions } from "../db/schema/warehouse.js";
import { customerOrders } from "../db/schema/planning.js";
import { skus } from "../db/schema/masterData.js";
import { tenants, plants } from "../db/schema/tenants.js";
import { warehouseService } from "../modules/warehouse/warehouse.service.js";
import { eq, and } from "drizzle-orm";

async function runPickPackShipTests() {
  console.log("==================================================================");
  console.log("STARTING DEVELOPER 3 SHIPPING → PICK / PACK / SHIP TEST SUITE");
  console.log("==================================================================");

  let passedTests = 0;
  const totalTests = 12;

  try {
    // 1. Setup Isolated Test Tenant, Plant, Warehouse, Location Bins, SKUs
    const [testTenant] = await db
      .insert(tenants)
      .values({
        name: "PickPackShip Test Tenant",
        slug: `pps-tenant-${Date.now()}`,
      })
      .returning();

    const [testPlant] = await db
      .insert(plants)
      .values({
        tenantId: testTenant.id,
        name: "Primary Cold Processing Plant",
        code: `PLT-PPS-${Date.now().toString().slice(-4)}`,
        city: "Mumbai",
      })
      .returning();

    const [testWarehouse] = await db
      .insert(warehouses)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        code: `WH-PPS-${Date.now().toString().slice(-4)}`,
        name: "Finished Goods Deep Chill WH",
      })
      .returning();

    const [testBinA] = await db
      .insert(locationBins)
      .values({
        warehouseId: testWarehouse.id,
        binCode: `BIN-PPS-A1`,
        zone: "Cold Staging",
      })
      .returning();

    const [testBinB] = await db
      .insert(locationBins)
      .values({
        warehouseId: testWarehouse.id,
        binCode: `BIN-PPS-B2`,
        zone: "Cold Staging",
      })
      .returning();

    const [testSku] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        skuCode: `SKU-FG-${Date.now().toString().slice(-4)}`,
        name: "Premium Chilled Beef Cut 500g",
        category: "Finished Goods",
        uom: "kg",
      })
      .returning();

    // 2. Setup Customer Order & Shipment Order
    const [testCustomerOrder] = await db
      .insert(customerOrders)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        orderNumber: `ORD-PPS-${Date.now().toString().slice(-4)}`,
        customerName: "Supermarket Retail Chain Inc.",
        skuId: testSku.id,
        quantity: "150.00",
        priority: "NORMAL",
        requestedDate: new Date(Date.now() + 86400000 * 2),
        status: "CONFIRMED",
      })
      .returning();

    const [testShipment] = await db
      .insert(shipmentOrders)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        shipmentNumber: `SHP-PPS-${Date.now().toString().slice(-4)}`,
        customerName: "Supermarket Retail Chain Inc.",
        orderNumber: testCustomerOrder.orderNumber,
        finishedGoods: testSku.name,
        batchLot: "LOT-FG-ALLOC-1",
        quantity: "150.00",
        carrier: "Challenger Cold Logistics",
        destination: "Distribution Center 4, Mumbai",
        status: "Scheduled",
      })
      .returning();

    // 3. Setup FG Inventory Lots
    // Lot 1: Released, 100 kg
    const [lot1] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        locationBinId: testBinA.id,
        skuId: testSku.id,
        lotNumber: `LOT-FG-RELEASED-100-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        status: "RELEASED",
        initialQuantity: "100.00",
        currentQuantity: "100.00",
        uom: "kg",
        expiryDate: new Date(Date.now() + 86400000 * 30),
      })
      .returning();

    // Lot 2: Released, 50 kg
    const [lot2] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        locationBinId: testBinB.id,
        skuId: testSku.id,
        lotNumber: `LOT-FG-RELEASED-50-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        status: "RELEASED",
        initialQuantity: "50.00",
        currentQuantity: "50.00",
        uom: "kg",
        expiryDate: new Date(Date.now() + 86400000 * 45),
      })
      .returning();

    // Lot 3: QA Pending (Unreleased), 100 kg
    const [lot3QaPending] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        locationBinId: testBinA.id,
        skuId: testSku.id,
        lotNumber: `LOT-FG-QA-PENDING-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        status: "QA_PENDING",
        initialQuantity: "100.00",
        currentQuantity: "100.00",
        uom: "kg",
        expiryDate: new Date(Date.now() + 86400000 * 60),
      })
      .returning();

    // Lot 4: Depleted (0 kg)
    const [lot4Depleted] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        locationBinId: testBinA.id,
        skuId: testSku.id,
        lotNumber: `LOT-FG-DEPLETED-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        status: "RELEASED",
        initialQuantity: "100.00",
        currentQuantity: "0.00",
        uom: "kg",
        expiryDate: new Date(Date.now() + 86400000 * 10),
      })
      .returning();

    // Lot 5: Released, but not allocated to this shipment
    const [lot5Unallocated] = await db
      .insert(inventoryLots)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        locationBinId: testBinA.id,
        skuId: testSku.id,
        lotNumber: `LOT-FG-UNALLOCATED-${Date.now().toString().slice(-4)}`,
        lotType: "FINISHED_GOOD",
        status: "RELEASED",
        initialQuantity: "200.00",
        currentQuantity: "200.00",
        uom: "kg",
        expiryDate: new Date(Date.now() + 86400000 * 20),
      })
      .returning();

    // 4. Create Lot Allocations (RESERVATION transactions) for Lot 1 (100kg) and Lot 2 (50kg)
    await db.insert(inventoryTransactions).values([
      {
        tenantId: testTenant.id,
        plantId: testPlant.id,
        lotId: lot1.id,
        type: "RESERVATION",
        quantity: "100.00",
        uom: "kg",
        fromBinId: lot1.locationBinId,
        referenceId: testShipment.shipmentNumber,
        referenceType: "SHIPMENT_ORDER",
        notes: "FEFO Outbound Reservation",
      },
      {
        tenantId: testTenant.id,
        plantId: testPlant.id,
        lotId: lot2.id,
        type: "RESERVATION",
        quantity: "50.00",
        uom: "kg",
        fromBinId: lot2.locationBinId,
        referenceId: testShipment.shipmentNumber,
        referenceType: "SHIPMENT_ORDER",
        notes: "FEFO Outbound Reservation",
      },
    ]);

    // =========================================================================
    // TEST 1: Retrieve Shipment Execution Details
    // =========================================================================
    console.log("\n[TEST 1] Querying Execution Details from PostgreSQL...");
    const execDetails = await warehouseService.getShipmentExecutionDetails(testTenant.id, testShipment.id);
    if (
      execDetails &&
      execDetails.shipment.id === testShipment.id &&
      execDetails.allocatedLots.length === 2 &&
      execDetails.summary.totalAllocated === 150 &&
      execDetails.summary.totalPicked === 0 &&
      execDetails.summary.totalPacked === 0
    ) {
      console.log("✓ TEST 1 PASSED: Retrieved 2 allocated lots totaling 150 kg with 0 picked/packed.");
      passedTests++;
    } else {
      console.error("✗ TEST 1 FAILED: Unexpected execution details:", execDetails);
    }

    // =========================================================================
    // TEST 2: Reject Pick for Unallocated Lot
    // =========================================================================
    console.log("\n[TEST 2] Verifying Rejection of Unallocated Lot...");
    try {
      await warehouseService.executeShipmentPick(
        testTenant.id,
        {
          shipmentId: testShipment.id,
          items: [{ lotId: lot5Unallocated.id, quantity: 50 }],
        },
        undefined
      );
      console.error("✗ TEST 2 FAILED: Allowed pick for unallocated lot!");
    } catch (err: any) {
      if (err.message.includes("not allocated") || err.message.includes("not found in allocation") || err.message.includes("not part of the active allocation")) {
        console.log(`✓ TEST 2 PASSED: Properly rejected unallocated lot: ${err.message}`);
        passedTests++;
      } else {
        console.error("✗ TEST 2 FAILED: Unexpected error:", err.message);
      }
    }

    // =========================================================================
    // TEST 3: Reject Over-Picking (> allocated quantity)
    // =========================================================================
    console.log("\n[TEST 3] Verifying Over-Picking Rejection (120 kg against 100 kg allocated)...");
    try {
      await warehouseService.executeShipmentPick(
        testTenant.id,
        {
          shipmentId: testShipment.id,
          items: [{ lotId: lot1.id, quantity: 120 }],
        },
        undefined
      );
      console.error("✗ TEST 3 FAILED: Allowed over-pick!");
    } catch (err: any) {
      if (err.message.includes("exceeds allocated quantity") || err.message.includes("Over-pick")) {
        console.log(`✓ TEST 3 PASSED: Properly rejected over-pick: ${err.message}`);
        passedTests++;
      } else {
        console.error("✗ TEST 3 FAILED: Unexpected error message:", err.message);
      }
    }

    // =========================================================================
    // TEST 4: Reject Pick for Non-RELEASED Lot (QA_PENDING)
    // =========================================================================
    console.log("\n[TEST 4] Verifying Rejection for QA_PENDING Lot...");
    try {
      // Temporarily create reservation for lot3 to test status check
      await db.insert(inventoryTransactions).values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        lotId: lot3QaPending.id,
        type: "RESERVATION",
        quantity: "50.00",
        uom: "kg",
        fromBinId: lot3QaPending.locationBinId,
        referenceId: testShipment.shipmentNumber,
        referenceType: "SHIPMENT_ORDER",
        notes: "Test QA check",
      });

      await warehouseService.executeShipmentPick(
        testTenant.id,
        {
          shipmentId: testShipment.id,
          items: [{ lotId: lot3QaPending.id, quantity: 50 }],
        },
        undefined
      );
      console.error("✗ TEST 4 FAILED: Allowed pick for QA_PENDING lot!");
    } catch (err: any) {
      if (err.message.includes("QA_PENDING") || err.message.includes("Must be RELEASED")) {
        console.log(`✓ TEST 4 PASSED: Rejected unreleased lot: ${err.message}`);
        passedTests++;
      } else {
        console.error("✗ TEST 4 FAILED: Unexpected error:", err.message);
      }
    }

    // =========================================================================
    // TEST 5: Reject Pick for Depleted Lot (0 quantity)
    // =========================================================================
    console.log("\n[TEST 5] Verifying Rejection for Depleted Lot...");
    try {
      await db.insert(inventoryTransactions).values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        lotId: lot4Depleted.id,
        type: "RESERVATION",
        quantity: "50.00",
        uom: "kg",
        fromBinId: lot4Depleted.locationBinId,
        referenceId: testShipment.shipmentNumber,
        referenceType: "SHIPMENT_ORDER",
        notes: "Test depleted check",
      });

      await warehouseService.executeShipmentPick(
        testTenant.id,
        {
          shipmentId: testShipment.id,
          items: [{ lotId: lot4Depleted.id, quantity: 10 }],
        },
        undefined
      );
      console.error("✗ TEST 5 FAILED: Allowed pick for depleted lot!");
    } catch (err: any) {
      if (err.message.toUpperCase().includes("DEPLETED") || err.message.includes("0 physical stock")) {
        console.log(`✓ TEST 5 PASSED: Rejected depleted lot: ${err.message}`);
        passedTests++;
      } else {
        console.error("✗ TEST 5 FAILED: Unexpected error:", err.message);
      }
    }

    // Clean up temporary reservations for test lots 3 and 4
    await db
      .delete(inventoryTransactions)
      .where(
        and(
          eq(inventoryTransactions.tenantId, testTenant.id),
          eq(inventoryTransactions.referenceType, "SHIPMENT_ORDER"),
          eq(inventoryTransactions.notes, "Test QA check")
        )
      );
    await db
      .delete(inventoryTransactions)
      .where(
        and(
          eq(inventoryTransactions.tenantId, testTenant.id),
          eq(inventoryTransactions.referenceType, "SHIPMENT_ORDER"),
          eq(inventoryTransactions.notes, "Test depleted check")
        )
      );

    // =========================================================================
    // TEST 6: Execute Valid Pick for Lot 1 (100 kg) and Lot 2 (50 kg)
    // =========================================================================
    console.log("\n[TEST 6] Executing Valid Pick for 100 kg (Lot 1) and 50 kg (Lot 2)...");
    const pickRes = await warehouseService.executeShipmentPick(
      testTenant.id,
      {
        shipmentId: testShipment.id,
        items: [
          { lotId: lot1.id, quantity: 100, binLocationId: testBinA.id },
          { lotId: lot2.id, quantity: 50, binLocationId: testBinB.id },
        ],
      },
      undefined
    );

    const execAfterPick = await warehouseService.getShipmentExecutionDetails(testTenant.id, testShipment.id);
    if (
      pickRes.success &&
      execAfterPick.summary.totalPicked === 150 &&
      execAfterPick.shipment.status === "Picked"
    ) {
      console.log("✓ TEST 6 PASSED: Pick executed cleanly in PostgreSQL (150 kg picked, status = Picked).");
      passedTests++;
    } else {
      console.error("✗ TEST 6 FAILED: Pick execution state mismatch:", execAfterPick);
    }

    // =========================================================================
    // TEST 7: Reject Over-Packing (> picked quantity)
    // =========================================================================
    console.log("\n[TEST 7] Verifying Over-Packing Rejection (120 kg packed against 100 kg picked for Lot 1)...");
    try {
      await warehouseService.executeShipmentPack(
        testTenant.id,
        {
          shipmentId: testShipment.id,
          packages: [
            {
              palletNo: "PLT-OVER-1",
              packageType: "Standard Pallet 48x40",
              lotId: lot1.id,
              quantity: 120,
            },
          ],
        },
        undefined
      );
      console.error("✗ TEST 7 FAILED: Allowed over-pack!");
    } catch (err: any) {
      if (err.message.includes("Over-pack") || err.message.includes("Attempting to pack")) {
        console.log(`✓ TEST 7 PASSED: Rejected over-packing: ${err.message}`);
        passedTests++;
      } else {
        console.error("✗ TEST 7 FAILED: Unexpected error:", err.message);
      }
    }

    // =========================================================================
    // TEST 8: Execute Valid Pallet Packing (Pallet 1 = 100kg Lot 1, Pallet 2 = 50kg Lot 2)
    // =========================================================================
    console.log("\n[TEST 8] Executing Valid Packing into Pallets (PLT-8801, PLT-8802)...");
    const packRes = await warehouseService.executeShipmentPack(
      testTenant.id,
      {
        shipmentId: testShipment.id,
        packages: [
          {
            palletNo: "PLT-8801",
            packageType: "Standard Pallet 48x40",
            lotId: lot1.id,
            quantity: 100,
          },
          {
            palletNo: "PLT-8802",
            packageType: "Standard Pallet 48x40",
            lotId: lot2.id,
            quantity: 50,
          },
        ],
      },
      undefined
    );

    const execAfterPack = await warehouseService.getShipmentExecutionDetails(testTenant.id, testShipment.id);
    if (
      packRes.success &&
      execAfterPack.summary.totalPacked === 150 &&
      execAfterPack.summary.packedPackagesCount === 2 &&
      execAfterPack.shipment.status === "Packed"
    ) {
      console.log("✓ TEST 8 PASSED: 150 kg packed into 2 pallets, status = Packed.");
      passedTests++;
    } else {
      console.error("✗ TEST 8 FAILED: Pack state mismatch:", execAfterPack);
    }

    // =========================================================================
    // TEST 9: Verify Handling Package Traceability Records
    // =========================================================================
    console.log("\n[TEST 9] Verifying Pallet Handling Traceability in PostgreSQL...");
    if (
      execAfterPack.packedPackages.length === 2 &&
      execAfterPack.packedPackages.some((p: any) => p.palletNo === "PLT-8801" && p.lotNumber === lot1.lotNumber && p.packedQuantity === 100) &&
      execAfterPack.packedPackages.some((p: any) => p.palletNo === "PLT-8802" && p.lotNumber === lot2.lotNumber && p.packedQuantity === 50)
    ) {
      console.log("✓ TEST 9 PASSED: All handling pallets, package types, lot IDs and quantities are tracked.");
      passedTests++;
    } else {
      console.error("✗ TEST 9 FAILED: Traceability mismatch:", execAfterPack.packedPackages);
    }

    // =========================================================================
    // TEST 10: Mark Ready for Dispatch (Staged with Trailer & Seal)
    // =========================================================================
    console.log("\n[TEST 10] Marking Shipment Ready for Dispatch with Trailer & Seal...");
    const readyRes = await warehouseService.executeShipmentReadyForDispatch(
      testTenant.id,
      testShipment.id,
      {
        trailerNo: "TR-CHALLENGER-77",
        sealNo: "SL-SECURE-9921",
      }
    );

    const [stagedShipment] = await db
      .select()
      .from(shipmentOrders)
      .where(and(eq(shipmentOrders.tenantId, testTenant.id), eq(shipmentOrders.id, testShipment.id)));

    if (
      readyRes.success &&
      stagedShipment.status === "Ready to Ship" &&
      stagedShipment.trailerNo === "TR-CHALLENGER-77" &&
      stagedShipment.sealNo === "SL-SECURE-9921"
    ) {
      console.log("✓ TEST 10 PASSED: Shipment successfully marked 'Ready to Ship' with trailer & seal saved.");
      passedTests++;
    } else {
      console.error("✗ TEST 10 FAILED: Ready state mismatch:", stagedShipment);
    }

    // =========================================================================
    // TEST 11: Verify ZERO Premature FG Inventory Deduction
    // =========================================================================
    console.log("\n[TEST 11] Verifying ZERO Physical Inventory Deduction in PostgreSQL...");
    const [freshLot1] = await db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, testTenant.id), eq(inventoryLots.id, lot1.id)));

    const [freshLot2] = await db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, testTenant.id), eq(inventoryLots.id, lot2.id)));

    if (
      parseFloat(freshLot1.currentQuantity) === 100.0 &&
      freshLot1.status === "RELEASED" &&
      parseFloat(freshLot2.currentQuantity) === 50.0 &&
      freshLot2.status === "RELEASED"
    ) {
      console.log("✓ TEST 11 PASSED: Physical Finished Goods inventory (current_quantity & status) remain completely untouched.");
      passedTests++;
    } else {
      console.error("✗ TEST 11 FAILED: Inventory was prematurely deducted!", { freshLot1, freshLot2 });
    }

    // =========================================================================
    // TEST 12: Verify ZERO Premature Customer Order Fulfillment
    // =========================================================================
    console.log("\n[TEST 12] Verifying ZERO Premature Customer Order Fulfillment...");
    const [freshOrder] = await db
      .select()
      .from(customerOrders)
      .where(and(eq(customerOrders.tenantId, testTenant.id), eq(customerOrders.id, testCustomerOrder.id)));

    if (freshOrder && freshOrder.status === "CONFIRMED") {
      console.log("✓ TEST 12 PASSED: Customer order status remains 'CONFIRMED' (not marked FULFILLED).");
      passedTests++;
    } else {
      console.error("✗ TEST 12 FAILED: Customer order status was changed prematurely!", freshOrder);
    }

    console.log("\n==================================================================");
    console.log(`TEST SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
    console.log("==================================================================");

    // Clean up test data
    await db.delete(inventoryTransactions).where(eq(inventoryTransactions.tenantId, testTenant.id));
    await db.delete(shipmentOrders).where(eq(shipmentOrders.tenantId, testTenant.id));
    await db.delete(customerOrders).where(eq(customerOrders.tenantId, testTenant.id));
    await db.delete(inventoryLots).where(eq(inventoryLots.tenantId, testTenant.id));
    await db.delete(locationBins).where(eq(locationBins.warehouseId, testWarehouse.id));
    await db.delete(warehouses).where(eq(warehouses.tenantId, testTenant.id));
    await db.delete(skus).where(eq(skus.tenantId, testTenant.id));
    await db.delete(plants).where(eq(plants.tenantId, testTenant.id));
    await db.delete(tenants).where(eq(tenants.id, testTenant.id));
    console.log("Test tenant & tables cleaned up successfully.");

    process.exit(passedTests === totalTests ? 0 : 1);
  } catch (error: any) {
    console.error("FATAL ERROR in Pick/Pack/Ship Test Suite:", error);
    process.exit(1);
  }
}

runPickPackShipTests();
