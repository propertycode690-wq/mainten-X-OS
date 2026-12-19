import { FastifyReply, FastifyRequest } from "fastify";
import { ForbiddenError, UnauthorizedError } from "../shared/errors/AppError.js";

/**
 * P1-03 Food-Safety Segregation of Duties & Role Policy Matrix (Rules D3, D5):
 * Single source of truth for sensitive food-safety, maintenance, and admin actions.
 * Notice: `admin` / `company_admin` are intentionally EXCLUDED from `BATCH_QA_RELEASE`
 * and `LIFT_HOLD` (segregation of duties — only `quality` / `qa_manager` / `qa_lead` may release).
 */
export type PolicyAction =
  | "RECORD_CCP_CHECK"
  | "CREATE_HOLD"
  | "LIFT_HOLD"
  | "BATCH_QA_RELEASE"
  | "VOID_CCP_OR_HOLD"
  | "RECEIVING_INSPECT_ACCEPT"
  | "WO_SIGNOFF"
  | "SUSPEND_USERS";

export const ROLE_POLICY_MATRIX: Record<PolicyAction, readonly string[]> = {
  RECORD_CCP_CHECK: ["operator", "line_lead", "quality", "qa_manager", "qa_lead", "qa_analyst"],
  CREATE_HOLD: ["quality", "qa_manager", "qa_lead", "qa_analyst", "supervisor", "line_lead"],
  LIFT_HOLD: ["quality", "qa_manager", "qa_lead"],
  BATCH_QA_RELEASE: ["quality", "qa_manager", "qa_lead"],
  VOID_CCP_OR_HOLD: ["quality", "qa_manager", "qa_lead"],
  RECEIVING_INSPECT_ACCEPT: ["quality", "qa_manager", "qa_lead", "warehouse", "warehouse_lead"],
  WO_SIGNOFF: ["maintenance", "maintenance_supervisor", "plant_manager", "admin", "company_admin", "system_admin", "super_admin", "master_admin"],
  SUSPEND_USERS: ["admin", "company_admin", "system_admin", "super_admin", "master_admin"],
};

export function isRoleAllowedForAction(role: string | undefined | null, action: PolicyAction): boolean {
  const norm = String(role || "").trim().toLowerCase();
  if (!norm) return false;
  return ROLE_POLICY_MATRIX[action].includes(norm);
}

/**
 * Fastify preHandler enforcing the P1-03 Role Policy Matrix.
 */
export function requirePolicyAction(action: PolicyAction) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const user = (request as any).user;
    if (!user) {
      throw new UnauthorizedError("User context not found");
    }
    const role = user.isMasterAdmin === true && action === "SUSPEND_USERS" ? "master_admin" : user.role;
    if (!isRoleAllowedForAction(role, action)) {
      throw new ForbiddenError(
        `Access denied for role [${user.role}]: action [${action}] requires [${ROLE_POLICY_MATRIX[action].join(", ")}].`
      );
    }
  };
}
