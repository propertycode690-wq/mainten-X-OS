import { FastifyReply, FastifyRequest } from "fastify";
import { db } from "../config/database.js";
import { tenants, users, plants, roles, userRoles } from "../db/schema/index.js";
import { and, eq } from "drizzle-orm";
import { UnauthorizedError } from "../shared/errors/AppError.js";

/**
 * Establish request identity exclusively from a verified JWT and the matching
 * active user record. Tenant headers may confirm the claim but can never
 * establish identity or switch a user into another tenant.
 */
export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  try {
    await request.jwtVerify();
  } catch {
    throw new UnauthorizedError("A valid authentication token is required", "UNAUTHORIZED");
  }

  const claims = (request as any).user as Record<string, any> | undefined;
  if (!claims) throw new UnauthorizedError("A valid authentication token is required", "UNAUTHORIZED");
  const userId = claims?.userId || claims?.sub;
  const tenantId = claims?.tenantId;
  if (typeof userId !== "string" || typeof tenantId !== "string") {
    throw new UnauthorizedError("Authentication token is missing required identity claims", "INVALID_TOKEN");
  }

  const headerTenantId = (request.headers["x-tenant-id"] as string | undefined)?.trim();
  if (headerTenantId && headerTenantId !== tenantId) {
    throw new UnauthorizedError("Requested tenant does not match the authenticated tenant", "TENANT_MISMATCH");
  }

  const [identity] = await db
    .select({
      id: users.id,
      tenantId: users.tenantId,
      plantId: users.plantId,
      roleId: users.roleId,
      isMasterAdmin: users.isMasterAdmin,
      status: users.status,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.tenantId, tenantId)))
    .limit(1);

  if (!identity || identity.status !== "ACTIVE") {
    throw new UnauthorizedError("Authenticated account is unavailable", "INVALID_IDENTITY");
  }

  const assignedRoles = await db
    .select({ id: roles.id, tenantId: roles.tenantId, code: roles.code, isSystem: roles.isSystem })
    .from(roles)
    .innerJoin(userRoles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, identity.id));
  const directRoles = identity.roleId
    ? await db
        .select({ id: roles.id, tenantId: roles.tenantId, code: roles.code, isSystem: roles.isSystem })
        .from(roles)
        .where(eq(roles.id, identity.roleId))
        .limit(1)
    : [];
  const candidateRoles = [...directRoles, ...assignedRoles];
  const primaryRole =
    candidateRoles.find((r) => r.tenantId === tenantId) ||
    candidateRoles.find((r) => r.tenantId === null || r.isSystem) ||
    candidateRoles[0];
  if (primaryRole && !primaryRole.isSystem && primaryRole.tenantId && primaryRole.tenantId !== tenantId) {
    throw new UnauthorizedError("Assigned role is outside the authenticated organization", "ROLE_TENANT_MISMATCH");
  }

  const [tenant] = await db.select({ id: tenants.id, status: tenants.status }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant || tenant.status !== "ACTIVE") {
    throw new UnauthorizedError("Authenticated organization is unavailable", "TENANT_INACTIVE");
  }

  const plantId = claims.plantId || identity.plantId;
  if (plantId) {
    const [plant] = await db
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.tenantId, tenantId)))
      .limit(1);
    if (!plant) throw new UnauthorizedError("Authenticated plant is outside the user's organization", "PLANT_MISMATCH");
  }

  // The signed role and permission claims are retained for compatibility with
  // existing authorization flows. Privileged master access is sourced from
  // the current database user record, not caller supplied headers.
  claims.id = identity.id;
  claims.userId = identity.id;
  claims.tenantId = identity.tenantId;
  claims.plantId = plantId;
  claims.roleId = primaryRole?.id;
  claims.role = identity.isMasterAdmin ? "master_admin" : (primaryRole?.code || "");
  claims.isMasterAdmin = identity.isMasterAdmin;
}
