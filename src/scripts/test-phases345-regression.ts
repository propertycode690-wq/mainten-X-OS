import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../config/database.js";
import { tenants, plants, companies } from "../db/schema/tenants.js";
import { skus, productionLines } from "../db/schema/masterData.js";
import { apsSchedules, purchaseRequisitions } from "../db/schema/planning.js";
import { planningService } from "../modules/planning/planning.service.js";
import { masterDataService } from "../modules/master-data/masterData.service.js";
import { productionService } from "../modules/production/production.service.js";

async function runPhases345Tests() {
  console.log("=== PHASES 3, 4 & 5 REGRESSION TEST SUITE ===");
  const suffix = Date.now().toString().slice(-6);
  const [testTenant] = await db
    .insert(tenants)
    .values({ name: `P345 Test Tenant ${suffix}`, slug: `p345-test-${suffix}` })
    .returning();

  try {
    const [testCompany] = await db
      .insert(companies)
      .values({ tenantId: testTenant.id, code: `C345-${suffix}`, name: "P345 Manufacturing Co" })
      .returning();

    const [testPlant] = await db
      .insert(plants)
      .values({ tenantId: testTenant.id, companyId: testCompany.id, code: `PLT345-${suffix}`, name: "P345 Plant", city: "Indore" })
      .returning();

    // Master SKUs
    const [fgSku] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `FG-JERKY-${suffix}`,
        name: "Beef Jerky 100g",
        category: "Finished Goods",
        uom: "Units",
        minStockLevel: "0.00",
        isActive: true,
      })
      .returning();

    const [rmBeef] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `RM-BEEF-${suffix}`,
        name: "Canada Beef Flank",
        category: "Raw Material",
        uom: "KG",
        minStockLevel: "20.00",
        isActive: true,
      })
      .returning();

    // Production Line (nominalSpeedBpm = 10 BPM -> 600 Units/hr)
    const [line1] = await db
      .insert(productionLines)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        code: `LINE345-${suffix}`,
        name: `Packaging Line ${suffix}`,
        lineType: "PACKAGING",
        nominalSpeedBpm: 10,
        status: "Active",
      })
      .returning();

    // Shift in DB: 06:00 - 14:00 = 8 hours/day
    await db.execute(sql`
      INSERT INTO public.shifts (tenant_id, plant_id, code, name, start_time, end_time, is_active)
      VALUES (${testTenant.id}, ${testPlant.id}, ${`SH-${suffix}`}, 'Morning Shift', '06:00', '14:00', true)
    `);

    // Active Supplier / Vendor in DB with 4-day lead time
    await db.execute(sql`
      INSERT INTO public.purchasing_vendors (tenant_id, vendor_code, name, lead_time_days, rating, status)
      VALUES (${testTenant.id}, ${`VND-${suffix}`}, 'Prairie Beef Co', 4, 4.95, 'ACTIVE')
    `);

    // Active BOM: 100 Units FG = 50 KG Beef, 0% scrap, 80% yield -> 62.5 KG per 100 Units
    const createdBom = await masterDataService.createBom(testTenant.id, {
      finishedSkuId: fgSku.id,
      bomNumber: `BOM345-${suffix}`,
      batchSize: "100 Units",
      batchUom: "Units",
      yieldPercent: 80,
      status: "Active",
      components: [
        { skuId: rmBeef.id, skuCode: rmBeef.skuCode, name: rmBeef.name, quantity: 50, scrapFactor: "0", uom: "KG" },
      ],
    } as any);

    // =========================================================================
    // PHASE 3 TESTS: Customer Orders + Approved Forecasts + BOM + Stock + PO + Supplier/Lead Time
    // =========================================================================
    // Customer Order: 100 Units
    await planningService.createCustomerOrder(testTenant.id, testPlant.id, {
      customer: "Metro Mart",
      skuId: fgSku.id,
      quantity: 100,
      uom: "Units",
      requestedDate: "2026-12-25",
    });

    // Forecasts: One Approved (200 Units) and one unapproved Submitted (999 Units — MUST be excluded!)
    await planningService.createForecast(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      period: "2026-W51",
      baselineDemand: 200,
      uom: "Units",
      status: "Approved",
    });
    await planningService.createForecast(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      period: "2026-W52",
      baselineDemand: 999,
      uom: "Units",
      status: "Submitted",
    });

    // Inventory Lot for rmBeef: 50 KG RELEASED with 10 KG reserved -> 40 KG unreserved available
    const lotRes = await db.execute(sql`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      ) VALUES
        (${testTenant.id}, ${testPlant.id}, ${rmBeef.id}, ${`LOT345-${suffix}`}, 'RAW_MATERIAL', 50.00, 50.00, 10.00, 'KG', 'RELEASED')
      RETURNING id
    `);
    const lotId = (lotRes.rows[0] as any).id;

    // Incoming open PR: 15 KG
    await db.insert(purchaseRequisitions).values({
      tenantId: testTenant.id,
      plantId: testPlant.id,
      reqNumber: `PR345-${suffix}`,
      skuId: rmBeef.id,
      quantity: "15.00",
      uom: "KG",
      vendorName: "Prairie Beef Co",
      status: "PENDING_APPROVAL",
    });

    // Run MRP:
    // Independent Demand for FG = max(100 order, 200 approved forecast) = 200 Units (999 Submitted excluded!)
    // Beef Gross = (200 / 100) * 50 / 0.80 = 125 KG
    // Beef Safety = 20 KG
    // Beef Unreserved Available = 50 - 10 = 40 KG; Incoming = 15 KG; Effective Supply = 55 KG
    // Net Shortage = (125 + 20) - 55 = 90 KG
    const mrpResults = await planningService.generateMrpBaselineRequirements(testTenant.id, testPlant.id);
    const beefMrp = mrpResults.find((m: any) => m.skuId === rmBeef.id);
    const fgMrp = mrpResults.find((m: any) => m.skuId === fgSku.id);
    assert.ok(beefMrp && fgMrp, "MRP rows must exist for FG & RM");
    assert.equal(fgMrp.grossRequirement, 200, "Unapproved Submitted forecast (999) must not inflate MRP");
    assert.equal(fgMrp.calculationTrace.demandSummary.unapprovedForecastQty, 999);
    assert.ok(Math.abs(beefMrp.grossRequirement - 125) < 0.01);
    assert.equal(beefMrp.onHandStock, 50);
    assert.equal(beefMrp.reservedStock, 10);
    assert.equal(beefMrp.availableStock, 40);
    assert.equal(beefMrp.incomingStock, 15);
    assert.equal(beefMrp.safetyStock, 20);
    assert.ok(Math.abs(beefMrp.netShortage - 90) < 0.01);
    assert.equal(beefMrp.requiresPurchaseOrder, true);
    assert.equal(beefMrp.supplierName, "Prairie Beef Co");
    assert.equal(beefMrp.leadTimeDays, 4);
    assert.ok(beefMrp.suggestedOrderByDate);
    console.log("PASS Phase 3a: Approved forecasts connected, BOM/yield/stock/PO/supplier/lead-time calculated");

    // Attempt scheduling linked to UNAPPROVED MRP plan -> MUST REJECT
    await assert.rejects(
      planningService.createApsSchedule(testTenant.id, testPlant.id, {
        skuId: fgSku.id,
        lineId: line1.id,
        mrpRequirementId: fgMrp.id,
        quantity: 60,
        startTime: "2026-12-20T06:00:00Z",
        workingDays: 1,
      } as any),
      /Only APPROVED MRP plans can be scheduled/i
    );

    // Approve FG MRP Plan -> now status = APPROVED
    await planningService.approveMrpPlan(testTenant.id, fgMrp.id, "Planner Alice");
    console.log("PASS Phase 3b: MRP plan approval persisted & unapproved MRP plan blocked from scheduling");

    // =========================================================================
    // PHASE 4 TESTS: Dynamic Capacity (Shifts/Days), Overloaded Line Detection, Material Gate & Override, In-Place Updates
    // =========================================================================
    // Required beef for 200 Units FG = 125 KG, but unreserved available is only 40 KG -> MUST BLOCK without override
    await assert.rejects(
      planningService.createApsSchedule(testTenant.id, testPlant.id, {
        skuId: fgSku.id,
        lineId: line1.id,
        mrpRequirementId: fgMrp.id,
        quantity: 200,
        startTime: "2026-12-20T06:00:00Z",
        workingDays: 5,
      } as any),
      /required materials are unavailable/i
    );

    // Unauthorized role override -> MUST BLOCK
    await assert.rejects(
      planningService.createApsSchedule(testTenant.id, testPlant.id, {
        skuId: fgSku.id,
        lineId: line1.id,
        mrpRequirementId: fgMrp.id,
        quantity: 200,
        startTime: "2026-12-20T06:00:00Z",
        workingDays: 5,
        materialShortageOverride: true,
        overrideAuthorizedBy: "Bob",
        overrideRole: "OPERATOR",
        overrideReason: "Trying anyway",
      } as any),
      /not authorized to override/i
    );

    // Authorized override -> SUCCEEDS (12,000 Units at 600 Units/hr = 20 hrs + 0.5h changeover = 20.5h)
    // On 2 working days with 1 x 8h shift = 16h available -> Overloaded!
    const createdSchedule = await planningService.createApsSchedule(testTenant.id, testPlant.id, {
      skuId: fgSku.id,
      lineId: line1.id,
      mrpRequirementId: fgMrp.id,
      quantity: 12000,
      startTime: "2026-12-20T06:00:00Z",
      changeoverMinutes: 30,
      workingDays: 2,
      materialShortageOverride: true,
      overrideAuthorizedBy: "Alex Morgan",
      overrideRole: "PLANT_MANAGER",
      overrideReason: "Expedited beef delivery arriving before line run",
    } as any);
    assert.equal(createdSchedule.status, "DRAFT");
    assert.equal(createdSchedule.materialOverride, true);
    assert.equal(createdSchedule.isOverloaded, true);
    assert.ok(createdSchedule.plannedStartDate && createdSchedule.plannedCompletionDate);

    // Verify dynamic capacity calculation reflects DB shift (8h) * workingDays (2) = 16h and flags overload
    const cap2Days = await planningService.getCapacityCalculations(testTenant.id, testPlant.id, { workingDays: 2 });
    assert.equal(cap2Days.lines[0].availableHours, 16);
    assert.equal(cap2Days.lines[0].hasConflict, true);
    assert.ok(cap2Days.lines[0].overloadHours > 0);

    // On 5 working days (8h * 5 = 40h available), 20.5h is NOT overloaded!
    const cap5Days = await planningService.getCapacityCalculations(testTenant.id, testPlant.id, { workingDays: 5 });
    assert.equal(cap5Days.lines[0].availableHours, 40);
    assert.equal(cap5Days.lines[0].hasConflict, false);
    console.log("PASS Phase 4a: Dynamic shift capacity, overload detection & material availability gate + override verified");

    // Schedule small feasible batch (60 Units -> needs 37.5 KG beef <= 40 KG available -> READY without override!)
    // Update existing schedule in-place (must NOT create duplicate aps_schedules rows)
    const updatedSchedule = await planningService.updateApsSchedule(testTenant.id, createdSchedule.id, {
      quantity: 60,
      materialShortageOverride: false,
      workingDays: 5,
    });
    assert.equal(updatedSchedule.id, createdSchedule.id);
    assert.equal(updatedSchedule.quantity, 60);
    assert.equal(updatedSchedule.materialStatus, "READY");

    const allSchedsAfterUpdate = await db.select().from(apsSchedules).where(eq(apsSchedules.tenantId, testTenant.id));
    assert.equal(allSchedsAfterUpdate.length, 1, "Schedule update must NOT create duplicate APS schedule records");
    console.log("PASS Phase 4b: In-place schedule update verified with zero duplicates");

    // =========================================================================
    // PHASE 5 TESTS: Production Order Management
    // =========================================================================
    // 1. Block order generation from UNAPPROVED (DRAFT) schedule
    await assert.rejects(
      productionService.generateOrderFromSchedule(testTenant.id, createdSchedule.id),
      /unapproved schedule/i
    );
    console.log("PASS Phase 5a: Unapproved schedule blocked from generating Production Order");

    // 2. Approve schedule -> generate Production Order linked to SKU, BOM & Line
    const approvedSched = await planningService.approveApsSchedule(testTenant.id, createdSchedule.id, "Planner Alice");
    assert.equal(approvedSched.status, "APPROVED");

    const prodOrder = await productionService.generateOrderFromSchedule(testTenant.id, approvedSched.id);
    assert.equal(prodOrder.skuId, fgSku.id);
    assert.equal(prodOrder.bomId, createdBom.id);
    assert.equal(prodOrder.lineId, line1.id);
    assert.equal(prodOrder.apsScheduleId, approvedSched.id);
    assert.equal(prodOrder.plannedQuantity, 60);
    assert.equal(prodOrder.completedQuantity, 0);
    assert.equal(prodOrder.status, "PLANNED");

    // 3. Prevent duplicate Production Order generation from same approved schedule
    await assert.rejects(
      productionService.generateOrderFromSchedule(testTenant.id, approvedSched.id),
      /already been generated/i
    );
    console.log("PASS Phase 5b: Order generated from approved schedule (SKU/BOM/Line linked) & duplicate prevented");

    // 4. Status transitions & Raw Material Consumption & Partial Production
    await productionService.updateOrderStatus(testTenant.id, prodOrder.id, "RELEASED");

    // Record raw material consumption (30 KG of Beef within BOM standard allowance from RELEASED lot)
    const consRes = await productionService.recordRawMaterialConsumption(
      testTenant.id,
      prodOrder.id,
      {
        raw_material_id: rmBeef.id,
        inventory_lot_id: lotId,
        actual_consumed_quantity: 30,
        uom: "KG",
      },
      null,
      testCompany.id,
      testPlant.id
    );
    assert.ok(consRes, "Raw material consumption must succeed");

    // Partial production: 25 Units out of 60 -> status IN_PROGRESS
    const partialOrder = await productionService.recordOrderProductionOutput(testTenant.id, prodOrder.id, {
      producedQuantity: 25,
    });
    assert.equal(partialOrder.status, "IN_PROGRESS");
    assert.equal(partialOrder.plannedQuantity, 60);
    assert.equal(partialOrder.completedQuantity, 25);
    assert.equal(partialOrder.inProgressQuantity, 35);
    assert.equal(partialOrder.remainingQuantity, 35);
    assert.equal(partialOrder.cancelledQuantity, 0);

    // Remaining production: +35 Units -> auto-completes to COMPLETED (total 60)
    const completedOrder = await productionService.recordOrderProductionOutput(testTenant.id, prodOrder.id, {
      producedQuantity: 35,
    });
    assert.equal(completedOrder.status, "COMPLETED");
    assert.equal(completedOrder.completedQuantity, 60);
    assert.equal(completedOrder.inProgressQuantity, 0);
    assert.equal(completedOrder.remainingQuantity, 0);
    assert.equal(completedOrder.completionPercent, 100);
    console.log("PASS Phase 5c: Raw material consumption & partial -> completed production verified");

    // 5. Reject invalid status transitions (COMPLETED cannot revert to PLANNED or CANCELLED)
    await assert.rejects(
      productionService.updateOrderStatus(testTenant.id, prodOrder.id, "PLANNED"),
      /Invalid Production Order status transition/i
    );
    await assert.rejects(
      productionService.updateOrderStatus(testTenant.id, prodOrder.id, "CANCELLED"),
      /Invalid Production Order status transition/i
    );

    // 6. Verify cancelled order tracks cancelledQuantity cleanly and blocks further transitions
    const orderForCancel = await productionService.createOrder(testTenant.id, testPlant.id, {
      orderType: "PROCESSING",
      plantId: testPlant.id,
      skuId: fgSku.id,
      lineId: line1.id,
      quantity: 40,
      uom: "Units",
      status: "PLANNED",
    });
    const cancelledOrder = await productionService.updateOrderStatus(testTenant.id, orderForCancel.id, "CANCELLED");
    assert.equal(cancelledOrder.status, "CANCELLED");
    assert.equal(cancelledOrder.cancelledQuantity, 40);
    assert.equal(cancelledOrder.remainingQuantity, 0);
    await assert.rejects(
      productionService.updateOrderStatus(testTenant.id, orderForCancel.id, "IN_PROGRESS"),
      /Invalid Production Order status transition/i
    );
    console.log("PASS Phase 5d: Strict order status transitions & cancelled quantity tracking verified");

    console.log("=== ALL PHASES 3, 4 & 5 REGRESSION TESTS PASSED ===");
  } finally {
    await db.execute(sql`DELETE FROM public.tenants WHERE id = ${testTenant.id}`);
    console.log(`Cleaned up isolated test tenant ${testTenant.id}`);
  }
}

runPhases345Tests()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("❌ Phases 3-5 test suite failed:", err);
    await pool.end();
    process.exit(1);
  });
