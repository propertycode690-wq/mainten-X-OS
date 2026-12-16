"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSupportTicketSchema = exports.updateUserStatusSchema = exports.updateTicketStatusSchema = exports.updateAdminStatusSchema = exports.updateCompanyAdminSchema = exports.createCompanyAdminSchema = exports.updatePlanStatusSchema = exports.updatePlanSchema = exports.createPlanSchema = exports.toggleCompanyModuleSchema = exports.updateCompanyStatusSchema = exports.updateCompanySchema = exports.createCompanySchema = void 0;
const zod_1 = require("zod");
exports.createCompanySchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "Company name is required" }).min(2, "Company name must be at least 2 characters"),
    admin: zod_1.z.string({ required_error: "Administrator name is required" }).min(2, "Administrator name must be at least 2 characters"),
    adminEmail: zod_1.z.string({ required_error: "Administrator email is required" }).email("Please provide a valid corporate email"),
    adminPhone: zod_1.z.string().optional().default(""),
    password: zod_1.z.string({ required_error: "Password is required" }).min(6, "Password must be at least 6 characters"),
    subscription: zod_1.z.string().default("Plant Pilot").optional(),
    currency: zod_1.z.string().default("CAD").optional(),
});
exports.updateCompanySchema = zod_1.z.object({
    name: zod_1.z.string().min(2, "Company name must be at least 2 characters").optional(),
    subscription: zod_1.z.string().min(2, "Subscription plan name must be at least 2 characters").optional(),
    adminName: zod_1.z.string().min(2, "Administrator name must be at least 2 characters").optional(),
    adminEmail: zod_1.z.string().email("Please provide a valid email").optional(),
    adminPhone: zod_1.z.string().optional(),
});
exports.updateCompanyStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2, "Status cannot be empty"),
});
exports.toggleCompanyModuleSchema = zod_1.z.object({
    isEnabled: zod_1.z.boolean().optional(),
});
exports.createPlanSchema = zod_1.z.object({
    id: zod_1.z.string().min(2, "Plan ID must be at least 2 characters").optional(),
    name: zod_1.z.string({ required_error: "Plan name is required" }).min(2, "Plan name must be at least 2 characters"),
    subtitle: zod_1.z.string().optional(),
    priceMonthly: zod_1.z.coerce.number().min(0, "Monthly price must be 0 or positive"),
    priceAnnual: zod_1.z.coerce.number().min(0).optional(),
    currency: zod_1.z.string().default("CAD").optional(),
    duration: zod_1.z.string().default("Unlimited").optional(),
    userLimit: zod_1.z.union([zod_1.z.number(), zod_1.z.string()]).default(10).optional(),
    accessLevel: zod_1.z.string().default("Standard").optional(),
    status: zod_1.z.string().default("Active").optional(),
    isPopular: zod_1.z.boolean().default(false).optional(),
    ctaText: zod_1.z.string().optional(),
    modules: zod_1.z.union([zod_1.z.array(zod_1.z.string()), zod_1.z.string()]).default(["produce"]),
    features: zod_1.z.union([zod_1.z.array(zod_1.z.string()), zod_1.z.string()]).default([]),
});
exports.updatePlanSchema = exports.createPlanSchema.partial().omit({ id: true });
exports.updatePlanStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2),
});
exports.createCompanyAdminSchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "Admin name is required" }).min(2, "Name must be at least 2 characters"),
    email: zod_1.z.string().email("Valid email is required").optional(),
    password: zod_1.z.string().min(6, "Password must be at least 6 characters").optional(),
    company: zod_1.z.string().optional(),
    companyId: zod_1.z.string().optional(),
});
exports.updateCompanyAdminSchema = zod_1.z.object({
    name: zod_1.z.string().min(2, "Name must be at least 2 characters").optional(),
    status: zod_1.z.string().optional(),
});
exports.updateAdminStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2, "Status cannot be empty"),
});
exports.updateTicketStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2, "Status cannot be empty"),
    resolution: zod_1.z.string().optional(),
});
exports.updateUserStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2, "Status cannot be empty"),
});
exports.createSupportTicketSchema = zod_1.z
    .object({
    subject: zod_1.z.string({ required_error: "Ticket subject is required" }).min(3, "Subject must be at least 3 characters"),
    message: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
    priority: zod_1.z.string().default("Medium").optional(),
    category: zod_1.z.string().default("General").optional(),
    companyName: zod_1.z.string().optional(),
    tenantId: zod_1.z.string().optional(),
    companyId: zod_1.z.string().uuid().optional(),
    metadata: zod_1.z.record(zod_1.z.any()).optional(),
})
    .refine((data) => ((data.message || data.description || "").trim().length >= 5), {
    message: "Ticket message must be at least 5 characters",
    path: ["message"],
});
