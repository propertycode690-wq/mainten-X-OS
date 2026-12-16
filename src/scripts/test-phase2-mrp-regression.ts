import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../config/database.js";
import { tenants, plants, companies } from "../db/schema/tenants.js";
import { skus } from "../db/schema/masterData.js";
import { inventoryLots } from "../db/schema/warehouse.js";
import { purchaseRequisitions } from "../db/schema/planning.js";
import { convertQuantity, normalizeUom, standardizePlanningUom } from "../shared/utils/unitConverter.js";
import { calculateBomComponentConsumption, calculateNetRequirements } from "../shared/engines/mrpEngine.js";
import {
  createCustomerOrderSchema,
  createForecastSchema,
  updateSafetyStockPolicySchema,
  updateMrpRequirementSchema,
} from "../modules/planning/planning.schema.js";
import { planningService } from "../modules/planning/planning.service.js";
import { masterDataService } from "../modules/master-data/masterData.service.js";

async function runPhase2Tests() {
  console.log("=== PHASE 2 REGRESSION TEST SUITE ===");

  // 1. Centralized Unit Converter Tests
  assert.equal(normalizeUom("Kg"), "KG");
  assert.equal(normalizeUom("lbs"), "LB");
  assert.equal(normalizeUom("Bottles"), "Units");
  assert.equal(normalizeUom("pcs"), "Units");
  assert.equal(standardizePlanningUom("lbs"), "LB");
  assert.equal(standardizePlanningUom("Pallets"), "Pallets");

  const kgToLb = convertQuantity(10, "KG", "LB");
  assert.equal(kgToLb.compatible, true);
  assert.ok(Math.abs(kgToLb.convertedQuantity - 22.0462) < 0.001, `Expected 22.0462 LB, got ${kgToLb.convertedQuantity}`);

  const lbToKg = convertQuantity(100, "lbs", "KG");
  assert.equal(lbToKg.compatible, true);
  assert.ok(Math.abs(lbToKg.convertedQuantity - 45.3592) < 0.001, `Expected 45.3592 KG, got ${lbToKg.convertedQuantity}`);

  const palletsToUnits = convertQuantity(1.5, "Pallets", "Units");
  assert.equal(palletsToUnits.compatible, true);
  assert.equal(palletsToUnits.convertedQuantity, 1800);

  const customDbUom = convertQuantity(3, "CASE3", "Units", {
    customUoms: [{ code: "CASE3", base_unit: "UNITS", conversion_factor: "10.0000" }],
  });
  assert.equal(customDbUom.compatible, true);
  assert.equal(customDbUom.convertedQuantity, 30);

  const incompat = convertQuantity(5, "KG", "Units");
  assert.equal(incompat.compatible, false);

  const nonFinite = convertQuantity(NaN, "KG", "LB");
  assert.equal(nonFinite.compatible, false);
  console.log("PASS 1: Centralized unit conversion & compatibility rules");

  // 2. BOM Consumption & Yield Loss Tests
  const bomCalc = calculateBomComponentConsumption({
    parentDemandQty: 500,
    batchSize: 100,
    componentQtyPerBatch: 20,
    scrapPercentage: 5,
    yieldPercent: 90,
    uomConversionFactor: 1,
  });
  assert.ok(Math.abs(bomCalc.grossRequirement - 116.6667) < 0.001, `Expected 116.6667, got ${bomCalc.grossRequirement}`);
  assert.throws(() =>
    calculateBomComponentConsumption({ parentDemandQty: -10, batchSize: 100, componentQtyPerBatch: 5 })
  );
  assert.throws(() =>
    calculateBomComponentConsumption({ parentDemandQty: 10, batchSize: 100, componentQtyPerBatch: 5, yieldPercent: 120 })
  );
  console.log("PASS 2: BOM consumption, scrap %, yield loss % & negative guards");

  // 3. MRP Netting Formula Tests
  const mrpZeroSafety = calculateNetRequirements({
    demand: 200,
    onHandStock: 120,
    availableStock: 120,
    reservedStock: 40,
    scheduledReceipts: 30,
    safetyStock: 0,
  });
  assert.equal(mrpZeroSafety.unreservedAvailableStock, 80);
  assert.equal(mrpZeroSafety.effectiveSupply, 110);
  assert.equal(mrpZeroSafety.netShortage, 90);
  assert.ok(mrpZeroSafety.trace.formula.includes("= 90"));

  assert.throws(() =>
    calculateNetRequirements({ demand: -1, onHandStock: 0, availableStock: 0, reservedStock: 0, scheduledReceipts: 0, safetyStock: 0 })
  );
  console.log("PASS 3: MRP netting formula & calculation trace");

  // 4. Zod Validation Guards
  assert.equal(createCustomerOrderSchema.safeParse({ customer: "Acme", skuId: "abc", quantity: -5 }).success, false);
  assert.equal(createCustomerOrderSchema.safeParse({ customer: "Acme", quantity: 10 }).success, false);
  assert.equal(createForecastSchema.safeParse({ baselineDemand: -100, period: "2026-W36" }).success, false);
  assert.equal(updateSafetyStockPolicySchema.safeParse({ skuCode: "A", safetyStock: -1 }).success, false);
  assert.equal(updateSafetyStockPolicySchema.safeParse({ skuCode: "A", safetyStock: 0 }).success, true);
  assert.equal(updateMrpRequirementSchema.safeParse({ availableStock: -10 }).success, false);
  console.log("PASS 4: Negative/invalid quantity & missing SKU Zod validation guards");

  // 5. End-to-End DB Integration (isolated test tenant — cleaned up in finally)
  const suffix = Date.now().toString().slice(-6);
  const [testTenant] = await db
    .insert(tenants)
    .values({ name: `Phase2 Test Tenant ${suffix}`, slug: `p2-test-${suffix}` })
    .returning();

  try {
    const [testCompany] = await db
      .insert(companies)
      .values({ tenantId: testTenant.id, code: `C-${suffix}`, name: "P2 Co" })
      .returning();

    const [testPlant] = await db
      .insert(plants)
      .values({ tenantId: testTenant.id, companyId: testCompany.id, code: `P2-${suffix}`, name: "P2 Plant", city: "Indore" })
      .returning();

    const [fgVariantA] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `FG-SAUS-1KG-${suffix}`,
        name: "Herb Sausage 1KG Variant",
        category: "Finished Goods",
        uom: "KG",
        minStockLevel: "0.00",
        isActive: true,
      })
      .returning();

    const [fgVariantB] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `FG-SAUS-500G-${suffix}`,
        name: "Herb Sausage 500G Variant",
        category: "Finished Goods",
        uom: "Units",
        minStockLevel: "0.00",
        isActive: true,
      })
      .returning();

    const [rmChicken] = await db
      .insert(skus)
      .values({
        tenantId: testTenant.id,
        plantId: testPlant.id,
        skuCode: `RM-CHICK-${suffix}`,
        name: "Raw Chicken Meat",
        category: "Raw Material",
        uom: "KG",
        minStockLevel: "25.00",
        isActive: true,
      })
      .returning();

    // Verify duplicate SKU creation is blocked in BOM creation when referencing unknown SKU
    await assert.rejects(
      masterDataService.createBom(testTenant.id, {
        finishedSkuId: fgVariantA.id,
        bomNumber: `BOM-ERR-${suffix}`,
        components: [{ skuCode: "NON_EXISTENT_SKU_999", name: "Ghost Material", quantity: 10, uom: "KG" }],
      } as any),
      /must reference an existing Item Master SKU/i
    );

    const afterRejectSkus = await db.select().from(skus).where(eq(skus.tenantId, testTenant.id));
    assert.equal(afterRejectSkus.length, 3, "BOM error must NOT insert duplicate SKU");
    console.log("PASS 5a: Duplicate SKU creation blocked; valid variants preserved (3 SKUs intact)");

    // Create valid BOM: batchSize = 100 KG, yield = 80%, component rmChicken = 90 KG + 10% scrap
    await masterDataService.createBom(testTenant.id, {
      finishedSkuId: fgVariantA.id,
      bomNumber: `BOM-P2-${suffix}`,
      batchSize: "100 KG",
      batchUom: "KG",
      yieldPercent: 80,
      status: "Active",
      components: [
        { skuId: rmChicken.id, skuCode: rmChicken.skuCode, name: rmChicken.name, quantity: 90, scrapFactor: "10", uom: "KG" },
      ],
    } as any);

    // Reject unknown SKU in Customer Order
    await assert.rejects(
      planningService.createCustomerOrder(testTenant.id, testPlant.id, {
        customer: "Test Buyer",
        skuId: "INVALID_SKU_CODE",
        quantity: 50,
      }),
      /not found in Product Master/i
    );

    // Create Customer Order in LB for a KG SKU: 220.462262 LB = 100 KG
    const createdOrder = await planningService.createCustomerOrder(testTenant.id, testPlant.id, {
      customer: "Indore Fresh Retail",
      skuId: fgVariantA.id,
      quantity: 220.462262,
      uom: "LB",
      requestedDate: "2026-12-20",
      priority: "High",
    });
    assert.equal(createdOrder.uom, "LB");
    assert.equal(createdOrder.baseUom, "KG");
    assert.ok(Math.abs(createdOrder.baseQuantity - 100) < 0.01, `Expected ~100 KG, got ${createdOrder.baseQuantity}`);
    console.log("PASS 5b: Customer order unit normalization (220.46 LB -> 100 KG) & strict SKU resolution");

    // Create + Update Forecast (0 override must work without clobbering baseline/modelType)
    const createdFc = await planningService.createForecast(testTenant.id, testPlant.id, {
      skuId: fgVariantB.id,
      period: "2026-W50",
      baselineDemand: 200,
      overrideQuantity: 50,
      uom: "Units",
      method: "Exponential Smoothing",
      status: "Approved",
    });
    assert.equal(createdFc.finalForecast, 250);

    const updatedFc = await planningService.updateForecast(testTenant.id, createdFc.id, {
      overrideQuantity: 0,
      reason: "Reset override",
    });
    assert.equal(updatedFc.baselineDemand, 200);
    assert.equal(updatedFc.overrideQuantity, 0);
    assert.equal(updatedFc.finalForecast, 200);
    assert.equal(updatedFc.modelType, "Exponential Smoothing");
    console.log("PASS 5c: Forecast baseline + 0-override & modelType preservation verified");

    // Seed Inventory Lots for rmChicken:
    // - Lot 1: RELEASED 100 LB (45.3592 KG) with 10 LB reserved (4.5359 KG) -> 40.8233 KG unreserved available
    // - Lot 2: QUARANTINED 500 KG (excluded)
    // - Lot 3: RELEASED EXPIRED 300 KG (excluded)
    await db.execute(sql`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, expiry_date, status
      ) VALUES
        (${testTenant.id}, ${testPlant.id}, ${rmChicken.id}, ${`LOT-REL-${suffix}`}, 'RAW_MATERIAL', 100.00, 100.00, 10.00, 'LB', NULL, 'RELEASED'),
        (${testTenant.id}, ${testPlant.id}, ${rmChicken.id}, ${`LOT-QUA-${suffix}`}, 'RAW_MATERIAL', 500.00, 500.00, 0.00, 'KG', NULL, 'QUARANTINED'),
        (${testTenant.id}, ${testPlant.id}, ${rmChicken.id}, ${`LOT-EXP-${suffix}`}, 'RAW_MATERIAL', 300.00, 300.00, 0.00, 'KG', '2020-01-01T00:00:00Z'::timestamp, 'RELEASED')
    `);

    // Seed open Purchase Requisition: 20 LB (~9.0718 KG) incoming
    await db.insert(purchaseRequisitions).values({
      tenantId: testTenant.id,
      plantId: testPlant.id,
      reqNumber: `PR-P2-${suffix}`,
      skuId: rmChicken.id,
      quantity: "20.00",
      uom: "LB",
      vendorName: "P2 Supplier",
      status: "PENDING_APPROVAL",
    });

    // Generate Live MRP Requirements
    const mrpRows = await planningService.generateMrpBaselineRequirements(testTenant.id, testPlant.id);
    const chickenMrp = mrpRows.find((r) => r.skuId === rmChicken.id);
    assert.ok(chickenMrp, "Raw material MRP row should be present");
    assert.ok(Math.abs(chickenMrp.grossRequirement - 123.75) < 0.05, `Expected gross ~123.75, got ${chickenMrp.grossRequirement}`);
    assert.equal(chickenMrp.safetyStock, 25);
    assert.ok(Math.abs(chickenMrp.availableStock - 40.8233) < 0.05, `Expected available ~40.8233, got ${chickenMrp.availableStock}`);
    assert.ok(Math.abs(chickenMrp.incomingStock - 9.0718) < 0.05, `Expected incoming ~9.0718, got ${chickenMrp.incomingStock}`);
    assert.ok(Math.abs(chickenMrp.netShortage - 98.8549) < 0.1, `Expected netShortage ~98.8549, got ${chickenMrp.netShortage}`);

    // Verify calculationTrace completeness
    assert.ok(chickenMrp.calculationTrace, "calculationTrace must exist");
    assert.ok(Array.isArray(chickenMrp.calculationTrace.bomBreakdown) && chickenMrp.calculationTrace.bomBreakdown.length === 1);
    assert.ok(Array.isArray(chickenMrp.calculationTrace.stockLots) && chickenMrp.calculationTrace.stockLots.length === 1);
    assert.ok(Array.isArray(chickenMrp.calculationTrace.incomingSources) && chickenMrp.calculationTrace.incomingSources.length === 1);
    assert.ok(typeof chickenMrp.calculationTrace.nettingFormula === "string");
    console.log("PASS 5d: Live MRP explosion, yield/scrap loss, RELEASED/non-expired stock, incoming PR & calculationTrace verified");

    // Verify runMrpEngineCalculation uses live DB data
    const engineRes = await planningService.runMrpEngineCalculation(testTenant.id, testPlant.id, {
      period: "2026-W50",
      productId: fgVariantA.skuCode,
    });
    assert.equal(engineRes.explodedItems.length, 1);
    assert.equal(engineRes.explodedItems[0].productCode, fgVariantA.skuCode);
    assert.equal(engineRes.explodedItems[0].materials[0].skuCode, rmChicken.skuCode);
    console.log("PASS 5e: Live runMrpEngineCalculation returns real BOM explosion (no mock fallback)");

    // Verify Supply/Demand Balance
    const balance = await planningService.getSupplyDemandBalance(testTenant.id, testPlant.id);
    const balFgB = balance.items.find((i: any) => i.skuId === fgVariantB.id);
    assert.equal(balFgB.totalDemand, 200);
    assert.equal(balFgB.availableSupply, 0);
    assert.equal(balFgB.netBalance, -200);
    console.log("PASS 5f: Supply & Demand balance computes live demand & supply without 0.8x mock");

    // Verify Safety Stock DB update
    await planningService.updateSafetyStockPolicy(testTenant.id, testPlant.id, {
      skuId: rmChicken.id,
      safetyStock: 50,
      serviceLevelTarget: 99,
    });
    const policies = await planningService.listSafetyStockPolicies(testTenant.id, testPlant.id);
    assert.equal(policies[rmChicken.skuCode], 50);
    console.log("PASS 5g: Safety stock policy persisted to public.skus.min_stock_level");

    console.log("=== ALL PHASE 2 REGRESSION TESTS PASSED ===");
  } finally {
    await db.execute(sql`DELETE FROM public.tenants WHERE id = ${testTenant.id}`);
    console.log(`Cleaned up isolated test tenant ${testTenant.id}`);
  }
}

runPhase2Tests()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("❌ Phase 2 test suite failed:", err);
    await pool.end();
    process.exit(1);
  });
