import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "crypto";
import { buildApp } from "../src/app.js";
import { db, pool } from "../src/config/database.js";
import { seedDemoCompany, DEMO_PASSWORD, DEMO_PIN } from "../src/scripts/seed-demo-company.js";
import { eq, and } from "drizzle-orm";
import { inventoryLots, batches, qaReleases, qualityHolds, deviations, workOrders, productionOrders } from "../src/db/schema/index.js";

describe("Task 9: End-to-End Business Flow (Demo Meats Pvt Ltd)", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let seed: Awaited<ReturnType<typeof seedDemoCompany>>;
  const tokens: Record<string, string> = {};

  async function loginAs(email: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password: DEMO_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const token = body?.data?.token || body?.token;
    expect(token).toBeTruthy();
    return token;
  }

  beforeAll(async () => {
    seed = await seedDemoCompany();
    app = await buildApp();

    for (const [role, u] of Object.entries(seed.users)) {
      tokens[role] = await loginAs(u.email);
    }
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it("executes the complete Planner -> Warehouse -> Operator -> Quality -> Warehouse -> Maintenance -> Dashboards flow", async () => {
    const runTag = Date.now().toString().slice(-6);

    // 1. PLANNER: customer order -> forecast -> MRP -> APS schedule -> approve -> publish -> production order
    const coRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/demand/orders",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: {
        orderNumber: `CO-DM-${runTag}`,
        customerName: "Midwest Grocers",
        skuId: seed.skus.finished,
        quantity: 100,
        uom: "Packs",
        requestedDeliveryDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      },
    });
    expect([200, 201]).toContain(coRes.statusCode);

    const fcRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/forecast/run",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: { skuId: seed.skus.finished, horizonDays: 30 },
    });
    expect([200, 201]).toContain(fcRes.statusCode);

    const mrpRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/mrp/net-requirements",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: { plantId: seed.plantId },
    });
    expect([200, 201]).toContain(mrpRes.statusCode);

    const apsRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/aps/schedules",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: {
        plantId: seed.plantId,
        lineId: seed.lines.processing,
        skuId: seed.skus.finished,
        quantity: 100,
        targetQuantity: 100,
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 4 * 3600000).toISOString(),
      },
    });
    expect([200, 201]).toContain(apsRes.statusCode);
    const apsId = apsRes.json()?.data?.id || apsRes.json()?.id;
    expect(apsId).toBeTruthy();

    const apsApproveRes = await app.inject({
      method: "POST",
      url: `/api/v1/planning/aps/schedules/${apsId}/approve`,
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: {},
    });
    expect([200, 201]).toContain(apsApproveRes.statusCode);

    const verRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/aps/versions",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: {
        plantId: seed.plantId,
        versionName: `Baseline-${runTag}`,
        notes: "E2E test baseline",
      },
    });
    expect([200, 201]).toContain(verRes.statusCode);
    const versionId = verRes.json()?.data?.versionId || verRes.json()?.versionId || verRes.json()?.data?.id || verRes.json()?.id;
    expect(versionId).toBeTruthy();

    const apsPubRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/aps/publish",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: { plantId: seed.plantId, versionId },
    });
    expect([200, 201]).toContain(apsPubRes.statusCode);

    const poNumber = `PO-DM-${runTag}`;
    const poRes = await app.inject({
      method: "POST",
      url: "/api/v1/production/orders",
      headers: { authorization: `Bearer ${tokens.planner}` },
      payload: {
        orderNumber: poNumber,
        skuId: seed.skus.finished,
        plantId: seed.plantId,
        lineId: seed.lines.processing,
        bomId: seed.bomId,
        orderType: "PROCESSING",
        targetQuantity: 100,
        uom: "Packs",
        plannedStart: new Date().toISOString(),
        plannedEnd: new Date(Date.now() + 4 * 3600000).toISOString(),
      },
    });
    expect([200, 201]).toContain(poRes.statusCode);
    const poId = poRes.json()?.data?.id || poRes.json()?.id;
    expect(poId).toBeTruthy();

    const [poInDb] = await db
      .select()
      .from(productionOrders)
      .where(and(eq(productionOrders.id, poId), eq(productionOrders.tenantId, seed.tenantId)));
    expect(poInDb).toBeTruthy();

    // 2. WAREHOUSE (Inbound & Reservation): receive raw material -> reserve/stage for order
    const purPoNum = `PUR-DM-${runTag}`;
    await pool.query(
      `INSERT INTO public.purchase_orders (id, tenant_id, po_number, supplier_name, order_date, delivery_due_date, status, lines, created_at, updated_at)
       VALUES ($1, $2, $3, 'Midwest Ranchers Co.', CURRENT_DATE, CURRENT_DATE + 7, 'Ordered', $4::jsonb, NOW(), NOW())`,
      [
        crypto.randomUUID(),
        seed.tenantId,
        purPoNum,
        JSON.stringify([{ skuId: seed.skus.raw, skuCode: "DM-RM-BEEF-01", materialName: "Beef Trim 80/20", orderedQty: 50, receivedQty: 0, uom: "kg" }]),
      ]
    );
    const rmLotNum = `LOT-RM-E2E-${runTag}`;
    const recvRes = await app.inject({
      method: "POST",
      url: "/api/v1/warehouse/receiving/receive",
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {
        poNumber: purPoNum,
        plantId: seed.plantId,
        skuId: seed.skus.raw,
        lotNumber: rmLotNum,
        lotType: "RAW_MATERIAL",
        quantity: 50,
        uom: "kg",
        supplierName: "Midwest Ranchers Co.",
        expiryDate: new Date(Date.now() + 14 * 86400000).toISOString(),
      },
    });
    expect([200, 201]).toContain(recvRes.statusCode);

    const resvRes = await app.inject({
      method: "POST",
      url: "/api/v1/planning/material-reservations",
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {
        productionOrderId: poId,
        orderNumber: poNumber,
        skuId: seed.skus.raw,
        lotId: seed.rawLotId,
        quantity: 30,
        uom: "kg",
      },
    });
    expect([200, 201]).toContain(resvRes.statusCode);

    // 3. OPERATOR: start order -> create batch -> CCP check (one PASS, one FAIL)
    const relOrderRes = await app.inject({
      method: "PUT",
      url: `/api/v1/production/orders/${poId}`,
      headers: { authorization: `Bearer ${tokens.operator}` },
      payload: { status: "RELEASED" },
    });
    expect(relOrderRes.statusCode).toBe(200);

    const startOrderRes = await app.inject({
      method: "PUT",
      url: `/api/v1/production/orders/${poId}`,
      headers: { authorization: `Bearer ${tokens.operator}` },
      payload: { status: "IN_PROGRESS" },
    });
    expect(startOrderRes.statusCode).toBe(200);

    const batchNumber = `BAT-DM-${runTag}`;
    const [createdBatch] = await db
      .insert(batches)
      .values({
        tenantId: seed.tenantId,
        plantId: seed.plantId,
        batchNumber,
        productionOrderId: poId,
        skuId: seed.skus.finished,
        actualVolume: "100.00",
        targetVolume: "100.00",
        uom: "Packs",
        status: "QA Pending",
      })
      .returning();

    const ccpPassRes = await app.inject({
      method: "POST",
      url: "/api/v1/quality/ccp",
      headers: { authorization: `Bearer ${tokens.operator}` },
      payload: {
        batchId: createdBatch.id,
        batchNumber,
        ccpCode: "CCP-COOK-01",
        ccpName: "Thermal Cook Core Temp",
        actualValue: 76,
      },
    });
    expect([200, 201]).toContain(ccpPassRes.statusCode);
    expect((ccpPassRes.json()?.data || ccpPassRes.json())?.status).toBe("PASS");

    const ccpFailRes = await app.inject({
      method: "POST",
      url: "/api/v1/quality/ccp",
      headers: { authorization: `Bearer ${tokens.operator}` },
      payload: {
        batchId: createdBatch.id,
        batchNumber,
        ccpCode: "CCP-COOK-01",
        ccpName: "Thermal Cook Core Temp",
        actualValue: 96,
      },
    });
    expect([200, 201]).toContain(ccpFailRes.statusCode);
    const failData = ccpFailRes.json()?.data || ccpFailRes.json();
    expect(failData.status).toBe("FAIL");

    // 4. QUALITY: verify hold + deviation -> close deviation -> release hold -> final PASS CCP -> release batch with PIN
    const holdsInDb = await db
      .select()
      .from(qualityHolds)
      .where(and(eq(qualityHolds.tenantId, seed.tenantId), eq(qualityHolds.batchId, createdBatch.id)));
    expect(holdsInDb.length).toBeGreaterThan(0);

    const deviationId = failData.deviationId;
    expect(deviationId).toBeTruthy();

    const closeDevRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/quality/deviations/${deviationId}/status`,
      headers: { authorization: `Bearer ${tokens.quality}` },
      payload: { status: "CLOSED", notes: "Oven damper recalibrated and batch re-verified." },
    });
    expect(closeDevRes.statusCode).toBe(200);

    const relHoldRes = await app.inject({
      method: "POST",
      url: "/api/v1/quality/holds/release",
      headers: { authorization: `Bearer ${tokens.quality}` },
      payload: {
        holdId: holdsInDb[0].id,
        pin: DEMO_PIN,
        comments: "Deviation closed and thermal re-check passed.",
      },
    });
    expect([200, 201]).toContain(relHoldRes.statusCode);

    const ccpRecheckRes = await app.inject({
      method: "POST",
      url: "/api/v1/quality/ccp",
      headers: { authorization: `Bearer ${tokens.quality}` },
      payload: {
        batchId: createdBatch.id,
        batchNumber,
        ccpCode: "CCP-COOK-01",
        ccpName: "Thermal Cook Core Temp",
        actualValue: 76,
      },
    });
    expect([200, 201]).toContain(ccpRecheckRes.statusCode);

    const qaReleaseRes = await app.inject({
      method: "POST",
      url: "/api/v1/quality/release/authorize",
      headers: { authorization: `Bearer ${tokens.quality}` },
      payload: {
        batchId: createdBatch.id,
        disposition: "RELEASED",
        signaturePin: DEMO_PIN,
        comments: "All CCPs verified and deviation closed.",
      },
    });
    expect(qaReleaseRes.statusCode).toBe(200);

    const [releasedBatch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, createdBatch.id), eq(batches.tenantId, seed.tenantId)));
    expect(releasedBatch.status).toBe("RELEASED");

    const [qaRelRow] = await db
      .select()
      .from(qaReleases)
      .where(and(eq(qaReleases.batchId, createdBatch.id), eq(qaReleases.tenantId, seed.tenantId)));
    expect(qaRelRow).toBeTruthy();

    // 5. WAREHOUSE (FG Dispatch + Expired Refusal):
    const fgLotNum = `LOT-FG-E2E-${runTag}`;
    const [fgLot] = await db
      .insert(inventoryLots)
      .values({
        tenantId: seed.tenantId,
        plantId: seed.plantId,
        skuId: seed.skus.finished,
        lotNumber: fgLotNum,
        lotType: "FINISHED_GOOD",
        initialQuantity: "100.0000",
        currentQuantity: "100.0000",
        uom: "Packs",
        status: "RELEASED",
        expiryDate: new Date(Date.now() + 60 * 86400000),
      })
      .returning();

    const fefoRes = await app.inject({
      method: "POST",
      url: "/api/v1/warehouse/picking/fefo/calculate",
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: { skuId: seed.skus.finished, requestedQuantity: 40 },
    });
    expect([200, 201]).toContain(fefoRes.statusCode);

    const shipRes = await app.inject({
      method: "POST",
      url: "/api/v1/warehouse/shipping/orders",
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {
        shipmentNumber: `SHP-DM-${runTag}`,
        customerName: "Midwest Grocers",
        productName: "Demo Smoked Beef Strips 250g",
        quantity: "40 Packs",
        status: "Packed",
        shippedLots: [{ lotId: fgLot.id, lotNumber: fgLotNum, packedQuantity: 40 }],
      },
    });
    expect([200, 201]).toContain(shipRes.statusCode);
    const shipId = shipRes.json()?.data?.id || shipRes.json()?.id;

    await pool.query(
      `UPDATE public.shipment_orders SET shipped_lots = $1::jsonb WHERE id = $2::uuid AND tenant_id = $3::uuid`,
      [JSON.stringify([{ lotId: fgLot.id, lotNumber: fgLotNum, packedQuantity: 40 }]), shipId, seed.tenantId]
    );

    const dispatchRes = await app.inject({
      method: "POST",
      url: `/api/v1/warehouse/shipping/orders/${shipId}/dispatch`,
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {},
    });
    expect(dispatchRes.statusCode).toBe(200);

    const [fgLotAfter] = await db.select().from(inventoryLots).where(eq(inventoryLots.id, fgLot.id));
    expect(Number(fgLotAfter.currentQuantity)).toBe(60);

    // Expired stock must be refused (409)
    const expLotNum = `LOT-EXP-E2E-${runTag}`;
    const [expLot] = await db
      .insert(inventoryLots)
      .values({
        tenantId: seed.tenantId,
        plantId: seed.plantId,
        skuId: seed.skus.finished,
        lotNumber: expLotNum,
        lotType: "FINISHED_GOOD",
        initialQuantity: "20.0000",
        currentQuantity: "20.0000",
        uom: "Packs",
        status: "RELEASED",
        expiryDate: new Date(Date.now() - 5 * 86400000),
      })
      .returning();

    const expShipRes = await app.inject({
      method: "POST",
      url: "/api/v1/warehouse/shipping/orders",
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {
        shipmentNumber: `SHP-EXP-${runTag}`,
        customerName: "Midwest Grocers",
        productName: "Demo Smoked Beef Strips 250g",
        quantity: "10 Packs",
        status: "Packed",
        shippedLots: [{ lotId: expLot.id, lotNumber: expLotNum, packedQuantity: 10 }],
      },
    });
    const expShipId = expShipRes.json()?.data?.id || expShipRes.json()?.id;
    await pool.query(
      `UPDATE public.shipment_orders SET shipped_lots = $1::jsonb WHERE id = $2::uuid AND tenant_id = $3::uuid`,
      [JSON.stringify([{ lotId: expLot.id, lotNumber: expLotNum, packedQuantity: 10 }]), expShipId, seed.tenantId]
    );
    const expDispatchRes = await app.inject({
      method: "POST",
      url: `/api/v1/warehouse/shipping/orders/${expShipId}/dispatch`,
      headers: { authorization: `Bearer ${tokens.warehouse}` },
      payload: {},
    });
    expect(expDispatchRes.statusCode).toBe(409);

    // 6. MAINTENANCE: breakdown -> work order -> close -> PM execution
    const bdRes = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance/breakdowns",
      headers: { authorization: `Bearer ${tokens.maintenance}` },
      payload: {
        assetId: seed.assets.oven,
        assetCode: "DM-AST-01",
        lineId: seed.lines.processing,
        title: `Thermocouple Drift ${runTag}`,
        severity: "HIGH",
        description: "Oven core probe drifted by 2C",
      },
    });
    expect([200, 201]).toContain(bdRes.statusCode);

    const woRes = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance/work-orders",
      headers: { authorization: `Bearer ${tokens.maintenance}` },
      payload: {
        assetId: seed.assets.oven,
        title: `Replace Oven Probe ${runTag}`,
        priority: "HIGH",
        type: "CORRECTIVE",
        assignedTo: seed.users.maintenance.id,
      },
    });
    expect([200, 201]).toContain(woRes.statusCode);
    const woId = woRes.json()?.data?.id || woRes.json()?.id;
    expect(woId).toBeTruthy();

    const startWoRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/maintenance/work-orders/${woId}/status`,
      headers: { authorization: `Bearer ${tokens.maintenance}` },
      payload: { status: "IN_PROGRESS" },
    });
    expect(startWoRes.statusCode).toBe(200);

    const closeWoRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/maintenance/work-orders/${woId}/status`,
      headers: { authorization: `Bearer ${tokens.maintenance}` },
      payload: { status: "COMPLETED", actualHours: 1.5, resolutionNotes: "Replaced thermocouple probe" },
    });
    expect(closeWoRes.statusCode).toBe(200);

    const [woInDb] = await db
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.id, woId), eq(workOrders.tenantId, seed.tenantId)));
    expect(String(woInDb.status).toUpperCase()).toBe("COMPLETED");

    const pmExecRes = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance/pm-checklists/execute",
      headers: { authorization: `Bearer ${tokens.maintenance}` },
      payload: {
        scheduleId: seed.pmPlanId,
        assetId: seed.assets.oven,
        notes: "Weekly thermal calibration verified.",
        checklist: [{ item: "Verify RTD offset", passed: true }],
      },
    });
    expect([200, 201]).toContain(pmExecRes.statusCode);

    // 7. SUPERVISOR / PLANT MANAGER / EXECUTIVE dashboards
    const supRes = await app.inject({
      method: "GET",
      url: "/api/v1/dashboards/supervisor/dashboard",
      headers: { authorization: `Bearer ${tokens.supervisor}` },
    });
    expect(supRes.statusCode).toBe(200);

    const pmDashRes = await app.inject({
      method: "GET",
      url: "/api/v1/dashboards/command-center",
      headers: { authorization: `Bearer ${tokens.plant_manager}` },
    });
    expect(pmDashRes.statusCode).toBe(200);

    const execRes = await app.inject({
      method: "GET",
      url: "/api/v1/executive/enterprise/kpis",
      headers: { authorization: `Bearer ${tokens.executive}` },
    });
    expect(execRes.statusCode).toBe(200);
  }, 60000);
});
