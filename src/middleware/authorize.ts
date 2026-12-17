import { FastifyReply, FastifyRequest } from "fastify";
import { ForbiddenError, UnauthorizedError } from "../shared/errors/AppError.js";
import { db } from "../config/database.js";
import { roles, permissions, rolePermissions } from "../db/schema/index.js";
import { and, eq, isNull, or } from "drizzle-orm";

export function authorize(requiredPermission: string | string[]) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const user = (request as any).user;

    if (!user) {
      throw new UnauthorizedError("User context not found");
    }

    // These roles are refreshed from the active database identity by authenticate.
    if (
      user.isMasterAdmin === true ||
      user.role === "admin" ||
      user.role === "company_admin" ||
      user.role === "super_admin" ||
      user.role === "system_admin"
    ) {
      return;
    }

    const required = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
    const roleId = user.roleId;
    if (!roleId || !user.tenantId) {
      throw new ForbiddenError("Access denied: no validated role or organization is assigned");
    }

    // Resolve permissions from the current role assignment on every request.
    // JWT permission claims can outlive a role change and are not authoritative.
    const dbRolePerms = await db
      .select({
        code: permissions.code,
        module: permissions.module,
        action: permissions.action,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
      .where(and(
        eq(roles.id, roleId),
        or(eq(roles.tenantId, user.tenantId), isNull(roles.tenantId), eq(roles.isSystem, true))
      ));

    const activeCodes = new Set(
      dbRolePerms.flatMap((rp) => [
        rp.code.toLowerCase(),
        `${rp.module.toLowerCase().replace(/[^a-z0-9]/g, "_")}.${rp.action.toLowerCase()}`,
        `${rp.module.toLowerCase()}:::${rp.action.toLowerCase()}`,
      ])
    );

    const hasDbPermission = required.some((req) => {
      const reqLower = req.toLowerCase();
      return activeCodes.has(reqLower) || activeCodes.has("*");
    });

    if (hasDbPermission) return;

    throw new ForbiddenError(`Access denied: Missing required permission [${required.join(" | ")}]`);
  };
}

export function authorizeRoles(allowedRoles: string[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = request.user;
    if (!user) throw new UnauthorizedError("User context not found");

    if (allowedRoles.includes("master_admin") && user.isMasterAdmin === true) return;
    if (user.role !== "master_admin" && allowedRoles.includes(user.role)) {
      return;
    }

    throw new ForbiddenError(`Access denied for role [${user.role}]. Required: [${allowedRoles.join(", ")}]`);
  };
}

export function authorizeMasterAdmin() {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const user = request.user;
    if (!user) throw new UnauthorizedError("User context not found");
    if (user.isMasterAdmin !== true) {
      throw new ForbiddenError("Access denied: explicit Master Admin authorization is required");
    }
  };
}
