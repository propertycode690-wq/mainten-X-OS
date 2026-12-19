import { db, pool } from "../../config/database.js";
import { subscriptions, payments, paymentWebhooks, tenants } from "../../db/schema/index.js";
import { eq, and, desc } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { CORE_MODULES, getAllowedModulesForPlan } from "../../config/planModules.js";
import { razorpayAdapter } from "./razorpay.adapter.js";
import { ValidationError, NotFoundError, BusinessRuleError } from "../../shared/errors/AppError.js";

export const SUBSCRIPTION_PLANS: Record<string, { id: string; name: string; price: number; currency: string; interval: string }> = {
  pilot: { id: "pilot", name: "Plant Pilot (7-Day Trial)", price: 0, currency: "INR", interval: "7_days" },
  starter: { id: "starter", name: "Individual Modules", price: 125000, currency: "INR", interval: "monthly" }, // ~$1,499 CAD approx ₹1,25,000
  standard: { id: "standard", name: "Bundles (Most Popular)", price: 290000, currency: "INR", interval: "monthly" }, // ~$3,499 CAD approx ₹2,90,000
  enterprise: { id: "enterprise", name: "MaintenX OS Complete", price: 450000, currency: "INR", interval: "monthly" }, // ~$5,499 CAD approx ₹4,50,000
};

export class BillingService {
  async listPlans() {
    return Object.values(SUBSCRIPTION_PLANS);
  }

  async createOrder(params: { planId: string; tenantId: string; currency?: string }) {
    const { planId, tenantId, currency = "INR" } = params;
    const plan = SUBSCRIPTION_PLANS[planId.toLowerCase()];

    if (!plan) {
      throw new ValidationError(`Invalid subscription plan: '${planId}'`);
    }

    // Free pilot plan requires no payment gateway order
    if (plan.price === 0) {
      return {
        isFree: true,
        planId: plan.id,
        planName: plan.name,
        amount: 0,
        currency,
        message: "Plant Pilot activated with zero payment required.",
      };
    }

    const receipt = `REC-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`;

    // 1. Create order through Razorpay Adapter
    const rzpOrder = await razorpayAdapter.createOrder({
      amount: plan.price,
      currency,
      receipt,
      notes: {
        tenantId,
        planId: plan.id,
        planName: plan.name,
      },
    });

    // 2. Persist order in PostgreSQL payments ledger
    const [paymentRecord] = await db
      .insert(payments)
      .values({
        tenantId,
        orderId: rzpOrder.id,
        amount: String(plan.price),
        currency: currency.toUpperCase(),
        status: "CREATED",
        receiptNumber: receipt,
        notes: { planId: plan.id, planName: plan.name },
      })
      .returning();

    return {
      isFree: false,
      orderId: rzpOrder.id,
      amount: plan.price,
      currency: rzpOrder.currency,
      keyId: rzpOrder.keyId,
      receipt,
      planId: plan.id,
      planName: plan.name,
      paymentRecordId: paymentRecord?.id,
    };
  }

  async syncTenantModules(tenantId: string, planNameOrId: string) {
    const allowedMods: readonly string[] = getAllowedModulesForPlan(planNameOrId);
    const modulesMap: Record<string, boolean> = {};

    for (const mod of CORE_MODULES) {
      const isEnabled = allowedMods.includes(mod);
      modulesMap[mod] = isEnabled;
      await pool.query(
        `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = EXCLUDED.is_enabled, updated_at = NOW()`,
        [tenantId, mod, isEnabled]
      );
    }
    return modulesMap;
  }

  private async activatePlanForTenant(tenantId: string, planId: string, amountOverride?: string | number) {
    const planKey = (planId || "").toLowerCase().trim();
    const plan = SUBSCRIPTION_PLANS[planKey];
    if (!plan) {
      throw new ValidationError(`Invalid subscription plan: '${planId}'`);
    }

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const amountStr = amountOverride !== undefined ? String(amountOverride) : String(plan.price);

    const existingSubs = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);

