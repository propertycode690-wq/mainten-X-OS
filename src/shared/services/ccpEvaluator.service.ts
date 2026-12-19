import { BusinessRuleError, ValidationError } from "../errors/AppError.js";
import { isValidUuid } from "../utils/tenantContext.js";

export interface CcpEvaluationInput {
  tenantId: string;
  skuId?: string | null;
  specId?: string | null;
  ccpCode?: string | null;
  ccpName?: string | null;
  actualValue: unknown;
}

export interface CcpEvaluationResult {
  status: "PASS" | "FAIL";
  actualValue: number;
  targetValue: number | null;
  criticalLimitMin: number | null;
  criticalLimitMax: number | null;
  uom: string;
  specId: string;
}

function toNumOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

/**
 * Single tenant-scoped CCP evaluator (P1-04 / Rule D7):
 * - Reads limits exclusively from `public.quality_specs` for `tenantId`.
 * - Ignores any limits sent by the client.
 * - Throws 422 if no matching spec or numeric limits exist.
 * - Throws 400 if actualValue is non-numeric.
 */
export async function evaluateCcpAgainstTenantSpecs(
  queryable: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  input: CcpEvaluationInput
): Promise<CcpEvaluationResult> {
  if (!isValidUuid(input.tenantId)) {
    throw new ValidationError("Organization context is required for CCP evaluation.");
  }

  const rawActual = input.actualValue;
  const actual =
    typeof rawActual === "number"
      ? rawActual
      : rawActual !== null && rawActual !== undefined && String(rawActual).trim() !== ""
      ? Number(String(rawActual).trim())
      : NaN;

  if (!Number.isFinite(actual)) {
    throw new ValidationError("A valid numeric measured value is required for CCP evaluation.");
  }

  let spec: any = null;
  if (input.specId && isValidUuid(input.specId)) {
    const res = await queryable.query(
      `SELECT id, min_tolerance, max_tolerance, min, max, target_value, uom
         FROM public.quality_specs
        WHERE id = $1 AND tenant_id = $2
        LIMIT 1`,
      [input.specId, input.tenantId]
    );
    spec = res.rows[0] || null;
  }

  const codeOrName = String(input.ccpCode || input.ccpName || "").trim();

  if (!spec && input.skuId && isValidUuid(input.skuId) && codeOrName) {
    const res = await queryable.query(
      `SELECT id, min_tolerance, max_tolerance, min, max, target_value, uom
         FROM public.quality_specs
        WHERE tenant_id = $1
          AND sku_id = $2
          AND (
            LOWER(COALESCE(spec_id, '')) = LOWER($3)
            OR parameter_name ILIKE $4
            OR parameter ILIKE $4
          )
        ORDER BY updated_at DESC NULLS LAST
        LIMIT 1`,
      [input.tenantId, input.skuId, codeOrName, `%${codeOrName}%`]
    );
    spec = res.rows[0] || null;
  }

  if (!spec && codeOrName) {
    const res = await queryable.query(
      `SELECT id, min_tolerance, max_tolerance, min, max, target_value, uom
         FROM public.quality_specs
        WHERE tenant_id = $1
          AND (
            LOWER(COALESCE(spec_id, '')) = LOWER($2)
            OR parameter_name ILIKE $3
            OR parameter ILIKE $3
          )
        ORDER BY updated_at DESC NULLS LAST
        LIMIT 1`,
      [input.tenantId, codeOrName, `%${codeOrName}%`]
    );
    spec = res.rows[0] || null;
  }

  if (!spec) {
    throw new BusinessRuleError(
      `No CCP specification limit is defined in quality_specs for "${codeOrName || "this CCP"}".`,
      "NO_CCP_SPEC"
    );
  }

  const criticalLimitMin = toNumOrNull(spec.min_tolerance) ?? toNumOrNull(spec.min);
  const criticalLimitMax = toNumOrNull(spec.max_tolerance) ?? toNumOrNull(spec.max);
  const targetValue = toNumOrNull(spec.target_value);
  const uom = String(spec.uom || "");

  if (criticalLimitMin === null && criticalLimitMax === null) {
    throw new BusinessRuleError(
      `CCP specification "${codeOrName || spec.id}" has no numeric min/max limits configured.`,
      "NO_CCP_SPEC"
    );
  }

  let status: "PASS" | "FAIL" = "PASS";
  if (criticalLimitMin !== null && actual < criticalLimitMin) {
    status = "FAIL";
  }
  if (criticalLimitMax !== null && actual > criticalLimitMax) {
    status = "FAIL";
  }

  return {
    status,
    actualValue: actual,
    targetValue,
    criticalLimitMin,
    criticalLimitMax,
    uom,
    specId: String(spec.id),
  };
}
