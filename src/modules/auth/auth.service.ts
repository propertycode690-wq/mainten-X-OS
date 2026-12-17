import bcrypt from "bcryptjs";
import { db } from "../../config/database.js";
import { users, roles, userRoles, tenants, plants, permissions, rolePermissions, subscriptions, tenantModules } from "../../db/schema/index.js";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { UnauthorizedError, NotFoundError } from "../../shared/errors/AppError.js";
import { normalizeRoleDisplayName } from "../../shared/utils/roleNormalizer.js";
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

    // Get user's roles (support tenant-owned, global, and shared built-in system roles)
    const userRoleRecords = await db.select().from(userRoles).where(eq(userRoles.userId, user.id));
    let primaryRole = "";
    let roleName = "Unassigned";
    let roleId: string | undefined = user.roleId || undefined;
    let rolePlantId: string | undefined = user.plantId || undefined;

    const candidateRoleIds = Array.from(
      new Set([
        ...userRoleRecords.map((ur) => ur.roleId),
        ...(roleId ? [roleId] : []),
      ].filter(Boolean))
    );

    if (candidateRoleIds.length > 0) {
      const matchedRoles = await db
        .select()
        .from(roles)
        .where(
          and(
            inArray(roles.id, candidateRoleIds),
            or(eq(roles.tenantId, user.tenantId), isNull(roles.tenantId), eq(roles.isSystem, true))
          )
        );

      const rolePriority = (r: (typeof matchedRoles)[number]) => {
        if (r.tenantId === user.tenantId) return 3;
        if (r.tenantId === null && r.isSystem) return 2;
        if (r.isSystem) return 1;
        return 0;
      };

      matchedRoles.sort((a, b) => rolePriority(b) - rolePriority(a));
      let roleRecord = matchedRoles[0];

      // Prefer tenant's own copy if a built-in system role was forked for this tenant
      if (roleRecord && roleRecord.isSystem && roleRecord.tenantId !== user.tenantId) {
        const [tenantOwnedRole] = await db
          .select()
          .from(roles)
          .where(and(eq(roles.tenantId, user.tenantId), eq(roles.code, roleRecord.code)))
          .limit(1);
        if (tenantOwnedRole) {
          roleRecord = tenantOwnedRole;
        }
      }

      if (roleRecord) {
        primaryRole = roleRecord.code;
        roleName = normalizeRoleDisplayName(roleRecord.code, roleRecord.name);
        roleId = roleRecord.id;
      }

      const matchingUserRole = userRoleRecords.find((ur) => ur.roleId === roleRecord?.id) || userRoleRecords[0];
      if (!rolePlantId && matchingUserRole?.plantId) {
        rolePlantId = matchingUserRole.plantId;
      }
    }

    if (user.isMasterAdmin) {
      primaryRole = "master_admin";
      roleName = "Master Admin";
    }

    if (!primaryRole) {
      throw new UnauthorizedError("This account has no assigned role. Contact your organization administrator.", "ROLE_NOT_ASSIGNED");
    }

    // Record login timestamp in PostgreSQL
    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .catch(() => {});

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
            or(eq(roles.tenantId, user.tenantId), isNull(roles.tenantId), eq(roles.isSystem, true))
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
      const planKey = activePlan.toLowerCase().trim();

      const CANONICAL_PLAN_MODULES: Record<string, string[]> = {
        "plant pilot": ["produce"],
        "plant-pilot": ["produce"],
        "trial": ["produce"],
        "starter": ["produce", "verify"],
        "individual modules": ["produce", "verify"],
        "individual-modules": ["produce", "verify"],
        "bundles": ["plan", "produce", "verify", "maintain", "move"],
        "advanced": ["plan", "produce", "verify", "maintain", "move"],
        "maintenx os complete": ["plan", "produce", "verify", "maintain", "move", "people", "improve", "intelligence"],
        "maintenx-complete": ["plan", "produce", "verify", "maintain", "move", "people", "improve", "intelligence"],
        "enterprise": ["plan", "produce", "verify", "maintain", "move", "people", "improve", "intelligence"],
        "custom": ["produce"],
        "custom ": ["produce"],
      };

      const allowed = CANONICAL_PLAN_MODULES[planKey] || (tenant.plan?.toUpperCase() === "ENTERPRISE" ? ["plan", "produce", "verify", "maintain", "move", "people", "improve", "intelligence"] : ["produce"]);
      tenantModulesMap = {
        plan: allowed.includes("plan"),
        produce: allowed.includes("produce"),
        verify: allowed.includes("verify"),
        maintain: allowed.includes("maintain"),
        move: allowed.includes("move"),
        people: allowed.includes("people"),
        improve: allowed.includes("improve"),
        intelligence: allowed.includes("intelligence"),
      };

      try {
        const explicitMods = await db.select().from(tenantModules).where(eq(tenantModules.tenantId, tenant.id));
        for (const m of explicitMods) {
          tenantModulesMap[m.moduleKey] = m.isEnabled;
        }
      } catch (e: any) {
        console.warn("Could not fetch tenantModules during login:", e.message);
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
    if (!/^\d{4,8}$/.test(String(pin || ""))) {
      throw new UnauthorizedError("Signature PIN must be 4 to 8 digits.", "INVALID_PIN_FORMAT");
    }
    const [user] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.tenantId, tenantId))).limit(1);
    if (!user) throw new NotFoundError("User");
    const passwordOk = user.passwordHash ? await bcrypt.compare(String(currentPassword || ""), user.passwordHash) : false;
    if (!passwordOk) throw new UnauthorizedError("Current password is incorrect.", "INVALID_PASSWORD");
    const pinHash = await bcrypt.hash(String(pin), 10);
    await db.update(users).set({ digitalSignaturePinHash: pinHash, updatedAt: new Date() }).where(eq(users.id, userId));
  }

  async verifyDigitalSignaturePin(userId: string, pin: string): Promise<boolean> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !user.digitalSignaturePinHash) return false;
    return await bcrypt.compare(pin, user.digitalSignaturePinHash);
  }
}

export const authService = new AuthService();