    let subRecord;
    if (existingSubs.length > 0) {
      const [updatedSub] = await db
        .update(subscriptions)
        .set({
          planId: plan.id,
          planName: plan.name,
          status: "ACTIVE",
          billingCycle: "MONTHLY",
          amount: amountStr,
          currency: plan.currency,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          updatedAt: now,
        })
        .where(and(eq(subscriptions.id, existingSubs[0].id), eq(subscriptions.tenantId, tenantId)))
        .returning();
      subRecord = updatedSub;
    } else {
      const [newSub] = await db
        .insert(subscriptions)
        .values({
          tenantId,
          planId: plan.id,
          planName: plan.name,
          status: "ACTIVE",
          billingCycle: "MONTHLY",
          amount: amountStr,
          currency: plan.currency,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          razorpayCustomerId: `cust_${tenantId.substring(0, 8)}`,
        })
        .returning();
      subRecord = newSub;
    }

    const [updatedTenant] = await db
      .update(tenants)
      .set({
        plan: plan.name,
        status: "ACTIVE",
        updatedAt: now,
      })
      .where(eq(tenants.id, tenantId))
      .returning();

    const modulesMap = await this.syncTenantModules(tenantId, plan.id);
    return { plan, subRecord, updatedTenant, modulesMap, periodEnd };
  }

  async upgradePlan(params: { tenantId: string; planId: string; currency?: string }) {
    const { tenantId, planId, currency = "INR" } = params;
    const planKey = (planId || "").toLowerCase().trim();
    const plan = SUBSCRIPTION_PLANS[planKey];
    if (!plan) {
      throw new ValidationError(`Invalid subscription plan: '${planId}'`);
    }

    // Never activate directly from /billing/upgrade: only create a PENDING Razorpay order.
    const order = await this.createOrder({ planId: plan.id, tenantId, currency });
    return {
      ...order,
      status: "PENDING",
      message: "Payment order created. Complete payment verification to activate plan.",
    };
  }

  async verifyPayment(params: {
    tenantId: string;
    orderId: string;
    paymentId: string;
    signature: string;
    planId?: string;
  }) {
    const { tenantId, orderId, paymentId, signature } = params;

    // 1. Order must exist and belong to this tenant
    const [existingPayment] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.tenantId, tenantId)))
      .limit(1);

    if (!existingPayment) {
      throw new NotFoundError(`Payment order '${orderId}' not found for this tenant.`);
    }

    // 2. Idempotency: if already captured, return success without double activation
    if (existingPayment.status === "CAPTURED") {
      return {
        success: true,
        alreadyActivated: true,
        message: "Payment already verified and subscription is active.",
        orderId,
        paymentId: existingPayment.paymentId || paymentId,
        status: "ACTIVE",
      };
    }

    if (existingPayment.status !== "CREATED" && existingPayment.status !== "PENDING") {
      throw new BusinessRuleError(`Payment order '${orderId}' is not pending (status: ${existingPayment.status}).`);
    }

    // 3. Verify Cryptographic HMAC SHA-256 Signature
    const isValid = razorpayAdapter.verifyPaymentSignature(orderId, paymentId, signature);
    if (!isValid) {
      await db
        .update(payments)
        .set({ status: "FAILED", updatedAt: new Date() })
        .where(and(eq(payments.orderId, orderId), eq(payments.tenantId, tenantId)));

      throw new ValidationError("Cryptographic payment signature verification failed. Possible payload tampering.");
    }

    // 4. Derive planId and amount strictly from the stored order (never from request body)
    const storedNotes = (existingPayment.notes as any) || {};
    const storedPlanId = String(storedNotes.planId || "");
    if (!storedPlanId || !SUBSCRIPTION_PLANS[storedPlanId.toLowerCase()]) {
      throw new BusinessRuleError(`Stored payment order '${orderId}' has no valid planId.`);
    }

    const now = new Date();
    await db
      .update(payments)
      .set({
        paymentId,
        razorpaySignature: signature,
        status: "CAPTURED",
        updatedAt: now,
      })
      .where(and(eq(payments.orderId, orderId), eq(payments.tenantId, tenantId)));

    const { plan, subRecord, modulesMap, periodEnd } = await this.activatePlanForTenant(
      tenantId,
      storedPlanId,
      existingPayment.amount
    );

    return {
      success: true,
      message: `Subscription to ${plan.name} verified and activated successfully!`,
      subscriptionId: subRecord?.id,
      orderId,
      paymentId,
      status: "ACTIVE",
      currentPeriodEnd: periodEnd.toISOString(),
      modules: modulesMap,
    };
  }

  async processWebhook(rawBody: string, signature: string, eventPayload: any) {
    // 1. Verify webhook signature
    const isValid = razorpayAdapter.verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      throw new ValidationError("Invalid Razorpay webhook signature");
    }

    const eventId = eventPayload.id || `evt_${Date.now()}`;
    const eventType = eventPayload.event || "unknown";

    // 2. Idempotency Check: Prevent duplicate webhook processing
    const existing = await db
      .select()
      .from(paymentWebhooks)
      .where(eq(paymentWebhooks.eventId, eventId))
      .limit(1);

    if (existing.length > 0) {
      console.log(`[Webhook Idempotency] Event ${eventId} already processed. Skipping.`);
      return { success: true, message: "Duplicate event already processed.", eventId, status: "IGNORED" };
    }

    // 3. Record webhook in audit log
    await db.insert(paymentWebhooks).values({
      eventId,
      eventType,
      payload: eventPayload,
      status: "PROCESSED",
    });

    // 4. Process event semantics
    const entity = eventPayload?.payload?.payment?.entity || eventPayload?.payload?.order?.entity;
    if (eventType === "payment.captured" && entity) {
      const orderId = entity.order_id;
      const paymentId = entity.id;
      if (orderId) {
        const [existingPayment] = await db
          .select()
          .from(payments)
          .where(eq(payments.orderId, orderId))
          .limit(1);

        if (existingPayment && existingPayment.status !== "CAPTURED") {
          await db
            .update(payments)
            .set({
              paymentId,
              status: "CAPTURED",
              updatedAt: new Date(),
            })
            .where(and(eq(payments.orderId, orderId), eq(payments.tenantId, existingPayment.tenantId)));

          const storedPlanId = String((existingPayment.notes as any)?.planId || "");
          if (storedPlanId && SUBSCRIPTION_PLANS[storedPlanId.toLowerCase()]) {
            await this.activatePlanForTenant(existingPayment.tenantId, storedPlanId, existingPayment.amount);
          }
        }
      }
    } else if (eventType === "payment.failed" && entity) {
      const orderId = entity.order_id;
      if (orderId) {
        const [failedPayment] = await db.select().from(payments).where(eq(payments.orderId, orderId)).limit(1);
        if (failedPayment) {
          await db
            .update(payments)
            .set({
              status: "FAILED",
              updatedAt: new Date(),
            })
            .where(and(eq(payments.id, failedPayment.id), eq(payments.tenantId, failedPayment.tenantId)));
        }
      }
    }

    return { success: true, message: `Webhook ${eventType} processed successfully.`, eventId };
  }

  async getSubscription(tenantId: string) {
    const subList = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);

    if (subList.length > 0) {
      return subList[0];
    }

    // Default 7-day plant pilot if no active subscription on record
    return {
      planId: "pilot",
      planName: "Plant Pilot",
      status: "TRIAL",
      billingCycle: "7_DAYS",
      amount: "0.00",
      currency: "INR",
      currentPeriodStart: new Date().toISOString(),
      currentPeriodEnd: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }
}

export const billingService = new BillingService();
