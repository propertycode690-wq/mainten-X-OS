import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "../../config/database.js";
import { users, roles, userRoles, tenants, plants, permissions, rolePermissions, subscriptions, tenantModules, userInvitations, credentialResetTokens } from "../../db/schema/index.js";
import { and, eq, isNull, or } from "drizzle-orm";
import { UnauthorizedError, NotFoundError, ValidationError, BusinessRuleError, ConflictError } from "../../shared/errors/AppError.js";
import { normalizeRoleDisplayName } from "../../shared/utils/roleNormalizer.js";
import { buildModulesMap, getAllowedModulesForPlan } from "../../config/planModules.js";
import { verifySignature, validatePinFormat } from "../../shared/services/signature.service.js";
import { mailAdapter } from "../../shared/services/mail.adapter.js";
import { LoginInput } from "./auth.schema.js";

export class AuthService {
  async validateUserCredentials(input: LoginInput) {
    const emailClean = input.email.toLowerCase().trim();
    const [user] = await db.select().from(users).where(eq(users.email, emailClean)).limit(1);

    if (!user) {
      throw new UnauthorizedError(
        "No corporate account was found with this email address. Please check your username.",
        "USER_NOT_FOUND"
      );
    }

    if (user.status === "SUSPENDED") {
      throw new UnauthorizedError(
        "Your account has been suspended by the administrator. Please contact your system administrator.",
        "ACCOUNT_SUSPENDED"
      );
    }

    if (user.status !== "ACTIVE") {
      throw new UnauthorizedError(
        "Your account has been deactivated. Please contact your system administrator.",
        "ACCOUNT_DEACTIVATED"
      );
    }

    const rawPass = input.password;
    const trimmedPass = (input.password || "").trim();
    let isValidPassword = await bcrypt.compare(rawPass, user.passwordHash);
    if (!isValidPassword && trimmedPass !== rawPass) {
      isValidPassword = await bcrypt.compare(trimmedPass, user.passwordHash);
    }
    if (!isValidPassword) {
      throw new UnauthorizedError(
        "The security password entered is incorrect. Please check and try again.",
        "INCORRECT_PASSWORD"
      );
    }

    // Get user's active tenant
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, user.tenantId)).limit(1);

    if (!tenant) {
      throw new UnauthorizedError("Your organization account is unavailable.", "TENANT_INACTIVE");
    }
    if (tenant) {
      if (tenant.status === "SUSPENDED") {
        throw new UnauthorizedError(
          "Your organization account has been suspended. Please contact system administration.",
          "TENANT_SUSPENDED"
        );
      }
      if (tenant.status !== "ACTIVE") {
        throw new UnauthorizedError(
          "Your organization account is currently inactive. Please contact system administration.",
          "TENANT_INACTIVE"
        );
      }
    }

    // Get user's roles
    const userRoleRecords = await db.select().from(userRoles).where(eq(userRoles.userId, user.id));
    let primaryRole = "";
    let roleName = "Unassigned";
    let roleId: string | undefined = user.roleId || undefined;
    let rolePlantId: string | undefined = user.plantId || undefined;

    if (userRoleRecords.length > 0) {
      const [roleRecord] = await db.select().from(roles).where(and(
        eq(roles.id, userRoleRecords[0].roleId),
        or(eq(roles.tenantId, user.tenantId), isNull(roles.tenantId))
      )).limit(1);
      if (roleRecord) {
        primaryRole = roleRecord.code;
        roleName = normalizeRoleDisplayName(roleRecord.code, roleRecord.name);
        roleId = roleRecord.id;
      }
      if (!rolePlantId && userRoleRecords[0].plantId) {
        rolePlantId = userRoleRecords[0].plantId;
      }
    } else if (roleId) {
      const [roleRecord] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
      if (roleRecord) {
        primaryRole = roleRecord.code;
        roleName = normalizeRoleDisplayName(roleRecord.code, roleRecord.name);
      }
    }

    if (user.isMasterAdmin) {
      primaryRole = "master_admin";
      roleName = "Master Admin";
    }

    if (!primaryRole) {
      throw new UnauthorizedError("This account has no assigned role. Contact your organization administrator.", "ROLE_NOT_ASSIGNED");
    }

    // Query active permissions for role from PostgreSQL
    let userPermissions: string[] = [];
    if (
      user.isMasterAdmin ||
      primaryRole === "master_admin" ||
      primaryRole === "admin" ||
      primaryRole === "company_admin" ||
      primaryRole === "system_admin"
    ) {
      userPermissions = ["*"];
    } else {
      try {
        const permsQuery = await db
          .select({
            code: permissions.code,
            module: permissions.module,
            action: permissions.action,
          })
          .from(rolePermissions)
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
          .where(and(
            roleId ? eq(roles.id, roleId) : eq(roles.code, primaryRole),
            or(eq(roles.tenantId, user.tenantId), isNull(roles.tenantId))
          ));

        userPermissions = permsQuery.map((p) => p.code);
      } catch (e: any) {
        console.warn("Error fetching user role permissions:", e.message);
      }
    }

    // Get default plant
    const [defaultPlant] = await db.select().from(plants).where(eq(plants.tenantId, user.tenantId)).limit(1);

    // Get active tenant plan and modules
    let activePlan = tenant?.plan || "Plant Pilot";
    let activeSubscription: any = null;
    let tenantModulesMap: Record<string, boolean> = {
      plan: false,
      produce: true,
      verify: false,
      maintain: false,
      move: false,
      people: false,
      improve: false,
      intelligence: false,
    };

    if (tenant) {
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenant.id)).limit(1);
      activeSubscription = sub || null;
      if (sub?.planName) {
        activePlan = sub.planName;
      }
      const allowed = getAllowedModulesForPlan(activePlan, tenant.plan);
      tenantModulesMap = buildModulesMap(allowed);

      const explicitMods = await db.select().from(tenantModules).where(eq(tenantModules.tenantId, tenant.id));
      for (const m of explicitMods) {
        tenantModulesMap[m.moduleKey] = m.isEnabled;
      }
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        name: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email,
        tenantId: user.tenantId,
        plantId: input.plantId || rolePlantId || defaultPlant?.id,
        departmentId: user.departmentId || undefined,
        department: user.department || undefined,
        role: primaryRole,
        roleId,
        roleName,
        permissions: userPermissions,
        isMasterAdmin: user.isMasterAdmin,
        avatarUrl: user.avatarUrl,
      },
      tenant: tenant ? {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        plan: activePlan,
        createdAt: tenant.createdAt,
        hasSubscription: Boolean(activeSubscription && activeSubscription.status === "ACTIVE" && new Date(activeSubscription.currentPeriodEnd) > new Date()),
        subscriptionExpiryDate: activeSubscription?.currentPeriodEnd || null,
        subscriptionStatus: activeSubscription?.status || "TRIAL",
        subscription: activeSubscription ? {
          id: activeSubscription.id,
          status: activeSubscription.status,
          planName: activeSubscription.planName,
          billingCycle: activeSubscription.billingCycle,
          currentPeriodStart: activeSubscription.currentPeriodStart,
          currentPeriodEnd: activeSubscription.currentPeriodEnd,
          createdAt: activeSubscription.createdAt,
        } : null,
        modules: tenantModulesMap,
      } : null,
    };
  }

  /**
   * Lets the signed-in user set (or change) their own 21 CFR Part 11 e-signature PIN.
   * Provisioning stores a random PIN nobody knows, so without this no user could ever sign.
   */
  async setDigitalSignaturePin(userId: string, tenantId: string, currentPassword: string, pin: string): Promise<void> {
    const cleanPin = validatePinFormat(pin);
    const [user] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.tenantId, tenantId))).limit(1);
    if (!user) throw new NotFoundError("User");
    const passwordOk = user.passwordHash ? await bcrypt.compare(String(currentPassword || ""), user.passwordHash) : false;
    if (!passwordOk) throw new UnauthorizedError("Current password is incorrect.", "INVALID_PASSWORD");
    const pinHash = await bcrypt.hash(cleanPin, 10);
    await db
      .update(users)
      .set({
        digitalSignaturePinHash: pinHash,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)));
  }

  async verifyDigitalSignaturePin(userId: string, pin: string, tenantId?: string): Promise<boolean> {
    let tid = tenantId;
    if (!tid) {
      const [user] = await db.select({ tenantId: users.tenantId }).from(users).where(eq(users.id, userId)).limit(1);
      if (!user) return false;
      tid = user.tenantId;
    }
    return verifySignature(userId, tid, pin);
  }

  async requestPasswordReset(emailRaw: string) {
    const email = String(emailRaw || "").toLowerCase().trim();
    if (!email) throw new ValidationError("Email is required.");

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      return { sent: true, message: "If an account exists for that email, a password reset link has been sent." };
    }

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);

    await db.insert(credentialResetTokens).values({
      tenantId: user.tenantId,
      userId: user.id,
      purpose: "PASSWORD_RESET",
      tokenHash,
      expiresAt,
    });

    const resetLink = `/reset-password?token=${token}`;
    await mailAdapter.sendMail({
      to: user.email,
      subject: "MaintenX OS Password Reset",
      text: `Use this link to reset your password (expires in 2 hours): ${resetLink}`,
      link: resetLink,
      purpose: "PASSWORD_RESET",
    });

    return { sent: true, message: "If an account exists for that email, a password reset link has been sent." };
  }

  async resetPasswordWithToken(tokenRaw: string, newPassword: string) {
    const token = String(tokenRaw || "").trim();
    if (!token || token.length < 32) throw new ValidationError("Invalid or malformed reset token.");
    if (!newPassword || String(newPassword).length < 8) {
      throw new ValidationError("New password must be at least 8 characters.");
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const [row] = await db
      .select()
      .from(credentialResetTokens)
      .where(and(eq(credentialResetTokens.tokenHash, tokenHash), eq(credentialResetTokens.purpose, "PASSWORD_RESET")))
      .limit(1);

    if (!row || row.usedAt) {
      throw new ValidationError("Password reset token is invalid or has already been used.");
    }
    if (new Date(row.expiresAt).getTime() < Date.now()) {
      const err = new BusinessRuleError("Password reset token has expired.");
      (err as any).statusCode = 410;
      throw err;
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash, updatedAt: new Date() })
        .where(and(eq(users.id, row.userId), row.tenantId ? eq(users.tenantId, row.tenantId) : eq(users.id, row.userId)));
      await tx
        .update(credentialResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(credentialResetTokens.id, row.id), row.tenantId ? eq(credentialResetTokens.tenantId, row.tenantId) : eq(credentialResetTokens.id, row.id)));
    });

    return { reset: true, message: "Password updated successfully." };
  }

  async adminSendPinReset(tenantId: string, targetUserId: string) {
    const [user] = await db
      .select({ id: users.id, email: users.email, tenantId: users.tenantId })
      .from(users)
      .where(and(eq(users.id, targetUserId), eq(users.tenantId, tenantId)))
      .limit(1);

    if (!user) throw new NotFoundError("User");

    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db.insert(credentialResetTokens).values({
      tenantId,
      userId: user.id,
      purpose: "PIN_RESET",
      tokenHash,
      expiresAt,
    });

    const resetLink = `/reset-pin?token=${token}`;
    await mailAdapter.sendMail({
      to: user.email,
      subject: "MaintenX OS E-Signature PIN Reset",
      text: `An administrator initiated an e-signature PIN reset. Use this link within 24 hours: ${resetLink}`,
      link: resetLink,
      purpose: "PIN_RESET",
    });

    return { userId: user.id, email: user.email, resetLink, expiresAt: expiresAt.toISOString() };
  }

  async resetPinWithToken(tokenRaw: string, newPin: string) {
    const token = String(tokenRaw || "").trim();
    if (!token || token.length < 32) throw new ValidationError("Invalid or malformed PIN reset token.");
    const cleanPin = validatePinFormat(newPin);

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const [row] = await db
      .select()
      .from(credentialResetTokens)
      .where(and(eq(credentialResetTokens.tokenHash, tokenHash), eq(credentialResetTokens.purpose, "PIN_RESET")))
      .limit(1);

    if (!row || row.usedAt) {
      throw new ValidationError("PIN reset token is invalid or has already been used.");
    }
    if (new Date(row.expiresAt).getTime() < Date.now()) {
      const err = new BusinessRuleError("PIN reset token has expired.");
      (err as any).statusCode = 410;
      throw err;
    }

    const pinHash = await bcrypt.hash(cleanPin, 10);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          digitalSignaturePinHash: pinHash,
          pinFailedAttempts: 0,
          pinLockedUntil: null,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, row.userId), row.tenantId ? eq(users.tenantId, row.tenantId) : eq(users.id, row.userId)));
      await tx
        .update(credentialResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(credentialResetTokens.id, row.id), row.tenantId ? eq(credentialResetTokens.tenantId, row.tenantId) : eq(credentialResetTokens.id, row.id)));
    });

    return { reset: true, message: "Electronic signature PIN has been reset." };
  }

  async acceptInvitation(input: { token: string; password: string; firstName?: string; lastName?: string }) {
    const token = String(input?.token || "").trim();
    if (!token || token.length < 32) throw new ValidationError("Invalid or malformed invitation token.");
    if (!input?.password || String(input.password).length < 8) {
      throw new ValidationError("Password must be at least 8 characters.");
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const [inv] = await db
      .select()
      .from(userInvitations)
      .where(eq(userInvitations.tokenHash, tokenHash))
      .limit(1);

    if (!inv || inv.status !== "Pending") {
      throw new ValidationError("Invitation is invalid or has already been used.");
    }
    if (!inv.expiresAt || new Date(inv.expiresAt).getTime() < Date.now()) {
      const err = new BusinessRuleError("Invitation link has expired.");
      (err as any).statusCode = 410;
      throw err;
    }
    if (!inv.tenantId) {
      throw new ValidationError("Invitation has no organization context.");
    }

    const email = inv.email.toLowerCase().trim();
    const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existingUser) {
      throw new ConflictError("An account with this email already exists.");
    }

    let resolvedRoleId = inv.roleId;
    if (!resolvedRoleId) {
      const [roleRow] = await db
        .select({ id: roles.id })
        .from(roles)
        .where(or(eq(roles.name, inv.role), eq(roles.code, inv.role.toLowerCase().replace(/\s+/g, "_"))))
        .limit(1);
      resolvedRoleId = roleRow?.id || null;
    }

    const passwordHash = await bcrypt.hash(String(input.password), 10);
    const firstName = String(input.firstName || email.split("@")[0] || "User").trim();
    const lastName = String(input.lastName || "").trim();

    const createdUser = await db.transaction(async (tx) => {
      const [newUser] = await tx
        .insert(users)
        .values({
          tenantId: inv.tenantId!,
          email,
          passwordHash,
          firstName,
          lastName,
          department: inv.department || null,
          departmentId: inv.departmentId || null,
          plantId: inv.plantId || null,
          roleId: resolvedRoleId,
          status: "ACTIVE",
        })
        .returning({ id: users.id, email: users.email, tenantId: users.tenantId });

      if (resolvedRoleId) {
        await tx
          .insert(userRoles)
          .values({ userId: newUser.id, roleId: resolvedRoleId, plantId: inv.plantId || null })
          .onConflictDoNothing();
      }

      await tx
        .update(userInvitations)
        .set({ status: "Accepted", updatedAt: new Date() })
        .where(and(eq(userInvitations.id, inv.id), eq(userInvitations.tenantId, inv.tenantId!)));

      return newUser;
    });

    return { accepted: true, userId: createdUser.id, email: createdUser.email, tenantId: createdUser.tenantId };
  }
}

export const authService = new AuthService();
