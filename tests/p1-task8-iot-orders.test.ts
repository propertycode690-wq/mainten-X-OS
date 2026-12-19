import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "crypto";
import { db, pool } from "../src/config/database.js";
import { tenants, plants, skus, productionOrders, assets, gatewayApiKeys } from "../src/db/schema/index.js";
import { eq } from "drizzle-orm";
import { productionService } from "../src/modules/production/production.service.js";
import { isOriginAllowed } from "../src/plugins/cors.js";
import { buildApp } from "../src/app.js";

const TENANT_A = "00000000-0000-4000-8000-000000008801";
const TENANT_B = "00000000-0000-4000-8000-000000008802";
const PLANT_A = "00000000-0000-4000-8000-000000008805";
const PLANT_B = "00000000-0000-4000-8000-000000008806";
const SKU_A = "00000000-0000-4000-8000-000000008811";
const SKU_B = "00000000-0000-4000-8000-000000008812";
const ORDER_A = "00000000-0000-4000-8000-000000008821";
const ASSET_B = "00000000-0000-4000-8000-000000008832";
const RAW_GW_KEY_A = "gw-secret-key-tenant-a-8801";

describe("Task 8: P1-10 IoT Security & P1-13 Production Order Status", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await db.insert(tenants).values([
      { id: TENANT_A, name: "Task8 Tenant A", slug: "task8-a-8801", status: "ACTIVE" },
      { id: TENANT_B, name: "Task8 Tenant B", slug: "task8-b-8802", status: "ACTIVE" },
    ]).onConflictDoNothing();

    await db.insert(plants).values([
      { id: PLANT_A, tenantId: TENANT_A, code: "T8-PLT-A", name: "Task8 Plant A", city: "Austin" },
      { id: PLANT_B, tenantId: TENANT_B, code: "T8-PLT-B", name: "Task8 Plant B", city: "Dallas" },
    ]).onConflictDoNothing();

    await db.insert(skus).values([
      { id: SKU_A, tenantId: TENANT_A, skuCode: "T8-SKU-A", name: "Task8 SKU A", category: "Finished Goods", uom: "Cases" },
      { id: SKU_B, tenantId: TENANT_B, skuCode: "T8-SKU-B", name: "Task8 SKU B", category: "Finished Goods", uom: "Cases" },
    ]).onConflictDoNothing();

    await db.insert(productionOrders).values({
      id: ORDER_A,
      tenantId: TENANT_A,
      plantId: PLANT_A,
      orderNumber: "PO-T8-8821",
      skuId: SKU_A,
      targetQuantity: "100",
      plannedStart: new Date(),
      plannedEnd: new Date(Date.now() + 3600000),
      uom: "Cases",
      status: "PLANNED",
      orderType: "PROCESSING",
    }).onConflictDoNothing();

    await db.insert(assets).values({
      id: ASSET_B,
      tenantId: TENANT_B,
      plantId: PLANT_B,
      assetId: "ASSET-T8-B",
      assetCode: "ASSET-T8-B",
      name: "Tenant B Filler",
      category: "Packaging",
      status: "RUNNING",
    }).onConflictDoNothing();

    const keyHash = crypto.createHash("sha256").update(RAW_GW_KEY_A).digest("hex");
    await db.insert(gatewayApiKeys).values({
      tenantId: TENANT_A,
      plantId: PLANT_A,
      gatewayId: "GW-T8-A",
      name: "Task8 Gateway A",
      keyHash,
      isActive: true,
    }).onConflictDoNothing();

    app = await buildApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    await pool.query(`DELETE FROM public.machine_telemetry WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.gateway_api_keys WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.assets WHERE id = $1`, [ASSET_B]).catch(() => {});
    await pool.query(`DELETE FROM public.production_orders WHERE id = $1`, [ORDER_A]).catch(() => {});
    await pool.query(`DELETE FROM public.skus WHERE id IN ($1, $2)`, [SKU_A, SKU_B]).catch(() => {});
    await pool.query(`DELETE FROM public.plants WHERE id IN ($1, $2)`, [PLANT_A, PLANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.tenants WHERE id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
  });

  describe("8.2 (P1-13): Production order status transitions (D11) & update fixes", () => {
    it("enforces D11 transitions (409 on invalid), preserves plant_id, and rejects cross-tenant SKU", async () => {
      // Cross-tenant SKU -> 400
      await expect(
        productionService.updateOrder(TENANT_A, ORDER_A, { skuId: SKU_B })
      ).rejects.toMatchObject({ statusCode: 400 });

      // Invalid transition PLANNED -> COMPLETED -> 409
      await expect(
        productionService.updateOrder(TENANT_A, ORDER_A, { status: "COMPLETED" })
      ).rejects.toMatchObject({ statusCode: 409 });

      // Valid transition PLANNED -> RELEASED -> 200 and preserves plant_id
      const released: any = await productionService.updateOrder(TENANT_A, ORDER_A, { status: "RELEASED" });
      expect(released.status).toBe("RELEASED");
      expect(released.plantId || released.plant_id).toBe(PLANT_A);

      // Valid transition RELEASED -> IN_PROGRESS -> COMPLETED
      await productionService.updateOrder(TENANT_A, ORDER_A, { status: "IN_PROGRESS" });
      await productionService.updateOrder(TENANT_A, ORDER_A, { status: "COMPLETED" });

      // Invalid transition COMPLETED -> CANCELLED -> 409
      await expect(
        productionService.updateOrder(TENANT_A, ORDER_A, { status: "CANCELLED" })
      ).rejects.toMatchObject({ statusCode: 409 });

      // Valid transition COMPLETED -> CLOSED
      const closed: any = await productionService.updateOrder(TENANT_A, ORDER_A, { status: "CLOSED" });
      expect(closed.status).toBe("CLOSED");
    });
  });

  describe("8.3 (P1-10): IoT gateway API key auth, JWT reads, stream auth & CORS allow-list", () => {
    it("rejects ingest without key (401), allows valid gateway key, and blocks cross-tenant asset ingest (403)", async () => {
      const noKey = await app.inject({
        method: "POST",
        url: "/api/v1/iot/telemetry/ingest",
        payload: { assetCode: "ASSET-T8-A", speed: 120 },
      });
      expect(noKey.statusCode).toBe(401);

      const validIngest = await app.inject({
        method: "POST",
        url: "/api/v1/iot/telemetry/ingest",
        headers: { "x-gateway-key": RAW_GW_KEY_A },
        payload: { assetCode: "ASSET-T8-A", speed: 120 },
      });
      expect(validIngest.statusCode).toBe(201);

      const crossTenantAsset = await app.inject({
        method: "POST",
        url: "/api/v1/iot/telemetry/ingest",
        headers: { "x-gateway-key": RAW_GW_KEY_A },
        payload: { assetCode: "ASSET-T8-B", speed: 120 },
      });
      expect(crossTenantAsset.statusCode).toBe(403);
    });

    it("requires JWT/stream token on telemetry reads and SSE stream", async () => {
      const latest = await app.inject({ method: "GET", url: "/api/v1/iot/telemetry/latest" });
      expect(latest.statusCode).toBe(401);

      const history = await app.inject({ method: "GET", url: "/api/v1/iot/telemetry/history/ASSET-T8-A" });
      expect(history.statusCode).toBe(401);

      const gateways = await app.inject({ method: "GET", url: "/api/v1/iot/gateways" });
      expect(gateways.statusCode).toBe(401);

      const stream = await app.inject({ method: "GET", url: "/api/v1/iot/telemetry/stream" });
      expect(stream.statusCode).toBe(401);
    });

    it("enforces CORS_ORIGINS allow-list and rejects '*' in production", () => {
      const prevOrigins = process.env.CORS_ORIGINS;
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.CORS_ORIGINS = "https://app.maintenx.test";
        expect(isOriginAllowed("https://app.maintenx.test")).toBe(true);
        expect(isOriginAllowed("https://evil.example.com")).toBe(false);

        process.env.NODE_ENV = "production";
        process.env.CORS_ORIGINS = "*";
        expect(isOriginAllowed("https://evil.example.com")).toBe(false);
      } finally {
        if (prevOrigins === undefined) delete process.env.CORS_ORIGINS;
        else process.env.CORS_ORIGINS = prevOrigins;
        if (prevEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
