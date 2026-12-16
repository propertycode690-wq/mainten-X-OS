"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createIoTGatewaySchema = exports.createApiKeySchema = exports.updateApprovalRuleSchema = exports.createApprovalRuleSchema = exports.updateRoleSchema = exports.createRoleSchema = exports.updateInvitationSchema = exports.createInvitationSchema = exports.bulkUpdateUserStatusSchema = exports.editUserSchema = exports.updateUserStatusSchema = exports.provisionUserSchema = void 0;
const zod_1 = require("zod");
exports.provisionUserSchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "Full Name is required" }).min(2, "Full Name must be at least 2 characters"),
    email: zod_1.z.string({ required_error: "Email Address is required" }).email("Please provide a valid Email Address"),
    role: zod_1.z.string({ required_error: "Role is required" }).min(2, "Role cannot be empty"),
    roleId: zod_1.z.string().optional(),
    department: zod_1.z.string().optional(),
    departmentId: zod_1.z.string().optional(),
    plant: zod_1.z.string().optional(),
    plantId: zod_1.z.string().optional(),
    status: zod_1.z.string().default("Active").optional(),
    password: zod_1.z
        .string()
        .optional()
        .refine((val) => !val || val.trim().length === 0 || val.trim().length >= 6, {
        message: "Password must be at least 6 characters",
    }),
});
exports.updateUserStatusSchema = zod_1.z.object({
    status: zod_1.z.string({ required_error: "Status is required" }).min(2, "Status cannot be empty"),
});
exports.editUserSchema = zod_1.z.object({
    name: zod_1.z.string().min(2, "Full Name must be at least 2 characters").optional(),
    email: zod_1.z.string().email("Valid Email Address is required").optional(),
    role: zod_1.z.string().optional(),
    roleId: zod_1.z.string().optional(),
    department: zod_1.z.string().optional(),
    departmentId: zod_1.z.string().optional(),
    plant: zod_1.z.string().optional(),
    plantId: zod_1.z.string().optional(),
    status: zod_1.z.string().optional(),
    phone: zod_1.z.string().optional(),
    password: zod_1.z
        .string()
        .optional()
        .refine((val) => !val || val.trim().length === 0 || val.trim().length >= 6, {
        message: "Password must be at least 6 characters",
    }),
});
exports.bulkUpdateUserStatusSchema = zod_1.z.object({
    action: zod_1.z.string({ required_error: "Bulk action is required" }).min(2),
});
exports.createInvitationSchema = zod_1.z.object({
    email: zod_1.z.string({ required_error: "Email Address is required" }).email("Valid Email Address is required"),
    role: zod_1.z.string({ required_error: "Role is required" }).min(2, "Role cannot be empty"),
    roleId: zod_1.z.string().optional(),
    department: zod_1.z.string().optional(),
    departmentId: zod_1.z.string().optional(),
    plantId: zod_1.z.string().optional(),
});
exports.updateInvitationSchema = exports.createInvitationSchema.partial();
exports.createRoleSchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "Role Name is required" }).min(2, "Role Name must be at least 2 characters"),
    code: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
    permissions: zod_1.z.array(zod_1.z.string()).optional(),
});
exports.updateRoleSchema = exports.createRoleSchema.partial();
exports.createApprovalRuleSchema = zod_1.z.object({
    event: zod_1.z.string({ required_error: "Event trigger is required" }).min(2, "Event trigger must be at least 2 characters"),
    tier: zod_1.z.string({ required_error: "Approval tier is required" }).min(2, "Tier is required"),
    authorizedRoles: zod_1.z.string({ required_error: "Authorized roles are required" }).min(2, "Authorized roles cannot be empty"),
    compliance: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
});
exports.updateApprovalRuleSchema = exports.createApprovalRuleSchema.partial();
exports.createApiKeySchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "API key name is required" }).min(2, "Name must be at least 2 characters"),
    scope: zod_1.z.string().optional(),
    expiresInDays: zod_1.z.coerce.number().optional(),
});
exports.createIoTGatewaySchema = zod_1.z.object({
    name: zod_1.z.string({ required_error: "Gateway name is required" }).min(2),
    ipAddress: zod_1.z.string().optional(),
    protocol: zod_1.z.string().optional(),
    plantId: zod_1.z.string().optional(),
});
