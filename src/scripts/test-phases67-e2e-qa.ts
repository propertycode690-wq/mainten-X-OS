import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../config/database.js";
import { tenants, plants, companies } from "../db/schema/tenants.js";
import { skus, productFamilies, productionLines } from "../db/schema/masterData.js";
import { planningService } from "../modules/planning/planning.service.js";
import { masterDataService } from "../modules/master-data/masterData.service.js";
import { productionService } from "../modules/production/production.service.js";

async function runPhase6And7QA() {
  console.log("=== PHASE 6 & PHASE 7 END-TO-END QA SUITE ===");
  const suffix = Date.now().toString().slice(-6);

  const [testTenant] = await db
    .insert(tenants)
    .values({ name: `QA Tenant ${suffix}`, slug: `qa-e2e-${suffix}` })
    .returning();

  try {
    const [testCompany] = await db
      .insert(companies)
      .values({ tenantId: testTenant.id, code: `CQA-${suffix}`, name: "QA Manufacturing Co" })
      .returning();

    const [testPlant] = await db
      .insert(plants)
      .values({ tenantId: testTenant.id, companyId: testCompany.id, code: `PQA-${suffix}`, name: "QA Main Plant", city: "Indore" })
      .returning();

    // 1. Product Group & Master SKUs + Packaging (1000 Units = 1 Pallet)
    const [group] = await db
      .insert(productFamilies)
      .values({ tenantId: testTenant.id, code: `GRP-${suffix}`, name: "Smoked Meat Snacks" })
      .returning();

    const [fgSku] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        familyId: group.id,
        skuCode: `FG-QA-${suffix}`,
        name: "QA Smoked Turkey Stick",
        category: "Finished Goods",
        uom: "Units",
        minStockLevel: "0.00",
        isActive: true,
      })
      .returning();

    const [rmSku] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `RM-QA-${suffix}`,
        name: "Raw Turkey Breast",
        category: "Raw Material",
        uom: "KG",
        minStockLevel: "10.00",
        isActive: true,
      })
      .returning();

    await db.execute(sql`
      INSERT INTO public.packaging (tenant_id, pack_code, name, sku_id, sku_code, sku_name, units_per_pack, pallet_count, status)
      VALUES (${testTenant.id}, ${`PK-${suffix}`}, 'Pallet Spec', ${fgSku.id}::text, ${fgSku.skuCode}, ${fgSku.name}, 20, 50, 'Active')
    `);

    assert.equal(fgSku.familyId, group.id);
    console.log("PASS QA-1: Product Master, Product Group & Packaging (1,000 Units/Pallet) linked");

    // BOM: 100 Units FG = 50 KG Raw Turkey, yield 80%
    await masterDataService.createBom(testTenant.id, {
      finishedSkuId: fgSku.id,
      bomNumber: `BOM-QA-${suffix}`,
      batchSize: "100 Units",
      batchUom: "Units",
      yieldPercent: 80,
      status: "Active",
      components: [{ skuId: rmSku.id, skuCode: rmSku.skuCode, name: rmSku.name, quantity: 50, scrapFactor: "0", uom: "KG" }],
    } as any);

    // Line & Shift
    const [line] = await db
      .insert(productionLines)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        code: `LN-QA-${suffix}`,
        name: `QA Packaging Line ${suffix}`,
        lineType: "PACKAGING",
        nominalSpeedBpm: 10,
        status: "Active",
      })
      .returning();

    await db.execute(sql`
      INSERT INTO public.shifts (tenant_id, plant_id, code, name, start_time, end_time, is_active)
      VALUES (${testTenant.id}, ${testPlant.id}, ${`SHQ-${suffix}`}, 'Day Shift', '06:00', '14:00', true)
    `);

    // Seed Raw Material Lot: 1500 KG RELEASED
    const rmLotRes = await db.execute(sql`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES (
        ${testTenant.id}, ${testPlant.id}, ${rmSku.id}, ${`LOT-RM-${suffix}`}, 'RAW_MATERIAL', 1500.00, 1500.00, 0.00, 'KG', 'RELEASED'
      ) RETURNING id
    `);
    const rmLotId = (rmLotRes.rows[0] as any).id;

    // 2. Customer Order (1000 Units = 1 Pallet) + Demand Forecasts (1500 Approved + 800 Submitted)
    const custOrder = await planningService.createCustomerOrder(testTenant.id, testPlant.id, {
      customer: "Whole Foods QA",
      skuId: fgSku.id,
      quantity: 1,
      uom: "Pallets",
      requestedDate: "2026-12-28",
    });
    assert.equal(custOrder.baseQuantity, 1000);

    await planningService.createForecast(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      period: "2026-W52",
      baselineDemand: 1500,
      uom: "Units",
      status: "Approved",
    });
    await planningService.createForecast(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      period: "2026-W53",
      baselineDemand: 800,
      uom: "Units",
      status: "Submitted",
    });
    console.log("PASS QA-2: Customer Order (1 Pallet -> 1000 Units) & Approved Forecast created");

    // 3. MRP Calculations & Approval
    const mrpRows = await planningService.generateMrpBaselineRequirements(testTenant.id, testPlant.id);
    const fgMrp = mrpRows.find((r: any) => r.skuId === fgSku.id);
    const rmMrp = mrpRows.find((r: any) => r.skuId === rmSku.id);
    assert.equal(fgMrp.grossRequirement, 1500);
    assert.ok(Math.abs(rmMrp.grossRequirement - 937.5) < 0.01);
    assert.equal(rmMrp.availableStock, 1500);
    assert.equal(rmMrp.netShortage, 0);
    await planningService.approveMrpPlan(testTenant.id, fgMrp.id, "QA Planner");
    console.log("PASS QA-3: MRP BOM/Yield calculations & approval verified");

    // 4. Production Scheduling & Approval
    const sched = await planningService.createApsSchedule(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      lineId: line.id,
      mrpRequirementId: fgMrp.id,
      quantity: 1000,
      startTime: "2026-12-20T06:00:00Z",
      workingDays: 5,
    } as any);
    const cap = await planningService.getCapacityCalculations(testTenant.id, testPlant.id, { workingDays: 5 });
    assert.equal(cap.lines[0].availableHours, 40);
    assert.equal(cap.lines[0].hasConflict, false);
    await planningService.approveApsSchedule(testTenant.id, sched.id, "QA Planner");
    console.log("PASS QA-4: Production Scheduling & DB Shift Capacity verified");

    // 5. Production Order -> Raw Material Consumption -> Stock Deduction (Idempotent)
    const prodOrder = await productionService.generateOrderFromSchedule(testTenant.id, sched.id);
    await productionService.updateOrderStatus(testTenant.id, prodOrder.id, "RELEASED");

    const consRes = await productionService.recordRawMaterialConsumption(
      testTenant.id,
      prodOrder.id,
      { raw_material_id: rmSku.id, inventory_lot_id: rmLotId, actual_consumed_quantity: 250, uom: "KG" },
      null,
      testCompany.id,
      testPlant.id
    );
    const consumptionId = consRes.record?.id || consRes.records[0].id;

    const dedRes1 = await productionService.deductInventoryForConsumption(testTenant.id, prodOrder.id, consumptionId, {
      companyId: testCompany.id,
      plantId: testPlant.id,
    });
    assert.equal(dedRes1.remainingQuantity, 1250);

    // Retry deduction -> idempotent!
    const dedRes2 = await productionService.deductInventoryForConsumption(testTenant.id, prodOrder.id, consumptionId, {
      companyId: testCompany.id,
      plantId: testPlant.id,
    });
    assert.equal(dedRes2.alreadyDeducted, true);
    assert.equal(dedRes2.remainingQuantity, 1250);
    console.log("PASS QA-5: Raw material consumption deducted 1500 -> 1250 KG with idempotency");

    // 6. Partial Production (400) + Completion (600 -> 1000) -> Finished Goods Inventory
    const partOut = await productionService.recordOrderProductionOutput(testTenant.id, prodOrder.id, { producedQuantity: 400 });
    assert.equal(partOut.status, "IN_PROGRESS");

    const fullOut = await productionService.recordOrderProductionOutput(testTenant.id, prodOrder.id, { producedQuantity: 600 });
    assert.equal(fullOut.status, "COMPLETED");

    // Calling QA_PENDING status transition must NOT duplicate PRODUCTION_RECEIPT
    await productionService.updateOrderStatus(testTenant.id, prodOrder.id, "QA_PENDING");

    const fgLotCheck = await db.execute(sql`
      SELECT id, lot_number, current_quantity, status FROM public.inventory_lots
      WHERE tenant_id = ${testTenant.id} AND lot_type = 'FINISHED_GOOD'
    `);
    assert.equal(fgLotCheck.rows.length, 1);
    assert.equal(Number((fgLotCheck.rows[0] as any).current_quantity), 1000);

    const prodReceiptTx = await db.execute(sql`
      SELECT quantity FROM public.inventory_transactions
      WHERE tenant_id = ${testTenant.id} AND type = 'PRODUCTION_RECEIPT'
    `);
    const totalProdReceipt = prodReceiptTx.rows.reduce((s: number, r: any) => s + Number(r.quantity), 0);
    assert.equal(totalProdReceipt, 1000);
    console.log("PASS QA-6: Partial & completed production added exactly 1000 Units to Finished Goods Inventory");

    // 7. Outbound Shipments: Partial Shipment #1 (400 Units), Dispatch-only deduction, Idempotency & Partial Shipment #2 (600 Units)
    const ship1 = await planningService.createShipment(testTenant.id, {
      customerOrderId: custOrder.id,
      quantity: 400,
      uom: "Units",
      destination: "Whole Foods DC North",
      status: "Booked",
    });
    assert.equal(ship1.pallets, 0.4);
    assert.equal(ship1.inventoryDeducted, false);

    // Move to STAGED -> stock MUST still be 1000!
    await planningService.updateShipmentStatus(testTenant.id, ship1.id, "STAGED");
    const lotBeforeDispatch = await db.execute(sql`
      SELECT current_quantity FROM public.inventory_lots WHERE tenant_id = ${testTenant.id} AND lot_type = 'FINISHED_GOOD'
    `);
    assert.equal(Number((lotBeforeDispatch.rows[0] as any).current_quantity), 1000);

    // Dispatch Shipment #1 -> stock drops to 600, order becomes 'Partial Shipped'
    const disp1 = await planningService.updateShipmentStatus(testTenant.id, ship1.id, "DISPATCHED");
    assert.equal(disp1.inventoryDeducted, true);

    const lotAfterDisp1 = await db.execute(sql`
      SELECT current_quantity FROM public.inventory_lots WHERE tenant_id = ${testTenant.id} AND lot_type = 'FINISHED_GOOD'
    `);
    assert.equal(Number((lotAfterDisp1.rows[0] as any).current_quantity), 600);

    // Advance to DELIVERED -> MUST NOT deduct stock twice
    await planningService.updateShipmentStatus(testTenant.id, ship1.id, "DELIVERED");
    const lotAfterDeliv1 = await db.execute(sql`
      SELECT current_quantity FROM public.inventory_lots WHERE tenant_id = ${testTenant.id} AND lot_type = 'FINISHED_GOOD'
    `);
    assert.equal(Number((lotAfterDeliv1.rows[0] as any).current_quantity), 600);

    const coAfterDisp1 = (await planningService.listCustomerOrders(testTenant.id)).find((o: any) => o.id === custOrder.id);
    assert.equal(coAfterDisp1?.status, "Partial Shipped");

    // Over-shipment attempt (700 Units > 600 remaining) -> MUST REJECT
    await assert.rejects(
      planningService.createShipment(testTenant.id, {
        customerOrderId: custOrder.id,
        quantity: 700,
        uom: "Units",
        destination: "Whole Foods DC North",
      }),
      /exceeds remaining Customer Order quantity/i
    );

    // Partial Shipment #2: remaining 0.6 Pallets (= 600 Units) created directly as DISPATCHED
    const ship2 = await planningService.createShipment(testTenant.id, {
      customerOrderId: custOrder.id,
      quantity: 0.6,
      uom: "Pallets",
      destination: "Whole Foods DC North",
      status: "Dispatched",
    });
    assert.equal(ship2.inventoryDeducted, true);

    const lotAfterDisp2 = await db.execute(sql`
      SELECT current_quantity, status FROM public.inventory_lots WHERE tenant_id = ${testTenant.id} AND lot_type = 'FINISHED_GOOD'
    `);
    assert.equal(Number((lotAfterDisp2.rows[0] as any).current_quantity), 0);
    assert.equal((lotAfterDisp2.rows[0] as any).status, "DEPLETED");

    const coAfterDisp2 = (await planningService.listCustomerOrders(testTenant.id)).find((o: any) => o.id === custOrder.id);
    assert.equal(coAfterDisp2?.status, "Fulfilled");

    const txHistory = await db.execute(sql`
      SELECT type, quantity FROM public.inventory_transactions WHERE tenant_id = ${testTenant.id} ORDER BY created_at ASC
    `);
    assert.equal(txHistory.rows.length, 5, "Expected 1 CONSUMPTION + 2 PRODUCTION_RECEIPT + 2 SHIPMENT transactions");
    console.log("PASS QA-7: Outbound Shipments, Dispatch-Only FG Deduction, Partial -> Fulfilled Order & 5 Ledger Transactions verified");

    // 8. Final Dashboard KPI Verification (Phase 7)
    const dash = await planningService.getPlanningDashboardSummary(testTenant.id, testPlant.id);
    assert.equal(dash.metrics.openDemandVolume, 0, "Fulfilled order must not count in open demand");
    assert.equal(dash.metrics.totalForecastVolume, 1500, "Only Approved forecast counts in totalForecastVolume");
    assert.equal(dash.metrics.approvedForecastsCount, 1);
    assert.equal(dash.metrics.shortagesCount, 0);
    assert.equal(dash.metrics.productionOrdersCount, 1);
    assert.equal(dash.metrics.completedOrdersCount, 1);
    assert.equal(dash.metrics.apsSchedulesCount, 1);
    assert.equal(dash.metrics.rawMaterialStock, 1250);
    assert.equal(dash.metrics.finishedGoodsStock, 0);
    assert.equal(dash.metrics.shipmentsTotalCount, 2);
    assert.equal(dash.metrics.dispatchedShipmentsCount, 2);
    assert.equal(dash.metrics.inventoryTransactionsCount, 5);
    console.log("PASS QA-8: All End-to-End Dashboard KPIs verified accurately from live DB");

    console.log("=== ALL PHASE 6 & PHASE 7 QA TESTS PASSED ===");
  } finally {
    await db.execute(sql`DELETE FROM public.packaging WHERE tenant_id = ${testTenant.id}`);
    await db.execute(sql`DELETE FROM public.finished_goods WHERE tenant_id = ${testTenant.id}`);
    await db.execute(sql`DELETE FROM public.tenants WHERE id = ${testTenant.id}`);
    console.log(`Cleaned up isolated QA tenant ${testTenant.id}`);
  }
}

runPhase6And7QA()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("❌ Phase 6 & 7 QA suite failed:", err);
    await pool.end();
    process.exit(1);
  });
