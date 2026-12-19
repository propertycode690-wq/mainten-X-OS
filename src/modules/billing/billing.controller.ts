import { requireTenantId } from "../../shared/utils/tenantContext.js";
import { FastifyReply, FastifyRequest } from "fastify";
import { billingService } from "./billing.service.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";
import { ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";
import { createOrderSchema, verifyPaymentSchema, upgradePlanSchema } from "./billing.schema.js";

export class BillingController {
  async getPlans(_request: FastifyRequest, reply: FastifyReply) {
    const plans = await billingService.listPlans();
    return reply.send(formatSuccess(plans));
  }

  private requireTenantAdmin(request: FastifyRequest) {
    const role = String((request.user as any)?.role || "").toLowerCase();
    if (role !== "admin") {
      throw new ForbiddenError("Only company administrators can manage billing and plan upgrades.");
    }
  }

  async createOrder(request: FastifyRequest, reply: FastifyReply) {
    this.requireTenantAdmin(request);
    const input = createOrderSchema.parse(request.body);
    const planId = input.planId;
    const currency = input.currency || "INR";
    const tenantId = requireTenantId((request.user as any)?.tenantId);

    const order = await billingService.createOrder({ planId, tenantId, currency });
    return reply.send(formatSuccess(order, "Razorpay payment order created successfully"));
  }

  async verifyPayment(request: FastifyRequest, reply: FastifyReply) {
    this.requireTenantAdmin(request);
    const input = verifyPaymentSchema.parse(request.body);
    const tenantId = requireTenantId((request.user as any)?.tenantId);

    const result = await billingService.verifyPayment({
      tenantId,
      orderId: input.orderId,
      paymentId: input.paymentId,
      signature: input.signature,
    });

    return reply.send(formatSuccess(result, "Payment successfully verified"));
  }

  async handleWebhook(request: FastifyRequest, reply: FastifyReply) {
    const signature = (request.headers["x-razorpay-signature"] as string) || "";
    const rawBody = Buffer.isBuffer(request.body)
      ? request.body.toString("utf8")
      : typeof request.body === "string"
      ? request.body
      : JSON.stringify(request.body || {});
    const payload = JSON.parse(rawBody || "{}");

    const result = await billingService.processWebhook(rawBody, signature, payload);
    return reply.send(formatSuccess(result));
  }

  async upgradePlan(request: FastifyRequest, reply: FastifyReply) {
    this.requireTenantAdmin(request);
    const input = upgradePlanSchema.parse(request.body);
    const tenantId = (request.user as any)?.tenantId;

    if (!tenantId) {
      throw new ValidationError("No tenant associated with user session.");
    }

    const result = await billingService.upgradePlan({ tenantId, planId: input.planId });
    return reply.send(formatSuccess(result, "Payment order created. Complete payment verification to activate plan."));
  }

  async getSubscription(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = requireTenantId((request.user as any)?.tenantId);
    const subscription = await billingService.getSubscription(tenantId);
    return reply.send(formatSuccess(subscription));
  }
}

export const billingController = new BillingController();
