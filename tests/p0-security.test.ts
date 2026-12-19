import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "node:crypto";
import { buildApp } from "../src/app.js";
import { adminService } from "../src/modules/admin/admin.service.js";
import { masterAdminService } from "../src/modules/master/master.service.js";
import { authService } from "../src/modules/auth/auth.service.js";
import { billingService } from "../src/modules/billing/billing.service.js";
import { billingController } from "../src/modules/billing/billing.controller.js";
import { dashboardsService } from "../src/modules/dashboards/dashboards.service.js";
import { razorpayAdapter } from "../src/modules/billing/razorpay.adapter.js";
import { validateProductionEnv } from "../src/config/env.js";
import { db } from "../src/config/database.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P0 Security Fixes (3.1 - 3.6)", () => {
  it("3.1 (P0-09): rejects master PIN '1234' when user has no PIN hash configured (401)", async () => {
    vi.spyOn(db, "select").mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [{ id: "00000000-0000-4000-8000-000000000010", digitalSignaturePinHash: null }],
        }),
      }),
    } as any);

    await expect(
      dashboardsService.authorizeSupervisorHoldRelease(
        "00000000-0000-4000-8000-000000000020",
        "hold-1",
        { pin: "1234", batch: "BAT-001" },
        "00000000-0000-4000-8000-000000000010"
      )
    ).rejects.toThrow(/PIN/i);
  });

  it("3.2 (P0-13): refuses to delete audit logs (403 Forbidden)", async () => {
    await expect(adminService.clearActivityLogs("00000000-0000-4000-8000-000000000020"))
      .rejects.toThrow("Audit logs cannot be deleted");
  });

  it("3.3 (P0-05): ignores client-supplied paid plan at /auth/register and provisions TRIAL ('Plant Pilot')", async () => {
    const app = await buildApp();
    const createSpy = vi.spyOn(masterAdminService, "createCompany").mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000099",
      name: "Test Co",
      plan: "Plant Pilot",
    } as any);
    vi.spyOn(authService, "validateUserCredentials").mockResolvedValue({
      user: {
        id: "00000000-0000-4000-8000-000000000011",
        email: "owner@testco.com",
        tenantId: "00000000-0000-4000-8000-000000000099",
        plantId: null,
        role: "admin",
        isMasterAdmin: false,
      },
      tenant: { id: "00000000-0000-4000-8000-000000000099", name: "Test Co", plan: "Plant Pilot" },
    } as any);

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        name: "Test Co",
        admin: "Owner Name",
        adminEmail: "owner@testco.com",
        password: "Password123!",
        subscription: "MaintenX OS Complete",
        plan: "enterprise",
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({ subscription: "Plant Pilot" })
    );
  }, 15000);

  it("3.4 (P0-06): /billing/upgrade and /billing/verify reject non-admin roles with 403", async () => {
    const operatorReq: any = {
      user: {
        userId: "00000000-0000-4000-8000-000000000012",
        tenantId: "00000000-0000-4000-8000-000000000020",
        role: "operator",
      },
      body: { planId: "enterprise" },
    };
    const reply: any = { send: (v: any) => v };

    await expect(billingController.upgradePlan(operatorReq, reply)).rejects.toThrow(/administrators/i);
    await expect(
      billingController.verifyPayment(
        { ...operatorReq, body: { orderId: "order_1", paymentId: "pay_1", signature: "sig_1" } },
        reply
      )
    ).rejects.toThrow(/administrators/i);
  });

  it("3.4b (P0-06): /billing/upgrade creates a PENDING order via Razorpay stub without activating", async () => {
    const upgradeSpy = vi.spyOn(billingService, "upgradePlan").mockResolvedValue({
      isFree: false,
      orderId: "order_stub_123",
      amount: 290000,
      currency: "INR",
      keyId: "rzp_test_stub",
      planId: "standard",
      planName: "Bundles (Most Popular)",
      status: "PENDING",
      message: "Payment order created. Complete payment verification to activate plan.",
    } as any);

    const adminReq: any = {
      user: {
        userId: "00000000-0000-4000-8000-000000000013",
        tenantId: "00000000-0000-4000-8000-000000000020",
        role: "admin",
      },
      body: { planId: "standard" },
    };
    const reply: any = { send: (v: any) => v };

    const body = await billingController.upgradePlan(adminReq, reply);
    expect(body.data.status).toBe("PENDING");
    expect(body.data.orderId).toBe("order_stub_123");
    expect(upgradeSpy).toHaveBeenCalledWith({
      tenantId: "00000000-0000-4000-8000-000000000020",
      planId: "standard",
    });
  });

  it("3.5 (P0-07): /billing/webhook verifies HMAC on exact raw body bytes", async () => {
    const app = await buildApp();
    const rawPayload = '{"id":"evt_raw_1","event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_1","order_id":"order_1"}}}}';

    const verifySpy = vi.spyOn(razorpayAdapter, "verifyWebhookSignature").mockImplementation((raw, sig) => {
      const expected = crypto.createHmac("sha256", "test_webhook_secret").update(raw).digest("hex");
      return sig === expected;
    });
    vi.spyOn(billingService, "processWebhook").mockImplementation(async (raw, sig) => {
      if (!razorpayAdapter.verifyWebhookSignature(raw, sig)) {
        throw new Error("Invalid Razorpay webhook signature");
      }
      return { success: true, eventId: "evt_raw_1" };
    });

    const validSig = crypto.createHmac("sha256", "test_webhook_secret").update(rawPayload).digest("hex");
    const okRes = await app.inject({
      method: "POST",
      url: "/api/v1/billing/webhook",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": validSig,
      },
      payload: rawPayload,
    });

    expect(okRes.statusCode).toBe(200);
    expect(verifySpy).toHaveBeenCalledWith(rawPayload, validSig);
  });

  it("3.6 (P0-02): validateProductionEnv rejects missing/default secrets in production", () => {
    const errs = validateProductionEnv({
      NODE_ENV: "production",
      JWT_SECRET: "super-secure-maintenx-os-jwt-secret-key-2026-manufacturing-cloud",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/maintenx_os",
      RAZORPAY_KEY_ID: "",
      RAZORPAY_KEY_SECRET: "placeholder",
      RAZORPAY_WEBHOOK_SECRET: "",
    });

    expect(errs.length).toBe(5);

    const okErrs = validateProductionEnv({
      NODE_ENV: "production",
      JWT_SECRET: "a-very-long-real-production-jwt-secret-key-987654321",
      DATABASE_URL: "postgresql://produser:realpass@db.example.com:5432/maintenx_prod",
      RAZORPAY_KEY_ID: "rzp_live_1234567890",
      RAZORPAY_KEY_SECRET: "live_secret_1234567890",
      RAZORPAY_WEBHOOK_SECRET: "live_webhook_1234567890",
    });

    expect(okErrs).toEqual([]);
  });
});
