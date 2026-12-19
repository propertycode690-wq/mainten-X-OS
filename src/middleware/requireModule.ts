import { FastifyReply, FastifyRequest } from "fastify";
import { db, pool } from "../config/database.js";
import { subscriptions, tenants } from "../db/schema/index.js";
import { eq, desc } from "drizzle-orm";
import { ForbiddenError, UnauthorizedError } from "../shared/errors/AppError.js";
import { buildModulesMap, getAllowedModulesForPlan, ModuleKey } from "../config/planModules.js";

const GRACE_DAYS = 3;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface TenantEntitlements {
  tenantId: string;
  plan: string;
  subscriptionStatus: string;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  isExpired: boolean;
  modules: Record<ModuleKey, boolean>;
  enforcementMode: "report" | "enforce";
}

export function getModuleEnforcementMode(): "report" | "enforce" {
  return String(process.env.MODULE_ENFORCEMENT || "report").toLowerCase() === "enforce"
    ? "enforce"
    : "report";
}

export async function getTenantEntitlements(tenantId: string): Promise<TenantEntitlements> {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const [latestSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.tenantId, tenantId))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  const plan = latestSub?.planName || latestSub?.planId || tenant?.plan || "Plant Pilot";
  const subscriptionStatus = (latestSub?.status || tenant?.status || "TRIAL").toUpperCase();

  let currentPeriodEnd: Date | null = latestSub?.currentPeriodEnd ? new Date(latestSub.currentPeriodEnd) : null;
  if (!currentPeriodEnd && tenant?.createdAt && subscriptionStatus === "TRIAL") {
    currentPeriodEnd = new Date(new Date(tenant.createdAt).getTime() + 14 * MS_PER_DAY);
  }

  const graceEndsAt = currentPeriodEnd ? new Date(currentPeriodEnd.getTime() + GRACE_DAYS * MS_PER_DAY) : null;
  const now = new Date();
  const isExpired =
    subscriptionStatus === "EXPIRED" ||
    subscriptionStatus === "CANCELLED" ||
    Boolean(graceEndsAt && now > graceEndsAt);

  const modules = buildModulesMap(getAllowedModulesForPlan(plan));

  // Overlay explicit tenant_modules overrides if rows exist in DB
  try {
    const modRes = await pool.query(
      "SELECT module_key, is_enabled FROM tenant_modules WHERE tenant_id = $1",
      [tenantId]
    );
    if (modRes.rows.length > 0) {
      for (const row of modRes.rows) {
        if (row.module_key in modules) {
          modules[row.module_key as ModuleKey] = Boolean(row.is_enabled);
        }
      }
    }
  } catch {
    // fallback to canonical plan modules
  }

  return {
    tenantId,
    plan,
    subscriptionStatus,
    currentPeriodEnd: currentPeriodEnd ? currentPeriodEnd.toISOString() : null,
    graceEndsAt: graceEndsAt ? graceEndsAt.toISOString() : null,
    isExpired,
    modules,
    enforcementMode: getModuleEnforcementMode(),
  };
}

export function requireModule(moduleKey: ModuleKey) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = (request as any).user;
    if (!user) {
      throw new UnauthorizedError("User context not found");
    }
    if (user.isMasterAdmin === true || user.role === "master_admin") {
      return;
    }

    const tenantId = user.tenantId;
    if (!tenantId) {
      throw new ForbiddenError("Organization context required");
    }

    const entitlements = await getTenantEntitlements(tenantId);
    const mode = entitlements.enforcementMode;

    if (entitlements.isExpired) {
      if (mode === "enforce") {
        return reply.status(402).send({
          success: false,
          error: {
            code: "SUBSCRIPTION_EXPIRED",
            message: "Subscription expired beyond 3-day grace period. Please renew your plan.",
          },
        });
      }
      request.log.warn(
        { tenantId, moduleKey, subscriptionStatus: entitlements.subscriptionStatus },
        "[requireModule:report] Would block expired subscription (402)"
      );
      return;
    }

    if (!entitlements.modules[moduleKey]) {
      if (mode === "enforce") {
        throw new ForbiddenError(
          `Module '${moduleKey}' is not included in your current subscription plan (${entitlements.plan}).`
        );
      }
      request.log.warn(
        { tenantId, moduleKey, plan: entitlements.plan },
        "[requireModule:report] Would block unentitled module (403)"
      );
    }
  };
}
