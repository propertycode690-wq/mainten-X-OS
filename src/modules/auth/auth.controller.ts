import { FastifyReply, FastifyRequest } from "fastify";
import { authService } from "./auth.service.js";
import { loginSchema, digitalSignOffSchema, tenantRegistrationSchema } from "./auth.schema.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";
import { UnauthorizedError, ValidationError } from "../../shared/errors/AppError.js";
import { logAuditTrail } from "../../middleware/auditContext.js";
import { masterAdminService } from "../master/master.service.js";
import { db, tenants, subscriptions, tenantModules } from "../../db/index.js";
import { eq, desc } from "drizzle-orm";
import { buildModulesMap, getAllowedModulesForPlan } from "../../config/planModules.js";
import { getTenantEntitlements } from "../../middleware/requireModule.js";

export class AuthController {
  async register(request: FastifyRequest, reply: FastifyReply) {
    const input = tenantRegistrationSchema.parse(request.body || {});
    const name = (input.name || input.company || input.companyName || "").trim();
    const admin = (input.admin || input.adminName || input.ownerName || input.fullName || "").trim();
    const adminEmail = (input.adminEmail || input.email || "").trim().toLowerCase();
    const adminPhone = (input.adminPhone || input.phone || "").trim();
    const password = input.password.trim();
    // Rule D1: Public self-registration always provisions on the TRIAL plan ("Plant Pilot"), ignoring client-supplied plan/subscription.
    const subscription = "Plant Pilot";

    const company = await masterAdminService.createCompany({
      name,
      admin,
      adminEmail,
      adminPhone,
      password,
      subscription,
    });

    const { user, tenant } = await authService.validateUserCredentials({
      email: adminEmail,
      password,
    });

    const token = await reply.jwtSign({
      userId: user.id,
      email: user.email,
      tenantId: user.tenantId,
      plantId: user.plantId,
      role: user.role,
      permissions: ["*"],
      isMasterAdmin: user.isMasterAdmin,
    });

    await logAuditTrail({
      tenantId: user.tenantId,
      plantId: user.plantId,
      userId: user.id,
      action: "REGISTER",
      entityType: "Tenant",
      entityId: user.tenantId,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });

    return reply.status(201).send(
      formatSuccess(
        {
          token,
          user,
          tenant: tenant || null,
          company,
        },
        "Tenant registered successfully"
      )
    );
  }

  async login(request: FastifyRequest, reply: FastifyReply) {
    const input = loginSchema.parse(request.body);
    const { user, tenant } = await authService.validateUserCredentials(input);

    const token = await reply.jwtSign({
      userId: user.id,
      email: user.email,
      tenantId: user.tenantId,
      plantId: user.plantId,
      role: user.role,
      permissions: (user as any).permissions || (user.isMasterAdmin || user.role === "admin" || user.role === "master_admin" ? ["*"] : []),
      isMasterAdmin: user.isMasterAdmin,
    });

    await logAuditTrail({
      tenantId: user.tenantId,
      plantId: user.plantId,
      userId: user.id,
      action: "LOGIN",
      entityType: "UserSession",
      entityId: user.id,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });

    return reply.send(
      formatSuccess({
        token,
        user,
        tenant: tenant || null,
      }, "Logged in successfully")
    );
  }

  async me(request: FastifyRequest, reply: FastifyReply) {
    const user = request.user as any;
    let tenantData = null;
    if (user?.tenantId) {
      try {
        const [tenant] = await db.select().from(tenants).where(eq(tenants.id, user.tenantId)).limit(1);
        if (tenant) {
          const [sub] = await db
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.tenantId, tenant.id))
            .orderBy(desc(subscriptions.createdAt))
            .limit(1);

          const activePlan = sub?.planName || tenant.plan || "Plant Pilot";
          const allowed = getAllowedModulesForPlan(activePlan);
          const modulesMap: Record<string, boolean> = buildModulesMap(allowed);

          try {
            const explicitMods = await db.select().from(tenantModules).where(eq(tenantModules.tenantId, tenant.id));
            for (const m of explicitMods) {
              modulesMap[m.moduleKey] = m.isEnabled;
            }
          } catch (e: any) {
            // ignore
          }

          tenantData = {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            plan: activePlan,
            createdAt: tenant.createdAt,
            hasSubscription: Boolean(sub && sub.status === "ACTIVE" && new Date(sub.currentPeriodEnd) > new Date()),
            subscriptionExpiryDate: sub?.currentPeriodEnd || null,
            subscriptionStatus: sub?.status || "TRIAL",
            subscription: sub || null,
            modules: modulesMap,
          };
        }
      } catch (e: any) {
        console.warn("Could not fetch tenant in /auth/me:", e.message);
      }
    }

    return reply.send(
      formatSuccess({
        user: request.user,
        tenant: tenantData,
      })
    );
  }

  async setSignaturePin(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const user = request.user;
    await authService.setDigitalSignaturePin(user.userId, user.tenantId, body.currentPassword, body.pin);
    await logAuditTrail({
      tenantId: user.tenantId,
      plantId: user.plantId,
      userId: user.userId,
      action: "SIGNATURE_PIN_SET",
      entityType: "User",
      entityId: user.userId,
      newValues: { changedAt: new Date().toISOString() },
      ipAddress: request.ip,
    });
    return reply.send(formatSuccess({ updated: true }, "Electronic signature PIN updated"));
  }

  async getEntitlements(request: FastifyRequest, reply: FastifyReply) {
    const reqUser = (request as any).user;
    if (!reqUser?.tenantId) {
      throw new UnauthorizedError("Authenticated organization context required");
    }
    const entitlements = await getTenantEntitlements(reqUser.tenantId);
    return reply.send(formatSuccess(entitlements));
  }

  async digitalSignOff(request: FastifyRequest, reply: FastifyReply) {
    const input = digitalSignOffSchema.parse(request.body);
    const user = request.user;

    const isValid = await authService.verifyDigitalSignaturePin(user.userId, input.pin, user.tenantId);
    if (!isValid) {
      throw new UnauthorizedError("Invalid 21 CFR Part 11 Digital Signature PIN");
    }

    await logAuditTrail({
      tenantId: user.tenantId,
      plantId: user.plantId,
      userId: user.userId,
      action: "DIGITAL_SIGNATURE",
      entityType: input.entityType,
      entityId: input.entityId,
      newValues: { meaning: input.meaning, comments: input.comments },
      ipAddress: request.ip,
    });

    return reply.send(
      formatSuccess({
        signed: true,
        signedAt: new Date().toISOString(),
        signedBy: user.email,
      }, "Electronic signature verified and recorded (21 CFR Part 11)")
    );
  }

  async forgotPassword(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const result = await authService.requestPasswordReset(body.email);
    return reply.send(formatSuccess(result, result.message));
  }

  async resetPassword(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const result = await authService.resetPasswordWithToken(body.token, body.password || body.newPassword);
    return reply.send(formatSuccess(result, result.message));
  }

  async resetPin(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const result = await authService.resetPinWithToken(body.token, body.pin || body.newPin);
    return reply.send(formatSuccess(result, result.message));
  }

  async acceptInvite(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const result = await authService.acceptInvitation(body);
    return reply.status(201).send(formatSuccess(result, "Invitation accepted and account activated."));
  }

  async logout(request: FastifyRequest, reply: FastifyReply) {
    return reply.send(formatSuccess(null, "Logged out cleanly"));
  }
}

export const authController = new AuthController();
