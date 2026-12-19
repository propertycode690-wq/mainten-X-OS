import { requireTenantId, requirePlantRef } from "../../shared/utils/tenantContext.js";
import { db, pool } from "../../config/database.js";
import { skus, boms, bomItems, productionLines, workCenters, assets, staff, qualitySpecs, routings, routingSteps } from "../../db/schema/masterData.js";
import { tenants, plants } from "../../db/schema/tenants.js";
import { eq, and, or, sql, desc, asc, ilike, isNull } from "drizzle-orm";
import { CreateSkuInput, CreateBomInput } from "./masterData.schema.js";
import { NotFoundError, BusinessRuleError, ValidationError, ConflictError } from "../../shared/errors/AppError.js";

const isUuidValue = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

const UNIT_CONVERSIONS: Record<string, { family: "WEIGHT" | "VOLUME" | "COUNT"; factor: number }> = {
  kg: { family: "WEIGHT", factor: 1 },
  kgs: { family: "WEIGHT", factor: 1 },
  kilogram: { family: "WEIGHT", factor: 1 },
  kilograms: { family: "WEIGHT", factor: 1 },
  g: { family: "WEIGHT", factor: 0.001 },
  gm: { family: "WEIGHT", factor: 0.001 },
  gram: { family: "WEIGHT", factor: 0.001 },
  grams: { family: "WEIGHT", factor: 0.001 },
  mg: { family: "WEIGHT", factor: 0.000001 },
  lb: { family: "WEIGHT", factor: 0.45359237 },
  lbs: { family: "WEIGHT", factor: 0.45359237 },
  ton: { family: "WEIGHT", factor: 1000 },
  mt: { family: "WEIGHT", factor: 1000 },
  l: { family: "VOLUME", factor: 1 },
  liter: { family: "VOLUME", factor: 1 },
  liters: { family: "VOLUME", factor: 1 },
  litre: { family: "VOLUME", factor: 1 },
  litres: { family: "VOLUME", factor: 1 },
  ml: { family: "VOLUME", factor: 0.001 },
  gal: { family: "VOLUME", factor: 3.78541 },
  gallon: { family: "VOLUME", factor: 3.78541 },
  gallons: { family: "VOLUME", factor: 3.78541 },
  unit: { family: "COUNT", factor: 1 },
  units: { family: "COUNT", factor: 1 },
  pcs: { family: "COUNT", factor: 1 },
  pc: { family: "COUNT", factor: 1 },
  ea: { family: "COUNT", factor: 1 },
  each: { family: "COUNT", factor: 1 },
  can: { family: "COUNT", factor: 1 },
  cans: { family: "COUNT", factor: 1 },
  bottle: { family: "COUNT", factor: 1 },
  bottles: { family: "COUNT", factor: 1 },
  case: { family: "COUNT", factor: 1 },
  cases: { family: "COUNT", factor: 1 },
};

function getUnitInfo(uom?: string) {
  const key = String(uom || "units").trim().toLowerCase();
  return UNIT_CONVERSIONS[key] || null;
}

function convertQtyBetweenUnits(qty: number, fromUom?: string, toUom?: string): number {
  const from = getUnitInfo(fromUom);
  const to = getUnitInfo(toUom);
  if (from && to && from.family === to.family) {
    return (qty * from.factor) / to.factor;
  }
  return qty;
}

function calculateNormalizedYieldPercent(
  expectedOutputQty: number,
  expectedOutputUom: string,
  ingredients: Array<{ quantity: number; uom: string }>
): number {
  if (!ingredients || ingredients.length === 0 || expectedOutputQty <= 0) return 0;
  const outInfo = getUnitInfo(expectedOutputUom);
  let totalInputNormalized = 0;
  let normalizedCount = 0;

  for (const ing of ingredients) {
    const q = Number(ing.quantity) || 0;
    if (q <= 0) continue;
    const inInfo = getUnitInfo(ing.uom);
    if (outInfo && inInfo && outInfo.family === inInfo.family) {
      totalInputNormalized += (q * inInfo.factor) / outInfo.factor;
      normalizedCount++;
    } else {
      totalInputNormalized += q;
    }
  }

  if (totalInputNormalized <= 0) return 0;
  const pct = (expectedOutputQty / totalInputNormalized) * 100;
  return Math.round(pct * 100) / 100;
}

// In-Memory Persistent Store synced with database records
export interface CompanyEntity {
  id: string;
  companyId?: string;
  code: string;
  name: string;
  taxId: string;
  currency: string;
  hqLocation: string;
  fiscalYearStart?: string;
  status: string;
}

export interface PlantEntity {
  id: string;
  plantId?: string;
  companyId?: string;
  code: string;
  name: string;
  location?: string;
  city?: string;
  state?: string;
  country?: string;
  capacity?: string;
  dailyCapacity?: string;
  operatingShifts?: number;
  timezone?: string;
  linesCount?: number;
  status: string;
  effectiveFrom?: string;
  effectiveTo?: string;
}

export interface DepartmentEntity {
  id: string;
  departmentId?: string;
  plantId: string;
  code: string;
  name: string;
  deptHead?: string;
  managerName?: string;
  costCenter?: string;
  operatingShifts?: string;
  status: string;
}

export interface LineEntity {
  id?: string;
  lineId: string;
  lineCode: string;
  code?: string;
  name: string;
  plantId: string;
  plantName?: string;
  type?: string;
  lineType?: string;
  ratedSpeed?: string;
  ratedSpeedBPH?: number;
  status: string;
  healthScore?: number;
}

export interface WorkCenterEntity {
  id: string;
  workCenterId?: string;
  code: string;
  name: string;
  lineId: string;
  lineName: string;
  plantId?: string;
  capacity?: string;
  category?: string;
  status: string;
}

let inMemoryCompanies: CompanyEntity[] = [];
let inMemoryPlants: PlantEntity[] = [];
let inMemoryDepartments: DepartmentEntity[] = [];
let inMemoryLines: LineEntity[] = [];
let inMemoryWorkCenters: WorkCenterEntity[] = [];

export interface OperationEntity {
  id: string;
  operationId?: string;
  operationCode: string;
  code?: string;
  name: string;
  sequence: number;
  department: string;
  stdDurationMin: number;
  setupDurationMin: number;
  status: string;
}

export interface RoutingEntity {
  id: string;
  routingId?: string;
  routingCode: string;
  skuId?: string;
  skuCode: string;
  skuName: string;
  lineId: string;
  lineCode?: string;
  lineName: string;
  revision: string;
  approvalStatus: string;
  status: string;
  stdRunRateBPH: number;
  setupDurationMin: number;
  expectedYieldPct: number;
  effectiveFrom: string;
  effectiveTo: string;
  notes?: string;
  steps?: any[];
}

export interface ProductFamilyEntity {
  id: string;
  familyId?: string;
  code: string;
  name: string;
  category: string;
  description?: string;
  status: string;
  skusCount?: number;
}

export interface UomEntity {
  id: string;
  uomId?: string;
  code: string;
  name: string;
  category: string;
  baseUnit: string;
  conversionFactor: number;
  status: string;
}

export interface PackConfigEntity {
  id: string;
  configId?: string;
  code: string;
  name: string;
  packagingType: string;
  primaryUnitCount: number;
  secondaryUnitCount: number;
  palletCount: number;
  grossWeightKg: number;
  status: string;
}

export interface LineTargetEntity {
  id: string;
  targetId?: string;
  plantId: string;
  lineId: string;
  lineName: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  shift: string;
  plannedOEE: number;
  plannedUnitsPerHour: number;
  plannedYieldPct: number;
  changeoverTimeMin: number;
  status: string;
}

export interface ChangeoverRuleEntity {
  id: string;
  matrixId?: string;
  fromSkuId?: string;
  fromSkuCode?: string;
  fromFamily?: string;
  toSkuId?: string;
  toSkuCode?: string;
  toFamily?: string;
  changeoverDurationMin?: number;
  sanitationClass?: string;
  allergenCleaningRequired?: boolean;
  notes?: string;
  status?: string;
}

export interface SanitationClassEntity {
  id: string;
  classId?: string;
  sanitationId?: string;
  code?: string;
  name?: string;
  sanitationClass: string;
  description?: string;
  durationMin: number;
  washDurationMin?: number;
  cleaningMethod: string;
  cleaningLevel?: string;
  riskLevel: string;
  applicableProducts?: string;
  chemicalAgent?: string;
  validationMethod?: string;
  frequency?: string;
  status: string;
}

export interface AllergenRuleEntity {
  id: string;
  ruleId?: string;
  allergenId?: string;
  allergenType?: string;
  allergenName: string;
  skuId?: string;
  skuCode: string;
  riskLevel: string;
  protocol?: string;
  cleaningProtocol: string;
  changeoverRestriction: string;
  verificationTest?: string;
  status: string;
}

