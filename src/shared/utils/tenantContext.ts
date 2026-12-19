import { ValidationError } from "../errors/AppError.js";
import { db } from "../../config/database.js";
import { plants } from "../../db/schema/tenants.js";
import { and, asc, eq } from "drizzle-orm";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Resolve the plant for a request strictly inside the caller's organization.
 * A provided plant must belong to the tenant; otherwise the tenant's first plant is used.
 * There is no cross-company or hard-coded fallback: a tenant without plants gets a clear error.
 */
export async function resolvePlantId(tenantId: string, providedPlantId?: string | null): Promise<string> {
  const tid = requireTenantId(tenantId);
  if (providedPlantId && UUID_REGEX.test(providedPlantId)) {
    const [owned] = await db.select({ id: plants.id }).from(plants)
      .where(and(eq(plants.id, providedPlantId), eq(plants.tenantId, tid))).limit(1);
    if (!owned) throw new ValidationError("Selected plant does not belong to your organization.");
    return owned.id;
  }
  const [plant] = await db.select({ id: plants.id }).from(plants).where(eq(plants.tenantId, tid)).orderBy(asc(plants.createdAt)).limit(1);
  if (!plant) throw new ValidationError("No plant is configured for this organization. Create a plant in Company Admin first.");
  return plant.id;
}

export const requireTenantPlantId = resolvePlantId;

export function requireTenantId(tenantId?: string | null): string {
  if (!tenantId || !UUID_REGEX.test(tenantId)) throw new ValidationError("Organization context is required.");
  return tenantId;
}

export function isValidUuid(val?: string): boolean {
  return typeof val === "string" && UUID_REGEX.test(val);
}

/** Throws instead of substituting a hard-coded demo plant when a tenant has no plant. */
export function requirePlantRef(plantId?: string | null): string {
  if (!plantId || !UUID_REGEX.test(plantId)) {
    throw new ValidationError("No plant is configured for this organization. Create a plant in Company Admin first.");
  }
  return plantId;
}
