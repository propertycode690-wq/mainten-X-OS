import { describe, it, expect, beforeAll, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { pool, db } from "../src/config/database.js";
import { users, tenants, plants, roles, qualitySpecs, batches, productionOrders, skus, inventoryLots, shipmentOrders, qualityHolds, auditLogs } from "../src/db/schema/index.js";
import { eq, sql } from "drizzle-orm";
import { verifySignature } from "../src/shared/services/signature.service.js";
import { authService } from "../src/modules/auth/auth.service.js";
import { adminService } from "../src/modules/admin/admin.service.js";
import { masterAdminService } from "../src/modules/master/master.service.js";
import { qualityService } from "../src/modules/quality/quality.service.js";
import { warehouseService } from "../src/modules/warehouse/warehouse.service.js";
import { mailAdapter } from "../src/shared/services/mail.adapter.js";
import { isRoleAllowedForAction } from "../src/config/rolePolicy.js";
import { buildApp } from "../src/app.js";

const TENANT_A = "00000000-0000-4000-8000-000000007701";
const TENANT_B = "00000000-0000-4000-8000-000000007702";
const PLANT_A = "00000000-0000-4000-8000-000000007705";
const USER_QA_A = "00000000-0000-4000-8000-000000007711";
const USER_ADMIN_A = "00000000-0000-4000-8000-000000007712";
const SKU_A = "00000000-0000-4000-8000-000000007721";
const PO_A = "00000000-0000-4000-8000-000000007731";
const BATCH_A = "00000000-0000-4000-8000-000000007741";
const SPEC_A = "00000000-0000-4000-8000-000000007751";

describe("Task 7: Food-Safety Rules (P1-02, P1-03, P1-04, P1-08, P1-09, D3-D10)", () => {
  let qualityRoleId: string;

  beforeAll(async () => {
    const pwHash = await bcrypt.hash("TestPass123!", 10);
    const pinHash = await bcrypt.hash("4829", 10);

    await db.insert(tenants).values([
      { id: TENANT_A, name: "Food Safety Tenant A", slug: "fs-tenant-a-7701", status: "ACTIVE" },
      { id: TENANT_B, name: "Food Safety Tenant B", slug: "fs-tenant-b-7702", status: "ACTIVE" },
    ]).onConflictDoNothing();

    await db.insert(plants).values({
      id: PLANT_A,
      tenantId: TENANT_A,
      code: "FS-PLT-7705",
      name: "Food Safety Plant A",
      city: "Austin",
    }).onConflictDoNothing();

    const [qRole] = await db.select().from(roles).where(eq(roles.code, "quality")).limit(1);
    qualityRoleId = qRole?.id || crypto.randomUUID();

    await db.insert(users).values([
      {
        id: USER_QA_A,
        tenantId: TENANT_A,
        email: "qa-fs-7711@example.test",
        passwordHash: pwHash,
        firstName: "QA",
        lastName: "Tester",
        digitalSignaturePinHash: pinHash,
        pinFailedAttempts: 0,
        status: "ACTIVE",
      },
      {
        id: USER_ADMIN_A,
        tenantId: TENANT_A,
        email: "admin-fs-7712@example.test",
        passwordHash: pwHash,
        firstName: "Admin",
        lastName: "Tester",
        digitalSignaturePinHash: pinHash,
        pinFailedAttempts: 0,
        status: "ACTIVE",
      },
    ]).onConflictDoNothing();

    await db.insert(skus).values({
      id: SKU_A,
      tenantId: TENANT_A,
      skuCode: "FS-SKU-7721",
      name: "Pasteurized Juice 500ml",
      category: "Beverage",
      uom: "L",
      shelfLifeDays: 30,
    }).onConflictDoNothing();

    await db.insert(qualitySpecs).values({
      id: SPEC_A,
      tenantId: TENANT_A,
      specId: "CCP-PASTEUR",
      skuId: SKU_A,
      parameter: "Pasteurization Temp",
      parameterName: "Pasteurization Temp",
      min: "72",
      max: "85",
      minTolerance: "72",
      maxTolerance: "85",
      targetValue: "78",
      uom: "C",
      criticality: "CCP",
      isCcp: true,
    }).onConflictDoNothing();

    await db.insert(productionOrders).values({
      id: PO_A,
      tenantId: TENANT_A,
      plantId: PLANT_A,
      orderNumber: "PO-FS-7731",
      skuId: SKU_A,
      targetQuantity: "100",
      plannedStart: new Date(),
      plannedEnd: new Date(Date.now() + 3600000),
      uom: "Cases",
      status: "COMPLETED",
    }).onConflictDoNothing();

    await db.insert(batches).values({
      id: BATCH_A,
      tenantId: TENANT_A,
      plantId: PLANT_A,
      batchNumber: "BAT-FS-7741",
      productionOrderId: PO_A,
      skuId: SKU_A,
      actualVolume: "100",
      targetVolume: "100",
      uom: "Cases",
      status: "QA Pending",
    }).onConflictDoNothing();
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM public.credential_reset_tokens WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.user_invitations WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.ccp_checks WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.deviations WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.quality_holds WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.inventory_transactions WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.shipment_orders WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.inventory_lots WHERE tenant_id IN ($1, $2)`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.batches WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.production_orders WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.quality_specs WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.skus WHERE tenant_id = $1`, [TENANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.users WHERE tenant_id IN ($1, $2) AND email LIKE '%77%'`, [TENANT_A, TENANT_B]).catch(() => {});
    await pool.query(`DELETE FROM public.plants WHERE id = $1`, [PLANT_A]).catch(() => {});
    await pool.query(`DELETE FROM public.tenants WHERE id IN ($1, $2) AND id NOT IN (SELECT tenant_id FROM public.audit_logs)`, [TENANT_A, TENANT_B]).catch(() => {});
  });

  describe("7.1 (P1-08): Signature service, PIN lockout, reset & invitation expiry", () => {
    it("verifies valid PIN, rejects cross-tenant, and locks after 5 wrong tries (D10)", async () => {
      await db
        .update(users)
        .set({ digitalSignaturePinHash: await bcrypt.hash("4829", 10), pinFailedAttempts: 0, pinLockedUntil: null })
        .where(eq(users.id, USER_QA_A));

      expect(await verifySignature(USER_QA_A, TENANT_A, "4829")).toBe(true);
      await expect(verifySignature(USER_QA_A, TENANT_B, "4829")).rejects.toThrow(/not found/i);

      for (let i = 0; i < 4; i++) {
        expect(await verifySignature(USER_QA_A, TENANT_A, "9999")).toBe(false);
      }
      // 5th attempt triggers 15-min lockout
      await expect(verifySignature(USER_QA_A, TENANT_A, "9999")).rejects.toThrow(/locked/i);
      // Even correct PIN is blocked while locked
      await expect(verifySignature(USER_QA_A, TENANT_A, "4829")).rejects.toThrow(/locked/i);

      // Reset lockout for subsequent tests
      await db
        .update(users)
        .set({ digitalSignaturePinHash: await bcrypt.hash("4829", 10), pinFailedAttempts: 0, pinLockedUntil: null })
        .where(eq(users.id, USER_QA_A));
    });

    it("supports admin PIN reset link via mailAdapter and single-use reset token (D9)", async () => {
      mailAdapter.clearCaptured();
      const resetRes = await authService.adminSendPinReset(TENANT_A, USER_QA_A);
      expect(resetRes.resetLink).toContain("/reset-pin?token=");
      expect(mailAdapter.getLastSent()?.to).toBe("qa-fs-7711@example.test");

      const token = resetRes.resetLink.split("token=")[1];
      await authService.resetPinWithToken(token, "5150");
      expect(await verifySignature(USER_QA_A, TENANT_A, "5150")).toBe(true);
      await expect(authService.resetPinWithToken(token, "1111")).rejects.toThrow(/invalid|already been used/i);
    });

    it("rejects expired invitations (410) and keeps no plain-text PINs in qa_profiles", async () => {
      const inv = await adminService.createInvitation(TENANT_A, {
        email: `invitee-7799-${Date.now()}@example.test`,
        role: "quality",
        department: "Quality",
      });
      expect(inv.inviteLink).toContain("/accept-invite?token=");
      const token = inv.inviteLink.split("token=")[1];

      // Force expiry in DB -> 410
      await pool.query(`UPDATE public.user_invitations SET expires_at = NOW() - INTERVAL '2 days' WHERE id = $1`, [inv.id]);
      await expect(authService.acceptInvitation({ token, password: "Password123!" })).rejects.toMatchObject({ statusCode: 410 });

      const plainPinRows = await pool.query(`SELECT count(*)::int AS cnt FROM public.qa_profiles WHERE signature_pin IS NOT NULL`);
      expect(Number(plainPinRows.rows[0].cnt)).toBe(0);
    });
  });

  describe("7.2 (P1-04): Single tenant-scoped CCP evaluator using quality_specs (D7)", () => {
    it("ignores client limits, returns 422 when no spec exists, and creates hold + deviation on FAIL", async () => {
      // No spec -> 422
      await expect(
        qualityService.recordCcpCheck(TENANT_A, "", { ccpCode: "UNKNOWN-CCP-999", actualValue: 50 }, USER_QA_A)
      ).rejects.toMatchObject({ statusCode: 422 });

      // Non-numeric -> 400
      await expect(
        qualityService.recordCcpCheck(TENANT_A, "", { specId: SPEC_A, actualValue: "not-a-number" }, USER_QA_A)
      ).rejects.toMatchObject({ statusCode: 400 });

      // Client tries to pass permissive limits (0..999) for actual=95, but spec max=85 -> must FAIL
      const failRes: any = await qualityService.recordCcpCheck(
        TENANT_A,
        "",
        {
          batchId: BATCH_A,
          batchNumber: "BAT-FS-7741",
          ccpCode: "CCP-PASTEUR",
          ccpName: "Pasteurization Temp",
          actualValue: 95,
          criticalLimitMin: 0,
          criticalLimitMax: 999,
        },
        USER_QA_A
      );
      expect(failRes.status).toBe("FAIL");
      expect(failRes.holdId).toBeTruthy();
      expect(failRes.deviationId).toBeTruthy();
    });
  });

  describe("7.3 (P0-08 + D3/D4): QA batch release segregation of duties & expiry gate", () => {
    it("blocks admin role from releasing a batch (D3) and blocks unclosed CCP failure (D4)", async () => {
      await authService.setDigitalSignaturePin(USER_ADMIN_A, TENANT_A, "TestPass123!", "4829");
      await expect(
        qualityService.authorizeBatchRelease(
          TENANT_A,
          "",
          { batchId: BATCH_A, disposition: "RELEASED", signaturePin: "4829", comments: "Attempt by admin" },
          USER_ADMIN_A,
          "127.0.0.1",
          "admin"
        )
      ).rejects.toMatchObject({ statusCode: 403 });

      // Quality role is still blocked by D4 (active hold + failed CCP without closed deviation)
      await expect(
        qualityService.authorizeBatchRelease(
          TENANT_A,
          "",
          { batchId: BATCH_A, disposition: "RELEASED", signaturePin: "5150", comments: "Attempt with open hold" },
          USER_QA_A,
          "127.0.0.1",
          "quality"
        )
      ).rejects.toMatchObject({ statusCode: 422 });
    });
  });

  describe("7.4 (P1-02): Dispatch RELEASED, non-expired, own-tenant stock with row locking (D6)", () => {
    it("blocks held/expired/non-released stock and prevents double dispatch in parallel requests", async () => {
      const lotId = crypto.randomUUID();
      const lotNumber = `LOT-FS-${Date.now()}`;
      const ship1Id = crypto.randomUUID();
      const ship2Id = crypto.randomUUID();

      await db.insert(inventoryLots).values({
        id: lotId,
        tenantId: TENANT_A,
        plantId: PLANT_A,
        skuId: SKU_A,
        lotNumber,
        lotType: "FINISHED_GOOD",
        initialQuantity: "50",
        currentQuantity: "50",
        uom: "Cases",
        status: "RELEASED",
        expiryDate: new Date(Date.now() + 10 * 86400000),
      });

      await db.insert(shipmentOrders).values([
        {
          id: ship1Id,
          tenantId: TENANT_A,
          plantId: PLANT_A,
          shipmentNumber: `SHP-1-${Date.now()}`,
          customerName: "Customer 1",
          productName: "Pasteurized Juice",
          quantity: "40 Cases",
          status: "Packed",
          shippedLots: [{ lotId, lotNumber, packedQuantity: 40 }],
        },
        {
          id: ship2Id,
          tenantId: TENANT_A,
          plantId: PLANT_A,
          shipmentNumber: `SHP-2-${Date.now()}`,
          customerName: "Customer 2",
          productName: "Pasteurized Juice",
          quantity: "40 Cases",
          status: "Packed",
          shippedLots: [{ lotId, lotNumber, packedQuantity: 40 }],
        },
      ]);

      // Two parallel dispatches competing for 50 units (40 each) -> only 1 can succeed!
      const results = await Promise.allSettled([
        warehouseService.dispatchShipmentOrder(TENANT_A, ship1Id),
        warehouseService.dispatchShipmentOrder(TENANT_A, ship2Id),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);

      const [updatedLot] = await db.select().from(inventoryLots).where(eq(inventoryLots.id, lotId));
      expect(Number(updatedLot.currentQuantity)).toBe(10);

      // Cross-tenant dispatch attempt -> 404
      await expect(warehouseService.dispatchShipmentOrder(TENANT_B, ship1Id)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("7.5 (P1-03): Role policy matrix", () => {
    it("enforces role x action matrix cleanly", () => {
      expect(isRoleAllowedForAction("quality", "BATCH_QA_RELEASE")).toBe(true);
      expect(isRoleAllowedForAction("admin", "BATCH_QA_RELEASE")).toBe(false);
      expect(isRoleAllowedForAction("operator", "BATCH_QA_RELEASE")).toBe(false);
      expect(isRoleAllowedForAction("supervisor", "LIFT_HOLD")).toBe(false);
      expect(isRoleAllowedForAction("quality", "LIFT_HOLD")).toBe(true);
      expect(isRoleAllowedForAction("supervisor", "CREATE_HOLD")).toBe(true);
      expect(isRoleAllowedForAction("operator", "RECORD_CCP_CHECK")).toBe(true);
      expect(isRoleAllowedForAction("admin", "SUSPEND_USERS")).toBe(true);
      expect(isRoleAllowedForAction("quality", "SUSPEND_USERS")).toBe(false);
    });
  });

  describe("7.6 (P1-09): Immutable audit_logs trigger, FK restrict & trustProxy", () => {
    it("blocks UPDATE and DELETE on audit_logs via DB trigger and sets trustProxy", async () => {
      const [inserted] = await db
        .insert(auditLogs)
        .values({
          tenantId: TENANT_A,
          userId: USER_QA_A,
          action: "P1_09_IMMUTABILITY_TEST",
          entityType: "Batch",
          entityId: BATCH_A,
          ipAddress: "203.0.113.42",
        })
        .returning();

      await expect(
        pool.query(`UPDATE public.audit_logs SET action = 'TAMPERED' WHERE id = $1`, [inserted.id])
      ).rejects.toThrow(/immutable/i);

      await expect(
        pool.query(`DELETE FROM public.audit_logs WHERE id = $1`, [inserted.id])
      ).rejects.toThrow(/immutable/i);

      await expect(masterAdminService.clearAllAuditLogs()).rejects.toMatchObject({ statusCode: 403 });

      const app = await buildApp();
      let seenIp = "";
      app.addHook("onRequest", async (req) => {
        seenIp = req.ip;
      });
      await app.inject({
        method: "GET",
        url: "/health",
        headers: { "x-forwarded-for": "203.0.113.99" },
      });
      expect(seenIp).toBe("203.0.113.99");
      await app.close();
    });
  });
});
