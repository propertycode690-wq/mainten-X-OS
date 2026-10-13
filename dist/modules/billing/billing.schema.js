"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.upgradePlanSchema = exports.verifyPaymentSchema = exports.createOrderSchema = void 0;
const zod_1 = require("zod");
exports.createOrderSchema = zod_1.z.object({
    planId: zod_1.z.string({ required_error: "Subscription plan ID is required" }).min(1, "Plan ID cannot be empty"),
    currency: zod_1.z.string().min(3, "Currency must be a 3 or 4 letter ISO code").max(4).default("INR").optional(),
});
exports.verifyPaymentSchema = zod_1.z.object({
    orderId: zod_1.z.string({ required_error: "Order ID is required" }).min(1, "Order ID cannot be empty"),
    paymentId: zod_1.z.string({ required_error: "Payment ID is required" }).min(1, "Payment ID cannot be empty"),
    signature: zod_1.z.string({ required_error: "Payment signature is required" }).min(1, "Payment signature cannot be empty"),
    planId: zod_1.z.string().optional().default("standard"),
});
exports.upgradePlanSchema = zod_1.z.object({
    planId: zod_1.z.string({ required_error: "Target plan ID is required" }).min(1, "Target plan ID cannot be empty"),
});