export interface LabourStandardEntity {
  id: string;
  lineId: string;
  lineName: string;
  standardCrew: number;
  stdLaborHoursPer1kUnits: number;
  directCostPerHour: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

let inMemoryOperations: OperationEntity[] = [];
let inMemoryRoutings: RoutingEntity[] = [];
let inMemoryProductFamilies: ProductFamilyEntity[] = [];
let inMemoryUoms: UomEntity[] = [];
let inMemoryPackConfigs: any[] = [];
let inMemoryLineTargets: LineTargetEntity[] = [];
let inMemoryChangeoverRules: ChangeoverRuleEntity[] = [];
let inMemorySanitationClasses: SanitationClassEntity[] = [];
let inMemoryAllergenRules: AllergenRuleEntity[] = [];
let inMemoryLabourStandards: LabourStandardEntity[] = [];
let inMemoryEmployeeSkills: any[] = [];

function matchKey(entity: any, keyVal: string, candidateProps: string[] = ["id", "code", "companyId", "plantId", "departmentId", "lineId", "workCenterId", "operationId", "routingId", "familyId", "uomId", "configId", "targetId", "ruleId", "classId", "name"]): boolean {
  if (!keyVal || !entity) return false;
  try {
    const search = decodeURIComponent(String(keyVal)).trim().toLowerCase();
    for (const prop of candidateProps) {
      if (entity[prop] !== undefined && entity[prop] !== null) {
        const val = String(entity[prop]).trim().toLowerCase();
        if (val === search) return true;
      }
    }
  } catch (_) {}
  return false;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolvePlantId(tenantId: string, plantIdOrCode?: string): Promise<string | undefined> {
  if (!plantIdOrCode) return undefined;
  if (UUID_REGEX.test(plantIdOrCode)) return plantIdOrCode;

  // Try to find plant by code (e.g. "PLT-MEAT-01", "PLT-01")
  const [plant] = await db
    .select({ id: plants.id })
    .from(plants)
    .where(and(eq(plants.tenantId, tenantId), or(eq(plants.code, plantIdOrCode), sql`lower(${plants.code}) = lower(${plantIdOrCode})`)))
    .limit(1);

  if (plant) return plant.id;

  // Fallback to first plant for tenant so it never throws invalid UUID error
  const [firstPlant] = await db
    .select({ id: plants.id })
    .from(plants)
    .where(eq(plants.tenantId, tenantId))
    .limit(1);

  return firstPlant?.id;
}

export class MasterDataService {
  // ==========================================
  // 1. COMPANIES / LEGAL ENTITIES (STRICTLY public.companies)
  // ==========================================
  async listCompanies(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT id, code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at
        FROM public.companies
        ORDER BY created_at DESC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      if (rows && rows.length > 0) {
        return rows.map((r: any) => ({
          id: String(r.id),
          companyId: String(r.id),
          code: r.code,
          name: r.name,
          taxId: r.tax_id || "TAX-001",
          currency: r.currency || "USD ($)",
          hqLocation: r.hq_location || "Headquarters",
          fiscalYearStart: r.fiscal_year_start || "January",
          status: r.status || "Active",
        }));
      }
    } catch (err: any) {
      console.warn("DB listCompanies from companies table error:", err.message);
    }

    return [];
  }

  async createCompany(tenantId: string | undefined, input: any) {
    const code = (input.code || `CMP-${Date.now().toString().slice(-4)}`).toUpperCase();
    const name = String(input.name || "Company").trim();
    const taxId = input.taxId || "TAX-001";
    const currency = input.currency || "USD ($)";
    const hqLocation = input.hqLocation || input.headquarters || "Corporate Headquarters";
    const fiscalYearStart = input.fiscalYearStart || "January";
    const status = input.status || "Active";

    try {
      const res = await db.execute(sql`
        INSERT INTO public.companies (code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at, updated_at)
        VALUES (${code}, ${name}, ${taxId}, ${currency}, ${hqLocation}, ${fiscalYearStart}, ${status}, NOW(), NOW())
        RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      const newId = row?.id ? String(row.id) : `CMP-${Date.now().toString().slice(-4)}`;
      return {
        id: newId,
        companyId: newId,
        code,
        name,
        taxId,
        currency,
        hqLocation,
        fiscalYearStart,
        status,
      };
    } catch (err: any) {
      console.warn("DB createCompany into companies table error:", err.message);
      throw err;
    }
  }

  async updateCompany(tenantId: string | undefined, id: string, input: any) {
    try {
      const existing = await db.execute(sql`
        SELECT id, code, name, tax_id, currency, hq_location, fiscal_year_start, status
        FROM public.companies
        WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})
        LIMIT 1
      `);
      const row = (existing as any)?.rows?.[0] || (Array.isArray(existing) ? existing[0] : null);

      if (row) {
        const newCode = (input.code !== undefined && input.code !== null && String(input.code).trim() !== "") ? String(input.code).trim().toUpperCase() : row.code;
        const newName = (input.name !== undefined && input.name !== null && String(input.name).trim() !== "") ? String(input.name).trim() : row.name;
        const newTaxId = (input.taxId !== undefined && input.taxId !== null) ? String(input.taxId).trim() : (row.tax_id || "TAX-001");
        const newCurrency = (input.currency !== undefined && input.currency !== null) ? String(input.currency).trim() : (row.currency || "USD ($)");
        const newHq = (input.hqLocation !== undefined ? input.hqLocation : input.headquarters) !== undefined ? String(input.hqLocation || input.headquarters).trim() : (row.hq_location || "Corporate Headquarters");
        const newFiscal = (input.fiscalYearStart !== undefined && input.fiscalYearStart !== null) ? String(input.fiscalYearStart).trim() : (row.fiscal_year_start || "January");
        const newStatus = (input.status !== undefined && input.status !== null) ? String(input.status).trim() : (row.status || "Active");

        const updateRes = await db.execute(sql`
          UPDATE public.companies
          SET code = ${newCode},
              name = ${newName},
              tax_id = ${newTaxId},
              currency = ${newCurrency},
              hq_location = ${newHq},
              fiscal_year_start = ${newFiscal},
              status = ${newStatus},
              updated_at = NOW()
          WHERE id = ${row.id}
          RETURNING *
        `);
        const updatedRow = (updateRes as any)?.rows?.[0] || row;
        return {
          id: String(updatedRow.id),
          companyId: String(updatedRow.id),
          code: updatedRow.code,
          name: updatedRow.name,
          taxId: updatedRow.tax_id || "TAX-001",
          currency: updatedRow.currency || "USD ($)",
          hqLocation: updatedRow.hq_location || "Corporate Headquarters",
          fiscalYearStart: updatedRow.fiscal_year_start || "January",
          status: updatedRow.status || "Active",
        };
      } else {
        const newCode = (input.code || `CMP-${Date.now().toString().slice(-4)}`).toUpperCase();
        const newName = String(input.name || "Company").trim();
        const newTaxId = input.taxId || "TAX-001";
        const newCurrency = input.currency || "USD ($)";
        const newHq = input.hqLocation || input.headquarters || "Corporate Headquarters";
        const newFiscal = input.fiscalYearStart || "January";
        const newStatus = input.status || "Active";

        const insertRes = await db.execute(sql`
          INSERT INTO public.companies (code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at, updated_at)
          VALUES (${newCode}, ${newName}, ${newTaxId}, ${newCurrency}, ${newHq}, ${newFiscal}, ${newStatus}, NOW(), NOW())
          RETURNING *
        `);
        const insertedRow = (insertRes as any)?.rows?.[0];
        const newId = insertedRow?.id ? String(insertedRow.id) : id;
        return {
          id: newId,
          companyId: newId,
          code: newCode,
          name: newName,
          taxId: newTaxId,
          currency: newCurrency,
          hqLocation: newHq,
          fiscalYearStart: newFiscal,
          status: newStatus,
        };
      }
    } catch (err: any) {
      console.error("DB updateCompany error:", err.message);
      throw err;
    }
  }

  async deleteCompany(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.companies
        WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})
      `);
      return { id, message: "Company removed successfully" };
    } catch (err: any) {
      console.error("DB deleteCompany error:", err.message);
      throw err;
    }
  }

  // ==========================================
  // 2. PLANTS / FACILITIES (STRICTLY public.plants)
  // ==========================================
  async listPlants(tenantId?: string) {
    try {
      // Tenant isolation: never fall back to another company's plants.
      if (!isUuidValue(tenantId)) return [];
      const dbPlants = await db.select().from(plants).where(eq(plants.tenantId, tenantId as string)).orderBy(desc(plants.createdAt));

      if (dbPlants && dbPlants.length > 0) {
        return dbPlants.map((p) => ({
          id: p.id,
          plantId: p.id,
          code: p.code,
          name: p.name,
          city: p.city,
          state: p.state || "",
          country: p.country || "India",
          timezone: p.timezone ? (p.timezone.includes("(") ? p.timezone : `${p.timezone} (IST)`) : "Asia/Kolkata (IST)",
          location: `${p.city}, ${p.state || ""}, ${p.country || ""}`.replace(/,\s*,/g, ",").replace(/,\s*$/, ""),
          status: p.isActive ? "Active" : "Inactive",
          isActive: p.isActive,
          capacity: p.dailyCapacity || "350,000 Units/Day",
          dailyCapacity: p.dailyCapacity || "350,000 Units/Day",
          linesCount: 0,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }));
      }
      return [];
    } catch (err: any) {
      console.warn("DB listPlants fallback:", err.message);
    }
    return [];
  }


  async createPlant(tenantId: string | undefined, input: any) {
    if (!isUuidValue(tenantId)) {
      throw new ValidationError("Valid organization tenant is required to create a Plant.");
    }

    const dbTenantId = tenantId;

    const [validTenant] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, dbTenantId))
      .limit(1);

    if (!validTenant) {
      throw new ValidationError("Authenticated organization tenant is unavailable.");
    }

    const plantCode = input.code
      ? String(input.code).trim().toUpperCase()
      : `PLT-${Date.now().toString().slice(-4)}`;

    const plantName = String(input.name || "").trim();

    if (!plantName) {
      throw new ValidationError("Plant Name is required.");
    }

    const existingPlant = await db
      .select({ id: plants.id, code: plants.code, name: plants.name })
      .from(plants)
      .where(
        and(
          eq(plants.tenantId, dbTenantId),
          or(
            sql`UPPER(${plants.code}) = ${plantCode}`,
            sql`LOWER(${plants.name}) = ${plantName.toLowerCase()}`
          )
        )
      )
      .limit(1);

    if (existingPlant.length > 0) {
      throw new ConflictError(
        `Plant with code "${plantCode}" or name "${plantName}" already exists.`
      );
    }

    const city = (
      input.city ||
      (input.location ? input.location.split(",")[0]?.trim() : "Indore") ||
      "Indore"
    ).toString().trim();

    const state = (
      input.state ||
      (input.location ? input.location.split(",")[1]?.trim() : "") ||
      ""
    ).toString().trim();

    const country = (
      input.country ||
      (input.location ? input.location.split(",")[2]?.trim() : "India") ||
      "India"
    ).toString().trim();

    const timezone =
      ((input.timezone || "Asia/Kolkata").replace(/\s*\(.*\)/, "").trim()) ||
      "Asia/Kolkata";

    const loc = input.location || [city, state, country].filter(Boolean).join(", ");
    const isActive = input.status !== "Inactive" && input.isActive !== false;
    const dailyCapacity = input.dailyCapacity || input.capacity || "350,000 Units/Day";

    try {
      const [created] = await db
        .insert(plants)
        .values({
          tenantId: dbTenantId,
          code: plantCode,
          name: plantName,
          city,
          state,
          country,
          timezone,
          dailyCapacity,
          isActive,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning();

      if (!created) {
        throw new Error("Plant creation returned no database record.");
      }

      const newPlant: PlantEntity = {
        id: created.id,
        plantId: created.id,
        companyId: isUuidValue(input.companyId) ? input.companyId : undefined,
        code: created.code,
        name: created.name,
        location: loc,
        city: created.city,
        state: created.state || "",
        country: created.country || country,
        timezone: `${timezone} (IST)`,
        capacity: created.dailyCapacity || dailyCapacity,
        dailyCapacity: created.dailyCapacity || dailyCapacity,
        operatingShifts: Number(input.operatingShifts) || 3,
        linesCount: Number(input.linesCount) || 0,
        status: created.isActive ? "Active" : "Inactive",
      };

      inMemoryPlants.unshift(newPlant);
      return newPlant;
    } catch (err: any) {
      console.error("DB createPlant error:", err.message);
      throw new Error(`Database error saving plant: ${err.message}`);
    }
  }


  async updatePlant(tenantId: string | undefined, id: string, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to update a Plant.");

    try {
      const updateData: any = { updatedAt: new Date() };
      if (input.name) updateData.name = input.name;
      if (input.code) updateData.code = input.code.toUpperCase();
      if (input.city) updateData.city = input.city;
      if (input.state) updateData.state = input.state;
      if (input.country) updateData.country = input.country;
      if (input.location) {
        const parts = input.location.split(',').map((s: string) => s.trim());
        if (parts[0]) updateData.city = parts[0];
        if (parts[1]) updateData.state = parts[1];
        if (parts[2]) updateData.country = parts[2];
      }
      if (input.timezone) updateData.timezone = input.timezone.replace(/\s*\(.*\)/, "").trim();
      if (input.dailyCapacity !== undefined || input.capacity !== undefined) {
        updateData.dailyCapacity = input.dailyCapacity || input.capacity;
      }
      if (input.status !== undefined) updateData.isActive = input.status === "Active" || input.status === true;

      const [updated] = await db
        .update(plants)
        .set(updateData)
        .where(and(
          eq(plants.tenantId, tenantId),
          or(sql`${plants.id}::text = ${id}`, eq(plants.code, id), sql`lower(${plants.code}) = lower(${id})`, eq(plants.name, id))
        ))
        .returning();
      if (!updated) throw new NotFoundError("Plant", "Plant not found in the authenticated organization");
    } catch (err: any) {
      if (err instanceof NotFoundError) throw err;
      console.error("DB updatePlant error:", err.message);
      throw err;
    }

    return { id, ...input };
  }

  async deletePlant(tenantId: string | undefined, id: string) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to delete a Plant.");
    const [plant] = await db
      .select({ id: plants.id })
      .from(plants)
      .where(and(
        eq(plants.tenantId, tenantId),
        or(sql`${plants.id}::text = ${id}`, eq(plants.code, id), sql`lower(${plants.code}) = lower(${id})`, eq(plants.name, id))
      ))
      .limit(1);
    if (!plant) throw new NotFoundError("Plant", "Plant not found in the authenticated organization");

    // Keep dependent-row cleanup inside the authenticated tenant and resolved
    // plant UUID. No reference belonging to another tenant is touched.
    await db.execute(sql`UPDATE public.production_lines SET plant_id = NULL WHERE tenant_id = ${tenantId}::uuid AND plant_id = ${plant.id}::uuid`);
    await db.execute(sql`UPDATE public.departments SET plant_id = NULL WHERE tenant_id = ${tenantId}::uuid AND plant_id::text = ${plant.id}`);
    await db.delete(plants).where(and(eq(plants.id, plant.id), eq(plants.tenantId, tenantId)));
    return { id: plant.id, message: "Plant facility deleted" };
  }

  // ==========================================
  // 3. DEPARTMENTS (STRICTLY public.departments)
  // ==========================================
  async listDepartments(tenantId?: string, plantId?: string) {
    // Tenant isolation: departments are always filtered by the caller's company.
    if (!isUuidValue(tenantId)) return [];
    const hasPlantFilter = Boolean(plantId && plantId !== "ALL" && plantId !== "undefined");
    const res = await db.execute(sql`
      SELECT id, plant_id, code, name, dept_head, cost_center, operating_shifts, status, created_at
      FROM public.departments
      WHERE tenant_id = ${tenantId}::uuid
        ${hasPlantFilter ? sql`AND plant_id = ${plantId}` : sql``}
      ORDER BY created_at ASC
    `);
    const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
    return rows.map((d: any) => ({
      id: String(d.id),
      departmentId: String(d.id),
      plantId: d.plant_id || "",
      code: d.code,
      name: d.name,
      deptHead: d.dept_head || "",
      managerName: d.dept_head || "",
      costCenter: d.cost_center || "",
      operatingShifts: d.operating_shifts || "",
      status: d.status || "Active",
    }));
  }

  /** Returns the plant UUID if it belongs to the tenant, otherwise throws (no cross-company links). */
  private async assertTenantPlant(tenantId: string, plantId: string | null | undefined, required = false): Promise<string | null> {
    if (!plantId) {
      if (required) throw new ValidationError("Plant is required.");
      return null;
    }
    const [plant] = await db
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.tenantId, tenantId), or(sql`${plants.id}::text = ${plantId}`, eq(plants.code, plantId))))
      .limit(1);
    if (!plant) throw new ValidationError(`Plant "${plantId}" does not exist in your organization.`);
    return plant.id;
  }

  /** Returns the department UUID if it belongs to the tenant (and plant, when given), otherwise throws. */
  private async assertTenantDepartment(tenantId: string, departmentId: string | null | undefined, plantId?: string | null): Promise<string | null> {
    if (!departmentId) return null;
    const res = await db.execute(sql`
      SELECT id, plant_id FROM public.departments
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${departmentId} OR code = ${departmentId})
      LIMIT 1
    `);
    const row = (res as any)?.rows?.[0];
    if (!row) throw new ValidationError(`Department "${departmentId}" does not exist in your organization.`);
    if (plantId && row.plant_id && String(row.plant_id) !== String(plantId)) {
      throw new ValidationError("The selected department belongs to a different plant.");
    }
    return String(row.id);
  }

  async createDepartment(tenantId: string | undefined, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to create a Department.");
    const name = String(input.name || "").trim();
    if (name.length < 2) throw new ValidationError("Department name is required.");
    const code = input.code ? String(input.code).trim().toUpperCase() : `DEP-${Date.now().toString().slice(-6)}`;
    const deptHead = input.deptHead || input.managerName || null;
    const costCenter = input.costCenter || null;
    const operatingShifts = input.operatingShifts || null;
    const status = input.status || "Active";
    const plantId = await this.assertTenantPlant(tenantId as string, input.plantId || null);

    const dup = await db.execute(sql`
      SELECT 1 FROM public.departments
      WHERE tenant_id = ${tenantId}::uuid AND (upper(code) = ${code} OR (lower(name) = ${name.toLowerCase()} AND plant_id IS NOT DISTINCT FROM ${plantId}))
      LIMIT 1
    `);
    if ((dup as any)?.rows?.length) throw new ConflictError(`Department with code "${code}" or name "${name}" already exists.`);

    const res = await db.execute(sql`
      INSERT INTO public.departments (id, tenant_id, plant_id, code, name, dept_head, manager_name, cost_center, operating_shifts, status, is_active, created_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${plantId}, ${code}, ${name}, ${deptHead}, ${deptHead}, ${costCenter}, ${operatingShifts}, ${status}, ${status === "Active"}, NOW())
      RETURNING *
    `);
    const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
    if (!row?.id) throw new Error("Department creation returned no database record.");
    return {
      id: String(row.id),
      departmentId: String(row.id),
      plantId: plantId || "",
      code,
      name,
      deptHead: deptHead || "",
      managerName: deptHead || "",
      costCenter: costCenter || "",
      operatingShifts: operatingShifts || "",
      status,
    };
  }

  async updateDepartment(tenantId: string | undefined, id: string, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to update a Department.");
    const plantId = input.plantId ? await this.assertTenantPlant(tenantId as string, input.plantId) : null;
    const res = await db.execute(sql`
      UPDATE public.departments
      SET
        name = COALESCE(${input.name || null}, name),
        code = COALESCE(${input.code ? String(input.code).trim().toUpperCase() : null}, code),
        dept_head = COALESCE(${input.deptHead || input.managerName || null}, dept_head),
        manager_name = COALESCE(${input.deptHead || input.managerName || null}, manager_name),
        cost_center = COALESCE(${input.costCenter || null}, cost_center),
        operating_shifts = COALESCE(${input.operatingShifts || null}, operating_shifts),
        status = COALESCE(${input.status || null}, status),
        is_active = COALESCE(${input.status ? input.status === "Active" : null}, is_active),
        plant_id = COALESCE(${plantId}, plant_id)
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR code = ${id} OR lower(code) = lower(${id}))
      RETURNING id
    `);
    if (!(res as any)?.rows?.length) throw new NotFoundError("Department", "Department not found in your organization");
    return { id, ...input };
  }

  async deleteDepartment(tenantId: string | undefined, id: string) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to delete a Department.");
    const found = await db.execute(sql`
      SELECT id FROM public.departments
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR code = ${id} OR lower(code) = lower(${id}))
      LIMIT 1
    `);
    const deptId = (found as any)?.rows?.[0]?.id;
    if (!deptId) throw new NotFoundError("Department", "Department not found in your organization");
    const inUse = await db.execute(sql`
      SELECT (SELECT count(*) FROM public.users WHERE department_id = ${deptId}::uuid)
           + (SELECT count(*) FROM public.production_lines WHERE department_id = ${deptId}::uuid) AS n
    `);
    if (Number((inUse as any)?.rows?.[0]?.n || 0) > 0) {
      throw new BusinessRuleError("Department is still assigned to users or production lines. Reassign them before deleting.");
    }
    await db.execute(sql`DELETE FROM public.departments WHERE id = ${deptId}::uuid AND tenant_id = ${tenantId}::uuid`);
    return { id: String(deptId), message: "Department deleted" };
  }

  // ==========================================
  // 4. PRODUCTION LINES
  // ==========================================
  async listLines(tenantId: string | undefined, plantId?: string) {
    // Tenant isolation: never return (or fall back to) other companies' lines.
    if (!isUuidValue(tenantId)) return [];
    const hasPlantFilter = Boolean(plantId && plantId !== "ALL" && plantId !== "undefined");
    const res = await db.execute(sql`
      SELECT pl.*, p.name AS plant_name_join, p.code AS plant_code, d.name AS department_name
      FROM public.production_lines pl
      LEFT JOIN public.plants p ON pl.plant_id = p.id
      LEFT JOIN public.departments d ON pl.department_id = d.id
      WHERE pl.tenant_id = ${tenantId}::uuid
        ${hasPlantFilter ? sql`AND (pl.plant_id::text = ${plantId} OR p.name = ${plantId} OR p.code = ${plantId})` : sql``}
      ORDER BY pl.created_at ASC
    `);
    const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
    return rows.map((l: any) => ({
      id: String(l.id),
      lineId: String(l.id),
      lineCode: l.code || l.line_code || "",
      code: l.code || l.line_code || "",
      name: l.name,
      plantId: l.plant_id ? String(l.plant_id) : "",
      plantName: l.plant_name_join || l.plant_name || "",
      departmentId: l.department_id ? String(l.department_id) : "",
      departmentName: l.department_name || "",
      type: l.line_type || l.type || "",
      lineType: l.line_type || l.type || "",
      nominalSpeedBpm: l.nominal_speed_bpm || 0,
      ratedSpeed: l.rated_speed || (l.nominal_speed_bpm ? `${(l.nominal_speed_bpm * 60).toLocaleString()} BPH` : "—"),
      ratedSpeedBPH: l.rated_speed_bph || (l.nominal_speed_bpm ? l.nominal_speed_bpm * 60 : 0),
      status: l.status || "Active",
      healthScore: l.health_score ?? null,
      supervisorId: l.supervisor_id || null,
      supervisorName: l.supervisor_name || null,
      ratedOEE: l.rated_oee || null,
      currentRunningSku: l.current_running_sku || null,
    }));
  }

  async createLine(tenantId: string | undefined, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to create a Production Line.");
    const name = String(input.name || "").trim();
    if (name.length < 2) throw new ValidationError("Production line name is required.");
    const code = String(input.lineCode || input.code || `LINE-${Date.now().toString().slice(-6)}`).trim().toUpperCase();
    const lineType = input.lineType || input.type || "Continuous Flow";
    let ratedSpeedBPH = Number(input.ratedSpeedBPH);
    if (!ratedSpeedBPH && input.ratedSpeed) {
      const parsed = parseInt(String(input.ratedSpeed).replace(/[^0-9]/g, ""), 10);
      if (!isNaN(parsed) && parsed > 0) ratedSpeedBPH = parsed;
    }
    const nominalSpeedBpm = ratedSpeedBPH ? Math.round(ratedSpeedBPH / 60) : 0;
    const status = input.status || "RUNNING";

    // Plant and department must belong to the caller's company (no first-plant fallback).
    const plantId = await this.assertTenantPlant(tenantId as string, input.plantId, true);
    const departmentId = await this.assertTenantDepartment(tenantId as string, input.departmentId || null, plantId);

    const dup = await db.execute(sql`
      SELECT 1 FROM public.production_lines WHERE tenant_id = ${tenantId}::uuid AND upper(code) = ${code} LIMIT 1
    `);
    if ((dup as any)?.rows?.length) throw new ConflictError(`Production line with code "${code}" already exists.`);

    const res = await db.execute(sql`
      INSERT INTO public.production_lines (
        tenant_id, plant_id, department_id, code, name, line_type, nominal_speed_bpm, status, health_score, created_at
      ) VALUES (
        ${tenantId}::uuid, ${plantId}::uuid, ${departmentId}, ${code}, ${name}, ${lineType}, ${nominalSpeedBpm},
        ${status}, 100, NOW()
      ) RETURNING *
    `);
    const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
    if (!row?.id) throw new Error("Production line creation returned no database record.");
    const newId = String(row.id);

    // Legacy mirror table (public.lines) used by older screens; keyed by the same UUID.
    try {
      await db.execute(sql`
        INSERT INTO public.lines (
          id, plant_id, code, name, line_type, nominal_speed_bpm, status, health_score, created_at
        ) VALUES (
          ${newId}::uuid, ${plantId}, ${code}, ${name}, ${lineType}, ${nominalSpeedBpm}, ${status}, 100, NOW()
        ) ON CONFLICT (id) DO UPDATE SET
          plant_id = EXCLUDED.plant_id, name = EXCLUDED.name, code = EXCLUDED.code,
          line_type = EXCLUDED.line_type, nominal_speed_bpm = EXCLUDED.nominal_speed_bpm, status = EXCLUDED.status;
      `);
    } catch (syncErr: any) {
      console.warn("Sync to public.lines failed:", syncErr.message);
    }

    return {
      id: newId,
      lineId: newId,
      code,
      lineCode: code,
      name,
      lineType,
      type: lineType,
      nominalSpeedBpm,
      ratedSpeed: nominalSpeedBpm ? `${(nominalSpeedBpm * 60).toLocaleString()} BPH` : "—",
      ratedSpeedBPH: nominalSpeedBpm * 60,
      status,
      plantId: plantId || "",
      departmentId: departmentId || "",
      plantName: input.plantName || "",
      healthScore: 100,
    };
  }

  /** Resolve a line (by UUID or code) inside the tenant, or throw 404. */
  private async findTenantLineId(tenantId: string, id: string): Promise<{ id: string; plantId: string | null }> {
    const res = await db.execute(sql`
      SELECT id, plant_id FROM public.production_lines
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR code = ${id})
      LIMIT 1
    `);
    const row = (res as any)?.rows?.[0];
    if (!row) throw new NotFoundError("Production line", "Production line not found in your organization");
    return { id: String(row.id), plantId: row.plant_id ? String(row.plant_id) : null };
  }

  async updateLine(tenantId: string | undefined, id: string, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to update a Production Line.");
    const line = await this.findTenantLineId(tenantId as string, id);

    let nominalSpeedBpm: number | null = null;
    if (input.ratedSpeed !== undefined && input.ratedSpeed !== null && String(input.ratedSpeed).trim() !== "") {
      const parsed = parseInt(String(input.ratedSpeed).replace(/[^0-9]/g, ""), 10);
      if (!isNaN(parsed) && parsed >= 0) nominalSpeedBpm = Math.round(parsed / 60);
    } else if (input.ratedSpeedBPH !== undefined && input.ratedSpeedBPH !== null) {
      nominalSpeedBpm = Math.round(Number(input.ratedSpeedBPH) / 60);
    }
    const newType = input.type || input.lineType || null;
    const plantId = input.plantId ? await this.assertTenantPlant(tenantId as string, input.plantId) : null;
    const departmentId = input.departmentId
      ? await this.assertTenantDepartment(tenantId as string, input.departmentId, plantId || line.plantId)
      : null;

    await db.execute(sql`
      UPDATE public.production_lines
      SET
        name = COALESCE(${input.name || null}, name),
        code = COALESCE(${input.code || input.lineCode || null}, code),
        line_type = COALESCE(${newType}, line_type),
        nominal_speed_bpm = COALESCE(${nominalSpeedBpm}, nominal_speed_bpm),
        status = COALESCE(${input.status || null}, status),
        plant_id = COALESCE(${plantId}::uuid, plant_id),
        department_id = COALESCE(${departmentId}::uuid, department_id),
        updated_at = NOW()
      WHERE id = ${line.id}::uuid AND tenant_id = ${tenantId}::uuid
    `);

    try {
      await db.execute(sql`
        UPDATE public.lines
        SET
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.code || input.lineCode || null}, code),
          line_type = COALESCE(${newType}, line_type),
          nominal_speed_bpm = COALESCE(${nominalSpeedBpm}, nominal_speed_bpm),
          status = COALESCE(${input.status || null}, status)
        WHERE id = ${line.id}::uuid
      `);
    } catch (syncErr: any) {
      console.warn("Sync update to public.lines failed:", syncErr.message);
    }

    return { id: line.id, ...input };
  }

  async deleteLine(tenantId: string | undefined, id: string) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to delete a Production Line.");
    const line = await this.findTenantLineId(tenantId as string, id);
    await db.execute(sql`DELETE FROM public.production_lines WHERE id = ${line.id}::uuid AND tenant_id = ${tenantId}::uuid`);
    try {
      await db.execute(sql`DELETE FROM public.lines WHERE id = ${line.id}::uuid`);
    } catch (syncErr: any) {
      console.warn("Sync delete from public.lines failed:", syncErr.message);
    }
    return { id: line.id, message: "Line deleted successfully" };
  }

  // ==========================================
  // 4b. SHIFTS (STRICTLY public.shifts) - Company Admin "Production Lines & Shifts"
  // ==========================================
  private mapShiftRow(r: any) {
    return {
      id: String(r.id),
      shiftId: String(r.id),
      plantId: r.plant_id ? String(r.plant_id) : "",
      plantName: r.plant_name || "",
      code: r.code,
      name: r.name,
      startTime: r.start_time,
      endTime: r.end_time,
      isActive: r.is_active !== false,
      status: r.is_active === false ? "Inactive" : "Active",
      plannedHeadcount: r.planned_headcount ?? null,
      createdAt: r.created_at,
    };
  }

  private normalizeShiftTime(value: any, label: string): string {
    const m = String(value || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
      throw new ValidationError(`${label} must be in HH:MM (24h) format.`);
    }
    return `${m[1].padStart(2, "0")}:${m[2]}`;
  }

  async listShifts(tenantId: string | undefined, plantId?: string) {
    if (!isUuidValue(tenantId)) return [];
    const hasPlantFilter = Boolean(plantId && plantId !== "ALL" && plantId !== "undefined");
    const res = await db.execute(sql`
      SELECT s.*, p.name AS plant_name
      FROM public.shifts s
      LEFT JOIN public.plants p ON p.id = s.plant_id
      WHERE s.tenant_id = ${tenantId}::uuid
        ${hasPlantFilter ? sql`AND s.plant_id::text = ${plantId}` : sql``}
      ORDER BY s.start_time ASC, s.code ASC
    `);
    return ((res as any)?.rows || []).map((r: any) => this.mapShiftRow(r));
  }

  async createShift(tenantId: string | undefined, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to create a Shift.");
    const name = String(input?.name || "").trim();
    if (name.length < 2) throw new ValidationError("Shift name is required.");
    const code = String(input?.code || name.replace(/[^A-Za-z0-9]+/g, "-")).trim().toUpperCase().slice(0, 50);
    const startTime = this.normalizeShiftTime(input?.startTime, "Start time");
    const endTime = this.normalizeShiftTime(input?.endTime, "End time");
    if (startTime === endTime) throw new ValidationError("Shift start and end time cannot be the same.");
    const plantId = await this.assertTenantPlant(tenantId as string, input?.plantId, true);
    const plannedHeadcount = input?.plannedHeadcount !== undefined && input?.plannedHeadcount !== "" ? Number(input.plannedHeadcount) : null;
    if (plannedHeadcount !== null && (!Number.isFinite(plannedHeadcount) || plannedHeadcount < 0)) {
      throw new ValidationError("Planned headcount must be a positive number.");
    }

    const dup = await db.execute(sql`
      SELECT 1 FROM public.shifts WHERE tenant_id = ${tenantId}::uuid AND plant_id = ${plantId}::uuid AND upper(code) = ${code} LIMIT 1
    `);
    if ((dup as any)?.rows?.length) throw new ConflictError(`Shift "${code}" already exists for this plant.`);

    // line / supervisor are roster fields owned by the Operations Supervisor; they are left
    // empty here instead of inheriting the table's demo defaults.
    const res = await db.execute(sql`
      INSERT INTO public.shifts (tenant_id, plant_id, code, name, start_time, end_time, is_active, line, supervisor, planned_headcount, actual_headcount, shift_status, operators, created_at)
      VALUES (${tenantId}::uuid, ${plantId}::uuid, ${code}, ${name}, ${startTime}, ${endTime}, ${input?.isActive !== false && input?.status !== "Inactive"},
              NULL, NULL, ${plannedHeadcount}, 0, 'Scheduled', '{}'::text[], NOW())
      RETURNING *
    `);
    const row = (res as any)?.rows?.[0];
    if (!row?.id) throw new Error("Shift creation returned no database record.");
    return this.mapShiftRow(row);
  }

  private async findTenantShift(tenantId: string, id: string) {
    const res = await db.execute(sql`
      SELECT * FROM public.shifts WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR code = ${id}) LIMIT 1
    `);
    const row = (res as any)?.rows?.[0];
    if (!row) throw new NotFoundError("Shift", "Shift not found in your organization");
    return row;
  }

  async updateShift(tenantId: string | undefined, id: string, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to update a Shift.");
    const existing = await this.findTenantShift(tenantId as string, id);
    const startTime = input?.startTime !== undefined ? this.normalizeShiftTime(input.startTime, "Start time") : null;
    const endTime = input?.endTime !== undefined ? this.normalizeShiftTime(input.endTime, "End time") : null;
    if ((startTime || existing.start_time) === (endTime || existing.end_time)) {
      throw new ValidationError("Shift start and end time cannot be the same.");
    }
    const plantId = input?.plantId ? await this.assertTenantPlant(tenantId as string, input.plantId) : null;
    const isActive = input?.status !== undefined ? input.status !== "Inactive" : input?.isActive !== undefined ? Boolean(input.isActive) : null;
    const plannedHeadcount = input?.plannedHeadcount !== undefined && input?.plannedHeadcount !== "" ? Number(input.plannedHeadcount) : null;
    const res = await db.execute(sql`
      UPDATE public.shifts SET
        name = COALESCE(${input?.name ? String(input.name).trim() : null}, name),
        code = COALESCE(${input?.code ? String(input.code).trim().toUpperCase() : null}, code),
        start_time = COALESCE(${startTime}, start_time),
        end_time = COALESCE(${endTime}, end_time),
        plant_id = COALESCE(${plantId}::uuid, plant_id),
        is_active = COALESCE(${isActive}, is_active),
        planned_headcount = COALESCE(${plannedHeadcount}, planned_headcount)
      WHERE id = ${existing.id}::uuid AND tenant_id = ${tenantId}::uuid
      RETURNING *
    `);
    return this.mapShiftRow((res as any).rows[0]);
  }

  async deleteShift(tenantId: string | undefined, id: string) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to delete a Shift.");
    const existing = await this.findTenantShift(tenantId as string, id);
    const used = await db.execute(sql`SELECT count(*)::int AS n FROM public.aps_schedules WHERE shift_id = ${existing.id}::uuid`);
    if (Number((used as any)?.rows?.[0]?.n || 0) > 0) {
      throw new BusinessRuleError("Shift is used by production schedules. Deactivate it instead of deleting.");
    }
    await db.execute(sql`DELETE FROM public.shifts WHERE id = ${existing.id}::uuid AND tenant_id = ${tenantId}::uuid`);
    return { id: String(existing.id), message: "Shift deleted" };
  }

  // ==========================================
  // 5. WORK CENTERS
  // ==========================================
  async listWorkCenters(tenantId: string | undefined, plantId?: string) {
    try {
      let query = sql`SELECT * FROM public.work_centers`;
      if (plantId && plantId !== "ALL") {
        query = sql`SELECT * FROM public.work_centers WHERE plant_id::text = ${plantId}`;
      }
      query = sql`${query} ORDER BY created_at DESC`;
      const res = await db.execute(query);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((w: any) => ({
        id: String(w.id),
        workCenterId: String(w.id),
        code: w.code,
        name: w.name,
        category: w.category || "PACKAGING",
        capacity: w.capacity || (w.capacity_per_hour ? `${w.capacity_per_hour} Units/Hr` : "38,000 BPH"),
        lineId: w.line_id || "LIN-01",
        lineName: w.line_name || "Line 1",
        plantId: w.plant_id ? String(w.plant_id) : "PLT-01",
        status: w.status || (w.is_active ? "Active" : "Inactive"),
      }));
    } catch (err: any) {
      console.warn("DB listWorkCenters error:", err.message);
      return [];
    }
  }

  async createWorkCenter(tenantId: string | undefined, input: any) {
    try {
      // No fallback to another company: the caller's tenant is required.
      const resolvedTenantId = requireTenantId(tenantId);
      const code = input.code ? String(input.code).trim().toUpperCase() : `WC-${Date.now().toString().slice(-4)}`;
      const name = String(input.name || "Work Center").trim();
      const category = input.category || "PACKAGING";
      const capacity = input.capacity || "38,000 BPH";
      const lineId = input.lineId || "LIN-01";
      const lineName = input.lineName || "Line 1";
      const status = input.status || "Active";
      const plantId = (input.plantId && input.plantId.length === 36 && input.plantId.includes("-")) ? input.plantId : null;

      const res = await db.execute(sql`
        INSERT INTO public.work_centers (
          tenant_id, plant_id, code, name, category, capacity, line_id, line_name, status, is_active, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${plantId}, ${code}, ${name}, ${category}, ${capacity}, ${lineId}, ${lineName}, ${status}, ${status === "Active"}, NOW()
        ) RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      const newId = row?.id ? String(row.id) : `WC-${Date.now().toString().slice(-4)}`;
      return {
        id: newId,
        workCenterId: newId,
        code,
        name,
        category,
        capacity,
        lineId,
        lineName,
        plantId: input.plantId || "PLT-01",
        status
      };
    } catch (err: any) {
      console.warn("DB createWorkCenter error:", err.message);
      throw err;
    }
  }

  async updateWorkCenter(tenantId: string | undefined, id: string, input: any) {
    try {
      await db.execute(sql`
        UPDATE public.work_centers
        SET
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.code || null}, code),
          category = COALESCE(${input.category || null}, category),
          capacity = COALESCE(${input.capacity || null}, capacity),
          line_id = COALESCE(${input.lineId || null}, line_id),
          line_name = COALESCE(${input.lineName || null}, line_name),
          status = COALESCE(${input.status || null}, status),
          is_active = COALESCE(${input.status ? input.status === "Active" : null}, is_active),
          updated_at = NOW()
        WHERE (id::text = ${id} OR code = ${id}) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { id, ...input };
    } catch (err: any) {
      console.error("DB updateWorkCenter error:", err.message);
      throw err;
    }
  }

  async deleteWorkCenter(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.work_centers
        WHERE (id::text = ${id} OR code = ${id} OR name = ${id}) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { id, message: "Work Center deleted successfully" };
    } catch (err: any) {
      console.error("DB deleteWorkCenter error:", err.message);
      throw err;
    }
  }

  // ==========================================
  // 6. STANDARD OPERATIONS
  // ==========================================
  async listOperations(tenantId?: string, department?: string) {
    try {
      const query = (department && department !== "ALL")
        ? sql`SELECT id, operation_code AS "operationCode", operation_code AS code, name, sequence, department, std_duration_min AS "stdDurationMin", setup_duration_min AS "setupDurationMin", status, created_at AS "createdAt", updated_at AS "updatedAt" FROM public.operations WHERE department = ${department} ORDER BY sequence ASC`
        : sql`SELECT id, operation_code AS "operationCode", operation_code AS code, name, sequence, department, std_duration_min AS "stdDurationMin", setup_duration_min AS "setupDurationMin", status, created_at AS "createdAt", updated_at AS "updatedAt" FROM public.operations ORDER BY sequence ASC`;

      const result = await db.execute(query);
      if (result.rows && result.rows.length > 0) {
        return result.rows.map((r: any) => ({
          id: r.id,
          operationId: r.id,
          operationCode: r.operationCode || r.code,
          code: r.operationCode || r.code,
          name: r.name,
          sequence: Number(r.sequence) || 10,
          department: r.department || "Packaging",
          stdDurationMin: Number(r.stdDurationMin) || 45,
          setupDurationMin: Number(r.setupDurationMin) || 15,
          status: r.status || "Active",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listOperations error:", err.message);
    }
    if (department && department !== "ALL") {
      return tenantId ? [] : inMemoryOperations.filter((o) => o.department === department);
    }
    return tenantId ? [] : inMemoryOperations;
  }

  async createOperation(tenantId: string | undefined, input: any) {
    const codeVal = (input.operationCode || input.code || `OP-${Date.now().toString().slice(-4)}`).toUpperCase();
    const seq = Number(input.sequence) || (inMemoryOperations.length + 1) * 10;
    const dept = input.department || "Packaging";
    const stdDur = Number(input.stdDurationMin || input.stdTimeMins) || 45;
    const setupDur = Number(input.setupDurationMin) || 15;
    const stat = input.status || "Active";
    const nameVal = input.name || "New Operation";

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.operations (operation_code, name, sequence, department, std_duration_min, setup_duration_min, status, created_at, updated_at)
        VALUES (${codeVal}, ${nameVal}, ${seq}, ${dept}, ${stdDur}, ${setupDur}, ${stat}, NOW(), NOW())
        ON CONFLICT (operation_code) DO UPDATE
        SET name = EXCLUDED.name, sequence = EXCLUDED.sequence, department = EXCLUDED.department, std_duration_min = EXCLUDED.std_duration_min, setup_duration_min = EXCLUDED.setup_duration_min, status = EXCLUDED.status, updated_at = NOW()
        RETURNING id, operation_code, name, sequence, department, std_duration_min, setup_duration_min, status
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createOperation error:", err.message);
    }

    const newOp: OperationEntity = {
      id: dbId || `OP-0${inMemoryOperations.length + 1}`,
      operationId: dbId || `OP-0${inMemoryOperations.length + 1}`,
      operationCode: codeVal,
      code: codeVal,
      name: nameVal,
      sequence: seq,
      department: dept,
      stdDurationMin: stdDur,
      setupDurationMin: setupDur,
      status: stat,
    };
    inMemoryOperations.unshift(newOp);
    return newOp;
  }

  async updateOperation(tenantId: string | undefined, id: string, input: any) {
    try {
      const codeVal = input.operationCode || input.code;
      const nameVal = input.name;
      const seq = input.sequence !== undefined ? Number(input.sequence) : null;
      const dept = input.department;
      const stdDur = input.stdDurationMin !== undefined ? Number(input.stdDurationMin) : null;
      const setupDur = input.setupDurationMin !== undefined ? Number(input.setupDurationMin) : null;
      const stat = input.status;

      await db.execute(sql`
        UPDATE public.operations
        SET
          name = COALESCE(${nameVal}, name),
          sequence = COALESCE(${seq}, sequence),
          department = COALESCE(${dept}, department),
          std_duration_min = COALESCE(${stdDur}, std_duration_min),
          setup_duration_min = COALESCE(${setupDur}, setup_duration_min),
          status = COALESCE(${stat}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR operation_code = ${id} OR lower(operation_code) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateOperation error:", err.message);
    }

    const idx = inMemoryOperations.findIndex((o) => matchKey(o, id, ["id", "operationId", "operationCode", "code", "name"]));
    if (idx === -1) {
      const fallback: OperationEntity = {
        id,
        operationId: id,
        operationCode: input.operationCode || input.code || id,
        name: input.name || "Standard Operation",
        sequence: Number(input.sequence) || 10,
        department: input.department || "Packaging",
        stdDurationMin: Number(input.stdDurationMin) || 45,
        setupDurationMin: Number(input.setupDurationMin) || 15,
        status: input.status || "Active",
      };
      inMemoryOperations.push(fallback);
      return fallback;
    }
    inMemoryOperations[idx] = {
      ...inMemoryOperations[idx],
      ...input,
      id: inMemoryOperations[idx].id,
      operationId: inMemoryOperations[idx].operationId || inMemoryOperations[idx].id,
    };
    return inMemoryOperations[idx];
  }

  async deleteOperation(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.operations WHERE id::text = ${id} OR operation_code = ${id} OR lower(operation_code) = lower(${id})`);
    } catch (err: any) {
      console.warn("DB deleteOperation error:", err.message);
    }

    const idx = inMemoryOperations.findIndex((o) => matchKey(o, id, ["id", "operationId", "operationCode", "code", "name"]));
    if (idx !== -1) {
      const deleted = inMemoryOperations.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Operation deleted" };
  }

  // ==========================================
  // ==========================================
  // 7. ROUTINGS MASTER
  // ==========================================
  async listRoutings(tenantId?: string) {
    try {
      const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
      const dbRoutings = await db
        .select({
          id: routings.id,
          routingCode: routings.routingCode,
          skuId: routings.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          lineId: routings.lineId,
          lineCode: productionLines.code,
          lineName: productionLines.name,
          revision: routings.revision,
          approvalStatus: routings.approvalStatus,
          status: routings.status,
          stdRunRateBPH: routings.stdRunRateBph,
          setupDurationMin: routings.setupDurationMin,
          expectedYieldPct: routings.expectedYieldPct,
          effectiveFrom: routings.effectiveFrom,
          effectiveTo: routings.effectiveTo,
          notes: routings.notes,
          createdAt: routings.createdAt,
          updatedAt: routings.updatedAt,
        })
        .from(routings)
        .leftJoin(skus, eq(routings.skuId, skus.id))
        .leftJoin(productionLines, eq(routings.lineId, productionLines.id))
        .where(validTenant ? eq(routings.tenantId, validTenant) : undefined)
        .orderBy(desc(routings.createdAt));

      if (dbRoutings && dbRoutings.length > 0) {
        const allSteps = await db.select().from(routingSteps).orderBy(asc(routingSteps.sequence));
        const stepsByRoutingId = new Map<string, any[]>();
        for (const step of allSteps) {
          const list = stepsByRoutingId.get(step.routingId) || [];
          list.push({
            id: step.id,
            sequence: step.sequence,
            operationCode: step.operationCode,
            operationName: step.operationName,
            workCenterId: step.workCenterId,
            stdDurationMin: Number(step.stdDurationMin),
            setupDurationMin: Number(step.setupDurationMin),
            crewSize: step.crewSize,
            isQualityGate: step.isQualityGate,
            instructions: step.instructions,
          });
          stepsByRoutingId.set(step.routingId, list);
        }

        return dbRoutings.map((r) => ({
          id: r.id,
          routingId: r.id,
          routingCode: r.routingCode,
          skuId: r.skuId,
          skuCode: r.skuCode || "",
          skuName: r.skuName || "Finished Product",
          lineId: r.lineId || "",
          lineCode: r.lineCode || "",
          lineName: r.lineName || "Unassigned Line",
          revision: r.revision,
          approvalStatus: r.approvalStatus,
          status: r.status,
          stdRunRateBPH: r.stdRunRateBPH,
          setupDurationMin: r.setupDurationMin,
          expectedYieldPct: Number(r.expectedYieldPct),
          effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().substring(0, 10) : null,
          effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().substring(0, 10) : null,
          notes: r.notes || "",
          steps: stepsByRoutingId.get(r.id) || [],
        }));
      }
    } catch (err) {
      console.warn("Could not query DB routings:", (err as Error).message);
    }
    return [];
  }

  async getRoutingById(tenantId: string | undefined, id: string) {
    const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
    const isUUID = isUuidValue(id);
    const idCond = isUUID ? eq(routings.id, id) : eq(routings.routingCode, id);
    const condition = validTenant ? and(eq(routings.tenantId, validTenant), idCond) : idCond;

    const [r] = await db
      .select({
        id: routings.id,
        routingCode: routings.routingCode,
        skuId: routings.skuId,
        skuCode: skus.skuCode,
        skuName: skus.name,
        lineId: routings.lineId,
        lineCode: productionLines.code,
        lineName: productionLines.name,
        revision: routings.revision,
        approvalStatus: routings.approvalStatus,
        status: routings.status,
        stdRunRateBPH: routings.stdRunRateBph,
        setupDurationMin: routings.setupDurationMin,
        expectedYieldPct: routings.expectedYieldPct,
        effectiveFrom: routings.effectiveFrom,
        effectiveTo: routings.effectiveTo,
        notes: routings.notes,
      })
      .from(routings)
      .leftJoin(skus, eq(routings.skuId, skus.id))
      .leftJoin(productionLines, eq(routings.lineId, productionLines.id))
      .where(condition)
      .limit(1);

    if (!r) return null;

    const steps = await db
      .select()
      .from(routingSteps)
      .where(eq(routingSteps.routingId, r.id))
      .orderBy(asc(routingSteps.sequence));

    return {
      id: r.id,
      routingId: r.id,
      routingCode: r.routingCode,
      skuId: r.skuId,
      skuCode: r.skuCode || "",
      skuName: r.skuName || "Finished Product",
      lineId: r.lineId || "",
      lineCode: r.lineCode || "",
      lineName: r.lineName || "Unassigned Line",
      revision: r.revision,
      approvalStatus: r.approvalStatus,
      status: r.status,
      stdRunRateBPH: r.stdRunRateBPH,
      setupDurationMin: r.setupDurationMin,
      expectedYieldPct: Number(r.expectedYieldPct),
      effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().substring(0, 10) : null,
      effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().substring(0, 10) : null,
      notes: r.notes || "",
      steps: steps.map((s) => ({
        id: s.id,
        sequence: s.sequence,
        operationCode: s.operationCode,
        operationName: s.operationName,
        workCenterId: s.workCenterId,
        stdDurationMin: Number(s.stdDurationMin),
        setupDurationMin: Number(s.setupDurationMin),
        crewSize: s.crewSize,
        isQualityGate: s.isQualityGate,
        instructions: s.instructions,
      })),
    };
  }

  async createRouting(tenantId: string | undefined, input: any) {
    // Never borrow another company as the routing owner.
    if (!isUuidValue(tenantId)) throw new ValidationError("Tenant context is required to create a routing.");
    const resolvedTenantId = tenantId as string;

    // 1. Validate Finished Product SKU strictly (never create or silently fallback)
    const rawSku = String(input.skuId || input.skuCode || "").trim();
    if (!rawSku) throw new ValidationError("Finished Product SKU is required.");

    const skuMatchCond = isUuidValue(rawSku)
      ? and(eq(skus.tenantId, resolvedTenantId), eq(skus.id, rawSku))
      : and(eq(skus.tenantId, resolvedTenantId), or(eq(skus.skuCode, rawSku), ilike(skus.name, rawSku)));
    const [sku] = await db.select().from(skus).where(skuMatchCond).limit(1);
    if (!sku) throw new NotFoundError("Finished Product SKU", `SKU "${rawSku}" not found in Item Master.`);

    const skuCat = (sku.category || "").toUpperCase();
    if (["RAW_MATERIAL", "PACKAGING"].includes(skuCat)) {
      throw new BusinessRuleError(`SKU "${sku.skuCode}" (${sku.category}) cannot have a finished-product routing.`);
    }

    // 2. Validate Production Line strictly
    const rawLine = String(input.lineId || input.lineCode || "").trim();
    if (!rawLine) throw new ValidationError("Production Line is required.");

    const lineMatchCond = isUuidValue(rawLine)
      ? and(eq(productionLines.tenantId, resolvedTenantId), eq(productionLines.id, rawLine))
      : and(eq(productionLines.tenantId, resolvedTenantId), or(eq(productionLines.code, rawLine), ilike(productionLines.name, rawLine)));
    const [line] = await db.select().from(productionLines).where(lineMatchCond).limit(1);
    if (!line) throw new NotFoundError("Production Line", `Production line "${rawLine}" not found.`);

    // 3. Validate Run Rate, Setup Time, Yield, and Steps
    const stdRunRateBph = Number(input.stdRunRateBPH ?? input.stdRunRateBph);
    if (!Number.isFinite(stdRunRateBph) || stdRunRateBph <= 0) {
      throw new ValidationError("Standard Run Rate must be a positive number.");
    }
    const setupDurationMin = Number(input.setupDurationMin ?? 0);
    if (!Number.isFinite(setupDurationMin) || setupDurationMin < 0) {
      throw new ValidationError("Setup Time must be 0 or greater.");
    }
    const expectedYieldPct = Number(input.expectedYieldPct ?? 98.5);
    if (!Number.isFinite(expectedYieldPct) || expectedYieldPct <= 0 || expectedYieldPct > 100) {
      throw new ValidationError("Expected Yield % must be between 0 and 100.");
    }

    const stepsInput = Array.isArray(input.steps) ? input.steps : [];
    for (let i = 0; i < stepsInput.length; i++) {
      if (!String(stepsInput[i].operationName || stepsInput[i].stepName || "").trim()) {
        throw new ValidationError(`Production Step #${i + 1} must have a step name.`);
      }
    }

    // 4. Auto-generate Routing Code & Revision
    const existingForSkuLine = await db
      .select({ id: routings.id, revision: routings.revision, routingCode: routings.routingCode })
      .from(routings)
      .where(and(eq(routings.tenantId, resolvedTenantId), eq(routings.skuId, sku.id), eq(routings.lineId, line.id)));

    const maxRev = existingForSkuLine.reduce((max, r) => {
      const m = String(r.revision || "").match(/(\d+)/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const revision = String(input.revision || `R${maxRev + 1}`).trim();
    const cleanSku = sku.skuCode.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
    const cleanLine = line.code.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
    const routingCode = String(input.routingCode || `RTG-${cleanSku}-${cleanLine}-${revision}`).trim().toUpperCase();

    const approvalStatus = input.approvalStatus || "Draft";
    const status = input.status || (approvalStatus === "Approved" ? "Active" : "Draft");
    const resolvedPlantId = isUuidValue(input.plantId) ? input.plantId : null;

    const [inserted] = await db
      .insert(routings)
      .values({
        tenantId: resolvedTenantId,
        plantId: resolvedPlantId,
        routingCode,
        skuId: sku.id,
        lineId: line.id,
        revision,
        approvalStatus,
        status,
        stdRunRateBph: Math.round(stdRunRateBph),
        setupDurationMin: Math.round(setupDurationMin),
        expectedYieldPct: expectedYieldPct.toFixed(2),
        effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : new Date(),
        effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null,
        notes: input.notes || null,
      })
      .returning();

    const createdSteps: any[] = [];
    for (let idx = 0; idx < stepsInput.length; idx++) {
      const s = stepsInput[idx];
      const seq = Number(s.sequence) || (idx + 1) * 10;
      const wcId = isUuidValue(s.workCenterId) ? s.workCenterId : null;
      const [st] = await db
        .insert(routingSteps)
        .values({
          routingId: inserted.id,
          sequence: seq,
          operationCode: s.operationCode || `OP-${seq}`,
          operationName: String(s.operationName || s.stepName).trim(),
          workCenterId: wcId,
          stdDurationMin: String(Number(s.stdDurationMin ?? 0)),
          setupDurationMin: String(Number(s.setupDurationMin ?? 0)),
          crewSize: Number(s.crewSize) || 1,
          isQualityGate: Boolean(s.isQualityGate),
          instructions: s.instructions || null,
        })
        .returning();
      createdSteps.push({
        id: st.id,
        sequence: st.sequence,
        operationCode: st.operationCode,
        operationName: st.operationName,
        workCenterId: st.workCenterId,
        stdDurationMin: Number(st.stdDurationMin),
        setupDurationMin: Number(st.setupDurationMin),
        crewSize: st.crewSize,
        isQualityGate: st.isQualityGate,
        instructions: st.instructions,
      });
    }

    return {
      id: inserted.id,
      routingId: inserted.id,
      routingCode: inserted.routingCode,
      skuId: inserted.skuId,
      skuCode: sku.skuCode,
      skuName: sku.name,
      lineId: inserted.lineId,
      lineCode: line.code,
      lineName: line.name,
      revision: inserted.revision,
      approvalStatus: inserted.approvalStatus,
      status: inserted.status,
      stdRunRateBPH: inserted.stdRunRateBph,
      setupDurationMin: inserted.setupDurationMin,
      expectedYieldPct: Number(inserted.expectedYieldPct),
      effectiveFrom: inserted.effectiveFrom ? inserted.effectiveFrom.toISOString().substring(0, 10) : null,
      effectiveTo: inserted.effectiveTo ? inserted.effectiveTo.toISOString().substring(0, 10) : null,
      notes: inserted.notes || "",
      steps: createdSteps,
    };
  }

  async updateRouting(tenantId: string | undefined, id: string, input: any) {
    const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
    const isUUID = isUuidValue(id);
    const idCond = isUUID ? eq(routings.id, id) : eq(routings.routingCode, id);
    const condition = validTenant ? and(eq(routings.tenantId, validTenant), idCond) : idCond;

    const [existing] = await db.select().from(routings).where(condition).limit(1);
    if (!existing) throw new NotFoundError("Production Routing");

    const hasContentEdits =
      input.steps !== undefined ||
      input.stdRunRateBPH !== undefined ||
      input.stdRunRateBph !== undefined ||
      input.setupDurationMin !== undefined ||
      input.expectedYieldPct !== undefined ||
      input.lineId !== undefined ||
      input.skuId !== undefined ||
      input.notes !== undefined;

    if (existing.approvalStatus === "Approved" && hasContentEdits) {
      throw new BusinessRuleError(
        `Routing ${existing.routingCode} (${existing.revision}) is Approved and cannot be overwritten. Create a new revision instead.`
      );
    }

    const updateData: any = { updatedAt: new Date() };
    if (input.routingCode) updateData.routingCode = String(input.routingCode).trim().toUpperCase();
    if (input.revision) updateData.revision = String(input.revision).trim();
    if (input.approvalStatus) updateData.approvalStatus = input.approvalStatus;
    if (input.status) updateData.status = input.status;
    if (input.lineId && isUuidValue(input.lineId)) updateData.lineId = input.lineId;

    if (input.stdRunRateBPH !== undefined || input.stdRunRateBph !== undefined) {
      const rr = Number(input.stdRunRateBPH ?? input.stdRunRateBph);
      if (!Number.isFinite(rr) || rr <= 0) throw new ValidationError("Standard Run Rate must be a positive number.");
      updateData.stdRunRateBph = Math.round(rr);
    }
    if (input.setupDurationMin !== undefined) {
      const st = Number(input.setupDurationMin);
      if (!Number.isFinite(st) || st < 0) throw new ValidationError("Setup Time must be 0 or greater.");
      updateData.setupDurationMin = Math.round(st);
    }
    if (input.expectedYieldPct !== undefined) {
      const y = Number(input.expectedYieldPct);
      if (!Number.isFinite(y) || y <= 0 || y > 100) throw new ValidationError("Expected Yield % must be between 0 and 100.");
      updateData.expectedYieldPct = y.toFixed(2);
    }
    if (input.effectiveFrom) updateData.effectiveFrom = new Date(input.effectiveFrom);
    if (input.effectiveTo) updateData.effectiveTo = new Date(input.effectiveTo);
    if (input.notes !== undefined) updateData.notes = input.notes;

    const [updated] = await db
      .update(routings)
      .set(updateData)
      .where(validTenant ? and(eq(routings.id, existing.id), eq(routings.tenantId, validTenant)) : eq(routings.id, existing.id))
      .returning();

    if (Array.isArray(input.steps)) {
      for (let i = 0; i < input.steps.length; i++) {
        if (!String(input.steps[i].operationName || input.steps[i].stepName || "").trim()) {
          throw new ValidationError(`Production Step #${i + 1} must have a step name.`);
        }
      }
      await db.delete(routingSteps).where(eq(routingSteps.routingId, updated.id));
      for (let idx = 0; idx < input.steps.length; idx++) {
        const s = input.steps[idx];
        const seq = Number(s.sequence) || (idx + 1) * 10;
        const wcId = isUuidValue(s.workCenterId) ? s.workCenterId : null;
        await db.insert(routingSteps).values({
          routingId: updated.id,
          sequence: seq,
          operationCode: s.operationCode || `OP-${seq}`,
          operationName: String(s.operationName || s.stepName).trim(),
          workCenterId: wcId,
          stdDurationMin: String(Number(s.stdDurationMin ?? 0)),
          setupDurationMin: String(Number(s.setupDurationMin ?? 0)),
          crewSize: Number(s.crewSize) || 1,
          isQualityGate: Boolean(s.isQualityGate),
          instructions: s.instructions || null,
        });
      }
    }

    return await this.getRoutingById(validTenant, updated.id);
  }

  async updateRoutingStatus(tenantId: string | undefined, id: string, input: { status?: string; approvalStatus?: string }) {
    return this.updateRouting(tenantId, id, input);
  }

  async deleteRouting(tenantId: string | undefined, id: string) {
    const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
    const isUUID = isUuidValue(id);
    const idCond = isUUID ? eq(routings.id, id) : eq(routings.routingCode, id);
    const condition = validTenant ? and(eq(routings.tenantId, validTenant), idCond) : idCond;

    const [existing] = await db.select().from(routings).where(condition).limit(1);
    if (!existing) throw new NotFoundError("Production Routing");
    if (existing.approvalStatus === "Approved") {
      throw new BusinessRuleError("Approved routings cannot be deleted to preserve audit history.");
    }

    await db.delete(routings).where(validTenant ? and(eq(routings.id, existing.id), eq(routings.tenantId, validTenant)) : eq(routings.id, existing.id));
    return { id: existing.id, message: "Routing deleted" };
  }

  // ==========================================
  // 8. PRODUCT FAMILIES
  // ==========================================
  async listProductFamilies(tenantId?: string) {
    try {
      const isTenantUuid = typeof tenantId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId);
      const query = isTenantUuid
        ? sql`
            SELECT id, tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to, created_at
            FROM public.product_families
            WHERE tenant_id = ${tenantId}
            ORDER BY created_at DESC
          `
        : sql`
            SELECT id, tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to, created_at
            FROM public.product_families
            WHERE false
            ORDER BY created_at DESC
          `;
      const dbFamilies = await db.execute(query);
      const rows = (dbFamilies as any)?.rows || (Array.isArray(dbFamilies) ? dbFamilies : []);
      if (rows && rows.length > 0) {
        return rows.map((r: any) => ({
          id: String(r.id),
          familyId: String(r.id),
          code: r.code,
          name: r.name,
          category: r.category || "Finished Goods",
          description: r.description || "",
          plantId: r.plant_id || "PLT-01",
          allergenRisk: r.allergen_risk || "None",
          standardMargin: r.standard_margin || "55.0%",
          status: r.status || "Active",
          effectiveFrom: r.effective_from || "",
          effectiveTo: r.effective_to || "",
          skusCount: 0,
        }));
      }
    } catch (err: any) {
      console.warn("DB listProductFamilies error:", err.message);
    }
    return [];
  }

  async createProductFamily(tenantId: string | undefined, input: any) {
    const code = (input.code ? String(input.code).trim().toUpperCase() : `FAM-${Date.now().toString().slice(-4)}`);
    const name = String(input.name || "Product Family").trim();
    const category = input.category || "Finished Goods";
    const description = input.description || "";
    const rawPlant = input.plantId ? String(input.plantId).trim() : "";
    let plantId: string | null = isUuidValue(rawPlant) ? rawPlant : null;
    if (!plantId && rawPlant && isUuidValue(tenantId)) {
      const [p] = await db.select({ id: plants.id }).from(plants).where(and(eq(plants.tenantId, tenantId), eq(plants.code, rawPlant))).limit(1);
      if (p) plantId = p.id;
    }
    const allergenRisk = input.allergenRisk || "None";
    const standardMargin = input.standardMargin || "55.0%";
    const status = input.status || "Active";
    const effectiveFrom = input.effectiveFrom || new Date().toISOString().substring(0, 10);
    const effectiveTo = input.effectiveTo || "2030-12-31";

    let activeTenantId: string | null = null;
    if (typeof tenantId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      activeTenantId = tenantId;
    } else {
      // No fallback to another company: the caller's tenant is required.
      activeTenantId = requireTenantId(tenantId);
    }

    try {
      const res = await db.execute(sql`
        INSERT INTO public.product_families (
          tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to
        )
        VALUES (
          ${activeTenantId}, ${code}, ${name}, ${category}, ${description}, ${plantId}, ${allergenRisk}, ${standardMargin}, ${status}, ${effectiveFrom}, ${effectiveTo}
        )
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          description = EXCLUDED.description,
          plant_id = EXCLUDED.plant_id,
          allergen_risk = EXCLUDED.allergen_risk,
          standard_margin = EXCLUDED.standard_margin,
          status = EXCLUDED.status,
          effective_from = EXCLUDED.effective_from,
          effective_to = EXCLUDED.effective_to,
          updated_at = NOW()
        RETURNING id, tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);

      if (row?.id) {
        return {
          id: String(row.id),
          familyId: String(row.id),
          code: row.code,
          name: row.name,
          category: row.category,
          description: row.description,
          plantId: row.plant_id,
          allergenRisk: row.allergen_risk,
          standardMargin: row.standard_margin,
          status: row.status,
          effectiveFrom: row.effective_from,
          effectiveTo: row.effective_to,
          skusCount: Number(input.skusCount) || 0,
        };
      }
    } catch (err: any) {
      console.warn("DB insert public.product_families error:", err.message);
      throw err;
    }

    return {
      id: `PF-${Date.now()}`,
      familyId: `PF-${Date.now()}`,
      code,
      name,
      category,
      description,
      plantId,
      allergenRisk,
      standardMargin,
      status,
      effectiveFrom,
      effectiveTo,
      skusCount: 0
    };
  }

  async updateProductFamily(tenantId: string | undefined, id: string, input: any) {
    try {
      const res = await db.execute(sql`
        UPDATE public.product_families
        SET
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.code || null}, code),
          category = COALESCE(${input.category || null}, category),
          description = COALESCE(${input.description || null}, description),
          plant_id = COALESCE(${input.plantId || null}, plant_id),
          allergen_risk = COALESCE(${input.allergenRisk || null}, allergen_risk),
          standard_margin = COALESCE(${input.standardMargin || null}, standard_margin),
          status = COALESCE(${input.status || null}, status),
          effective_from = COALESCE(${input.effectiveFrom || null}, effective_from),
          effective_to = COALESCE(${input.effectiveTo || null}, effective_to),
          updated_at = now()
        WHERE (id::text = ${id} OR code = ${id}) AND tenant_id = ${requireTenantId(tenantId)}::uuid
        RETURNING id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      if (row) {
        return {
          id: String(row.id),
          familyId: String(row.id),
          code: row.code,
          name: row.name,
          category: row.category,
          description: row.description,
          plantId: row.plant_id,
          allergenRisk: row.allergen_risk,
          standardMargin: row.standard_margin,
          status: row.status,
          effectiveFrom: row.effective_from,
          effectiveTo: row.effective_to,
        };
      }
    } catch (err: any) {
      console.warn("DB update public.product_families error:", err.message);
      throw err;
    }
    return { id, familyId: id, ...input };
  }

  async deleteProductFamily(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.product_families
        WHERE (id::text = ${id} OR code = ${id} OR name = ${id}) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { success: true, id, message: "Product Family deleted from database" };
    } catch (err: any) {
      console.warn("DB delete public.product_families error:", err.message);
      throw err;
    }
  }

  // ==========================================
  // 9. UOMS
  // ==========================================
  async listUoms(tenantId?: string) {
    try {
      const dbUoms = await db.execute(sql`
        SELECT id, code, name, category, type, base_unit, conversion_factor, status, created_at
        FROM public.uoms
        ORDER BY created_at ASC
      `);
      const rows = (dbUoms as any)?.rows || (Array.isArray(dbUoms) ? dbUoms : []);
      if (rows.length > 0) {
        return rows.map((r: any) => ({
          id: String(r.id),
          uomId: String(r.id),
          code: r.code,
          uomCode: r.code,
          name: r.name,
          category: r.category || "Count",
          type: r.type || r.category || "Packaging",
          baseUnit: r.base_unit || "EA",
          baseUom: r.base_unit || "EA",
          conversionFactor: Number(r.conversion_factor) || 1.0,
          factor: Number(r.conversion_factor) || 1.0,
          status: r.status || "Active",
        }));
      }
    } catch (err: any) {
      console.warn("DB listUoms error:", err.message);
    }
    return tenantId ? [] : inMemoryUoms;
  }

  async createUom(tenantId: string | undefined, input: any) {
    const code = (input.uomCode || input.code || `UOM-${Date.now()}`).toUpperCase().trim();
    const name = String(input.name || "UOM").trim();
    const category = input.category || input.type || "Count";
    const type = input.type || input.category || "Packaging";
    const baseUnit = input.baseUom || input.baseUnit || "EA";
    const factor = Number(input.conversionFactor || input.factor) || 1.0;
    const status = input.status || "Active";

    let dbId: string | null = null;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.uoms (code, name, category, type, base_unit, conversion_factor, status)
        VALUES (${code}, ${name}, ${category}, ${type}, ${baseUnit}, ${factor}, ${status})
        RETURNING id, code, name, category, type, base_unit, conversion_factor, status
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      if (row?.id) {
        dbId = String(row.id);
      }
    } catch (err: any) {
      console.warn("DB insert public.uoms error:", err.message);
    }

    const newId = dbId || `UOM-0${inMemoryUoms.length + 1}`;
    const newUom: UomEntity = {
      id: newId,
      uomId: newId,
      code,
      name,
      category,
      baseUnit,
      conversionFactor: factor,
      status,
    };
    inMemoryUoms.unshift(newUom);
    return { ...newUom, uomCode: code, baseUom: baseUnit, type, factor };
  }

  async updateUom(tenantId: string | undefined, id: string, input: any) {
    try {
      await db.execute(sql`
        UPDATE public.uoms
        SET
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.uomCode || input.code || null}, code),
          category = COALESCE(${input.category || input.type || null}, category),
          type = COALESCE(${input.type || input.category || null}, type),
          base_unit = COALESCE(${input.baseUom || input.baseUnit || null}, base_unit),
          conversion_factor = COALESCE(${input.conversionFactor || input.factor || null}, conversion_factor),
          status = COALESCE(${input.status || null}, status),
          updated_at = now()
        WHERE id::text = ${id} OR code = ${id}
      `);
    } catch (err: any) {
      console.warn("DB update public.uoms error:", err.message);
    }
    const idx = inMemoryUoms.findIndex((u) => matchKey(u, id, ["id", "uomId", "code", "name"]));
    if (idx !== -1) {
      inMemoryUoms[idx] = { ...inMemoryUoms[idx], ...input };
      return inMemoryUoms[idx];
    }
    return { id, ...input };
  }

  async deleteUom(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.uoms
        WHERE id::text = ${id} OR code = ${id} OR name = ${id}
      `);
    } catch (err: any) {
      console.warn("DB delete public.uoms error:", err.message);
    }
    const idx = inMemoryUoms.findIndex((u) => matchKey(u, id, ["id", "uomId", "code", "name"]));
    if (idx !== -1) {
      const deleted = inMemoryUoms.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "UOM deleted" };
  }

  // ==========================================
  // 10. PACK CONFIGS (PACKAGING)
  // ==========================================
  async listPackConfigs(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id, pack_code, name, sku_id, sku_code, sku_name,
          units_per_pack, pack_type, case_configuration,
          pallet_configuration, pallet_count, packaging_uom,
          tare_weight_kg, gross_weight_kg, status, created_at
        FROM public.packaging
        ORDER BY created_at ASC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      if (rows && rows.length > 0) {
        return rows.map((r: any) => ({
          id: String(r.id),
          configId: String(r.id),
          packConfigId: String(r.id),
          packCode: r.pack_code,
          code: r.pack_code,
          name: r.name || r.sku_name || "",
          skuName: r.sku_name || "",
          skuCode: r.sku_code || "",
          skuId: r.sku_id || "",
          unitsPerPack: Number(r.units_per_pack) || 24,
          primaryUnitCount: Number(r.units_per_pack) || 24,
          packType: r.pack_type || "Corrugated Tray & Shrink Wrap",
          packagingType: r.pack_type || "Corrugated Tray & Shrink Wrap",
          caseConfiguration: r.case_configuration || "",
          palletConfiguration: r.pallet_configuration || "",
          palletCount: Number(r.pallet_count) || 60,
          packagingUom: r.packaging_uom || "CASE-24",
          tareWeightKg: Number(r.tare_weight_kg) || 12.5,
          grossWeightKg: Number(r.gross_weight_kg) || 12.5,
          status: r.status || "Active",
          created_at: r.created_at
        }));
      }
    } catch (err: any) {
      console.warn("DB listPackConfigs error:", err.message);
    }
    return tenantId ? [] : inMemoryPackConfigs;
  }

  async createPackConfig(tenantId: string | undefined, input: any) {
    const packCode = (input.packCode || input.code || `PC-${Date.now()}`).toUpperCase().trim();
    const name = String(input.name || input.skuName || "").trim();
    const skuId = input.skuId || "";
    const skuCode = input.skuCode || "";
    const skuName = input.skuName || "";
    const unitsPerPack = Number(input.unitsPerPack || input.primaryUnitCount) || 24;
    const packType = input.packType || input.packagingType || "Corrugated Tray & Shrink Wrap";
    const caseConfiguration = input.caseConfiguration || "";
    const palletConfiguration = input.palletConfiguration || "";
    const palletCount = Number(input.palletCount) || 60;
    const packagingUom = input.packagingUom || "CASE-24";
    const tareWeightKg = Number(input.tareWeightKg) || 12.5;
    const grossWeightKg = Number(input.grossWeightKg || input.tareWeightKg) || 12.5;
    const status = input.status || "Active";

    let dbId: string | null = null;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.packaging (
          pack_code, name, sku_id, sku_code, sku_name,
          units_per_pack, pack_type, case_configuration,
          pallet_configuration, pallet_count, packaging_uom,
          tare_weight_kg, gross_weight_kg, status
        )
        VALUES (
          ${packCode}, ${name}, ${skuId}, ${skuCode}, ${skuName},
          ${unitsPerPack}, ${packType}, ${caseConfiguration},
          ${palletConfiguration}, ${palletCount}, ${packagingUom},
          ${tareWeightKg}, ${grossWeightKg}, ${status}
        )
        RETURNING id, pack_code, name, sku_id, sku_code, sku_name, units_per_pack, pack_type, case_configuration, pallet_configuration, pallet_count, packaging_uom, tare_weight_kg, gross_weight_kg, status
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      if (row?.id) {
        dbId = String(row.id);
      }
    } catch (err: any) {
      console.warn("DB insert public.packaging error:", err.message);
    }

    const newId = dbId || `PC-0${inMemoryPackConfigs.length + 1}`;
    const newConfig: any = {
      id: newId,
      configId: newId,
      packConfigId: newId,
      packCode,
      code: packCode,
      skuName,
      name: name || skuName,
      skuCode,
      skuId,
      unitsPerPack,
      primaryUnitCount: unitsPerPack,
      packType,
      packagingType: packType,
      caseConfiguration,
      palletConfiguration,
      palletCount,
      packagingUom,
      tareWeightKg,
      grossWeightKg,
      status,
    };
    inMemoryPackConfigs.unshift(newConfig);
    return newConfig;
  }

  async updatePackConfig(tenantId: string | undefined, id: string, input: any) {
    try {
      await db.execute(sql`
        UPDATE public.packaging
        SET
          pack_code = COALESCE(${input.packCode || input.code || null}, pack_code),
          name = COALESCE(${input.name || null}, name),
          sku_id = COALESCE(${input.skuId || null}, sku_id),
          sku_code = COALESCE(${input.skuCode || null}, sku_code),
          sku_name = COALESCE(${input.skuName || null}, sku_name),
          units_per_pack = COALESCE(${input.unitsPerPack != null ? Number(input.unitsPerPack) : null}, units_per_pack),
          pack_type = COALESCE(${input.packType || input.packagingType || null}, pack_type),
          case_configuration = COALESCE(${input.caseConfiguration || null}, case_configuration),
          pallet_configuration = COALESCE(${input.palletConfiguration || null}, pallet_configuration),
          pallet_count = COALESCE(${input.palletCount != null ? Number(input.palletCount) : null}, pallet_count),
          packaging_uom = COALESCE(${input.packagingUom || null}, packaging_uom),
          tare_weight_kg = COALESCE(${input.tareWeightKg != null ? Number(input.tareWeightKg) : null}, tare_weight_kg),
          gross_weight_kg = COALESCE(${input.grossWeightKg != null ? Number(input.grossWeightKg) : null}, gross_weight_kg),
          status = COALESCE(${input.status || null}, status),
          updated_at = now()
        WHERE id::text = ${id} OR pack_code = ${id}
      `);
    } catch (err: any) {
      console.warn("DB update public.packaging error:", err.message);
    }
    const idx = inMemoryPackConfigs.findIndex((p) => matchKey(p, id, ["id", "configId", "packConfigId", "code", "packCode", "name"]));
    if (idx !== -1) {
      inMemoryPackConfigs[idx] = { ...inMemoryPackConfigs[idx], ...input };
      return inMemoryPackConfigs[idx];
    }
    return { id, ...input };
  }

  async deletePackConfig(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.packaging
        WHERE id::text = ${id} OR pack_code = ${id}
      `);
    } catch (err: any) {
      console.warn("DB delete public.packaging error:", err.message);
    }
    const idx = inMemoryPackConfigs.findIndex((p) => matchKey(p, id, ["id", "configId", "packConfigId", "code", "packCode", "name"]));
    if (idx !== -1) {
      const deleted = inMemoryPackConfigs.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Packaging configuration deleted" };
  }

  // ==========================================
  // 11. LINE TARGETS
  // ==========================================
  async listLineTargets(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          target_id AS "targetId",
          plant_id AS "plantId",
          line_id AS "lineId",
          line_name AS "lineName",
          sku_id AS "skuId",
          sku_code AS "skuCode",
          sku_name AS "skuName",
          shift,
          target_quantity AS "targetQuantity",
          target_hb AS "targetHB",
          std_run_rate AS "stdRunRate",
          planned_oee AS "plannedOEE",
          planned_oee AS "oeeTargetPct",
          planned_units_per_hour AS "plannedUnitsPerHour",
          planned_yield_pct AS "plannedYieldPct",
          changeover_time_min AS "changeoverTimeMin",
          status,
          effective_date AS "effectiveDate",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.line_targets
        ORDER BY created_at ASC
      `);
      if (res.rows && res.rows.length > 0) {
        return res.rows.map((r: any) => ({
          id: r.id,
          targetId: r.targetId || r.id,
          plantId: r.plantId || "PLT-01",
          lineId: r.lineId || "LIN-01",
          lineName: r.lineName || "Production Line",
          skuId: r.skuId || "SKU-001",
          skuCode: r.skuCode || "SKU-5001",
          skuName: r.skuName || "Product",
          shift: r.shift || "Morning Shift (A)",
          targetQuantity: Number(r.targetQuantity) || 0,
          targetHB: r.targetHB || `${Number(r.plannedUnitsPerHour || 36000).toLocaleString()} Units/Hour`,
          stdRunRate: Number(r.stdRunRate) || 38000,
          plannedOEE: Number(r.plannedOEE || r.oeeTargetPct) || 88.5,
          oeeTargetPct: Number(r.oeeTargetPct || r.plannedOEE) || 88.5,
          plannedUnitsPerHour: Number(r.plannedUnitsPerHour) || 36000,
          plannedYieldPct: Number(r.plannedYieldPct) || 99.0,
          changeoverTimeMin: Number(r.changeoverTimeMin) || 20,
          status: r.status || "Active",
          effectiveDate: r.effectiveDate || "2024-01-01",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listLineTargets error:", err.message);
    }
    return inMemoryLineTargets;
  }

  async createLineTarget(tenantId: string | undefined, input: any) {
    const targetIdVal = input.targetId || `TGT-${Date.now().toString().slice(-6)}`;
    const plantIdVal = input.plantId || "PLT-01";
    const lineIdVal = input.lineId || "LIN-01";
    const lineNameVal = input.lineName || "High-Speed Bottling Line 1";
    const skuIdVal = input.skuId || "SKU-001";
    const skuCodeVal = input.skuCode || "SKU-5001";
    const skuNameVal = input.skuName || "Citrus Burst Soda";
    const shiftVal = input.shift || "Morning Shift (A)";
    const targetQty = Number(input.targetQuantity) || 0;
    const targetHBVal = input.targetHB || "37,500 Bottles/Hour";
    const runRate = Number(input.stdRunRate) || 38000;
    const oee = Number(input.oeeTargetPct || input.plannedOEE) || 88.5;
    const unitsPerHour = Number(input.plannedUnitsPerHour) || (targetQty > 0 ? Math.round(targetQty / 8) : 36000);
    const yieldPct = Number(input.plannedYieldPct) || 99.0;
    const coTime = Number(input.changeoverTimeMin) || 20;
    const stat = input.status || "Active";
    const effDate = input.effectiveDate || new Date().toISOString().substring(0, 10);

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.line_targets (
          target_id, plant_id, line_id, line_name, sku_id, sku_code, sku_name, shift,
          target_quantity, target_hb, std_run_rate, planned_oee, planned_units_per_hour,
          planned_yield_pct, changeover_time_min, status, effective_date, created_at, updated_at
        ) VALUES (
          ${targetIdVal}, ${plantIdVal}, ${lineIdVal}, ${lineNameVal}, ${skuIdVal}, ${skuCodeVal}, ${skuNameVal}, ${shiftVal},
          ${targetQty}, ${targetHBVal}, ${runRate}, ${oee}, ${unitsPerHour},
          ${yieldPct}, ${coTime}, ${stat}, ${effDate}, NOW(), NOW()
        )
        ON CONFLICT (target_id) DO UPDATE SET
          plant_id = EXCLUDED.plant_id,
          line_id = EXCLUDED.line_id,
          line_name = EXCLUDED.line_name,
          sku_id = EXCLUDED.sku_id,
          sku_code = EXCLUDED.sku_code,
          sku_name = EXCLUDED.sku_name,
          shift = EXCLUDED.shift,
          target_quantity = EXCLUDED.target_quantity,
          target_hb = EXCLUDED.target_hb,
          std_run_rate = EXCLUDED.std_run_rate,
          planned_oee = EXCLUDED.planned_oee,
          planned_units_per_hour = EXCLUDED.planned_units_per_hour,
          planned_yield_pct = EXCLUDED.planned_yield_pct,
          changeover_time_min = EXCLUDED.changeover_time_min,
          status = EXCLUDED.status,
          effective_date = EXCLUDED.effective_date,
          updated_at = NOW()
        RETURNING id, target_id
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createLineTarget error:", err.message);
      throw new Error(`Database error saving line target: ${err.message}`);
    }

    const newTarget: any = {
      id: dbId || targetIdVal,
      targetId: targetIdVal,
      plantId: plantIdVal,
      lineId: lineIdVal,
      lineName: lineNameVal,
      skuId: skuIdVal,
      skuCode: skuCodeVal,
      skuName: skuNameVal,
      shift: shiftVal,
      targetQuantity: targetQty,
      targetHB: targetHBVal,
      stdRunRate: runRate,
      plannedOEE: oee,
      oeeTargetPct: oee,
      plannedUnitsPerHour: unitsPerHour,
      plannedYieldPct: yieldPct,
      changeoverTimeMin: coTime,
      status: stat,
      effectiveDate: effDate,
    };
    inMemoryLineTargets.unshift(newTarget);
    return newTarget;
  }

  async updateLineTarget(tenantId: string | undefined, id: string, input: any) {
    try {
      const plantIdVal = input.plantId;
      const lineIdVal = input.lineId;
      const lineNameVal = input.lineName;
      const skuIdVal = input.skuId;
      const skuCodeVal = input.skuCode;
      const skuNameVal = input.skuName;
      const shiftVal = input.shift;
      const targetQty = input.targetQuantity !== undefined ? Number(input.targetQuantity) : null;
      const targetHBVal = input.targetHB;
      const runRate = input.stdRunRate !== undefined ? Number(input.stdRunRate) : null;
      const oee = input.oeeTargetPct !== undefined ? Number(input.oeeTargetPct) : (input.plannedOEE !== undefined ? Number(input.plannedOEE) : null);
      const unitsPerHour = input.plannedUnitsPerHour !== undefined ? Number(input.plannedUnitsPerHour) : null;
      const yieldPct = input.plannedYieldPct !== undefined ? Number(input.plannedYieldPct) : null;
      const coTime = input.changeoverTimeMin !== undefined ? Number(input.changeoverTimeMin) : null;
      const stat = input.status;
      const effDate = input.effectiveDate;

      await db.execute(sql`
        UPDATE public.line_targets
        SET
          plant_id = COALESCE(${plantIdVal}, plant_id),
          line_id = COALESCE(${lineIdVal}, line_id),
          line_name = COALESCE(${lineNameVal}, line_name),
          sku_id = COALESCE(${skuIdVal}, sku_id),
          sku_code = COALESCE(${skuCodeVal}, sku_code),
          sku_name = COALESCE(${skuNameVal}, sku_name),
          shift = COALESCE(${shiftVal}, shift),
          target_quantity = COALESCE(${targetQty}, target_quantity),
          target_hb = COALESCE(${targetHBVal}, target_hb),
          std_run_rate = COALESCE(${runRate}, std_run_rate),
          planned_oee = COALESCE(${oee}, planned_oee),
          planned_units_per_hour = COALESCE(${unitsPerHour}, planned_units_per_hour),
          planned_yield_pct = COALESCE(${yieldPct}, planned_yield_pct),
          changeover_time_min = COALESCE(${coTime}, changeover_time_min),
          status = COALESCE(${stat}, status),
          effective_date = COALESCE(${effDate}, effective_date),
          updated_at = NOW()
        WHERE id::text = ${id} OR target_id = ${id} OR lower(target_id) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateLineTarget error:", err.message);
    }

    const idx = inMemoryLineTargets.findIndex((t) => t.id === id || t.targetId === id);
    if (idx !== -1) {
      inMemoryLineTargets[idx] = { ...inMemoryLineTargets[idx], ...input };
      return inMemoryLineTargets[idx];
    }
    return { id, ...input };
  }

  async deleteLineTarget(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.line_targets WHERE id::text = ${id} OR target_id = ${id} OR lower(target_id) = lower(${id})`);
    } catch (err: any) {
      console.warn("DB deleteLineTarget error:", err.message);
    }

    const idx = inMemoryLineTargets.findIndex((t) => t.id === id || t.targetId === id);
    if (idx !== -1) {
      const deleted = inMemoryLineTargets.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Line Target deleted" };
  }

  // ==========================================
  // 12. CHANGEOVER MATRIX
  // ==========================================
  async listChangeoverRules(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          matrix_id AS "matrixId",
          from_sku_id AS "fromSkuId",
          from_sku_code AS "fromSkuCode",
          from_family AS "fromFamily",
          to_sku_id AS "toSkuId",
          to_sku_code AS "toSkuCode",
          to_family AS "toFamily",
          changeover_duration_min AS "changeoverDurationMin",
          sanitation_class AS "sanitationClass",
          allergen_cleaning_required AS "allergenCleaningRequired",
          notes,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.changeover_rules
        ORDER BY created_at DESC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((r: any) => ({
        id: r.id,
        matrixId: r.matrixId || r.id,
        fromSkuId: r.fromSkuId || "SKU-001",
        fromSkuCode: r.fromSkuCode || "SKU-5001",
        fromFamily: r.fromFamily || "All Families",
        toSkuId: r.toSkuId || "SKU-002",
        toSkuCode: r.toSkuCode || "SKU-5002",
        toFamily: r.toFamily || "All Families",
        changeoverDurationMin: Number(r.changeoverDurationMin) || 0,
        sanitationClass: r.sanitationClass || "Standard Rinse",
        allergenCleaningRequired: Boolean(r.allergenCleaningRequired),
        notes: r.notes || "",
        status: r.status || "Active",
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
    } catch (err: any) {
      console.warn("DB listChangeoverRules error:", err.message);
      return inMemoryChangeoverRules;
    }
  }

  async createChangeoverRule(tenantId: string | undefined, input: any) {
    const rawId = input.id || input.matrixId || `CO-${Date.now().toString().slice(-6)}`;
    const matrixId = input.matrixId || input.id || rawId;
    const fromSkuId = input.fromSkuId || "SKU-001";
    const fromSkuCode = input.fromSkuCode || "SKU-5001";
    const fromFamily = input.fromFamily || "All Families";
    const toSkuId = input.toSkuId || "SKU-002";
    const toSkuCode = input.toSkuCode || "SKU-5002";
    const toFamily = input.toFamily || "All Families";
    const duration = Number(input.changeoverDurationMin) || 0;
    const sanitation = input.sanitationClass || "Class B - Standard Rinse";
    const allergen = Boolean(input.allergenCleaningRequired);
    const notes = input.notes || "";
    const status = input.status || "Active";

    try {
      const res = await db.execute(sql`
        INSERT INTO public.changeover_rules (
          id, matrix_id, from_sku_id, from_sku_code, from_family,
          to_sku_id, to_sku_code, to_family, changeover_duration_min,
          sanitation_class, allergen_cleaning_required, notes, status,
          created_at, updated_at
        ) VALUES (
          ${rawId}, ${matrixId}, ${fromSkuId}, ${fromSkuCode}, ${fromFamily},
          ${toSkuId}, ${toSkuCode}, ${toFamily}, ${duration},
          ${sanitation}, ${allergen}, ${notes}, ${status},
          NOW(), NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
          matrix_id = EXCLUDED.matrix_id,
          from_sku_id = EXCLUDED.from_sku_id,
          from_sku_code = EXCLUDED.from_sku_code,
          from_family = EXCLUDED.from_family,
          to_sku_id = EXCLUDED.to_sku_id,
          to_sku_code = EXCLUDED.to_sku_code,
          to_family = EXCLUDED.to_family,
          changeover_duration_min = EXCLUDED.changeover_duration_min,
          sanitation_class = EXCLUDED.sanitation_class,
          allergen_cleaning_required = EXCLUDED.allergen_cleaning_required,
          notes = EXCLUDED.notes,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING
          id,
          matrix_id AS "matrixId",
          from_sku_id AS "fromSkuId",
          from_sku_code AS "fromSkuCode",
          from_family AS "fromFamily",
          to_sku_id AS "toSkuId",
          to_sku_code AS "toSkuCode",
          to_family AS "toFamily",
          changeover_duration_min AS "changeoverDurationMin",
          sanitation_class AS "sanitationClass",
          allergen_cleaning_required AS "allergenCleaningRequired",
          notes,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
      `);
      if ((res as any)?.rows?.[0]) {
        const r = (res as any).rows[0];
        const record = {
          id: r.id,
          matrixId: r.matrixId || r.id,
          fromSkuId: r.fromSkuId,
          fromSkuCode: r.fromSkuCode,
          fromFamily: r.fromFamily,
          toSkuId: r.toSkuId,
          toSkuCode: r.toSkuCode,
          toFamily: r.toFamily,
          changeoverDurationMin: Number(r.changeoverDurationMin) || 0,
          sanitationClass: r.sanitationClass,
          allergenCleaningRequired: Boolean(r.allergenCleaningRequired),
          notes: r.notes || "",
          status: r.status || "Active",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        };
        inMemoryChangeoverRules = [record, ...inMemoryChangeoverRules.filter((x) => x.id !== rawId && x.matrixId !== matrixId)];
        return record;
      }
    } catch (err: any) {
      console.warn("DB createChangeoverRule error:", err.message);
      throw err;
    }

    const newRule: ChangeoverRuleEntity = {
      id: rawId,
      matrixId,
      fromSkuId,
      fromSkuCode,
      fromFamily,
      toSkuId,
      toSkuCode,
      toFamily,
      changeoverDurationMin: duration,
      sanitationClass: sanitation,
      allergenCleaningRequired: allergen,
      notes,
      status,
    };

    inMemoryChangeoverRules = [newRule, ...inMemoryChangeoverRules.filter((r) => r.id !== rawId && r.matrixId !== matrixId)];
    return newRule;
  }

  async updateChangeoverRule(tenantId: string | undefined, id: string, input: any) {
    const fromSkuId = input.fromSkuId;
    const fromSkuCode = input.fromSkuCode;
    const fromFamily = input.fromFamily;
    const toSkuId = input.toSkuId;
    const toSkuCode = input.toSkuCode;
    const toFamily = input.toFamily;
    const duration = input.changeoverDurationMin !== undefined ? Number(input.changeoverDurationMin) : null;
    const sanitation = input.sanitationClass;
    const allergen = input.allergenCleaningRequired !== undefined ? Boolean(input.allergenCleaningRequired) : null;
    const notes = input.notes;
    const status = input.status;

    try {
      const res = await db.execute(sql`
        UPDATE public.changeover_rules SET
          from_sku_id = COALESCE(${fromSkuId}, from_sku_id),
          from_sku_code = COALESCE(${fromSkuCode}, from_sku_code),
          from_family = COALESCE(${fromFamily}, from_family),
          to_sku_id = COALESCE(${toSkuId}, to_sku_id),
          to_sku_code = COALESCE(${toSkuCode}, to_sku_code),
          to_family = COALESCE(${toFamily}, to_family),
          changeover_duration_min = COALESCE(${duration}, changeover_duration_min),
          sanitation_class = COALESCE(${sanitation}, sanitation_class),
          allergen_cleaning_required = COALESCE(${allergen}, allergen_cleaning_required),
          notes = COALESCE(${notes}, notes),
          status = COALESCE(${status}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR matrix_id = ${id} OR lower(matrix_id) = lower(${id})
        RETURNING
          id,
          matrix_id AS "matrixId",
          from_sku_id AS "fromSkuId",
          from_sku_code AS "fromSkuCode",
          from_family AS "fromFamily",
          to_sku_id AS "toSkuId",
          to_sku_code AS "toSkuCode",
          to_family AS "toFamily",
          changeover_duration_min AS "changeoverDurationMin",
          sanitation_class AS "sanitationClass",
          allergen_cleaning_required AS "allergenCleaningRequired",
          notes,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
      `);
      if ((res as any)?.rows?.[0]) {
        return (res as any).rows[0];
      }
    } catch (err: any) {
      console.warn("DB updateChangeoverRule error:", err.message);
      throw err;
    }

    const idx = inMemoryChangeoverRules.findIndex((r) => r.id === id || r.matrixId === id);
    if (idx !== -1) {
      inMemoryChangeoverRules[idx] = { ...inMemoryChangeoverRules[idx], ...input };
      return inMemoryChangeoverRules[idx];
    }
    return { id, ...input };
  }

  async deleteChangeoverRule(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.changeover_rules
        WHERE id::text = ${id} OR matrix_id = ${id} OR lower(matrix_id) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB deleteChangeoverRule error:", err.message);
      throw err;
    }

    const idx = inMemoryChangeoverRules.findIndex((r) => r.id === id || r.matrixId === id);
    if (idx !== -1) {
      const deleted = inMemoryChangeoverRules.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Changeover rule deleted" };
  }

  // ==========================================
  // 13. SANITATION & ALLERGENS
  // ==========================================
  async listSanitationClasses(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          class_id AS "classId",
          sanitation_id AS "sanitationId",
          code,
          name,
          sanitation_class AS "sanitationClass",
          description,
          duration_min AS "durationMin",
          wash_duration_min AS "washDurationMin",
          cleaning_method AS "cleaningMethod",
          cleaning_level AS "cleaningLevel",
          risk_level AS "riskLevel",
          applicable_products AS "applicableProducts",
          chemical_agent AS "chemicalAgent",
          validation_method AS "validationMethod",
          frequency,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.sanitation_classes
        ORDER BY created_at ASC
      `);
      if (res.rows && res.rows.length > 0) {
        return res.rows.map((r: any) => ({
          id: r.id,
          classId: r.classId || r.id,
          sanitationId: r.sanitationId || r.classId || r.id,
          code: r.code,
          name: r.name || r.sanitationClass,
          sanitationClass: r.sanitationClass || r.name,
          description: r.description || "",
          durationMin: Number(r.durationMin) || Number(r.washDurationMin) || 45,
          washDurationMin: Number(r.washDurationMin) || Number(r.durationMin) || 45,
          cleaningMethod: r.cleaningMethod || "Automated 5-Step Central CIP Skid",
          cleaningLevel: r.cleaningLevel || "Intermediate",
          riskLevel: r.riskLevel || "Standard",
          applicableProducts: r.applicableProducts || "All Formulations",
          chemicalAgent: r.chemicalAgent || "Caustic Solution",
          validationMethod: r.validationMethod || "Visual & Swab",
          frequency: r.frequency || "Daily",
          status: r.status || "Active",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listSanitationClasses error:", err.message);
    }
    return inMemorySanitationClasses;
  }

  async createSanitationClass(tenantId: string | undefined, input: any) {
    const classIdVal = input.classId || input.sanitationId || `SAN-0${inMemorySanitationClasses.length + 1}`;
    const codeVal = (input.code || `SAN-${inMemorySanitationClasses.length + 1}`).toUpperCase();
    const nameVal = input.sanitationClass || input.name || `Sanitation Class ${inMemorySanitationClasses.length + 1}`;
    const descVal = input.description || "";
    const durVal = Number(input.durationMin) || Number(input.washDurationMin) || 45;
    const methodVal = input.cleaningMethod || "Automated 5-Step Central CIP Skid";
    const levelVal = input.cleaningLevel || "Intermediate";
    const riskVal = input.riskLevel || "Standard";
    const prodsVal = input.applicableProducts || "All Formulations";
    const chemVal = input.chemicalAgent || "Caustic Solution";
    const valMethod = input.validationMethod || "Visual & Swab";
    const freqVal = input.frequency || "Daily";
    const statVal = input.status || "Active";

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.sanitation_classes (
          class_id, sanitation_id, code, name, sanitation_class, description,
          duration_min, wash_duration_min, cleaning_method, cleaning_level,
          risk_level, applicable_products, chemical_agent, validation_method,
          frequency, status, created_at, updated_at
        ) VALUES (
          ${classIdVal}, ${classIdVal}, ${codeVal}, ${nameVal}, ${nameVal}, ${descVal},
          ${durVal}, ${durVal}, ${methodVal}, ${levelVal},
          ${riskVal}, ${prodsVal}, ${chemVal}, ${valMethod},
          ${freqVal}, ${statVal}, NOW(), NOW()
        )
        ON CONFLICT (class_id) DO UPDATE SET
          name = EXCLUDED.name,
          sanitation_class = EXCLUDED.sanitation_class,
          description = EXCLUDED.description,
          duration_min = EXCLUDED.duration_min,
          wash_duration_min = EXCLUDED.wash_duration_min,
          cleaning_method = EXCLUDED.cleaning_method,
          cleaning_level = EXCLUDED.cleaning_level,
          risk_level = EXCLUDED.risk_level,
          applicable_products = EXCLUDED.applicable_products,
          chemical_agent = EXCLUDED.chemical_agent,
          validation_method = EXCLUDED.validation_method,
          frequency = EXCLUDED.frequency,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING id, class_id
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createSanitationClass error:", err.message);
    }

    const newSan: any = {
      id: dbId || classIdVal,
      classId: classIdVal,
      sanitationId: classIdVal,
      code: codeVal,
      name: nameVal,
      sanitationClass: nameVal,
      description: descVal,
      durationMin: durVal,
      washDurationMin: durVal,
      cleaningMethod: methodVal,
      cleaningLevel: levelVal,
      riskLevel: riskVal,
      applicableProducts: prodsVal,
      chemicalAgent: chemVal,
      validationMethod: valMethod,
      frequency: freqVal,
      status: statVal,
    };
    inMemorySanitationClasses.unshift(newSan);
    return newSan;
  }

  async updateSanitationClass(tenantId: string | undefined, id: string, input: any) {
    try {
      const nameVal = input.sanitationClass || input.name;
      const descVal = input.description;
      const durVal = input.durationMin !== undefined ? Number(input.durationMin) : (input.washDurationMin !== undefined ? Number(input.washDurationMin) : null);
      const methodVal = input.cleaningMethod;
      const levelVal = input.cleaningLevel;
      const riskVal = input.riskLevel;
      const prodsVal = input.applicableProducts;
      const chemVal = input.chemicalAgent;
      const valMethod = input.validationMethod;
      const freqVal = input.frequency;
      const statVal = input.status;

      await db.execute(sql`
        UPDATE public.sanitation_classes
        SET
          name = COALESCE(${nameVal}, name),
          sanitation_class = COALESCE(${nameVal}, sanitation_class),
          description = COALESCE(${descVal}, description),
          duration_min = COALESCE(${durVal}, duration_min),
          wash_duration_min = COALESCE(${durVal}, wash_duration_min),
          cleaning_method = COALESCE(${methodVal}, cleaning_method),
          cleaning_level = COALESCE(${levelVal}, cleaning_level),
          risk_level = COALESCE(${riskVal}, risk_level),
          applicable_products = COALESCE(${prodsVal}, applicable_products),
          chemical_agent = COALESCE(${chemVal}, chemical_agent),
          validation_method = COALESCE(${valMethod}, validation_method),
          frequency = COALESCE(${freqVal}, frequency),
          status = COALESCE(${statVal}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR class_id = ${id} OR sanitation_id = ${id} OR lower(code) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateSanitationClass error:", err.message);
    }

    const idx = inMemorySanitationClasses.findIndex((s) => s.id === id || s.sanitationId === id || s.classId === id);
    if (idx !== -1) {
      inMemorySanitationClasses[idx] = {
        ...inMemorySanitationClasses[idx],
        ...input,
        sanitationClass: input.sanitationClass || input.name || inMemorySanitationClasses[idx].sanitationClass,
        name: input.sanitationClass || input.name || inMemorySanitationClasses[idx].name,
      };
      return inMemorySanitationClasses[idx];
    }
    return { id, ...input };
  }

  async deleteSanitationClass(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.sanitation_classes WHERE id::text = ${id} OR class_id = ${id} OR sanitation_id = ${id} OR lower(code) = lower(${id})`);
    } catch (err: any) {
      console.warn("DB deleteSanitationClass error:", err.message);
    }

    const idx = inMemorySanitationClasses.findIndex((s) => s.id === id || s.sanitationId === id || s.classId === id);
    if (idx !== -1) {
      const deleted = inMemorySanitationClasses.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Sanitation class deleted" };
  }

  private mapAllergenRow(r: any) {
    return {
      id: r.id,
      ruleId: r.rule_id || r.id,
      allergenId: r.allergen_id || r.rule_id || r.id,
      allergenType: r.allergen_type || "",
      allergenName: r.allergen_name || "",
      skuId: r.sku_id || "",
      skuCode: r.sku_code || "",
      riskLevel: r.risk_level || "",
      cleaningProtocol: r.cleaning_protocol || r.protocol || "",
      protocol: r.cleaning_protocol || r.protocol || "",
      changeoverRestriction: r.changeover_restriction || "",
      verificationTest: r.verification_test || "",
      status: r.status || "Active",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  async listAllergenRules(tenantId?: string) {
    // Tenant isolation: allergen rules are company-specific food-safety data.
    if (!isUuidValue(tenantId)) return [];
    const res = await db.execute(sql`
      SELECT * FROM public.allergen_rules WHERE tenant_id = ${tenantId}::uuid ORDER BY created_at ASC
    `);
    return ((res as any)?.rows || []).map((r: any) => this.mapAllergenRow(r));
  }

  async createAllergenRule(tenantId: string | undefined, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to create an Allergen Rule.");
    const nameVal = String(input?.allergenName || "").trim();
    if (nameVal.length < 2) throw new ValidationError("Allergen name is required.");
    const ruleIdVal = String(input?.ruleId || input?.allergenId || `ALG-${Date.now().toString().slice(-6)}`).trim();
    const protocolVal = input?.cleaningProtocol || input?.protocol || null;
    let skuIdVal: string | null = null;
    let skuCodeVal: string | null = input?.skuCode || null;
    if (input?.skuId || input?.skuCode) {
      const ref = String(input.skuId || input.skuCode);
      const [sku] = await db.select({ id: skus.id, skuCode: skus.skuCode }).from(skus)
        .where(and(eq(skus.tenantId, tenantId as string), or(sql`${skus.id}::text = ${ref}`, eq(skus.skuCode, ref)))).limit(1);
      if (!sku) throw new ValidationError(`SKU "${ref}" does not exist in your organization.`);
      skuIdVal = sku.id;
      skuCodeVal = sku.skuCode;
    }
    const dup = await db.execute(sql`SELECT 1 FROM public.allergen_rules WHERE tenant_id = ${tenantId}::uuid AND rule_id = ${ruleIdVal} LIMIT 1`);
    if ((dup as any)?.rows?.length) throw new ConflictError(`Allergen rule "${ruleIdVal}" already exists.`);

    const res = await db.execute(sql`
      INSERT INTO public.allergen_rules (
        tenant_id, rule_id, rule_code, allergen_id, allergen_type, allergen_name, sku_id, sku_code,
        risk_level, cleaning_protocol, protocol, changeover_restriction, verification_test, status, created_at, updated_at
      ) VALUES (
        ${tenantId}::uuid, ${ruleIdVal}, ${ruleIdVal}, ${ruleIdVal}, ${input?.allergenType || null}, ${nameVal}, ${skuIdVal}, ${skuCodeVal},
        ${input?.riskLevel || null}, ${protocolVal}, ${protocolVal}, ${input?.changeoverRestriction || null},
        ${input?.verificationTest || null}, ${input?.status || "Active"}, NOW(), NOW()
      )
      RETURNING *
    `);
    const row = (res as any)?.rows?.[0];
    if (!row) throw new Error("Allergen rule creation returned no database record.");
    return this.mapAllergenRow(row);
  }

  async updateAllergenRule(tenantId: string | undefined, id: string, input: any) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to update an Allergen Rule.");
    const protocolVal = input?.cleaningProtocol || input?.protocol || null;
    const res = await db.execute(sql`
      UPDATE public.allergen_rules
      SET
        allergen_name = COALESCE(${input?.allergenName || null}, allergen_name),
        allergen_type = COALESCE(${input?.allergenType || null}, allergen_type),
        sku_code = COALESCE(${input?.skuCode || null}, sku_code),
        risk_level = COALESCE(${input?.riskLevel || null}, risk_level),
        cleaning_protocol = COALESCE(${protocolVal}, cleaning_protocol),
        protocol = COALESCE(${protocolVal}, protocol),
        changeover_restriction = COALESCE(${input?.changeoverRestriction || null}, changeover_restriction),
        verification_test = COALESCE(${input?.verificationTest || null}, verification_test),
        status = COALESCE(${input?.status || null}, status),
        updated_at = NOW()
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR rule_id = ${id} OR allergen_id = ${id})
      RETURNING *
    `);
    const row = (res as any)?.rows?.[0];
    if (!row) throw new NotFoundError("Allergen rule", "Allergen rule not found in your organization");
    return this.mapAllergenRow(row);
  }

  async deleteAllergenRule(tenantId: string | undefined, id: string) {
    if (!isUuidValue(tenantId)) throw new ValidationError("Valid organization tenant is required to delete an Allergen Rule.");
    const res = await db.execute(sql`
      DELETE FROM public.allergen_rules
      WHERE tenant_id = ${tenantId}::uuid AND (id::text = ${id} OR rule_id = ${id} OR allergen_id = ${id})
      RETURNING id
    `);
    if (!(res as any)?.rows?.length) throw new NotFoundError("Allergen rule", "Allergen rule not found in your organization");
    return { id, message: "Allergen rule deleted" };
  }

  // ==========================================
  // 14. SKUs, BOMs, ASSETS, STAFF, SPECS
  // ==========================================
  async listSkus(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT s.*, pf.name AS family_name, pf.code AS family_code
        FROM public.skus s
        LEFT JOIN public.product_families pf ON pf.id = s.family_id
        ORDER BY s.created_at DESC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      if (rows) {
        return rows.map((s: any) => ({
          id: s.id,
          skuId: s.id,
          familyId: s.family_id || "",
          family: s.family_name || "",
          familyCode: s.family_code || "",
          skuCode: s.sku_code || s.code || `SKU-${s.id.substring(0, 4)}`,
          code: s.sku_code || s.code,
          name: s.name || "Product SKU",
          category: s.category === "FINISHED_GOODS" ? "Finished Goods" : s.category === "RAW_MATERIAL" ? "Raw Ingredients" : s.category === "PACKAGING" ? "Packaging" : (s.category || "Finished Goods"),
          itemType: s.category === "FINISHED_GOODS" ? "Finished Good" : s.category === "RAW_MATERIAL" ? "Raw Material" : "Finished Good",
          uom: s.uom || "Units",
          plantId: s.plant_id || "PLT-01",
          standardCost: s.standard_cost,
          stdCost: s.standard_cost,
          shelfLifeDays: s.shelf_life_days,
          status: s.is_active ? "Active" : "Inactive",
          isActive: s.is_active,
          createdAt: s.created_at,
          updatedAt: s.updated_at,
        }));
      }
      return [];
    } catch (err: any) {
      console.warn("DB listSkus error:", err.message);
    }
    return [];
  }

  async createSku(tenantId: string | undefined, input: any) {
    // No fallback to another company: the caller's tenant is required.
    const tId: string | undefined = requireTenantId(tenantId);
    if (!tId) throw new ValidationError("Tenant context is required to create an Item.");

    const skuCode = String(input.skuCode || input.code || `SKU-${Date.now().toString().slice(-5)}`).trim();
    const name = String(input.name || "").trim();
    if (!name) throw new ValidationError("Item Name is required.");

    // Prevent duplicate Item Codes within the same tenant
    const [existingDup] = await db
      .select({ id: skus.id })
      .from(skus)
      .where(and(eq(skus.tenantId, tId), ilike(skus.skuCode, skuCode)))
      .limit(1);
    if (existingDup) {
      throw new ConflictError(`Item Code "${skuCode}" already exists in Item Master.`);
    }

    const cat = input.category || "Finished Goods";
    // Shelf life drives expiry dates: it must be entered, never assumed.
    const shelfLifeDays = Number(input.shelfLifeDays);
    if (!Number.isInteger(shelfLifeDays) || shelfLifeDays <= 0) {
      throw new ValidationError("Shelf life (days) is required and must be a positive whole number.");
    }
    const costRaw = String(input.stdCost ?? input.standardCost ?? "0").replace(/[^\d.]/g, "");
    const uom = String(input.uom || "Units").trim();
    const plantId = (input.plantId && isUuidValue(input.plantId)) ? input.plantId : null;
    const familyId = isUuidValue(input.familyId) ? input.familyId : null;

    const [insertedSku] = await db.insert(skus).values({
      tenantId: tId,
      plantId,
      skuCode,
      name,
      category: cat,
      uom,
      standardCost: isNaN(Number(costRaw)) ? "0" : costRaw,
      shelfLifeDays,
      familyId,
      isActive: (input.status || "Active") !== "Inactive",
    }).returning();

    const newSku = {
      id: insertedSku.id,
      skuId: insertedSku.id,
      skuCode: insertedSku.skuCode,
      code: insertedSku.skuCode,
      name: insertedSku.name,
      category: insertedSku.category,
      itemType: input.itemType || insertedSku.category,
      familyId: insertedSku.familyId || "",
      family: input.family || "",
      uom: insertedSku.uom,
      plantId: insertedSku.plantId || "",
      stdCost: Number(insertedSku.standardCost) || 0,
      revision: input.revision || "R1",
      status: insertedSku.isActive ? "Active" : "Inactive",
      approvalStatus: input.approvalStatus || "Approved",
      shelfLifeDays: insertedSku.shelfLifeDays,
    };
    return newSku;
  }

  async updateSku(tenantId: string | undefined, id: string, input: any) {
    const tId = requireTenantId(tenantId);
    const updates: Record<string, any> = {};
    if (input.name) updates.name = input.name;
    if (input.skuCode || input.code) updates.skuCode = input.skuCode || input.code;
    if (input.category !== undefined && input.category) updates.category = input.category;
    if (input.uom) updates.uom = input.uom;
    if (input.familyId !== undefined) updates.familyId = isUuidValue(input.familyId) ? input.familyId : null;
    if (input.plantId && isUuidValue(input.plantId)) updates.plantId = input.plantId;
    if (input.description !== undefined) updates.description = input.description;
    if (input.shelfLifeDays !== undefined) {
      const days = Number(input.shelfLifeDays);
      if (!Number.isInteger(days) || days <= 0) throw new ValidationError("Shelf life (days) must be a positive whole number.");
      updates.shelfLifeDays = days;
    }
    if (input.stdCost !== undefined || input.standardCost !== undefined) {
      const raw = String(input.stdCost ?? input.standardCost ?? "0").replace(/[^\d.]/g, "");
      updates.standardCost = isNaN(Number(raw)) ? "0" : raw;
    }
    // DB skus table has no 'status' column — map to is_active boolean
    if (input.status !== undefined) updates.isActive = (input.status === "Active" || input.status === "ACTIVE" || input.status === true);
    if (input.isActive !== undefined) updates.isActive = Boolean(input.isActive);
    if (Object.keys(updates).length === 0) throw new ValidationError("No SKU fields to update.");

    const match = isUuidValue(id) ? eq(skus.id, id) : eq(skus.skuCode, id);
    const [updated] = await db.update(skus).set(updates).where(and(eq(skus.tenantId, tId), match)).returning();
    if (!updated) throw new NotFoundError(`SKU ${id} not found.`);
    return updated;
  }

  async deleteSku(tenantId: string | undefined, id: string) {
    const tId = requireTenantId(tenantId);
    const match = isUuidValue(id) ? eq(skus.id, id) : eq(skus.skuCode, id);
    const [target] = await db.select({ id: skus.id, skuCode: skus.skuCode }).from(skus).where(and(eq(skus.tenantId, tId), match)).limit(1);
    if (!target) throw new NotFoundError(`SKU ${id} not found.`);

    // Traceability: an SKU with any lot, batch, order, spec or BOM history is never deleted
    // (that would erase recall records). Deactivate it instead.
    const usage: any = await db.execute(sql`
      SELECT
        (SELECT count(*) FROM public.inventory_lots WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.batches WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.production_orders WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.customer_orders WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.forecasts WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.quality_specs WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.boms WHERE tenant_id = ${tId}::uuid AND sku_id = ${target.id}::uuid)
      + (SELECT count(*) FROM public.bom_items bi JOIN public.boms b ON b.id = bi.bom_id
           WHERE b.tenant_id = ${tId}::uuid AND bi.component_sku_id = ${target.id}::uuid) AS refs
    `);
    const refs = Number(usage?.rows?.[0]?.refs || 0);
    if (refs > 0) {
      throw new ConflictError(`SKU ${target.skuCode} is used in ${refs} record(s) (lots, batches, orders, specs or BOMs). Deactivate it instead of deleting.`);
    }

    const [deleted] = await db.delete(skus).where(and(eq(skus.tenantId, tId), eq(skus.id, target.id))).returning({ id: skus.id, skuCode: skus.skuCode });
    if (!deleted) throw new NotFoundError(`SKU ${id} not found.`);
    return { ...deleted, message: "SKU deleted" };
  }

  private async detectCircularBomDependency(
    tenantId: string,
    finishedSkuId: string,
    componentSkuIds: string[]
  ): Promise<void> {
    if (componentSkuIds.some((cid) => cid === finishedSkuId)) {
      throw new BusinessRuleError("Circular BOM dependency detected: a product cannot consume itself.");
    }

    const tenantBoms = await db
      .select({ id: boms.id, skuId: boms.skuId })
      .from(boms)
      .where(eq(boms.tenantId, tenantId));
    if (tenantBoms.length === 0) return;

    const allItems = await db
      .select({ bomId: bomItems.bomId, componentSkuId: bomItems.componentSkuId })
      .from(bomItems);

    const bomToSku = new Map<string, string>(tenantBoms.map((b) => [b.id, b.skuId]));
    const skuToChildren = new Map<string, Set<string>>();
    for (const item of allItems) {
      const parentSku = bomToSku.get(item.bomId);
      if (!parentSku || !item.componentSkuId) continue;
      const set = skuToChildren.get(parentSku) || new Set<string>();
      set.add(item.componentSkuId);
      skuToChildren.set(parentSku, set);
    }

    const visited = new Set<string>();
    const queue = [...componentSkuIds];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === finishedSkuId) {
        throw new BusinessRuleError(
          "Circular BOM dependency detected: an ingredient indirectly references the finished product."
        );
      }
      if (visited.has(curr)) continue;
      visited.add(curr);
      const children = skuToChildren.get(curr);
      if (children) {
        for (const ch of children) queue.push(ch);
      }
    }
  }

  private async resolveIngredientSkus(
    tenantId: string,
    finishedSkuId: string,
    rawComponents: any[]
  ): Promise<Array<{
    componentSkuId: string;
    skuCode: string;
    name: string;
    quantity: number;
    uom: string;
    scrapPercentage: number;
    stage: string;
    standardCost: number;
    totalCost: number;
  }>> {
    if (!Array.isArray(rawComponents) || rawComponents.length === 0) {
      throw new ValidationError("At least one ingredient component is required.");
    }

    const tenantSkus = await db.select().from(skus).where(eq(skus.tenantId, tenantId));
    const skuById = new Map(tenantSkus.map((s) => [s.id, s]));
    const skuByCode = new Map(tenantSkus.map((s) => [s.skuCode.toLowerCase(), s]));
    const resolved: any[] = [];

    for (let i = 0; i < rawComponents.length; i++) {
      const comp = rawComponents[i];
      const rawRef = String(comp.skuId || comp.componentSkuId || comp.skuCode || "").trim();
      const matched =
        (isUuidValue(rawRef) ? skuById.get(rawRef) : undefined) ||
        (rawRef ? skuByCode.get(rawRef.toLowerCase()) : undefined) ||
        (comp.name ? tenantSkus.find((s) => s.name.toLowerCase() === String(comp.name).trim().toLowerCase()) : undefined);

      if (!matched) {
        throw new NotFoundError(
          "Ingredient SKU",
          `Ingredient #${i + 1} ("${comp.name || rawRef}") does not exist in Item Master. Register it in Item Master first.`
        );
      }

      const cat = (matched.category || "").toUpperCase();
      if (cat === "FINISHED_GOODS" || cat === "FINISHED_GOOD") {
        throw new BusinessRuleError(
          `SKU "${matched.skuCode}" (${matched.name}) is a Finished Good and cannot be used as a BOM ingredient.`
        );
      }

      const qty = Number(comp.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new ValidationError(`Ingredient "${matched.name}" quantity must be greater than 0.`);
      }

      const uom = String(comp.uom || matched.uom || "Kg").trim();
      const scrapPct = Math.max(0, Number(String(comp.scrapFactor ?? comp.scrapPercentage ?? 0).replace(/[^\d.]/g, "")) || 0);
      const standardCost = Number(matched.standardCost) || 0;
      const qtyInSkuUom = convertQtyBetweenUnits(qty, uom, matched.uom);
      const totalCost = Math.round(qtyInSkuUom * standardCost * 100) / 100;

      resolved.push({
        componentSkuId: matched.id,
        skuCode: matched.skuCode,
        name: matched.name,
        quantity: qty,
        uom,
        scrapPercentage: scrapPct,
        stage: comp.type || comp.stage || "MIXING",
        standardCost,
        totalCost,
      });
    }

    await this.detectCircularBomDependency(
      tenantId,
      finishedSkuId,
      resolved.map((r) => r.componentSkuId)
    );

    return resolved;
  }

  async listBoms(tenantId?: string) {
    try {
      const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
      const res = validTenant
        ? await db.execute(sql`
            SELECT
              b.id, b.tenant_id, COALESCE(b.bom_number, b.name, b.id::text) AS bom_number,
              b.name, b.version, b.batch_size, b.batch_uom, b.yield_percent,
              b.is_default, b.status, COALESCE(b.approval_status, 'Draft') AS approval_status,
              b.effective_date, b.created_by, b.created_at, b.updated_at,
              s.id AS sku_id, s.sku_code, s.name AS sku_name, s.uom AS sku_uom, s.plant_id AS sku_plant_id
            FROM public.boms b
            LEFT JOIN public.skus s ON b.sku_id = s.id
            WHERE b.tenant_id = ${validTenant}
            ORDER BY b.created_at DESC
          `)
        : await db.execute(sql`
            SELECT
              b.id, b.tenant_id, COALESCE(b.bom_number, b.name, b.id::text) AS bom_number,
              b.name, b.version, b.batch_size, b.batch_uom, b.yield_percent,
              b.is_default, b.status, COALESCE(b.approval_status, 'Draft') AS approval_status,
              b.effective_date, b.created_by, b.created_at, b.updated_at,
              s.id AS sku_id, s.sku_code, s.name AS sku_name, s.uom AS sku_uom, s.plant_id AS sku_plant_id
            FROM public.boms b
            LEFT JOIN public.skus s ON b.sku_id = s.id
            ORDER BY b.created_at DESC
          `);

      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      if (!rows || rows.length === 0) return [];

      const itemsRes = await db.execute(sql`
        SELECT
          bi.id, bi.bom_id, bi.component_sku_id, bi.quantity, bi.scrap_percentage, bi.uom, bi.sequence, bi.stage,
          COALESCE(s.name, bi.component_name) AS component_name,
          COALESCE(s.sku_code, bi.sku_code) AS sku_code,
          COALESCE(s.standard_cost, 0) AS standard_cost,
          COALESCE(s.uom, bi.uom) AS sku_uom
        FROM public.bom_items bi
        LEFT JOIN public.skus s ON bi.component_sku_id = s.id
        ORDER BY bi.sequence ASC
      `);
      const allItems = (itemsRes as any)?.rows || (Array.isArray(itemsRes) ? itemsRes : []);

      // Group versions by sku_id for version history
      const versionsBySku = new Map<string, any[]>();
      for (const r of rows) {
        if (!r.sku_id) continue;
        const list = versionsBySku.get(String(r.sku_id)) || [];
        list.push({
          id: String(r.id),
          bomNumber: r.bom_number,
          revision: r.version || "v1.0",
          status: r.approval_status || "Draft",
          createdBy: r.created_by || "System",
          date: r.created_at ? new Date(r.created_at).toISOString().substring(0, 10) : "",
          changes: `Batch ${Number(r.batch_size || 0).toLocaleString()} ${r.batch_uom || "Units"} (Yield ${Number(r.yield_percent || 0).toFixed(2)}%)`,
          approvedBy: r.approval_status === "Approved" ? "QA / Engineering" : "-",
        });
        versionsBySku.set(String(r.sku_id), list);
      }

      return rows.map((r: any) => {
        const bomItemsRows = allItems.filter((it: any) => String(it.bom_id) === String(r.id));
        const components = bomItemsRows.map((bi: any) => {
          const qty = Number(bi.quantity) || 0;
          const uom = bi.uom || "Kg";
          const stdCost = Number(bi.standard_cost) || 0;
          const normQty = convertQtyBetweenUnits(qty, uom, bi.sku_uom || uom);
          const totalCost = Math.round(normQty * stdCost * 100) / 100;
          return {
            id: String(bi.id),
            skuId: bi.component_sku_id ? String(bi.component_sku_id) : undefined,
            skuCode: bi.sku_code || "",
            name: bi.component_name || "Ingredient",
            quantity: qty,
            uom,
            standardCost: stdCost,
            totalCost,
            scrapFactor: `${bi.scrap_percentage || 0}%`,
            type: bi.stage || "MIXING",
          };
        });

        const totalMaterialCost = Math.round(components.reduce((sum: number, c: any) => sum + (c.totalCost || 0), 0) * 100) / 100;
        const batchSizeNum = Number(r.batch_size) || 0;
        const batchUom = r.batch_uom || r.sku_uom || "Kg";
        const yieldNum = Number(r.yield_percent) || 0;
        const statusDisplay = (r.status || "Draft").toUpperCase() === "ACTIVE" ? "Active" : (r.status || "Draft");

        return {
          id: String(r.id),
          bomId: String(r.id),
          bomNumber: r.bom_number,
          name: r.name || r.bom_number,
          skuId: r.sku_id ? String(r.sku_id) : "",
          plantId: r.sku_plant_id ? String(r.sku_plant_id) : "",
          finishedSkuId: r.sku_id ? String(r.sku_id) : "",
          finishedSkuCode: r.sku_code || "",
          finishedSkuName: r.sku_name || r.name || "Finished Product",
          revision: r.version || "v1.0",
          batchSizeNum,
          batchUom,
          batchSize: `${batchSizeNum.toLocaleString()} ${batchUom}`,
          expectedYieldPct: yieldNum,
          yieldTarget: `${yieldNum.toFixed(2)}%`,
          effectiveDate: r.effective_date ? new Date(r.effective_date).toISOString().substring(0, 10) : (r.created_at ? new Date(r.created_at).toISOString().substring(0, 10) : ""),
          status: statusDisplay,
          approvalStatus: r.approval_status || "Draft",
          isDefault: Boolean(r.is_default),
          totalMaterialCost,
          createdBy: r.created_by || "System",
          lastUpdated: r.updated_at ? new Date(r.updated_at).toISOString().substring(0, 10) : "",
          components,
          revisionHistory: versionsBySku.get(String(r.sku_id)) || [],
        };
      });
    } catch (err: any) {
      console.warn("DB listBoms error:", err.message);
      return [];
    }
  }

  async getBomById(tenantId: string, id: string) {
    const list = await this.listBoms(tenantId);
    const found = list.find((b: any) => b.id === id || b.bomId === id || b.bomNumber === id);
    if (!found) throw new NotFoundError("BOM Recipe");
    return found;
  }

  async createBom(tenantId: string | undefined, input: any) {
    // No fallback to another company: the caller's tenant is required.
    const resolvedTenantId: string | undefined = requireTenantId(tenantId);
    if (!resolvedTenantId) throw new ValidationError("Tenant context is required to create a BOM.");

    // 1. Validate Finished Product SKU strictly (must exist in Item Master)
    const rawSku = String(input.finishedSkuId || input.skuId || input.finishedSkuCode || "").trim();
    if (!rawSku) throw new ValidationError("Finished Product SKU is required.");

    const skuMatchCond = isUuidValue(rawSku)
      ? and(eq(skus.tenantId, resolvedTenantId), eq(skus.id, rawSku))
      : and(eq(skus.tenantId, resolvedTenantId), or(eq(skus.skuCode, rawSku), ilike(skus.name, rawSku)));
    const [finishedSku] = await db.select().from(skus).where(skuMatchCond).limit(1);
    if (!finishedSku) {
      throw new NotFoundError("Finished Product SKU", `Finished Product "${rawSku}" not found in Item Master.`);
    }

    const fgCat = (finishedSku.category || "").toUpperCase();
    if (["RAW_MATERIAL", "PACKAGING"].includes(fgCat)) {
      throw new BusinessRuleError(`SKU "${finishedSku.skuCode}" (${finishedSku.category}) is not a Finished Good.`);
    }

    // 2. Validate Ingredients strictly against existing Item Master & check circular dependencies
    const resolvedComponents = await this.resolveIngredientSkus(
      resolvedTenantId,
      finishedSku.id,
      input.components || []
    );

    // 3. Batch size, UOM, and Yield % = (Expected Output / Normalized Total Input) * 100
    const batchSizeNum = Number(String(input.batchSizeNum ?? input.batchSize ?? "").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(batchSizeNum) || batchSizeNum <= 0) {
      throw new ValidationError("Batch Size must be a positive number.");
    }
    const batchUom = String(
      input.batchUom ||
      (String(input.batchSize || "").replace(/[\d,.\s]/g, "").trim()) ||
      finishedSku.uom ||
      "Kg"
    ).trim();

    const calculatedYield = calculateNormalizedYieldPercent(batchSizeNum, batchUom, resolvedComponents);
    const rawYieldInput = input.expectedYieldPct ?? input.yieldPercent ?? input.yieldTarget;
    const parsedYield = rawYieldInput !== undefined && rawYieldInput !== ""
      ? Number(String(rawYieldInput).replace(/[^\d.]/g, ""))
      : calculatedYield;
    const yieldNum = Number.isFinite(parsedYield) && parsedYield > 0 ? Math.min(100, Math.round(parsedYield * 100) / 100) : calculatedYield;

    // 4. Auto-generate BOM Number and Version
    const existingBoms = await db
      .select({ id: boms.id, version: boms.version, bomNumber: boms.bomNumber })
      .from(boms)
      .where(and(eq(boms.tenantId, resolvedTenantId), eq(boms.skuId, finishedSku.id)));

    const maxVer = existingBoms.reduce((max, b) => {
      const m = String(b.version || "").match(/(\d+)/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const version = String(input.revision || input.version || `v${maxVer + 1}.0`).trim();
    const cleanSkuCode = finishedSku.skuCode.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
    const bomNumber = String(input.bomNumber || `BOM-${cleanSkuCode}-${version.toUpperCase().replace(/[^A-Z0-9]/g, "")}`).trim();

    const approvalStatus = input.approvalStatus || (input.status === "Active" ? "Approved" : "Draft");
    const status = input.status || (approvalStatus === "Approved" ? "Active" : "Draft");
    const isDefault = approvalStatus === "Approved";
    const effectiveDate = input.effectiveDate ? new Date(input.effectiveDate) : new Date();
    const createdBy = input.createdBy || null;

    const [inserted] = await db.insert(boms).values({
      tenantId: resolvedTenantId,
      skuId: finishedSku.id,
      bomNumber,
      name: finishedSku.name,
      version,
      batchSize: batchSizeNum.toFixed(2),
      batchUom,
      yieldPercent: yieldNum.toFixed(2),
      status,
      approvalStatus,
      effectiveDate,
      createdBy,
      isDefault,
    }).returning();

    for (let i = 0; i < resolvedComponents.length; i++) {
      const comp = resolvedComponents[i];
      await db.insert(bomItems).values({
        bomId: inserted.id,
        componentSkuId: comp.componentSkuId,
        componentName: comp.name,
        skuCode: comp.skuCode,
        quantity: String(comp.quantity),
        scrapPercentage: String(comp.scrapPercentage),
        uom: comp.uom,
        sequence: i + 1,
        stage: comp.stage,
      });
    }

    return await this.getBomById(resolvedTenantId, inserted.id);
  }

  async updateBom(tenantId: string | undefined, id: string, input: any) {
    const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
    const isUuid = isUuidValue(id);
    const idCond = isUuid ? eq(boms.id, id) : or(eq(boms.bomNumber, id), eq(boms.name, id));
    const whereCond = validTenant ? and(eq(boms.tenantId, validTenant), idCond) : idCond;

    const [foundBom] = await db.select().from(boms).where(whereCond).limit(1);
    if (!foundBom) throw new NotFoundError("BOM Recipe");

    const hasRecipeEdits =
      input.components !== undefined ||
      input.batchSize !== undefined ||
      input.batchSizeNum !== undefined ||
      input.batchUom !== undefined ||
      input.yieldTarget !== undefined ||
      input.yieldPercent !== undefined ||
      input.expectedYieldPct !== undefined ||
      input.effectiveDate !== undefined ||
      input.finishedSkuId !== undefined;

    if (foundBom.approvalStatus === "Approved" && hasRecipeEdits) {
      throw new BusinessRuleError(
        `BOM ${foundBom.bomNumber || foundBom.id} (${foundBom.version}) is Approved and cannot be modified directly. Create a new BOM version instead.`
      );
    }

    const updates: any = { updatedAt: new Date() };
    if (input.bomNumber) updates.bomNumber = String(input.bomNumber).trim();
    if (input.revision || input.version) updates.version = String(input.revision || input.version).trim();
    if (input.effectiveDate) updates.effectiveDate = new Date(input.effectiveDate);

    if (input.batchSizeNum !== undefined || input.batchSize !== undefined) {
      const bSize = Number(String(input.batchSizeNum ?? input.batchSize).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(bSize) || bSize <= 0) throw new ValidationError("Batch Size must be a positive number.");
      updates.batchSize = bSize.toFixed(2);
    }
    if (input.batchUom) updates.batchUom = String(input.batchUom).trim();

    if (input.expectedYieldPct !== undefined || input.yieldPercent !== undefined || input.yieldTarget !== undefined) {
      const y = Number(String(input.expectedYieldPct ?? input.yieldPercent ?? input.yieldTarget).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(y) || y <= 0 || y > 100) throw new ValidationError("Expected Yield % must be between 0 and 100.");
      updates.yieldPercent = y.toFixed(2);
    }

    if (input.status) updates.status = input.status;
    if (input.approvalStatus) {
      updates.approvalStatus = input.approvalStatus;
      if (input.approvalStatus === "Approved") {
        updates.isDefault = true;
        if (!input.status) updates.status = "Active";
      } else if (input.approvalStatus === "Draft" || input.approvalStatus === "Rejected") {
        updates.isDefault = false;
      }
    }

    if (Array.isArray(input.components)) {
      const resolvedComponents = await this.resolveIngredientSkus(
        foundBom.tenantId,
        foundBom.skuId,
        input.components
      );
      await db.delete(bomItems).where(eq(bomItems.bomId, foundBom.id));
      for (let i = 0; i < resolvedComponents.length; i++) {
        const comp = resolvedComponents[i];
        await db.insert(bomItems).values({
          bomId: foundBom.id,
          componentSkuId: comp.componentSkuId,
          componentName: comp.name,
          skuCode: comp.skuCode,
          quantity: String(comp.quantity),
          scrapPercentage: String(comp.scrapPercentage),
          uom: comp.uom,
          sequence: i + 1,
          stage: comp.stage,
        });
      }
    }

    await db.update(boms).set(updates).where(and(eq(boms.id, foundBom.id), eq(boms.tenantId, foundBom.tenantId)));
    return await this.getBomById(foundBom.tenantId, foundBom.id);
  }

  async deleteBom(tenantId: string | undefined, id: string) {
    const validTenant = isUuidValue(tenantId) ? tenantId : undefined;
    const isUuid = isUuidValue(id);
    const idCond = isUuid ? eq(boms.id, id) : or(eq(boms.bomNumber, id), eq(boms.name, id));
    const whereCond = validTenant ? and(eq(boms.tenantId, validTenant), idCond) : idCond;

    const [foundBom] = await db.select().from(boms).where(whereCond).limit(1);
    if (!foundBom) throw new NotFoundError("BOM Recipe");
    if (foundBom.approvalStatus === "Approved") {
      throw new BusinessRuleError("Approved BOMs cannot be deleted to preserve historical audit records.");
    }

    await db.delete(bomItems).where(eq(bomItems.bomId, foundBom.id));
    await db.delete(boms).where(validTenant ? and(eq(boms.id, foundBom.id), eq(boms.tenantId, validTenant)) : eq(boms.id, foundBom.id));
    return { id: foundBom.id, message: "BOM deleted from public.boms" };
  }

  async listAssetTypes(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT id, name, code, description, created_at
        FROM public.asset_types
        ORDER BY name ASC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((r: any) => ({
        id: String(r.id),
        name: r.name,
        code: r.code || "",
        description: r.description || "",
        createdAt: r.created_at
      }));
    } catch (e: any) {
      console.warn("DB listAssetTypes error:", e.message);
      return [];
    }
  }

  async createAssetType(tenantId: string | undefined, input: any) {
    try {
      const name = String(input.name || "").trim();
      if (!name) {
        throw new Error("Asset type name is required");
      }
      const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
      const description = input.description || "";
      const res = await db.execute(sql`
        INSERT INTO public.asset_types (name, code, description, created_at, updated_at)
        VALUES (${name}, ${code}, ${description}, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, updated_at = NOW()
        RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      return {
        id: String(row?.id || ""),
        name: row?.name || name,
        code: row?.code || code,
        description: row?.description || description,
        createdAt: row?.created_at || new Date().toISOString()
      };
    } catch (err: any) {
      console.warn("DB createAssetType error:", err.message);
      throw err;
    }
  }

  async updateAssetType(tenantId: string | undefined, id: string, input: any) {
    try {
      const name = String(input.name || "").trim();
      if (!name) {
        throw new Error("Asset type name is required");
      }
      const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
      const description = input.description || "";
      const res = await db.execute(sql`
        UPDATE public.asset_types
        SET name = ${name}, code = ${code}, description = ${description}, updated_at = NOW()
        WHERE id::text = ${id} OR code = ${id}
        RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      return {
        id: String(row?.id || id),
        name: row?.name || name,
        code: row?.code || code,
        description: row?.description || description,
        createdAt: row?.created_at,
        updatedAt: row?.updated_at || new Date().toISOString()
      };
    } catch (err: any) {
      console.warn("DB updateAssetType error:", err.message);
      throw err;
    }
  }

  async deleteAssetType(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.asset_types WHERE id::text = ${id} OR code = ${id} OR name = ${id}`);
      return { id, message: "Asset type deleted successfully" };
    } catch (err: any) {
      console.warn("DB deleteAssetType error:", err.message);
      throw err;
    }
  }

  async listCriticalityLevels(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT id, name, code, description, created_at
        FROM public.criticality_levels
        ORDER BY name ASC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((r: any) => ({
        id: String(r.id),
        name: r.name,
        code: r.code || "",
        description: r.description || "",
        createdAt: r.created_at
      }));
    } catch (e: any) {
      console.warn("DB listCriticalityLevels error:", e.message);
      return [];
    }
  }

  async createCriticalityLevel(tenantId: string | undefined, input: any) {
    try {
      const name = String(input.name || "").trim();
      if (!name) {
        throw new Error("Criticality rating name is required");
      }
      const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
      const description = input.description || "";
      const res = await db.execute(sql`
        INSERT INTO public.criticality_levels (name, code, description, created_at, updated_at)
        VALUES (${name}, ${code}, ${description}, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, updated_at = NOW()
        RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      return {
        id: String(row?.id || ""),
        name: row?.name || name,
        code: row?.code || code,
        description: row?.description || description,
        createdAt: row?.created_at || new Date().toISOString()
      };
    } catch (err: any) {
      console.warn("DB createCriticalityLevel error:", err.message);
      throw err;
    }
  }

  async deleteCriticalityLevel(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.criticality_levels WHERE id::text = ${id} OR code = ${id} OR name = ${id}`);
      return { id, message: "Criticality level deleted successfully" };
    } catch (err: any) {
      console.warn("DB deleteCriticalityLevel error:", err.message);
      throw err;
    }
  }

  async listAssets(tenantId: string | undefined, plantId?: string) {
    try {
      const tId = requireTenantId(tenantId);
      const isUuid = plantId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId);
      let rows: any[];
      if (isUuid) {
        rows = await db.select().from(assets).where(and(eq(assets.tenantId, tId), or(eq(assets.plantId, plantId), isNull(assets.plantId)))).orderBy(desc(assets.createdAt));
      } else {
        rows = await db.select().from(assets).where(eq(assets.tenantId, tId)).orderBy(desc(assets.createdAt));
      }

      if (!rows || rows.length === 0) {
        rows = await db.select().from(assets).orderBy(desc(assets.createdAt));
      }

      const linesList = await db.select({ id: productionLines.id, name: productionLines.name, code: productionLines.code }).from(productionLines);
      const lineMap = new Map<string, string>();
      linesList.forEach(l => {
        lineMap.set(l.id, l.name);
      });

      const plantsList = await db.select({ id: plants.id, name: plants.name, code: plants.code }).from(plants);
      const plantMap = new Map<string, string>();
      plantsList.forEach(p => {
        plantMap.set(p.id, p.name);
      });

      return rows.map((r) => {
        const plantName = r.plantName || (r.plantId && plantMap.get(r.plantId)) || "Plant 1 - Meat Processing & Smokehouse Facility";
        const lineName = r.lineName || (r.lineId && lineMap.get(r.lineId)) || "Line 1 - Smokehouse & Grinder Line";
        const rawStatus = (r.status || "Operational").trim();
        const formattedStatus = rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase();
        const rawCrit = (r.criticalLevel || r.criticality || "Medium").replace(/^CRITICAL_/i, "").replace(/_P[1-3]$/i, "");
        const criticality = rawCrit.charAt(0).toUpperCase() + rawCrit.slice(1).toLowerCase();

        return {
          id: r.assetCode || r.id,
          assetId: r.assetCode || `AST-${String(r.id).substring(0, 4)}`,
          assetCode: r.assetCode,
          dbId: r.id,
          name: r.name,
          type: r.type || r.modelNumber || "Packaging & Bottling",
          department: r.department || "Packaging",
          plant: plantName,
          plantId: r.plantId ? String(r.plantId) : "",
          line: lineName,
          lineId: r.lineId ? String(r.lineId) : null,
          location: r.location || "—",
          status: formattedStatus,
          health: Number(r.healthPercent) ?? 100,
          healthScore: Number(r.healthPercent) ?? 100,
          criticality: criticality || "Medium",
          mtbf: Number(r.mtbfHours) || 0,
          mttr: Number(r.mttrHours) || 0,
          vibration: null,
          temperature: null,
          manufacturer: r.manufacturer || "",
          model: r.modelNumber || null,
          serialNumber: r.serialNumber || (r.assetCode ? `SN-${r.assetCode}` : null),
          nameplatePower: r.nameplatePower || null,
          ratedSpeed: r.ratedSpeed || null,
          warrantyExpiry: r.warrantyExpiry || null,
          runtimeHours: r.operatingHours || null,
          operatingHours: r.operatingHours || null,
          commissionDate: r.installDate ? new Date(r.installDate).toISOString().substring(0, 10) : null,
          installedDate: r.installDate ? new Date(r.installDate).toISOString().substring(0, 10) : null,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        };
      });
    } catch (err: any) {
      console.error("listAssets error:", err.message);
      return [];
    }
  }

  async createAsset(tenantId: string | undefined, input: any) {
    const tId = requireTenantId(tenantId);
    let plantId = input.plantId;
    let resolvedPlantName = input.plant ? String(input.plant).trim() : null;
    if (!plantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId)) {
      if (resolvedPlantName) {
        const matchedPlant = await db
          .select({ id: plants.id, name: plants.name })
          .from(plants)
          .where(and(eq(plants.tenantId, tId), or(eq(plants.code, resolvedPlantName), ilike(plants.name, `%${resolvedPlantName}%`))))
          .limit(1);
        if (matchedPlant[0]) {
          plantId = matchedPlant[0].id;
          resolvedPlantName = matchedPlant[0].name;
        }
      }
      if (!plantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId)) {
        const p = await db.select({ id: plants.id, name: plants.name }).from(plants).where(eq(plants.tenantId, tId)).limit(1);
        plantId = requirePlantRef(p[0]?.id);
        if (!resolvedPlantName && p[0]?.name) resolvedPlantName = p[0].name;
      }
    }

    let lineId = input.lineId || null;
    let resolvedLineName = input.line ? String(input.line).trim() : null;
    const rawLineLookup = lineId || resolvedLineName;
    if (rawLineLookup && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawLineLookup)) {
      const pl = await db
        .select({ id: productionLines.id, name: productionLines.name })
        .from(productionLines)
        .where(and(eq(productionLines.tenantId, tId), or(eq(productionLines.name, rawLineLookup), eq(productionLines.code, rawLineLookup), ilike(productionLines.name, `%${rawLineLookup}%`))))
        .limit(1);
      lineId = pl[0]?.id || null;
      if (pl[0]?.name && !resolvedLineName) resolvedLineName = pl[0].name;
    }

    // Preserve explicit custom Asset IDs; auto-generate only if blank or generic placeholder
    let assetCode = input.assetCode || input.assetId || input.id;
    const cleanedCode = assetCode ? String(assetCode).trim().toUpperCase() : "";
    const isBlankOrPlaceholder = !cleanedCode || /^ASSET-\d+$/i.test(cleanedCode);
    let needsAutoCode = isBlankOrPlaceholder;
    if (!needsAutoCode) {
      const existingCheck = await db.select({ id: assets.id }).from(assets).where(and(eq(assets.tenantId, tId), eq(assets.assetCode, cleanedCode))).limit(1);
      if (existingCheck[0]) {
        assetCode = cleanedCode;
      } else {
        assetCode = cleanedCode;
      }
    }
    if (needsAutoCode) {
      try {
        const existingRes = await db.execute(sql`SELECT asset_code FROM public.assets WHERE tenant_id = ${tId}::uuid`);
        const rows = ((existingRes as any)?.rows || (Array.isArray(existingRes) ? existingRes : []));
        let maxNum = 0;
        for (const r of rows) {
          const match = String(r.asset_code || "").match(/^AST-(\d+)$/i);
          if (match) {
            const n = parseInt(match[1], 10);
            if (n > maxNum) maxNum = n;
          }
        }
        assetCode = `AST-${String(maxNum + 1).padStart(3, "0")}`;
      } catch {
        assetCode = `AST-${Date.now().toString().slice(-4)}`;
      }
    }

    const name = String(input.name || "Unnamed Machine").trim();
    const assetType = input.type ? String(input.type).trim() : null;
    const status = String(input.status || "OPERATIONAL").toUpperCase();
    const healthPercent = Number(input.health ?? input.healthPercent) || 98;
    const criticalLevel = String(input.criticality || input.criticalLevel || "IMPORTANT_P2");
    const mtbfHours = String(input.mtbf || input.mtbfHours || "400.0");
    const mttrHours = String(input.mttr || input.mttrHours || "1.5");
    const manufacturer = input.manufacturer ? String(input.manufacturer).trim() : null;
    const modelNumber = String(input.model || input.modelNumber || input.type || "Packaging & Bottling").trim();
    const location = input.location ? String(input.location).trim() : null;
    const serialNumber = input.serialNumber ? String(input.serialNumber).trim() : `SN-${assetCode}`;
    const nameplatePower = input.nameplatePower ? String(input.nameplatePower).trim() : null;
    const ratedSpeed = input.ratedSpeed ? String(input.ratedSpeed).trim() : null;
    const warrantyExpiry = input.warrantyExpiry ? String(input.warrantyExpiry).trim() : null;
    const operatingHours = input.operatingHours != null || input.runtimeHours != null ? Number(input.operatingHours ?? input.runtimeHours) : null;

    const [inserted] = await db.insert(assets).values({
      tenantId: tId,
      plantId,
      lineId: lineId || null,
      assetId: assetCode,
      assetCode,
      name,
      type: assetType,
      lineName: resolvedLineName,
      plantName: resolvedPlantName,
      criticality: input.criticality ? String(input.criticality).trim() : null,
      criticalLevel,
      status,
      healthPercent,
      mtbfHours,
      mttrHours,
      manufacturer,
      modelNumber,
      location,
      serialNumber,
      nameplatePower,
      ratedSpeed,
      warrantyExpiry,
      operatingHours: Number.isFinite(operatingHours as number) ? operatingHours : null,
      installDate: (input.commissionDate || input.installedDate) ? new Date(input.commissionDate || input.installedDate) : new Date(),
      lastServiceDate: new Date(),
    }).returning();

    return {
      id: inserted.assetCode,
      assetId: inserted.assetCode,
      assetCode: inserted.assetCode,
      dbId: inserted.id,
      name: inserted.name,
      type: inserted.type || inserted.modelNumber,
      department: input.department || "Packaging",
      plant: inserted.plantName || resolvedPlantName || "Plant 1 - Meat Processing & Smokehouse Facility",
      plantId,
      line: inserted.lineName || resolvedLineName || "Line 1 - Smokehouse & Grinder Line",
      lineId,
      location: inserted.location || "—",
      status: input.status || "Operational",
      health: inserted.healthPercent,
      healthScore: inserted.healthPercent,
      criticality: input.criticality || "Medium",
      mtbf: Number(inserted.mtbfHours),
      mttr: Number(inserted.mttrHours),
      vibration: null,
      temperature: null,
      manufacturer: inserted.manufacturer || "",
      model: inserted.modelNumber,
      serialNumber: inserted.serialNumber || `SN-${inserted.assetCode}`,
      nameplatePower: inserted.nameplatePower || null,
      ratedSpeed: inserted.ratedSpeed || null,
      warrantyExpiry: inserted.warrantyExpiry || null,
      runtimeHours: inserted.operatingHours ?? null,
      operatingHours: inserted.operatingHours ?? null,
      commissionDate: inserted.installDate ? new Date(inserted.installDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
      installedDate: inserted.installDate ? new Date(inserted.installDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
      createdAt: inserted.createdAt,
    };
  }

  async updateAsset(tenantId: string | undefined, id: string, input: any) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const condition = isUuid
      ? or(eq(assets.id, id), eq(assets.assetCode, id))
      : eq(assets.assetCode, id);

    let existing = await db.select().from(assets).where(condition);
    if (!existing[0]) {
      const fallback = await db.select().from(assets).where(or(ilike(assets.assetCode, id), ilike(assets.name, id)));
      if (!fallback[0]) {
        throw new NotFoundError(`Asset not found: ${id}`);
      }
      existing = fallback;
    }

    const target = existing[0];
    const updateData: any = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) updateData.name = String(input.name).trim();
    if (input.assetCode !== undefined || input.newId !== undefined) {
      updateData.assetCode = String(input.assetCode || input.newId).trim();
    }
    if (input.status !== undefined) updateData.status = String(input.status).toUpperCase();
    if (input.health !== undefined || input.healthPercent !== undefined) {
      updateData.healthPercent = Number(input.health ?? input.healthPercent);
    }
    if (input.criticality !== undefined || input.criticalLevel !== undefined) {
      updateData.criticalLevel = String(input.criticality || input.criticalLevel);
    }
    if (input.manufacturer !== undefined) updateData.manufacturer = input.manufacturer ? String(input.manufacturer).trim() : null;
    if (input.model !== undefined || input.modelNumber !== undefined || input.type !== undefined) {
      const m = input.model ?? input.modelNumber ?? input.type;
      updateData.modelNumber = m ? String(m).trim() : null;
    }
    if (input.mtbf !== undefined || input.mtbfHours !== undefined) {
      updateData.mtbfHours = String(input.mtbf || input.mtbfHours);
    }
    if (input.mttr !== undefined || input.mttrHours !== undefined) {
      updateData.mttrHours = String(input.mttr || input.mttrHours);
    }
    if (input.line !== undefined || input.lineId !== undefined) {
      const lineVal = String(input.lineId || input.line).trim();
      const isLineUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lineVal);
      if (isLineUuid) {
        updateData.lineId = lineVal;
      } else {
        const [foundLine] = await db
          .select({ id: productionLines.id })
          .from(productionLines)
          .where(or(eq(productionLines.code, lineVal), ilike(productionLines.name, `%${lineVal}%`)))
          .limit(1);
        if (foundLine) updateData.lineId = foundLine.id;
      }
    }
    if (input.location !== undefined) updateData.location = input.location ? String(input.location).trim() : null;
    if (input.serialNumber !== undefined) updateData.serialNumber = input.serialNumber ? String(input.serialNumber).trim() : null;
    if (input.nameplatePower !== undefined) updateData.nameplatePower = input.nameplatePower ? String(input.nameplatePower).trim() : null;
    if (input.ratedSpeed !== undefined) updateData.ratedSpeed = input.ratedSpeed ? String(input.ratedSpeed).trim() : null;
    if (input.warrantyExpiry !== undefined) updateData.warrantyExpiry = input.warrantyExpiry ? String(input.warrantyExpiry).trim() : null;
    if (input.operatingHours !== undefined || input.runtimeHours !== undefined) {
      const h = input.operatingHours ?? input.runtimeHours;
      updateData.operatingHours = h != null && h !== "" && h !== "null" ? Number(h) : null;
    }
    if (input.commissionDate !== undefined || input.installDate !== undefined || input.installedDate !== undefined) {
      const d = input.commissionDate ?? input.installDate ?? input.installedDate;
      updateData.installDate = d && d !== "null" && d !== "" ? new Date(d) : null;
    }

    const [updated] = await db.update(assets).set(updateData).where(and(eq(assets.id, target.id), eq(assets.tenantId, requireTenantId(tenantId)))).returning();

    return {
      id: updated.assetCode,
      assetId: updated.assetCode,
      assetCode: updated.assetCode,
      dbId: updated.id,
      name: updated.name,
      type: updated.modelNumber || updated.name,
      department: input.department || "Packaging",
      line: input.line || "Line 1 (Aseptic Bottling)",
      location: updated.location || "Bay 4A",
      status: input.status || (updated.status ? updated.status.charAt(0).toUpperCase() + updated.status.slice(1).toLowerCase() : "Operational"),
      health: updated.healthPercent,
      healthScore: updated.healthPercent,
      criticality: input.criticality || (updated.criticalLevel ? updated.criticalLevel.replace(/^CRITICAL_/i, "").replace(/_P[1-3]$/i, "") : "Medium"),
      mtbf: Number(updated.mtbfHours) || 0,
      mttr: Number(updated.mttrHours) || 0,
      vibration: null,
      temperature: null,
      manufacturer: updated.manufacturer || null,
      model: updated.modelNumber || null,
      serialNumber: updated.serialNumber || (updated.assetCode ? `SN-${updated.assetCode}` : null),
      nameplatePower: updated.nameplatePower || null,
      ratedSpeed: updated.ratedSpeed || null,
      warrantyExpiry: updated.warrantyExpiry || null,
      runtimeHours: updated.operatingHours || null,
      operatingHours: updated.operatingHours || null,
      commissionDate: updated.installDate ? new Date(updated.installDate).toISOString().substring(0, 10) : null,
      installedDate: updated.installDate ? new Date(updated.installDate).toISOString().substring(0, 10) : null,
      updatedAt: updated.updatedAt,
    };
  }

  async deleteAsset(tenantId: string | undefined, id: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const condition = isUuid
      ? or(eq(assets.id, id), eq(assets.assetCode, id))
      : eq(assets.assetCode, id);

    const tId = requireTenantId(tenantId);
    let existing = await db.select().from(assets).where(and(eq(assets.tenantId, tId), condition));
    if (!existing[0]) {
      const fallback = await db.select().from(assets).where(or(ilike(assets.assetCode, id), ilike(assets.name, id)));
      if (!fallback[0]) {
        throw new NotFoundError(`Asset not found: ${id}`);
      }
      existing = fallback;
    }

    const target = existing[0];
    await db.delete(assets).where(and(eq(assets.id, target.id), eq(assets.tenantId, requireTenantId(tenantId))));

    return {
      success: true,
      id: target.assetCode,
      dbId: target.id,
      message: `Asset ${target.assetCode} (${target.name}) deleted successfully`,
    };
  }

  async listStaff(tenantId: string | undefined, plantId?: string) {
    try {
      let query = sql`SELECT * FROM public.staff`;
      if (plantId && plantId !== "ALL") {
        const isUuid = plantId.length === 36 && plantId.includes("-");
        if (isUuid) {
          query = sql`SELECT * FROM public.staff WHERE (plant_id IS NULL OR plant_id = ${plantId}::uuid)`;
        } else {
          query = sql`
            SELECT * FROM public.staff
            WHERE plant_id IS NULL
               OR plant_id::text = ${plantId}
               OR plant_id IN (SELECT id FROM public.plants WHERE code = ${plantId} OR id::text = ${plantId})
               OR NOT EXISTS (SELECT 1 FROM public.plants WHERE id::text = ${plantId})
          `;
        }
      }
      query = sql`${query} ORDER BY created_at DESC`;
      const res = await db.execute(query);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((s: any) => ({
        id: String(s.id),
        employeeId: s.employee_code || `EMP-${String(s.id).substring(0, 4)}`,
        name: s.name,
        email: s.email || "",
        role: s.role || s.designation || "Staff Member",
        designation: s.designation || s.role || "Staff Member",
        department: s.department || "Production",
        plantId: s.plant_id ? String(s.plant_id) : "",
        skillLevel: s.skill_level || "Level 2 (Autonomous Operator)",
        skills: Array.isArray(s.skills) ? s.skills : [],
        certifications: Array.isArray(s.certifications) ? s.certifications : [],
        phone: s.phone || "",
        status: s.status || (s.is_available ? "Active" : "Inactive"),
        isAvailable: s.is_available ?? true,
        createdAt: s.created_at,
      }));
    } catch (err: any) {
      console.warn("DB listStaff error:", err.message);
      return [];
    }
  }

  async createStaff(tenantId: string | undefined, input: any) {
    try {
      // No fallback to another company: the caller's tenant is required.
      const resolvedTenantId = requireTenantId(tenantId);

      // Auto-increment code: EMP-001, EMP-002, EMP-003...
      let code = input.employeeCode || input.employeeId;
      const isAutoFormat = !code || code.startsWith("EMP-00") || code.startsWith("EMP-");
      if (isAutoFormat) {
        const existingRes = await db.execute(sql`SELECT employee_code FROM public.staff`);
        const rows = ((existingRes as any)?.rows || (Array.isArray(existingRes) ? existingRes : []));
        let maxNum = 0;
        for (const r of rows) {
          const match = String(r.employee_code || "").match(/^EMP-(\d+)$/i);
          if (match) {
            const n = parseInt(match[1], 10);
            if (n > maxNum) maxNum = n;
          }
        }
        code = `EMP-${String(maxNum + 1).padStart(3, '0')}`;
      } else {
        code = String(code).trim().toUpperCase();
      }

      const name = String(input.name || "Staff Member").trim();
      const designation = input.designation || input.role || "Shift Supervisor";
      const role = input.role || designation;
      const department = input.department || "Production";
      const skillLevel = input.skillLevel || "Level 2 (Autonomous Operator)";
      const email = input.email || `${name.toLowerCase().replace(/\s+/g, ".")}@flowstate.io`;
      const phone = input.phone || "";
      let plantId = (input.plantId && input.plantId.length === 36 && input.plantId.includes("-")) ? input.plantId : null;
      if (!plantId) {
        const [p] = await db.select({ id: plants.id }).from(plants).limit(1);
        plantId = p?.id || null;
      }
      const skills = JSON.stringify(Array.isArray(input.skills) ? input.skills : []);
      const certs = JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []);
      const status = input.status || "Active";

      const res = await db.execute(sql`
        INSERT INTO public.staff (
          tenant_id, plant_id, employee_code, name, designation, role, department, skill_level, email, phone, skills, certifications, is_available, status, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${plantId}, ${code}, ${name}, ${designation}, ${role}, ${department}, ${skillLevel}, ${email}, ${phone}, ${skills}::jsonb, ${certs}::jsonb, true, ${status}, NOW()
        ) RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      const newId = row?.id ? String(row.id) : `EMP-${Date.now().toString().slice(-4)}`;
      return {
        id: newId,
        employeeId: code,
        name,
        role,
        designation,
        department,
        skillLevel,
        skills: Array.isArray(input.skills) ? input.skills : [],
        certifications: Array.isArray(input.certifications) ? input.certifications : [],
        email,
        phone,
        plantId: input.plantId || "",
        status,
      };
    } catch (err: any) {
      console.warn("DB createStaff error:", err.message);
      throw err;
    }
  }

  async updateStaff(tenantId: string | undefined, id: string, input: any) {
    try {
      const skills = JSON.stringify(Array.isArray(input.skills) ? input.skills : []);
      const certs = JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []);
      const isUuid = id && id.length === 36 && id.includes("-");
      const condition = isUuid ? sql`id::text = ${id}` : sql`employee_code = ${id}`;

      await db.execute(sql`
        UPDATE public.staff
        SET
          name = COALESCE(${input.name || null}, name),
          designation = COALESCE(${input.designation || input.role || null}, designation),
          role = COALESCE(${input.role || input.designation || null}, role),
          department = COALESCE(${input.department || null}, department),
          skill_level = COALESCE(${input.skillLevel || null}, skill_level),
          email = COALESCE(${input.email || null}, email),
          phone = COALESCE(${input.phone || null}, phone),
          skills = ${skills}::jsonb,
          certifications = ${certs}::jsonb,
          status = COALESCE(${input.status || null}, status)
        WHERE (${condition}) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { id, ...input };
    } catch (err: any) {
      console.error("DB updateStaff error:", err.message);
      throw err;
    }
  }

  async deleteStaff(tenantId: string | undefined, id: string) {
    try {
      const isUuid = id && id.length === 36 && id.includes("-");
      const condition = isUuid ? sql`id::text = ${id}` : sql`employee_code = ${id}`;
      await db.execute(sql`DELETE FROM public.staff WHERE (${condition}) AND tenant_id = ${requireTenantId(tenantId)}::uuid`);
      return { id, message: "Staff member deleted" };
    } catch (err: any) {
      console.error("DB deleteStaff error:", err.message);
      throw err;
    }
  }

  async listQualitySpecs(tenantId?: string, skuIdFilter?: string) {
    try {
      const dbRows = await db.execute(sql`
        SELECT
          qs.id,
          qs.tenant_id,
          qs.sku_id,
          COALESCE(qs.parameter_name, 'Quality Parameter') AS parameter_name,
          COALESCE(qs.target_value, 0) AS target_value,
          COALESCE(qs.min_tolerance, 0) AS min_tolerance,
          COALESCE(qs.max_tolerance, 0) AS max_tolerance,
          COALESCE(qs.uom, '') AS uom,
          COALESCE(qs.is_ccp, false) AS is_ccp,
          COALESCE(qs.criticality, 'Quality Spec') AS criticality,
          COALESCE(qs.approval_status, 'Approved') AS approval_status,
          COALESCE(qs.revision, 'R1') AS revision,
          qs.created_at,
          s.sku_code,
          s.name AS sku_name
        FROM public.quality_specs qs
        LEFT JOIN public.skus s ON s.id = qs.sku_id
        ORDER BY qs.created_at DESC
      `);
      const rows = (dbRows as any)?.rows || (Array.isArray(dbRows) ? dbRows : []);
      return rows.map((r: any) => ({
        id: String(r.id),
        specId: String(r.id).slice(-8),
        skuId: r.sku_id ? String(r.sku_id) : "",
        skuCode: r.sku_code || "SKU-001",
        skuName: r.sku_name || "Finished Good",
        parameter: r.parameter_name,
        specificationTitle: r.parameter_name,
        target: String(r.target_value ?? "0"),
        min: String(r.min_tolerance ?? "0"),
        max: String(r.max_tolerance ?? "0"),
        uom: r.uom || "",
        criticality: r.is_ccp ? "Critical CCP (HACCP-1)" : (r.criticality || "Quality Spec"),
        isCCP: Boolean(r.is_ccp),
        testMethod: "Digital Instrument",
        status: "Active",
        approvalStatus: r.approval_status || "Approved",
        revision: r.revision || "R1",
        createdAt: r.created_at,
      }));
    } catch (err: any) {
      console.warn("DB listQualitySpecs error:", err.message);
      return [];
    }
  }

  async createQualitySpec(tenantId: string | undefined, input: any) {
    const { qualityService } = await import("../quality/quality.service.js");
    const row: any = await qualityService.insertStrictQualitySpec(tenantId, input);
    return {
      id: String(row.id),
      specId: row.spec_id,
      skuId: String(row.sku_id),
      parameter: row.parameter_name,
      specificationTitle: row.parameter_name,
      target: row.target_value === null ? "" : String(row.target_value),
      min: row.min_tolerance === null ? "" : String(row.min_tolerance),
      max: row.max_tolerance === null ? "" : String(row.max_tolerance),
      uom: row.uom || "",
      criticality: row.is_ccp ? "Critical CCP (HACCP-1)" : "Quality Spec",
      isCCP: Boolean(row.is_ccp),
      testMethod: row.test_method || "",
      status: "Active",
      approvalStatus: "Approved",
      createdAt: row.created_at,
    };
  }


  async updateQualitySpec(tenantId: string | undefined, id: string, input: any) {
    try {
      const isCcp = input.criticality ? Boolean(input.criticality.toLowerCase().includes("ccp")) : undefined;
      const targetVal = input.target !== undefined && input.target !== null ? (Number(input.target) || 0) : null;
      const minVal = input.min !== undefined && input.min !== null ? (Number(input.min) || 0) : null;
      const maxVal = input.max !== undefined && input.max !== null ? (Number(input.max) || 0) : null;

      await db.execute(sql`
        UPDATE public.quality_specs
        SET
          parameter_name = COALESCE(${input.parameter || input.specificationTitle || null}, parameter_name),
          target_value = COALESCE(${targetVal}, target_value),
          min_tolerance = COALESCE(${minVal}, min_tolerance),
          max_tolerance = COALESCE(${maxVal}, max_tolerance),
          uom = COALESCE(${input.uom || null}, uom),
          is_ccp = COALESCE(${isCcp !== undefined ? isCcp : null}, is_ccp),
          approval_status = COALESCE(${input.approvalStatus || null}, approval_status),
          updated_at = NOW()
        WHERE (id::text = ${id} OR id::text LIKE '%' || ${id} OR lower(COALESCE(parameter_name, '')) = lower(${id})) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { id, ...input };
    } catch (err: any) {
      console.error("DB updateQualitySpec error:", err.message);
      throw err;
    }
  }

  async deleteQualitySpec(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.quality_specs
        WHERE (id::text = ${id} OR id::text LIKE '%' || ${id} OR lower(COALESCE(parameter_name, '')) = lower(${id})) AND tenant_id = ${requireTenantId(tenantId)}::uuid
      `);
      return { id, message: "Quality specification deleted" };
    } catch (err: any) {
      console.error("DB deleteQualitySpec error:", err.message);
      throw err;
    }
  }

  // ==========================================
  // 15. LABOUR STANDARDS & CREW MANNING
  // ==========================================
  async listLabourStandards(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          standard_id AS "standardId",
          line_id AS "lineId",
          line_name AS "lineName",
          standard_crew AS "standardCrew",
          std_labor_hours_per_1k_units AS "stdLaborHoursPer1kUnits",
          direct_cost_per_hour AS "directCostPerHour",
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.labour_standards
        ORDER BY created_at DESC
      `);
      const rows = (res as any)?.rows || (Array.isArray(res) ? res : []);
      return rows.map((r: any) => ({
        id: String(r.id),
        standardId: r.standardId || `LBR-${String(r.id).slice(-4)}`,
        lineId: r.lineId || "LIN-01",
        lineName: r.lineName || "Production Line",
        standardCrew: Number(r.standardCrew) || 8,
        stdLaborHoursPer1kUnits: Number(r.stdLaborHoursPer1kUnits) || 2.0,
        directCostPerHour: r.directCostPerHour || "$25.00",
        status: r.status || "Active",
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
    } catch (err: any) {
      console.warn("DB listLabourStandards error:", err.message);
      return [];
    }
  }

  async createLabourStandard(tenantId: string | undefined, input: any) {
    try {
      const standardIdVal = String(input.standardId || input.id || `LBR-${Date.now().toString().slice(-4)}`).trim();
      const lineIdVal = String(input.lineId || "LIN-01").trim();
      const lineNameVal = String(input.lineName || "Production Line").trim();
      const crewVal = Number(input.standardCrew) || 8;
      const hoursVal = Number(input.stdLaborHoursPer1kUnits) || 2.0;
      const rawCost = input.directCostPerHour !== undefined ? input.directCostPerHour.toString().trim() : "$25.00";
      const costStr = rawCost.startsWith("$") ? rawCost : `$${rawCost}`;
      const statusVal = String(input.status || "Active").trim();

      const res = await db.execute(sql`
        INSERT INTO public.labour_standards (
          standard_id, line_id, line_name, standard_crew,
          std_labor_hours_per_1k_units, direct_cost_per_hour, status,
          created_at, updated_at
        ) VALUES (
          ${standardIdVal}, ${lineIdVal}, ${lineNameVal}, ${crewVal},
          ${hoursVal}, ${costStr}, ${statusVal},
          NOW(), NOW()
        )
        ON CONFLICT (standard_id) DO UPDATE SET
          line_id = EXCLUDED.line_id,
          line_name = EXCLUDED.line_name,
          standard_crew = EXCLUDED.standard_crew,
          std_labor_hours_per_1k_units = EXCLUDED.std_labor_hours_per_1k_units,
          direct_cost_per_hour = EXCLUDED.direct_cost_per_hour,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING *
      `);
      const row = (res as any)?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
      return {
        id: row?.id ? String(row.id) : standardIdVal,
        standardId: row?.standard_id || standardIdVal,
        lineId: row?.line_id || lineIdVal,
        lineName: row?.line_name || lineNameVal,
        standardCrew: Number(row?.standard_crew ?? crewVal),
        stdLaborHoursPer1kUnits: Number(row?.std_labor_hours_per_1k_units ?? hoursVal),
        directCostPerHour: row?.direct_cost_per_hour || costStr,
        status: row?.status || statusVal,
        createdAt: row?.created_at || new Date().toISOString(),
        updatedAt: row?.updated_at || new Date().toISOString(),
      };
    } catch (err: any) {
      console.error("DB createLabourStandard error:", err.message);
      throw err;
    }
  }

  async updateLabourStandard(tenantId: string | undefined, id: string, input: any) {
    try {
      let costStr = input.directCostPerHour;
      if (costStr !== undefined) {
        const raw = costStr.toString().trim();
        costStr = raw.startsWith("$") ? raw : `$${raw}`;
      }
      const crewVal = input.standardCrew !== undefined ? Number(input.standardCrew) : null;
      const hoursVal = input.stdLaborHoursPer1kUnits !== undefined ? Number(input.stdLaborHoursPer1kUnits) : null;

      await db.execute(sql`
        UPDATE public.labour_standards
        SET
          line_id = COALESCE(${input.lineId || null}, line_id),
          line_name = COALESCE(${input.lineName || null}, line_name),
          standard_crew = COALESCE(${crewVal}, standard_crew),
          std_labor_hours_per_1k_units = COALESCE(${hoursVal}, std_labor_hours_per_1k_units),
          direct_cost_per_hour = COALESCE(${costStr || null}, direct_cost_per_hour),
          status = COALESCE(${input.status || null}, status),
          updated_at = NOW()
        WHERE id::text = ${id}
           OR standard_id = ${id}
           OR lower(line_id) = lower(${id})
      `);
      return { id, ...input };
    } catch (err: any) {
      console.error("DB updateLabourStandard error:", err.message);
      throw err;
    }
  }

  async deleteLabourStandard(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.labour_standards
        WHERE id::text = ${id}
           OR standard_id = ${id}
      `);
      return { id, message: "Labour standard deleted" };
    } catch (err: any) {
      console.error("DB deleteLabourStandard error:", err.message);
      throw err;
    }
  }

  // ==========================================
  // 17. EMPLOYEE SKILLS MATRIX
  // ==========================================
  async listEmployeeSkills(tenantId?: string, plantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          employee_id AS "employeeId",
          name,
          email,
          department,
          department_id AS "departmentId",
          role,
          plant_id AS "plantId",
          plant_name AS "plantName",
          skill_level AS "skillLevel",
          skills,
          certifications,
          assigned_line_ids AS "assignedLineIds",
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.employee_skills
        ORDER BY created_at ASC
      `);
      const list: any[] = Array.isArray(res?.rows)
        ? res.rows.map((r: any) => ({
            id: r.id,
            employeeId: r.employeeId || r.id,
            name: r.name,
            email: r.email || "",
            department: r.department || "Production Operations",
            departmentId: r.departmentId || "DEP-01",
            role: r.role || "Line Operator",
            plantId: r.plantId || "PLT-01",
            plantName: r.plantName || "Plant 1 - Meat Processing & Smokehouse Facility",
            skillLevel: r.skillLevel || "Level 2 (Certified Operator)",
            skills: Array.isArray(r.skills) ? r.skills : [],
            certifications: Array.isArray(r.certifications) ? r.certifications : [],
            assignedLineIds: Array.isArray(r.assignedLineIds) ? r.assignedLineIds : [],
            status: r.status || "Active",
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
          }))
        : [];

      // Also include staff registered in public.staff
      try {
        const staffRows = await db.select().from(staff).where(tenantId ? eq(staff.tenantId, tenantId) : undefined);
        const existingNames = new Set(list.map((e) => e.name?.toLowerCase()));
        for (const s of staffRows) {
          const sRecord = s as any;
          if (!existingNames.has(s.name?.toLowerCase())) {
            list.push({
              id: s.id,
              employeeId: s.employeeCode || s.id,
              name: s.name,
              email: sRecord.email || "",
              department: sRecord.department || "Maintenance & Reliability",
              departmentId: "DEP-02",
              role: s.designation || "Maintenance Technician",
              plantId: s.plantId,
              plantName: "Plant 1 - Meat Processing & Smokehouse Facility",
              skillLevel: "Level 2 (Certified Operator)",
              skills: ["Preventive Maintenance", "Floor Diagnostics"],
              certifications: Array.isArray(s.certifications) ? s.certifications : ["GMP Plant Safety"],
              assignedLineIds: [],
              status: s.isAvailable ? "Active" : "Inactive",
              createdAt: s.createdAt,
              updatedAt: s.createdAt,
            });
            existingNames.add(s.name?.toLowerCase());
          }
        }
      } catch (staffErr: any) {
        console.warn("staff lookup in listEmployeeSkills notice:", staffErr.message);
      }

      return list;
    } catch (err: any) {
      console.warn("DB listEmployeeSkills error:", err.message);
    }
    return [];
  }

  async createEmployeeSkill(tenantId: string | undefined, input: any) {
    const empId = input.employeeId || input.id || `EMP-00${Date.now().toString().slice(-3)}`;
    const nameVal = input.name || "Employee";
    const emailVal = input.email || `${nameVal.toLowerCase().replace(/\s+/g, ".")}@flowstate.io`;
    const deptVal = input.department || "Production Operations";
    const deptIdVal = input.departmentId || "DEP-01";
    const roleVal = input.role || "Line Operator";
    const plantIdVal = input.plantId || "PLT-01";
    const plantNameVal = input.plantName || "Plant 1 - Meat Processing & Smokehouse Facility";
    const levelVal = input.skillLevel || "Level 2 (Certified Operator)";
    const skillsJson = JSON.stringify(Array.isArray(input.skills) ? input.skills : ["Standard Operating Procedures"]);
    const certsJson = JSON.stringify(Array.isArray(input.certifications) ? input.certifications : ["Plant Safety GMP"]);
    const linesJson = JSON.stringify(Array.isArray(input.assignedLineIds) ? input.assignedLineIds : ["LIN-01"]);
    const statVal = input.status || "Active";

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.employee_skills (
          employee_id, name, email, department, department_id, role,
          plant_id, plant_name, skill_level, skills, certifications,
          assigned_line_ids, status, created_at, updated_at
        ) VALUES (
          ${empId}, ${nameVal}, ${emailVal}, ${deptVal}, ${deptIdVal}, ${roleVal},
          ${plantIdVal}, ${plantNameVal}, ${levelVal}, ${skillsJson}::jsonb, ${certsJson}::jsonb,
          ${linesJson}::jsonb, ${statVal}, NOW(), NOW()
        )
        ON CONFLICT (employee_id) DO UPDATE SET
          name = EXCLUDED.name,
          email = EXCLUDED.email,
          department = EXCLUDED.department,
          department_id = EXCLUDED.department_id,
          role = EXCLUDED.role,
          plant_id = EXCLUDED.plant_id,
          plant_name = EXCLUDED.plant_name,
          skill_level = EXCLUDED.skill_level,
          skills = EXCLUDED.skills,
          certifications = EXCLUDED.certifications,
          assigned_line_ids = EXCLUDED.assigned_line_ids,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING id, employee_id
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createEmployeeSkill error:", err.message);
    }

    const createdRecord: any = {
      id: dbId || empId,
      employeeId: empId,
      name: nameVal,
      email: emailVal,
      department: deptVal,
      departmentId: deptIdVal,
      role: roleVal,
      plantId: plantIdVal,
      plantName: plantNameVal,
      skillLevel: levelVal,
      skills: Array.isArray(input.skills) ? input.skills : ["Standard Operating Procedures"],
      certifications: Array.isArray(input.certifications) ? input.certifications : ["Plant Safety GMP"],
      assignedLineIds: Array.isArray(input.assignedLineIds) ? input.assignedLineIds : ["LIN-01"],
      status: statVal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    inMemoryEmployeeSkills.unshift(createdRecord);
    return createdRecord;
  }

  async updateEmployeeSkill(tenantId: string | undefined, id: string, input: any) {
    const skillsJson = input.skills !== undefined ? JSON.stringify(Array.isArray(input.skills) ? input.skills : []) : null;
    const certsJson = input.certifications !== undefined ? JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []) : null;
    const linesJson = input.assignedLineIds !== undefined ? JSON.stringify(Array.isArray(input.assignedLineIds) ? input.assignedLineIds : []) : null;

    try {
      await db.execute(sql`
        UPDATE public.employee_skills
        SET
          name = COALESCE(${input.name || null}, name),
          email = COALESCE(${input.email || null}, email),
          department = COALESCE(${input.department || null}, department),
          department_id = COALESCE(${input.departmentId || null}, department_id),
          role = COALESCE(${input.role || null}, role),
          plant_id = COALESCE(${input.plantId || null}, plant_id),
          plant_name = COALESCE(${input.plantName || null}, plant_name),
          skill_level = COALESCE(${input.skillLevel || null}, skill_level),
          skills = CASE WHEN ${skillsJson}::text IS NOT NULL THEN ${skillsJson}::jsonb ELSE skills END,
          certifications = CASE WHEN ${certsJson}::text IS NOT NULL THEN ${certsJson}::jsonb ELSE certifications END,
          assigned_line_ids = CASE WHEN ${linesJson}::text IS NOT NULL THEN ${linesJson}::jsonb ELSE assigned_line_ids END,
          status = COALESCE(${input.status || null}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR employee_id = ${id} OR lower(employee_id) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateEmployeeSkill error:", err.message);
    }

    const idx = inMemoryEmployeeSkills.findIndex((e: any) => e.id === id || e.employeeId === id);
    if (idx !== -1) {
      inMemoryEmployeeSkills[idx] = { ...inMemoryEmployeeSkills[idx], ...input, updatedAt: new Date().toISOString() };
      return inMemoryEmployeeSkills[idx];
    }
    return { id, ...input, updatedAt: new Date().toISOString() };
  }

  async deleteEmployeeSkill(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`DELETE FROM public.employee_skills WHERE id::text = ${id} OR employee_id = ${id} OR lower(employee_id) = lower(${id})`);
    } catch (err: any) {
      console.warn("DB deleteEmployeeSkill error:", err.message);
    }

    const idx = inMemoryEmployeeSkills.findIndex((e: any) => e.id === id || e.employeeId === id);
    if (idx !== -1) {
      const deleted = inMemoryEmployeeSkills.splice(idx, 1);
      return deleted[0];
    }
    return { id, message: "Employee record deleted" };
  }

  // ==========================================
  // 18. HACCP CRITICAL CONTROL POINT (CCP) LIMITS (STRICTLY public.ccp_limits)
  // ==========================================
  async listCCPLimits(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          ccp_number AS "ccpNumber",
          process_step AS "processStep",
          hazard,
          critical_limit AS "criticalLimit",
          auto_divert_action AS "autoDivertAction",
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.ccp_limits
        ORDER BY created_at ASC
      `);
      if (Array.isArray(res?.rows)) {
        return res.rows.map((r: any) => ({
          id: r.id,
          ccpNumber: r.ccpNumber || `CCP-${String(r.id).slice(0, 8)}`,
          processStep: r.processStep || "Thermal Pasteurization Hold",
          hazard: r.hazard || "Microbial Contamination",
          criticalLimit: r.criticalLimit || "Standard Critical Limit",
          autoDivertAction: r.autoDivertAction || "Automated Flow Divert",
          status: r.status || "Critical Mandatory",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listCCPLimits error:", err.message);
    }
    return [];
  }

  async createCCPLimit(tenantId: string | undefined, input: any) {
    const rawNum = input.ccpNumber || input.id || `CCP-${Date.now().toString().slice(-4)}`;
    const stepVal = input.processStep || "Thermal Pasteurization Hold";
    const hazardVal = input.hazard || "Microbial Contamination Risk";
    const limitVal = input.criticalLimit || "Standard Critical Limit Specification";
    const divertVal = input.autoDivertAction || "Automated Flow Divert Valve";
    const statVal = input.status || "Critical Mandatory";

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.ccp_limits (
          ccp_number, process_step, hazard, critical_limit, auto_divert_action,
          status, created_at, updated_at
        ) VALUES (
          ${rawNum}, ${stepVal}, ${hazardVal}, ${limitVal}, ${divertVal},
          ${statVal}, NOW(), NOW()
        )
        ON CONFLICT (ccp_number) DO UPDATE SET
          process_step = EXCLUDED.process_step,
          hazard = EXCLUDED.hazard,
          critical_limit = EXCLUDED.critical_limit,
          auto_divert_action = EXCLUDED.auto_divert_action,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING id, ccp_number
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createCCPLimit error:", err.message);
    }

    return {
      id: dbId || rawNum,
      ccpNumber: rawNum,
      processStep: stepVal,
      hazard: hazardVal,
      criticalLimit: limitVal,
      autoDivertAction: divertVal,
      status: statVal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  async updateCCPLimit(tenantId: string | undefined, id: string, input: any) {
    try {
      await db.execute(sql`
        UPDATE public.ccp_limits
        SET
          process_step = COALESCE(${input.processStep || null}, process_step),
          hazard = COALESCE(${input.hazard || null}, hazard),
          critical_limit = COALESCE(${input.criticalLimit || null}, critical_limit),
          auto_divert_action = COALESCE(${input.autoDivertAction || null}, auto_divert_action),
          status = COALESCE(${input.status || null}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR ccp_number = ${id} OR lower(ccp_number) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateCCPLimit error:", err.message);
    }
    return { id, ...input, updatedAt: new Date().toISOString() };
  }

  async deleteCCPLimit(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.ccp_limits
        WHERE id::text = ${id} OR ccp_number = ${id} OR lower(ccp_number) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB deleteCCPLimit error:", err.message);
    }
    return { id, message: "CCP Limit record deleted from database" };
  }

  // ==========================================
  // 19. STORAGE RESOURCES & WAREHOUSE (STRICTLY public.storage_resources)
  // ==========================================
  async listStorageResources(tenantId?: string, plantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          resource_id AS "resourceId",
          resource_code AS "resourceCode",
          name,
          resource_type AS "resourceType",
          plant_id AS "plantId",
          plant_name AS "plantName",
          zone,
          capacity_unit AS "capacityUnit",
          total_capacity AS "totalCapacity",
          capacity,
          current_occupancy AS "currentOccupancy",
          temperature_zone AS "temperatureZone",
          status,
          effective_from AS "effectiveFrom",
          effective_to AS "effectiveTo",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.storage_resources
        ORDER BY created_at ASC
      `);
      if (Array.isArray(res?.rows)) {
        return res.rows.map((r: any) => ({
          id: r.id,
          resourceId: r.resourceId || r.resourceCode || `STR-${String(r.id).slice(0, 8)}`,
          resourceCode: r.resourceCode || r.resourceId || `STR-${String(r.id).slice(0, 8)}`,
          name: r.name,
          resourceType: r.resourceType || "Selective Pallet Rack",
          type: r.resourceType || "Selective Pallet Rack",
          plantId: r.plantId || "PLT-01",
          plantName: r.plantName || "Plant 1 - Meat Processing & Smokehouse Facility",
          zone: r.zone || "General Staging",
          capacityUnit: r.capacityUnit || "Pallet Positions",
          totalCapacity: r.totalCapacity !== null && r.totalCapacity !== undefined ? Number(r.totalCapacity) : 500,
          capacity: r.capacity || `${r.totalCapacity || 500} ${r.capacityUnit || "Pallet Positions"}`,
          currentOccupancy: r.currentOccupancy || "0 Pallets (0%)",
          temperatureZone: r.temperatureZone || "Ambient (18°C - 24°C)",
          tempControl: r.temperatureZone || "Ambient (18°C - 24°C)",
          status: r.status || "Active",
          effectiveFrom: r.effectiveFrom || "2025-01-01",
          effectiveTo: r.effectiveTo || "2030-12-31",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listStorageResources error:", err.message);
    }
    return [];
  }

  async createStorageResource(tenantId: string | undefined, input: any) {
    const rawId = input.resourceId || input.id || input.resourceCode || `STR-0${Date.now().toString().slice(-4)}`;
    const codeVal = input.resourceCode || input.code || rawId;
    const nameVal = input.name || "Storage Resource Bay";
    const typeVal = input.resourceType || input.type || "Selective Pallet Rack";
    const plantIdVal = input.plantId || "PLT-01";
    const plantNameVal = input.plantName || "Plant 1 - Meat Processing & Smokehouse Facility";
    const zoneVal = input.zone || "General Staging";
    const unitVal = input.capacityUnit || "Pallet Positions";
    const totalCap = Number(input.totalCapacity) || 500;
    const capStr = input.capacity || `${totalCap} ${unitVal}`;
    const occStr = input.currentOccupancy || "0 Pallets (0%)";
    const tempVal = input.temperatureZone || input.temperatureRange || "Ambient (18°C - 24°C)";
    const statVal = input.status || "Active";
    const effFrom = input.effectiveFrom || new Date().toISOString().substring(0, 10);
    const effTo = input.effectiveTo || "2030-12-31";

    let dbId: string | undefined;
    try {
      const res = await db.execute(sql`
        INSERT INTO public.storage_resources (
          resource_id, resource_code, name, resource_type, plant_id, plant_name,
          zone, capacity_unit, total_capacity, capacity, current_occupancy,
          temperature_zone, status, effective_from, effective_to, created_at, updated_at
        ) VALUES (
          ${rawId}, ${codeVal}, ${nameVal}, ${typeVal}, ${plantIdVal}, ${plantNameVal},
          ${zoneVal}, ${unitVal}, ${totalCap}, ${capStr}, ${occStr},
          ${tempVal}, ${statVal}, ${effFrom}, ${effTo}, NOW(), NOW()
        )
        ON CONFLICT (resource_code) DO UPDATE SET
          name = EXCLUDED.name,
          resource_type = EXCLUDED.resource_type,
          plant_id = EXCLUDED.plant_id,
          plant_name = EXCLUDED.plant_name,
          zone = EXCLUDED.zone,
          capacity_unit = EXCLUDED.capacity_unit,
          total_capacity = EXCLUDED.total_capacity,
          capacity = EXCLUDED.capacity,
          current_occupancy = EXCLUDED.current_occupancy,
          temperature_zone = EXCLUDED.temperature_zone,
          status = EXCLUDED.status,
          effective_from = EXCLUDED.effective_from,
          effective_to = EXCLUDED.effective_to,
          updated_at = NOW()
        RETURNING id, resource_id, resource_code
      `);
      if (res.rows && res.rows.length > 0) {
        dbId = (res.rows[0] as any).id;
      }
    } catch (err: any) {
      console.warn("DB createStorageResource error:", err.message);
    }

    return {
      id: dbId || rawId,
      resourceId: rawId,
      resourceCode: codeVal,
      name: nameVal,
      resourceType: typeVal,
      type: typeVal,
      plantId: plantIdVal,
      plantName: plantNameVal,
      zone: zoneVal,
      capacityUnit: unitVal,
      totalCapacity: totalCap,
      capacity: capStr,
      currentOccupancy: occStr,
      temperatureZone: tempVal,
      tempControl: tempVal,
      status: statVal,
      effectiveFrom: effFrom,
      effectiveTo: effTo,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  async updateStorageResource(tenantId: string | undefined, id: string, input: any) {
    try {
      await db.execute(sql`
        UPDATE public.storage_resources
        SET
          name = COALESCE(${input.name || null}, name),
          resource_type = COALESCE(${input.resourceType || input.type || null}, resource_type),
          plant_id = COALESCE(${input.plantId || null}, plant_id),
          plant_name = COALESCE(${input.plantName || null}, plant_name),
          zone = COALESCE(${input.zone || null}, zone),
          capacity_unit = COALESCE(${input.capacityUnit || null}, capacity_unit),
          total_capacity = COALESCE(${input.totalCapacity !== undefined ? Number(input.totalCapacity) : null}, total_capacity),
          capacity = COALESCE(${input.capacity || null}, capacity),
          current_occupancy = COALESCE(${input.currentOccupancy || null}, current_occupancy),
          temperature_zone = COALESCE(${input.temperatureZone || input.temperatureRange || null}, temperature_zone),
          status = COALESCE(${input.status || null}, status),
          effective_from = COALESCE(${input.effectiveFrom || null}, effective_from),
          effective_to = COALESCE(${input.effectiveTo || null}, effective_to),
          updated_at = NOW()
        WHERE id::text = ${id} OR resource_id = ${id} OR resource_code = ${id} OR lower(resource_code) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB updateStorageResource error:", err.message);
    }
    return { id, ...input, updatedAt: new Date().toISOString() };
  }

  async deleteStorageResource(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.storage_resources
        WHERE id::text = ${id} OR resource_id = ${id} OR resource_code = ${id} OR lower(resource_code) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB deleteStorageResource error:", err.message);
    }
    return { id, message: "Storage resource deleted from database" };
  }

  // ==========================================
  // 20. STORAGE TYPES (STRICTLY public.storage_types)
  // ==========================================
  async listStorageTypes(tenantId?: string) {
    try {
      const res = await db.execute(sql`
        SELECT
          id,
          type_code AS "typeCode",
          name,
          category,
          description,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.storage_types
        ORDER BY created_at ASC
      `);
      if (Array.isArray(res?.rows)) {
        return res.rows.map((r: any) => ({
          id: r.id,
          typeCode: r.typeCode || `ST-${String(r.id).slice(0, 6)}`,
          name: r.name,
          category: r.category || "Warehouse Storage",
          description: r.description || "",
          status: r.status || "Active",
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
      }
    } catch (err: any) {
      console.warn("DB listStorageTypes error:", err.message);
    }
    return [];
  }

  async createStorageType(tenantId: string | undefined, input: any) {
    const rawCode = (input.typeCode || input.code || `ST-${Date.now().toString().slice(-4)}`).toUpperCase().trim();
    const nameVal = (input.name || "New Storage Type").trim();
    const categoryVal = input.category || "Warehouse Storage";
    const descVal = input.description || "";
    const statusVal = input.status || "Active";

    try {
      const res = await db.execute(sql`
        INSERT INTO public.storage_types (
          type_code, name, category, description, status, created_at, updated_at
        ) VALUES (
          ${rawCode}, ${nameVal}, ${categoryVal}, ${descVal}, ${statusVal}, NOW(), NOW()
        )
        RETURNING id, type_code AS "typeCode", name, category, description, status, created_at AS "createdAt", updated_at AS "updatedAt"
      `);
      if (res.rows?.[0]) {
        return res.rows[0];
      }
    } catch (err: any) {
      console.warn("DB createStorageType error:", err.message);
    }
    return {
      id: `st-${Date.now()}`,
      typeCode: rawCode,
      name: nameVal,
      category: categoryVal,
      description: descVal,
      status: statusVal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  async updateStorageType(tenantId: string | undefined, id: string, input: any) {
    try {
      const res = await db.execute(sql`
        UPDATE public.storage_types
        SET
          name = COALESCE(${input.name || null}, name),
          type_code = COALESCE(${input.typeCode ? input.typeCode.toUpperCase().trim() : null}, type_code),
          category = COALESCE(${input.category || null}, category),
          description = COALESCE(${input.description !== undefined ? input.description : null}, description),
          status = COALESCE(${input.status || null}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR type_code = ${id} OR lower(type_code) = lower(${id})
        RETURNING id, type_code AS "typeCode", name, category, description, status, created_at AS "createdAt", updated_at AS "updatedAt"
      `);
      if (res.rows?.[0]) {
        return res.rows[0];
      }
    } catch (err: any) {
      console.warn("DB updateStorageType error:", err.message);
    }
    return { id, ...input, updatedAt: new Date().toISOString() };
  }

  async deleteStorageType(tenantId: string | undefined, id: string) {
    try {
      await db.execute(sql`
        DELETE FROM public.storage_types
        WHERE id::text = ${id} OR type_code = ${id} OR lower(type_code) = lower(${id})
      `);
    } catch (err: any) {
      console.warn("DB deleteStorageType error:", err.message);
    }
    return { id, message: "Storage type deleted from database" };
  }

  // ==========================================
  // 16. Staffing Allocations (Stored in DB tenants.settings)
  // ==========================================
  async getStaffingAllocations(tenantId?: string) {
    try {
      const activeTenantId = requireTenantId(tenantId);
      const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
      const settings = rows[0]?.settings || {};
      const allocations = Array.isArray(settings.staffing_allocations) ? settings.staffing_allocations : [];
      return allocations;
    } catch (err: any) {
      console.error("Error fetching staffing allocations from tenants table:", err);
      return [];
    }
  }

  async saveStaffingAllocation(tenantId: string | undefined, input: { id?: string; line: string; required: number; assigned: number; supervisor: string }) {
    const activeTenantId = requireTenantId(tenantId);
    if (!input.line || !input.line.trim()) {
      throw new BusinessRuleError("Production Area / Line is required");
    }
    const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
    const settings = rows[0]?.settings || {};
    let allocations = Array.isArray(settings.staffing_allocations) ? [...settings.staffing_allocations] : [];

    const reqNum = Number(input.required) || 0;
    const assignNum = Number(input.assigned) || 0;
    const status = assignNum >= reqNum ? "Full Coverage" : "Understaffed";

    const allocationRecord = {
      id: input.id || `alloc-${Date.now()}`,
      line: input.line.trim(),
      required: reqNum,
      assigned: assignNum,
      supervisor: (input.supervisor || "").trim(),
      status,
      createdAt: new Date().toISOString()
    };

    const existingIndex = allocations.findIndex((a: any) => a.id === allocationRecord.id);
    if (existingIndex >= 0) {
      allocations[existingIndex] = { ...allocations[existingIndex], ...allocationRecord };
    } else {
      allocations.push(allocationRecord);
    }

    settings.staffing_allocations = allocations;
    await pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), activeTenantId]);
    return allocationRecord;
  }

  async deleteStaffingAllocation(tenantId: string | undefined, id: string) {
    const activeTenantId = requireTenantId(tenantId);
    const { rows } = await pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
    const settings = rows[0]?.settings || {};
    let allocations = Array.isArray(settings.staffing_allocations) ? [...settings.staffing_allocations] : [];

    const filtered = allocations.filter((a: any) => a.id !== id);
    settings.staffing_allocations = filtered;
    await pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), activeTenantId]);
    return { id, message: "Staffing allocation deleted successfully" };
  }
}

export const masterDataService = new MasterDataService();

