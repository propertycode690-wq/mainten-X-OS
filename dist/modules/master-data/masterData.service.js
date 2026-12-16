"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.masterDataService = exports.MasterDataService = void 0;
const database_js_1 = require("../../config/database.js");
const masterData_js_1 = require("../../db/schema/masterData.js");
const tenants_js_1 = require("../../db/schema/tenants.js");
const drizzle_orm_1 = require("drizzle-orm");
const AppError_js_1 = require("../../shared/errors/AppError.js");
const isUuidValue = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());
let inMemoryCompanies = [];
let inMemoryPlants = [];
let inMemoryDepartments = [];
let inMemoryLines = [];
let inMemoryWorkCenters = [];
let inMemoryOperations = [];
let inMemoryRoutings = [];
let inMemoryProductFamilies = [];
let inMemoryUoms = [];
let inMemoryPackConfigs = [];
let inMemoryLineTargets = [];
let inMemoryChangeoverRules = [];
let inMemorySanitationClasses = [];
let inMemoryAllergenRules = [];
let inMemoryLabourStandards = [];
let inMemoryEmployeeSkills = [];
let inMemorySkus = [];
function matchKey(entity, keyVal, candidateProps = ["id", "code", "companyId", "plantId", "departmentId", "lineId", "workCenterId", "operationId", "routingId", "familyId", "uomId", "configId", "targetId", "ruleId", "classId", "name"]) {
    if (!keyVal || !entity)
        return false;
    try {
        const search = decodeURIComponent(String(keyVal)).trim().toLowerCase();
        for (const prop of candidateProps) {
            if (entity[prop] !== undefined && entity[prop] !== null) {
                const val = String(entity[prop]).trim().toLowerCase();
                if (val === search)
                    return true;
            }
        }
    }
    catch (_) { }
    return false;
}
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function resolvePlantId(tenantId, plantIdOrCode) {
    if (!plantIdOrCode)
        return undefined;
    if (UUID_REGEX.test(plantIdOrCode))
        return plantIdOrCode;
    // Try to find plant by code (e.g. "PLT-MEAT-01", "PLT-01")
    const [plant] = await database_js_1.db
        .select({ id: tenants_js_1.plants.id })
        .from(tenants_js_1.plants)
        .where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(tenants_js_1.plants.tenantId, tenantId), (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(tenants_js_1.plants.code, plantIdOrCode), (0, drizzle_orm_1.sql) `lower(${tenants_js_1.plants.code}) = lower(${plantIdOrCode})`)))
        .limit(1);
    if (plant)
        return plant.id;
    // Fallback to first plant for tenant so it never throws invalid UUID error
    const [firstPlant] = await database_js_1.db
        .select({ id: tenants_js_1.plants.id })
        .from(tenants_js_1.plants)
        .where((0, drizzle_orm_1.eq)(tenants_js_1.plants.tenantId, tenantId))
        .limit(1);
    return firstPlant?.id;
}
class MasterDataService {
    // ==========================================
    // 1. COMPANIES / LEGAL ENTITIES (STRICTLY public.companies)
    // ==========================================
    async listCompanies(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT id, code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at
        FROM public.companies
        ORDER BY created_at DESC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            if (rows && rows.length > 0) {
                return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listCompanies from companies table error:", err.message);
        }
        return [];
    }
    async createCompany(tenantId, input) {
        const code = (input.code || `CMP-${Date.now().toString().slice(-4)}`).toUpperCase();
        const name = String(input.name || "Company").trim();
        const taxId = input.taxId || "TAX-001";
        const currency = input.currency || "USD ($)";
        const hqLocation = input.hqLocation || input.headquarters || "Corporate Headquarters";
        const fiscalYearStart = input.fiscalYearStart || "January";
        const status = input.status || "Active";
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.companies (code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at, updated_at)
        VALUES (${code}, ${name}, ${taxId}, ${currency}, ${hqLocation}, ${fiscalYearStart}, ${status}, NOW(), NOW())
        RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
            console.warn("DB createCompany into companies table error:", err.message);
            throw err;
        }
    }
    async updateCompany(tenantId, id, input) {
        try {
            const existing = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT id, code, name, tax_id, currency, hq_location, fiscal_year_start, status
        FROM public.companies
        WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})
        LIMIT 1
      `);
            const row = existing?.rows?.[0] || (Array.isArray(existing) ? existing[0] : null);
            if (row) {
                const newCode = (input.code !== undefined && input.code !== null && String(input.code).trim() !== "") ? String(input.code).trim().toUpperCase() : row.code;
                const newName = (input.name !== undefined && input.name !== null && String(input.name).trim() !== "") ? String(input.name).trim() : row.name;
                const newTaxId = (input.taxId !== undefined && input.taxId !== null) ? String(input.taxId).trim() : (row.tax_id || "TAX-001");
                const newCurrency = (input.currency !== undefined && input.currency !== null) ? String(input.currency).trim() : (row.currency || "USD ($)");
                const newHq = (input.hqLocation !== undefined ? input.hqLocation : input.headquarters) !== undefined ? String(input.hqLocation || input.headquarters).trim() : (row.hq_location || "Corporate Headquarters");
                const newFiscal = (input.fiscalYearStart !== undefined && input.fiscalYearStart !== null) ? String(input.fiscalYearStart).trim() : (row.fiscal_year_start || "January");
                const newStatus = (input.status !== undefined && input.status !== null) ? String(input.status).trim() : (row.status || "Active");
                const updateRes = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                const updatedRow = updateRes?.rows?.[0] || row;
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
            }
            else {
                const newCode = (input.code || `CMP-${Date.now().toString().slice(-4)}`).toUpperCase();
                const newName = String(input.name || "Company").trim();
                const newTaxId = input.taxId || "TAX-001";
                const newCurrency = input.currency || "USD ($)";
                const newHq = input.hqLocation || input.headquarters || "Corporate Headquarters";
                const newFiscal = input.fiscalYearStart || "January";
                const newStatus = input.status || "Active";
                const insertRes = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
          INSERT INTO public.companies (code, name, tax_id, currency, hq_location, fiscal_year_start, status, created_at, updated_at)
          VALUES (${newCode}, ${newName}, ${newTaxId}, ${newCurrency}, ${newHq}, ${newFiscal}, ${newStatus}, NOW(), NOW())
          RETURNING *
        `);
                const insertedRow = insertRes?.rows?.[0];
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
        }
        catch (err) {
            console.warn("DB updateCompany error:", err.message);
            return { id, ...input };
        }
    }
    async deleteCompany(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.companies
        WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})
      `);
            return { id, message: "Company removed successfully" };
        }
        catch (err) {
            console.warn("DB deleteCompany error:", err.message);
            return { id, message: "Company removed" };
        }
    }
    // ==========================================
    // 2. PLANTS / FACILITIES (STRICTLY public.plants)
    // ==========================================
    async listPlants(tenantId) {
        try {
            let validTenantId = tenantId;
            if (validTenantId) {
                const [t] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).where((0, drizzle_orm_1.eq)(tenants_js_1.tenants.id, validTenantId)).limit(1);
                if (!t)
                    validTenantId = undefined;
            }
            let dbPlants = validTenantId
                ? await database_js_1.db.select().from(tenants_js_1.plants).where((0, drizzle_orm_1.eq)(tenants_js_1.plants.tenantId, validTenantId)).orderBy((0, drizzle_orm_1.desc)(tenants_js_1.plants.createdAt))
                : await database_js_1.db.select().from(tenants_js_1.plants).orderBy((0, drizzle_orm_1.desc)(tenants_js_1.plants.createdAt));
            if (!dbPlants || dbPlants.length === 0) {
                dbPlants = await database_js_1.db.select().from(tenants_js_1.plants).orderBy((0, drizzle_orm_1.desc)(tenants_js_1.plants.createdAt));
            }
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
        }
        catch (err) {
            console.warn("DB listPlants fallback:", err.message);
        }
        return [];
    }
    async createPlant(tenantId, input) {
        let dbTenantId = tenantId;
        try {
            if (dbTenantId) {
                const [validT] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).where((0, drizzle_orm_1.eq)(tenants_js_1.tenants.id, dbTenantId)).limit(1);
                if (!validT)
                    dbTenantId = undefined;
            }
            if (!dbTenantId) {
                const [firstTenant] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                dbTenantId = firstTenant?.id;
            }
        }
        catch (e) {
            console.warn("createPlant resolve tenant error:", e.message);
        }
        const newId = `PLT-0${inMemoryPlants.length + 1}`;
        const plantCode = (input.code ? String(input.code).trim().toUpperCase() : `PLT-${Date.now().toString().slice(-4)}`);
        const plantName = (input.name || "Main Manufacturing Plant").toString().trim();
        const city = (input.city || (input.location ? input.location.split(',')[0]?.trim() : "Demo City") || "Demo City").toString().trim();
        const state = (input.state || (input.location ? input.location.split(',')[1]?.trim() : "Ontario") || "Ontario").toString().trim();
        const country = (input.country || (input.location ? input.location.split(',')[2]?.trim() : "Canada") || "Canada").toString().trim();
        const timezone = ((input.timezone || "America/Toronto").replace(/\s*\(.*\)/, "").trim()) || "America/Toronto";
        const loc = input.location || `${city}, ${state}, ${country}`;
        const isActive = input.status !== "Inactive" && input.isActive !== false;
        const newPlant = {
            id: newId,
            plantId: newId,
            companyId: input.companyId || "CMP-01",
            code: plantCode,
            name: plantName,
            location: loc,
            city,
            state,
            country,
            timezone: `${timezone} (IST)`,
            capacity: input.dailyCapacity || input.capacity || "350,000 Units/Day",
            dailyCapacity: input.dailyCapacity || input.capacity || "350,000 Units/Day",
            operatingShifts: Number(input.operatingShifts) || 3,
            linesCount: Number(input.linesCount) || 0,
            status: isActive ? "Active" : "Inactive",
        };
        if (dbTenantId) {
            try {
                const [created] = await database_js_1.db.insert(tenants_js_1.plants).values({
                    tenantId: dbTenantId,
                    code: plantCode,
                    name: plantName,
                    city,
                    state,
                    country,
                    timezone,
                    dailyCapacity: newPlant.dailyCapacity,
                    isActive,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                }).returning();
                if (created) {
                    newPlant.id = created.id;
                    newPlant.plantId = created.id;
                }
            }
            catch (err) {
                console.error("DB createPlant error:", err.message);
                throw new Error(`Database error saving plant: ${err.message}`);
            }
        }
        inMemoryPlants.unshift(newPlant);
        return newPlant;
    }
    async updatePlant(tenantId, id, input) {
        const idx = inMemoryPlants.findIndex((p) => matchKey(p, id, ["id", "plantId", "code", "name"]));
        if (idx !== -1) {
            inMemoryPlants[idx] = { ...inMemoryPlants[idx], ...input };
        }
        try {
            const updateData = { updatedAt: new Date() };
            if (input.name)
                updateData.name = input.name;
            if (input.code)
                updateData.code = input.code.toUpperCase();
            if (input.city)
                updateData.city = input.city;
            if (input.state)
                updateData.state = input.state;
            if (input.country)
                updateData.country = input.country;
            if (input.location) {
                const parts = input.location.split(',').map((s) => s.trim());
                if (parts[0])
                    updateData.city = parts[0];
                if (parts[1])
                    updateData.state = parts[1];
                if (parts[2])
                    updateData.country = parts[2];
            }
            if (input.timezone)
                updateData.timezone = input.timezone.replace(/\s*\(.*\)/, "").trim();
            if (input.dailyCapacity !== undefined || input.capacity !== undefined) {
                updateData.dailyCapacity = input.dailyCapacity || input.capacity;
            }
            if (input.status !== undefined)
                updateData.isActive = input.status === "Active" || input.status === true;
            await database_js_1.db
                .update(tenants_js_1.plants)
                .set(updateData)
                .where((0, drizzle_orm_1.sql) `${tenants_js_1.plants.id}::text = ${id} OR ${tenants_js_1.plants.code} = ${id} OR lower(${tenants_js_1.plants.code}) = lower(${id})`);
        }
        catch (err) {
            console.warn("DB updatePlant error:", err.message);
        }
        return idx !== -1 ? inMemoryPlants[idx] : { id, ...input };
    }
    async deletePlant(tenantId, id) {
        try {
            // Clear FK references in production_lines & departments to prevent FK constraints
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `UPDATE public.production_lines SET plant_id = NULL WHERE plant_id::text = ${id}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `UPDATE public.departments SET plant_id = NULL WHERE plant_id::text = ${id}`);
            await database_js_1.db
                .delete(tenants_js_1.plants)
                .where((0, drizzle_orm_1.sql) `${tenants_js_1.plants.id}::text = ${id} OR ${tenants_js_1.plants.code} = ${id} OR lower(${tenants_js_1.plants.code}) = lower(${id}) OR ${tenants_js_1.plants.name} = ${id}`);
        }
        catch (err) {
            console.warn("DB deletePlant error:", err.message);
        }
        const idx = inMemoryPlants.findIndex((p) => matchKey(p, id, ["id", "plantId", "code", "name"]));
        if (idx !== -1) {
            const deleted = inMemoryPlants.splice(idx, 1);
            return deleted[0];
        }
        return { id, message: "Plant facility deleted" };
    }
    // ==========================================
    // 3. DEPARTMENTS (STRICTLY public.departments)
    // ==========================================
    async listDepartments(tenantId, plantId) {
        try {
            let query = (0, drizzle_orm_1.sql) `SELECT id, plant_id, code, name, dept_head, cost_center, operating_shifts, status, created_at FROM public.departments`;
            if (plantId && plantId !== "ALL") {
                query = (0, drizzle_orm_1.sql) `SELECT id, plant_id, code, name, dept_head, cost_center, operating_shifts, status, created_at FROM public.departments WHERE plant_id = ${plantId}`;
            }
            query = (0, drizzle_orm_1.sql) `${query} ORDER BY created_at ASC`;
            const res = await database_js_1.db.execute(query);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((d) => ({
                id: String(d.id),
                departmentId: String(d.id),
                plantId: d.plant_id || "",
                code: d.code,
                name: d.name,
                deptHead: d.dept_head || "Department Lead",
                managerName: d.dept_head || "Department Lead",
                costCenter: d.cost_center || "CC-101",
                operatingShifts: d.operating_shifts || "3 Shifts (24/7 Continuous)",
                status: d.status || "Active",
            }));
        }
        catch (err) {
            console.warn("DB listDepartments error:", err.message);
            return [];
        }
    }
    async createDepartment(tenantId, input) {
        const code = input.code ? String(input.code).trim().toUpperCase() : `DEP-${Date.now().toString().slice(-4)}`;
        const name = String(input.name || "Department").trim();
        const deptHead = input.deptHead || input.managerName || "Department Lead";
        const costCenter = input.costCenter || "CC-101";
        const operatingShifts = input.operatingShifts || "3 Shifts (24/7 Continuous)";
        const status = input.status || "Active";
        const plantId = input.plantId || null;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.departments (id, tenant_id, plant_id, code, name, dept_head, manager_name, cost_center, operating_shifts, status, is_active, created_at)
        VALUES (gen_random_uuid(), ${tenantId || null}::uuid, ${plantId}, ${code}, ${name}, ${deptHead}, ${deptHead}, ${costCenter}, ${operatingShifts}, ${status}, ${status === "Active"}, NOW())
        RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            const newId = row?.id ? String(row.id) : "";
            return {
                id: newId,
                departmentId: newId,
                plantId: plantId || "",
                code,
                name,
                deptHead,
                managerName: deptHead,
                costCenter,
                operatingShifts,
                status,
            };
        }
        catch (err) {
            console.warn("DB createDepartment error:", err.message);
            throw err;
        }
    }
    async updateDepartment(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        UPDATE public.departments
        SET 
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.code ? String(input.code).trim().toUpperCase() : null}, code),
          dept_head = COALESCE(${input.deptHead || input.managerName || null}, dept_head),
          cost_center = COALESCE(${input.costCenter || null}, cost_center),
          operating_shifts = COALESCE(${input.operatingShifts || null}, operating_shifts),
          status = COALESCE(${input.status || null}, status),
          plant_id = COALESCE(${input.plantId || null}, plant_id)
        WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})
      `);
            return { id, ...input };
        }
        catch (err) {
            console.warn("DB updateDepartment error:", err.message);
            return { id, ...input };
        }
    }
    async deleteDepartment(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.departments WHERE id::text = ${id} OR code = ${id} OR lower(code) = lower(${id})`);
            return { id, message: "Department deleted" };
        }
        catch (err) {
            console.warn("DB deleteDepartment error:", err.message);
            return { id, message: "Department deleted" };
        }
    }
    // ==========================================
    // 4. PRODUCTION LINES
    // ==========================================
    async listLines(tenantId, plantId) {
        try {
            let query = (0, drizzle_orm_1.sql) `SELECT pl.*, p.name as plant_name, p.code as plant_code 
                      FROM public.production_lines pl 
                      LEFT JOIN public.plants p ON pl.plant_id = p.id`;
            if (plantId && plantId !== "ALL" && plantId !== "undefined") {
                query = (0, drizzle_orm_1.sql) `SELECT pl.*, p.name as plant_name, p.code as plant_code 
                    FROM public.production_lines pl 
                    LEFT JOIN public.plants p ON pl.plant_id = p.id 
                    WHERE pl.plant_id::text = ${plantId} OR p.name = ${plantId} OR p.code = ${plantId}`;
            }
            query = (0, drizzle_orm_1.sql) `${query} ORDER BY pl.created_at ASC`;
            let res = await database_js_1.db.execute(query);
            let rows = res?.rows || (Array.isArray(res) ? res : []);
            if (rows.length === 0) {
                res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `SELECT pl.*, p.name as plant_name, p.code as plant_code FROM public.production_lines pl LEFT JOIN public.plants p ON pl.plant_id = p.id ORDER BY pl.created_at ASC`);
                rows = res?.rows || (Array.isArray(res) ? res : []);
            }
            return rows.map((l) => ({
                id: String(l.id),
                lineId: String(l.id),
                lineCode: l.code || `LINE-${String(l.id).substring(0, 4)}`,
                code: l.code || `LINE-${String(l.id).substring(0, 4)}`,
                name: l.name || "Production Line",
                plantId: l.plant_id ? String(l.plant_id) : "PLT-01",
                plantName: l.plant_name || "Main Facility",
                type: l.line_type || l.type || "Continuous Flow",
                lineType: l.line_type || l.type || "Continuous Flow",
                nominalSpeedBpm: l.nominal_speed_bpm || 0,
                ratedSpeed: l.rated_speed || (l.nominal_speed_bpm ? `${(l.nominal_speed_bpm * 60).toLocaleString()} BPH` : "—"),
                ratedSpeedBPH: l.rated_speed_bph || (l.nominal_speed_bpm ? l.nominal_speed_bpm * 60 : 0),
                status: l.status || "Active",
                healthScore: l.health_score ?? 95,
                supervisorId: null,
                supervisorName: null,
                ratedOEE: "88.0%",
                currentRunningSku: null
            }));
        }
        catch (e) {
            console.warn("DB listLines error:", e.message);
            return [];
        }
    }
    async createLine(tenantId, input) {
        try {
            let resolvedTenantId = tenantId;
            if (!resolvedTenantId) {
                const [t] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = t?.id;
            }
            const code = (input.lineCode || input.code || `LINE-${Date.now().toString().slice(-4)}`).toUpperCase();
            const name = String(input.name || "Production Line").trim();
            const lineType = input.lineType || input.type || "Continuous Flow";
            let ratedSpeedBPH = Number(input.ratedSpeedBPH);
            if (!ratedSpeedBPH && input.ratedSpeed) {
                const parsed = parseInt(String(input.ratedSpeed).replace(/[^0-9]/g, ""), 10);
                if (!isNaN(parsed) && parsed > 0)
                    ratedSpeedBPH = parsed;
            }
            const nominalSpeedBpm = ratedSpeedBPH ? Math.round(ratedSpeedBPH / 60) : 250;
            const status = input.status || "RUNNING";
            let plantId = (input.plantId && input.plantId.length === 36 && input.plantId.includes("-")) ? input.plantId : null;
            if (!plantId) {
                const [firstPlant] = await database_js_1.db.select({ id: tenants_js_1.plants.id }).from(tenants_js_1.plants).limit(1);
                plantId = firstPlant?.id || null;
            }
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.production_lines (
          tenant_id, plant_id, code, name, line_type, nominal_speed_bpm, status, health_score, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${plantId}, ${code}, ${name}, ${lineType}, ${nominalSpeedBpm},
          ${status}, 95, NOW()
        ) RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            const newId = row?.id ? String(row.id) : `LIN-${Date.now().toString().slice(-4)}`;
            // Sync to public.lines table as well
            try {
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `
          INSERT INTO public.lines (
            id, plant_id, code, name, line_type, nominal_speed_bpm, status, health_score, created_at
          ) VALUES (
            ${newId}::uuid, ${plantId}, ${code}, ${name}, ${lineType}, ${nominalSpeedBpm}, ${status}, 95, NOW()
          ) ON CONFLICT (id) DO UPDATE SET
            plant_id = EXCLUDED.plant_id, name = EXCLUDED.name, code = EXCLUDED.code,
            line_type = EXCLUDED.line_type, nominal_speed_bpm = EXCLUDED.nominal_speed_bpm, status = EXCLUDED.status;
        `);
            }
            catch (syncErr) {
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
                plantName: input.plantName || "",
                healthScore: 95
            };
        }
        catch (err) {
            console.warn("DB createLine error:", err.message);
            throw err;
        }
    }
    async updateLine(tenantId, id, input) {
        try {
            let nominalSpeedBpm = null;
            if (input.ratedSpeed !== undefined && input.ratedSpeed !== null && String(input.ratedSpeed).trim() !== "") {
                const parsed = parseInt(String(input.ratedSpeed).replace(/[^0-9]/g, ""), 10);
                if (!isNaN(parsed) && parsed >= 0)
                    nominalSpeedBpm = Math.round(parsed / 60);
            }
            else if (input.ratedSpeedBPH !== undefined && input.ratedSpeedBPH !== null) {
                nominalSpeedBpm = Math.round(Number(input.ratedSpeedBPH) / 60);
            }
            const newType = input.type || input.lineType || null;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        UPDATE public.production_lines
        SET 
          name = COALESCE(${input.name || null}, name),
          code = COALESCE(${input.code || input.lineCode || null}, code),
          line_type = COALESCE(${newType}, line_type),
          nominal_speed_bpm = COALESCE(${nominalSpeedBpm}, nominal_speed_bpm),
          status = COALESCE(${input.status || null}, status)
        WHERE id::text = ${id} OR code = ${id}
      `);
            // Sync update to public.lines table
            try {
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `
          UPDATE public.lines
          SET 
            name = COALESCE(${input.name || null}, name),
            code = COALESCE(${input.code || input.lineCode || null}, code),
            line_type = COALESCE(${newType}, line_type),
            nominal_speed_bpm = COALESCE(${nominalSpeedBpm}, nominal_speed_bpm),
            status = COALESCE(${input.status || null}, status)
          WHERE id::text = ${id} OR code = ${id}
        `);
            }
            catch (syncErr) {
                console.warn("Sync update to public.lines failed:", syncErr.message);
            }
            return { id, ...input };
        }
        catch (err) {
            console.warn("DB updateLine error:", err.message);
            return { id, ...input };
        }
    }
    async deleteLine(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.production_lines
        WHERE id::text = ${id} OR code = ${id}
      `);
            // Sync delete from public.lines table
            try {
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `
          DELETE FROM public.lines
          WHERE id::text = ${id} OR code = ${id}
        `);
            }
            catch (syncErr) {
                console.warn("Sync delete from public.lines failed:", syncErr.message);
            }
            return { id, message: "Line deleted successfully" };
        }
        catch (err) {
            console.warn("DB deleteLine error:", err.message);
            return { id, message: "Line deleted" };
        }
    }
    // ==========================================
    // 5. WORK CENTERS
    // ==========================================
    async listWorkCenters(tenantId, plantId) {
        try {
            let query = (0, drizzle_orm_1.sql) `SELECT * FROM public.work_centers`;
            if (plantId && plantId !== "ALL") {
                query = (0, drizzle_orm_1.sql) `SELECT * FROM public.work_centers WHERE plant_id::text = ${plantId}`;
            }
            query = (0, drizzle_orm_1.sql) `${query} ORDER BY created_at DESC`;
            const res = await database_js_1.db.execute(query);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((w) => ({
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
        }
        catch (err) {
            console.warn("DB listWorkCenters error:", err.message);
            return [];
        }
    }
    async createWorkCenter(tenantId, input) {
        try {
            let resolvedTenantId = tenantId;
            if (!resolvedTenantId) {
                const [t] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = t?.id;
            }
            const code = input.code ? String(input.code).trim().toUpperCase() : `WC-${Date.now().toString().slice(-4)}`;
            const name = String(input.name || "Work Center").trim();
            const category = input.category || "PACKAGING";
            const capacity = input.capacity || "38,000 BPH";
            const lineId = input.lineId || "LIN-01";
            const lineName = input.lineName || "Line 1";
            const status = input.status || "Active";
            const plantId = (input.plantId && input.plantId.length === 36 && input.plantId.includes("-")) ? input.plantId : null;
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.work_centers (
          tenant_id, plant_id, code, name, category, capacity, line_id, line_name, status, is_active, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${plantId}, ${code}, ${name}, ${category}, ${capacity}, ${lineId}, ${lineName}, ${status}, ${status === "Active"}, NOW()
        ) RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
            console.warn("DB createWorkCenter error:", err.message);
            throw err;
        }
    }
    async updateWorkCenter(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        WHERE id::text = ${id} OR code = ${id}
      `);
            return { id, ...input };
        }
        catch (err) {
            console.warn("DB updateWorkCenter error:", err.message);
            return { id, ...input };
        }
    }
    async deleteWorkCenter(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.work_centers
        WHERE id::text = ${id} OR code = ${id} OR name = ${id}
      `);
            return { id, message: "Work Center deleted successfully" };
        }
        catch (err) {
            console.warn("DB deleteWorkCenter error:", err.message);
            return { id, message: "Work Center deleted" };
        }
    }
    // ==========================================
    // 6. STANDARD OPERATIONS
    // ==========================================
    async listOperations(tenantId, department) {
        try {
            const query = (department && department !== "ALL")
                ? (0, drizzle_orm_1.sql) `SELECT id, operation_code AS "operationCode", operation_code AS code, name, sequence, department, std_duration_min AS "stdDurationMin", setup_duration_min AS "setupDurationMin", status, created_at AS "createdAt", updated_at AS "updatedAt" FROM public.operations WHERE department = ${department} ORDER BY sequence ASC`
                : (0, drizzle_orm_1.sql) `SELECT id, operation_code AS "operationCode", operation_code AS code, name, sequence, department, std_duration_min AS "stdDurationMin", setup_duration_min AS "setupDurationMin", status, created_at AS "createdAt", updated_at AS "updatedAt" FROM public.operations ORDER BY sequence ASC`;
            const result = await database_js_1.db.execute(query);
            if (result.rows && result.rows.length > 0) {
                return result.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listOperations error:", err.message);
        }
        if (department && department !== "ALL") {
            return tenantId ? [] : inMemoryOperations.filter((o) => o.department === department);
        }
        return tenantId ? [] : inMemoryOperations;
    }
    async createOperation(tenantId, input) {
        const codeVal = (input.operationCode || input.code || `OP-${Date.now().toString().slice(-4)}`).toUpperCase();
        const seq = Number(input.sequence) || (inMemoryOperations.length + 1) * 10;
        const dept = input.department || "Packaging";
        const stdDur = Number(input.stdDurationMin || input.stdTimeMins) || 45;
        const setupDur = Number(input.setupDurationMin) || 15;
        const stat = input.status || "Active";
        const nameVal = input.name || "New Operation";
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.operations (operation_code, name, sequence, department, std_duration_min, setup_duration_min, status, created_at, updated_at)
        VALUES (${codeVal}, ${nameVal}, ${seq}, ${dept}, ${stdDur}, ${setupDur}, ${stat}, NOW(), NOW())
        ON CONFLICT (operation_code) DO UPDATE 
        SET name = EXCLUDED.name, sequence = EXCLUDED.sequence, department = EXCLUDED.department, std_duration_min = EXCLUDED.std_duration_min, setup_duration_min = EXCLUDED.setup_duration_min, status = EXCLUDED.status, updated_at = NOW()
        RETURNING id, operation_code, name, sequence, department, std_duration_min, setup_duration_min, status
      `);
            if (res.rows && res.rows.length > 0) {
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
            console.warn("DB createOperation error:", err.message);
        }
        const newOp = {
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
    async updateOperation(tenantId, id, input) {
        try {
            const codeVal = input.operationCode || input.code;
            const nameVal = input.name;
            const seq = input.sequence !== undefined ? Number(input.sequence) : null;
            const dept = input.department;
            const stdDur = input.stdDurationMin !== undefined ? Number(input.stdDurationMin) : null;
            const setupDur = input.setupDurationMin !== undefined ? Number(input.setupDurationMin) : null;
            const stat = input.status;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateOperation error:", err.message);
        }
        const idx = inMemoryOperations.findIndex((o) => matchKey(o, id, ["id", "operationId", "operationCode", "code", "name"]));
        if (idx === -1) {
            const fallback = {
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
    async deleteOperation(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.operations WHERE id::text = ${id} OR operation_code = ${id} OR lower(operation_code) = lower(${id})`);
        }
        catch (err) {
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
    async listRoutings(tenantId) {
        try {
            const dbRoutings = await database_js_1.db
                .select({
                id: masterData_js_1.routings.id,
                routingCode: masterData_js_1.routings.routingCode,
                skuId: masterData_js_1.routings.skuId,
                skuCode: masterData_js_1.skus.skuCode,
                skuName: masterData_js_1.skus.name,
                lineId: masterData_js_1.routings.lineId,
                lineCode: masterData_js_1.productionLines.code,
                lineName: masterData_js_1.productionLines.name,
                revision: masterData_js_1.routings.revision,
                approvalStatus: masterData_js_1.routings.approvalStatus,
                status: masterData_js_1.routings.status,
                stdRunRateBPH: masterData_js_1.routings.stdRunRateBph,
                setupDurationMin: masterData_js_1.routings.setupDurationMin,
                expectedYieldPct: masterData_js_1.routings.expectedYieldPct,
                effectiveFrom: masterData_js_1.routings.effectiveFrom,
                effectiveTo: masterData_js_1.routings.effectiveTo,
                notes: masterData_js_1.routings.notes,
                createdAt: masterData_js_1.routings.createdAt,
                updatedAt: masterData_js_1.routings.updatedAt,
            })
                .from(masterData_js_1.routings)
                .leftJoin(masterData_js_1.skus, (0, drizzle_orm_1.eq)(masterData_js_1.routings.skuId, masterData_js_1.skus.id))
                .leftJoin(masterData_js_1.productionLines, (0, drizzle_orm_1.eq)(masterData_js_1.routings.lineId, masterData_js_1.productionLines.id))
                .where(tenantId ? (0, drizzle_orm_1.eq)(masterData_js_1.routings.tenantId, tenantId) : undefined)
                .orderBy((0, drizzle_orm_1.desc)(masterData_js_1.routings.createdAt));
            if (dbRoutings && dbRoutings.length > 0) {
                const allSteps = await database_js_1.db.select().from(masterData_js_1.routingSteps).orderBy((0, drizzle_orm_1.asc)(masterData_js_1.routingSteps.sequence));
                const stepsByRoutingId = new Map();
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
                const mapped = dbRoutings.map((r) => ({
                    id: r.id,
                    routingId: r.id,
                    routingCode: r.routingCode,
                    skuId: r.skuId,
                    skuCode: r.skuCode || "SKU-5001",
                    skuName: r.skuName || "Product",
                    lineId: r.lineId || "LIN-01",
                    lineCode: r.lineCode || "LINE-1",
                    lineName: r.lineName || "Line 1",
                    revision: r.revision,
                    approvalStatus: r.approvalStatus,
                    status: r.status,
                    stdRunRateBPH: r.stdRunRateBPH,
                    setupDurationMin: r.setupDurationMin,
                    expectedYieldPct: Number(r.expectedYieldPct),
                    effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().substring(0, 10) : "2024-01-01",
                    effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().substring(0, 10) : "2030-12-31",
                    notes: r.notes || "",
                    steps: stepsByRoutingId.get(r.id) || [],
                }));
                return mapped;
            }
        }
        catch (err) {
            console.warn("Could not query DB routings, falling back to memory:", err.message);
        }
        return tenantId ? [] : inMemoryRoutings;
    }
    async getRoutingById(tenantId, id) {
        try {
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
            const condition = isUUID ? (0, drizzle_orm_1.eq)(masterData_js_1.routings.id, id) : (0, drizzle_orm_1.eq)(masterData_js_1.routings.routingCode, id);
            const [r] = await database_js_1.db
                .select({
                id: masterData_js_1.routings.id,
                routingCode: masterData_js_1.routings.routingCode,
                skuId: masterData_js_1.routings.skuId,
                skuCode: masterData_js_1.skus.skuCode,
                skuName: masterData_js_1.skus.name,
                lineId: masterData_js_1.routings.lineId,
                lineCode: masterData_js_1.productionLines.code,
                lineName: masterData_js_1.productionLines.name,
                revision: masterData_js_1.routings.revision,
                approvalStatus: masterData_js_1.routings.approvalStatus,
                status: masterData_js_1.routings.status,
                stdRunRateBPH: masterData_js_1.routings.stdRunRateBph,
                setupDurationMin: masterData_js_1.routings.setupDurationMin,
                expectedYieldPct: masterData_js_1.routings.expectedYieldPct,
                effectiveFrom: masterData_js_1.routings.effectiveFrom,
                effectiveTo: masterData_js_1.routings.effectiveTo,
                notes: masterData_js_1.routings.notes,
                createdAt: masterData_js_1.routings.createdAt,
                updatedAt: masterData_js_1.routings.updatedAt,
            })
                .from(masterData_js_1.routings)
                .leftJoin(masterData_js_1.skus, (0, drizzle_orm_1.eq)(masterData_js_1.routings.skuId, masterData_js_1.skus.id))
                .leftJoin(masterData_js_1.productionLines, (0, drizzle_orm_1.eq)(masterData_js_1.routings.lineId, masterData_js_1.productionLines.id))
                .where(condition)
                .limit(1);
            if (r) {
                const steps = await database_js_1.db
                    .select()
                    .from(masterData_js_1.routingSteps)
                    .where((0, drizzle_orm_1.eq)(masterData_js_1.routingSteps.routingId, r.id))
                    .orderBy((0, drizzle_orm_1.asc)(masterData_js_1.routingSteps.sequence));
                return {
                    id: r.id,
                    routingId: r.id,
                    routingCode: r.routingCode,
                    skuId: r.skuId,
                    skuCode: r.skuCode || "SKU-5001",
                    skuName: r.skuName || "Product",
                    lineId: r.lineId || "LIN-01",
                    lineCode: r.lineCode || "LINE-1",
                    lineName: r.lineName || "Line 1",
                    revision: r.revision,
                    approvalStatus: r.approvalStatus,
                    status: r.status,
                    stdRunRateBPH: r.stdRunRateBPH,
                    setupDurationMin: r.setupDurationMin,
                    expectedYieldPct: Number(r.expectedYieldPct),
                    effectiveFrom: r.effectiveFrom ? r.effectiveFrom.toISOString().substring(0, 10) : "2024-01-01",
                    effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().substring(0, 10) : "2030-12-31",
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
        }
        catch (err) {
            console.warn("DB getRoutingById fallback:", err.message);
        }
        const found = inMemoryRoutings.find((r) => matchKey(r, id, ["id", "routingId", "routingCode"]));
        return found || null;
    }
    async createRouting(tenantId, input) {
        try {
            let resolvedTenantId = tenantId;
            if (!resolvedTenantId) {
                const [defaultTenant] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = defaultTenant?.id;
            }
            const isUuid = (val) => typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
            let resolvedSkuId = input.skuId;
            let skuCode = input.skuCode;
            let skuName = input.skuName;
            if (!isUuid(resolvedSkuId)) {
                const rawSku = input.skuCode || input.skuId || "";
                const [sku] = await database_js_1.db.select().from(masterData_js_1.skus).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, rawSku), (0, drizzle_orm_1.eq)(masterData_js_1.skus.name, rawSku), (0, drizzle_orm_1.ilike)(masterData_js_1.skus.skuCode, `%${rawSku}%`))).limit(1);
                if (sku) {
                    resolvedSkuId = sku.id;
                    skuCode = sku.skuCode;
                    skuName = sku.name;
                }
                else {
                    const [firstSku] = await database_js_1.db.select().from(masterData_js_1.skus).limit(1);
                    if (firstSku) {
                        resolvedSkuId = firstSku.id;
                        skuCode = firstSku.skuCode;
                        skuName = firstSku.name;
                    }
                }
            }
            else {
                const [sku] = await database_js_1.db.select().from(masterData_js_1.skus).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.id, resolvedSkuId)).limit(1);
                if (sku) {
                    skuCode = sku.skuCode;
                    skuName = sku.name;
                }
            }
            let resolvedLineId = input.lineId;
            let lineCode = input.lineCode;
            let lineName = input.lineName;
            if (!isUuid(resolvedLineId)) {
                const rawLine = input.lineCode || input.lineId || "LINE-1";
                const [line] = await database_js_1.db.select().from(masterData_js_1.productionLines).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.productionLines.code, rawLine), (0, drizzle_orm_1.ilike)(masterData_js_1.productionLines.code, `%${rawLine}%`), (0, drizzle_orm_1.eq)(masterData_js_1.productionLines.name, rawLine))).limit(1);
                if (line) {
                    resolvedLineId = line.id;
                    lineCode = line.code;
                    lineName = line.name;
                }
                else {
                    const [firstLine] = await database_js_1.db.select().from(masterData_js_1.productionLines).limit(1);
                    if (firstLine) {
                        resolvedLineId = firstLine.id;
                        lineCode = firstLine.code;
                        lineName = firstLine.name;
                    }
                }
            }
            else {
                const [line] = await database_js_1.db.select().from(masterData_js_1.productionLines).where((0, drizzle_orm_1.eq)(masterData_js_1.productionLines.id, resolvedLineId)).limit(1);
                if (line) {
                    lineCode = line.code;
                    lineName = line.name;
                }
            }
            const routingCode = (input.routingCode || `RTG-${skuCode || "5000"}-L1`).toUpperCase();
            const resolvedPlantId = isUuid(input.plantId) ? input.plantId : null;
            if (resolvedTenantId && resolvedSkuId) {
                const [inserted] = await database_js_1.db
                    .insert(masterData_js_1.routings)
                    .values({
                    tenantId: resolvedTenantId,
                    plantId: resolvedPlantId,
                    routingCode,
                    skuId: resolvedSkuId,
                    lineId: resolvedLineId || null,
                    revision: input.revision || "R1",
                    approvalStatus: input.approvalStatus || "Approved",
                    status: input.status || "Active",
                    stdRunRateBph: Number(input.stdRunRateBPH || input.stdRunRateBph) || 12000,
                    setupDurationMin: Number(input.setupDurationMin) || 45,
                    expectedYieldPct: String(input.expectedYieldPct || "98.50"),
                    effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : null,
                    effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null,
                    notes: input.notes || null,
                })
                    .returning();
                const createdSteps = [];
                if (Array.isArray(input.steps) && input.steps.length > 0) {
                    for (const s of input.steps) {
                        const [st] = await database_js_1.db
                            .insert(masterData_js_1.routingSteps)
                            .values({
                            routingId: inserted.id,
                            sequence: Number(s.sequence) || 10,
                            operationCode: s.operationCode || "OP-10",
                            operationName: s.operationName || "Operation",
                            workCenterId: s.workCenterId || null,
                            stdDurationMin: String(s.stdDurationMin || "15.00"),
                            setupDurationMin: String(s.setupDurationMin || "10.00"),
                            crewSize: Number(s.crewSize) || 2,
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
                }
                const newRtg = {
                    id: inserted.id,
                    routingId: inserted.id,
                    routingCode: inserted.routingCode,
                    skuId: inserted.skuId,
                    skuCode: skuCode || "SKU-5001",
                    skuName: skuName || "Product",
                    lineId: inserted.lineId || "LIN-01",
                    lineCode: lineCode || "LINE-1",
                    lineName: lineName || "Line 1",
                    revision: inserted.revision,
                    approvalStatus: inserted.approvalStatus,
                    status: inserted.status,
                    stdRunRateBPH: inserted.stdRunRateBph,
                    setupDurationMin: inserted.setupDurationMin,
                    expectedYieldPct: Number(inserted.expectedYieldPct),
                    effectiveFrom: input.effectiveFrom || new Date().toISOString().substring(0, 10),
                    effectiveTo: input.effectiveTo || "2030-12-31",
                    notes: inserted.notes || "",
                    steps: createdSteps,
                };
                inMemoryRoutings.unshift(newRtg);
                return newRtg;
            }
        }
        catch (err) {
            console.warn("DB createRouting error, falling back to memory:", err.message);
        }
        const newId = `RTG-00${inMemoryRoutings.length + 1}`;
        const newRtg = {
            id: newId,
            routingId: newId,
            routingCode: (input.routingCode || `RTG-${input.skuCode || "5000"}-L1`).toUpperCase(),
            skuId: input.skuId,
            skuCode: input.skuCode || "SKU-5001",
            skuName: input.skuName || "Product",
            lineId: input.lineId || "LIN-01",
            lineCode: input.lineCode || "LINE-1",
            lineName: input.lineName || "High-Speed Bottling Line 1",
            revision: input.revision || "R1",
            approvalStatus: input.approvalStatus || "Approved",
            status: input.status || "Active",
            stdRunRateBPH: Number(input.stdRunRateBPH || input.stdRunRateBph) || 38000,
            setupDurationMin: Number(input.setupDurationMin) || 30,
            expectedYieldPct: Number(input.expectedYieldPct) || 99.0,
            effectiveFrom: input.effectiveFrom || new Date().toISOString().substring(0, 10),
            effectiveTo: input.effectiveTo || "2030-12-31",
            steps: input.steps || [],
        };
        inMemoryRoutings.unshift(newRtg);
        return newRtg;
    }
    async updateRouting(tenantId, id, input) {
        try {
            const updateData = { updatedAt: new Date() };
            if (input.routingCode)
                updateData.routingCode = input.routingCode.toUpperCase();
            if (input.revision)
                updateData.revision = input.revision;
            if (input.approvalStatus)
                updateData.approvalStatus = input.approvalStatus;
            if (input.status)
                updateData.status = input.status;
            if (input.stdRunRateBPH || input.stdRunRateBph)
                updateData.stdRunRateBph = Number(input.stdRunRateBPH || input.stdRunRateBph);
            if (input.setupDurationMin)
                updateData.setupDurationMin = Number(input.setupDurationMin);
            if (input.expectedYieldPct)
                updateData.expectedYieldPct = String(input.expectedYieldPct);
            if (input.effectiveFrom)
                updateData.effectiveFrom = new Date(input.effectiveFrom);
            if (input.effectiveTo)
                updateData.effectiveTo = new Date(input.effectiveTo);
            if (input.notes !== undefined)
                updateData.notes = input.notes;
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
            const condition = isUUID ? (0, drizzle_orm_1.eq)(masterData_js_1.routings.id, id) : (0, drizzle_orm_1.eq)(masterData_js_1.routings.routingCode, id);
            const [updated] = await database_js_1.db
                .update(masterData_js_1.routings)
                .set(updateData)
                .where(condition)
                .returning();
            if (updated) {
                if (Array.isArray(input.steps)) {
                    await database_js_1.db.delete(masterData_js_1.routingSteps).where((0, drizzle_orm_1.eq)(masterData_js_1.routingSteps.routingId, updated.id));
                    for (const s of input.steps) {
                        await database_js_1.db.insert(masterData_js_1.routingSteps).values({
                            routingId: updated.id,
                            sequence: Number(s.sequence) || 10,
                            operationCode: s.operationCode || "OP-10",
                            operationName: s.operationName || "Operation",
                            workCenterId: s.workCenterId || null,
                            stdDurationMin: String(s.stdDurationMin || "15.00"),
                            setupDurationMin: String(s.setupDurationMin || "10.00"),
                            crewSize: Number(s.crewSize) || 2,
                            isQualityGate: Boolean(s.isQualityGate),
                            instructions: s.instructions || null,
                        });
                    }
                }
                return await this.getRoutingById(tenantId, updated.id);
            }
        }
        catch (err) {
            console.warn("DB updateRouting error, falling back to memory:", err.message);
        }
        const idx = inMemoryRoutings.findIndex((r) => matchKey(r, id, ["id", "routingId", "routingCode", "skuCode", "name"]));
        if (idx === -1) {
            const fallback = {
                id,
                routingId: id,
                routingCode: input.routingCode || id,
                skuCode: input.skuCode || "SKU-5001",
                skuName: input.skuName || "Product",
                lineId: input.lineId || "LIN-01",
                lineName: input.lineName || "Line 1",
                revision: input.revision || "R1",
                approvalStatus: input.approvalStatus || "Approved",
                effectiveFrom: input.effectiveFrom || "2024-01-01",
                effectiveTo: input.effectiveTo || "2030-12-31",
                stdRunRateBPH: 38000,
                setupDurationMin: 30,
                expectedYieldPct: 99.0,
                status: "Active",
            };
            inMemoryRoutings.push(fallback);
            return fallback;
        }
        inMemoryRoutings[idx] = {
            ...inMemoryRoutings[idx],
            ...input,
            id: inMemoryRoutings[idx].id,
            routingId: inMemoryRoutings[idx].routingId || inMemoryRoutings[idx].id,
        };
        return inMemoryRoutings[idx];
    }
    async updateRoutingStatus(tenantId, id, input) {
        return this.updateRouting(tenantId, id, input);
    }
    async deleteRouting(tenantId, id) {
        try {
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
            const condition = isUUID ? (0, drizzle_orm_1.eq)(masterData_js_1.routings.id, id) : (0, drizzle_orm_1.eq)(masterData_js_1.routings.routingCode, id);
            await database_js_1.db.delete(masterData_js_1.routings).where(condition);
        }
        catch (err) {
            console.warn("DB deleteRouting error:", err.message);
        }
        const idx = inMemoryRoutings.findIndex((r) => matchKey(r, id, ["id", "routingId", "routingCode", "skuCode", "name"]));
        if (idx !== -1) {
            const deleted = inMemoryRoutings.splice(idx, 1);
            return deleted[0];
        }
        return { id, message: "Routing deleted" };
    }
    // ==========================================
    // 8. PRODUCT FAMILIES
    // ==========================================
    async listProductFamilies(tenantId) {
        try {
            const isTenantUuid = typeof tenantId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId);
            const query = isTenantUuid
                ? (0, drizzle_orm_1.sql) `
            SELECT id, tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to, created_at
            FROM public.product_families
            WHERE tenant_id = ${tenantId} OR tenant_id IS NULL
            ORDER BY created_at DESC
          `
                : (0, drizzle_orm_1.sql) `
            SELECT id, tenant_id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to, created_at
            FROM public.product_families
            ORDER BY created_at DESC
          `;
            const dbFamilies = await database_js_1.db.execute(query);
            const rows = dbFamilies?.rows || (Array.isArray(dbFamilies) ? dbFamilies : []);
            if (rows && rows.length > 0) {
                return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listProductFamilies error:", err.message);
        }
        return [];
    }
    async createProductFamily(tenantId, input) {
        const code = (input.code ? String(input.code).trim().toUpperCase() : `FAM-${Date.now().toString().slice(-4)}`);
        const name = String(input.name || "Product Family").trim();
        const category = input.category || "Finished Goods";
        const description = input.description || "";
        const plantId = input.plantId || "PLT-01";
        const allergenRisk = input.allergenRisk || "None";
        const standardMargin = input.standardMargin || "55.0%";
        const status = input.status || "Active";
        const effectiveFrom = input.effectiveFrom || new Date().toISOString().substring(0, 10);
        const effectiveTo = input.effectiveTo || "2030-12-31";
        let activeTenantId = null;
        if (typeof tenantId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
            activeTenantId = tenantId;
        }
        else {
            try {
                const [demoTenant] = await database_js_1.db.select().from(tenants_js_1.tenants).limit(1);
                if (demoTenant?.id)
                    activeTenantId = demoTenant.id;
            }
            catch (_) { }
        }
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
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
    async updateProductFamily(tenantId, id, input) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        WHERE id::text = ${id} OR code = ${id}
        RETURNING id, code, name, category, description, plant_id, allergen_risk, standard_margin, status, effective_from, effective_to
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
            console.warn("DB update public.product_families error:", err.message);
            throw err;
        }
        return { id, familyId: id, ...input };
    }
    async deleteProductFamily(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.product_families
        WHERE id::text = ${id} OR code = ${id} OR name = ${id}
      `);
            return { success: true, id, message: "Product Family deleted from database" };
        }
        catch (err) {
            console.warn("DB delete public.product_families error:", err.message);
            throw err;
        }
    }
    // ==========================================
    // 9. UOMS
    // ==========================================
    async listUoms(tenantId) {
        try {
            const dbUoms = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT id, code, name, category, type, base_unit, conversion_factor, status, created_at
        FROM public.uoms
        ORDER BY created_at ASC
      `);
            const rows = dbUoms?.rows || (Array.isArray(dbUoms) ? dbUoms : []);
            if (rows.length > 0) {
                return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listUoms error:", err.message);
        }
        return tenantId ? [] : inMemoryUoms;
    }
    async createUom(tenantId, input) {
        const code = (input.uomCode || input.code || `UOM-${Date.now()}`).toUpperCase().trim();
        const name = String(input.name || "UOM").trim();
        const category = input.category || input.type || "Count";
        const type = input.type || input.category || "Packaging";
        const baseUnit = input.baseUom || input.baseUnit || "EA";
        const factor = Number(input.conversionFactor || input.factor) || 1.0;
        const status = input.status || "Active";
        let dbId = null;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.uoms (code, name, category, type, base_unit, conversion_factor, status)
        VALUES (${code}, ${name}, ${category}, ${type}, ${baseUnit}, ${factor}, ${status})
        RETURNING id, code, name, category, type, base_unit, conversion_factor, status
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            if (row?.id) {
                dbId = String(row.id);
            }
        }
        catch (err) {
            console.warn("DB insert public.uoms error:", err.message);
        }
        const newId = dbId || `UOM-0${inMemoryUoms.length + 1}`;
        const newUom = {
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
    async updateUom(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB update public.uoms error:", err.message);
        }
        const idx = inMemoryUoms.findIndex((u) => matchKey(u, id, ["id", "uomId", "code", "name"]));
        if (idx !== -1) {
            inMemoryUoms[idx] = { ...inMemoryUoms[idx], ...input };
            return inMemoryUoms[idx];
        }
        return { id, ...input };
    }
    async deleteUom(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.uoms
        WHERE id::text = ${id} OR code = ${id} OR name = ${id}
      `);
        }
        catch (err) {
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
    async listPackConfigs(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT 
          id, pack_code, name, sku_id, sku_code, sku_name,
          units_per_pack, pack_type, case_configuration,
          pallet_configuration, pallet_count, packaging_uom,
          tare_weight_kg, gross_weight_kg, status, created_at
        FROM public.packaging
        ORDER BY created_at ASC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            if (rows && rows.length > 0) {
                return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listPackConfigs error:", err.message);
        }
        return tenantId ? [] : inMemoryPackConfigs;
    }
    async createPackConfig(tenantId, input) {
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
        let dbId = null;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            if (row?.id) {
                dbId = String(row.id);
            }
        }
        catch (err) {
            console.warn("DB insert public.packaging error:", err.message);
        }
        const newId = dbId || `PC-0${inMemoryPackConfigs.length + 1}`;
        const newConfig = {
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
    async updatePackConfig(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB update public.packaging error:", err.message);
        }
        const idx = inMemoryPackConfigs.findIndex((p) => matchKey(p, id, ["id", "configId", "packConfigId", "code", "packCode", "name"]));
        if (idx !== -1) {
            inMemoryPackConfigs[idx] = { ...inMemoryPackConfigs[idx], ...input };
            return inMemoryPackConfigs[idx];
        }
        return { id, ...input };
    }
    async deletePackConfig(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.packaging
        WHERE id::text = ${id} OR pack_code = ${id}
      `);
        }
        catch (err) {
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
    async listLineTargets(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                return res.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listLineTargets error:", err.message);
        }
        return inMemoryLineTargets;
    }
    async createLineTarget(tenantId, input) {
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
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
            console.warn("DB createLineTarget error:", err.message);
            throw new Error(`Database error saving line target: ${err.message}`);
        }
        const newTarget = {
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
    async updateLineTarget(tenantId, id, input) {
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
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateLineTarget error:", err.message);
        }
        const idx = inMemoryLineTargets.findIndex((t) => t.id === id || t.targetId === id);
        if (idx !== -1) {
            inMemoryLineTargets[idx] = { ...inMemoryLineTargets[idx], ...input };
            return inMemoryLineTargets[idx];
        }
        return { id, ...input };
    }
    async deleteLineTarget(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.line_targets WHERE id::text = ${id} OR target_id = ${id} OR lower(target_id) = lower(${id})`);
        }
        catch (err) {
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
    async listChangeoverRules(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listChangeoverRules error:", err.message);
            return inMemoryChangeoverRules;
        }
    }
    async createChangeoverRule(tenantId, input) {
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
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            if (res?.rows?.[0]) {
                const r = res.rows[0];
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
        }
        catch (err) {
            console.warn("DB createChangeoverRule error:", err.message);
            throw err;
        }
        const newRule = {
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
    async updateChangeoverRule(tenantId, id, input) {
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
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            if (res?.rows?.[0]) {
                return res.rows[0];
            }
        }
        catch (err) {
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
    async deleteChangeoverRule(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.changeover_rules 
        WHERE id::text = ${id} OR matrix_id = ${id} OR lower(matrix_id) = lower(${id})
      `);
        }
        catch (err) {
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
    async listSanitationClasses(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                return res.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listSanitationClasses error:", err.message);
        }
        return inMemorySanitationClasses;
    }
    async createSanitationClass(tenantId, input) {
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
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
            console.warn("DB createSanitationClass error:", err.message);
        }
        const newSan = {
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
    async updateSanitationClass(tenantId, id, input) {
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
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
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
    async deleteSanitationClass(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.sanitation_classes WHERE id::text = ${id} OR class_id = ${id} OR sanitation_id = ${id} OR lower(code) = lower(${id})`);
        }
        catch (err) {
            console.warn("DB deleteSanitationClass error:", err.message);
        }
        const idx = inMemorySanitationClasses.findIndex((s) => s.id === id || s.sanitationId === id || s.classId === id);
        if (idx !== -1) {
            const deleted = inMemorySanitationClasses.splice(idx, 1);
            return deleted[0];
        }
        return { id, message: "Sanitation class deleted" };
    }
    async listAllergenRules(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT
          id,
          rule_id AS "ruleId",
          allergen_id AS "allergenId",
          allergen_type AS "allergenType",
          allergen_name AS "allergenName",
          sku_id AS "skuId",
          sku_code AS "skuCode",
          risk_level AS "riskLevel",
          cleaning_protocol AS "cleaningProtocol",
          protocol,
          changeover_restriction AS "changeoverRestriction",
          verification_test AS "verificationTest",
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.allergen_rules
        ORDER BY created_at ASC
      `);
            if (res.rows && res.rows.length > 0) {
                return res.rows.map((r) => ({
                    id: r.id,
                    ruleId: r.ruleId || r.id,
                    allergenId: r.allergenId || r.ruleId || r.id,
                    allergenType: r.allergenType || "Botanical / Additive",
                    allergenName: r.allergenName,
                    skuId: r.skuId,
                    skuCode: r.skuCode,
                    riskLevel: r.riskLevel || "High",
                    cleaningProtocol: r.cleaningProtocol || r.protocol || "Full CIP Rinse",
                    protocol: r.cleaningProtocol || r.protocol || "Full CIP Rinse",
                    changeoverRestriction: r.changeoverRestriction || "Mandatory QA clearance sign-off",
                    verificationTest: r.verificationTest || "ATP Swab Validation",
                    status: r.status || "Active",
                    createdAt: r.createdAt,
                    updatedAt: r.updatedAt,
                }));
            }
        }
        catch (err) {
            console.warn("DB listAllergenRules error:", err.message);
        }
        return inMemoryAllergenRules;
    }
    async createAllergenRule(tenantId, input) {
        const ruleIdVal = input.ruleId || input.allergenId || `ALG-0${inMemoryAllergenRules.length + 1}`;
        const typeVal = input.allergenType || "Botanical Extracts";
        const nameVal = input.allergenName || "New Allergen Control Rule";
        const skuIdVal = input.skuId || "";
        const skuCodeVal = input.skuCode || "SKU-5001";
        const riskVal = input.riskLevel || "High Regulatory CCP";
        const protocolVal = input.cleaningProtocol || input.protocol || "Class A Full CIP + ATP Swab Validation";
        const restrictionVal = input.changeoverRestriction || "Mandatory QA sign-off";
        const testVal = input.verificationTest || "ATP Swab < 10 RLU";
        const statVal = input.status || "Active";
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.allergen_rules (
          rule_id, allergen_id, allergen_type, allergen_name, sku_id, sku_code,
          risk_level, cleaning_protocol, protocol, changeover_restriction,
          verification_test, status, created_at, updated_at
        ) VALUES (
          ${ruleIdVal}, ${ruleIdVal}, ${typeVal}, ${nameVal}, ${skuIdVal}, ${skuCodeVal},
          ${riskVal}, ${protocolVal}, ${protocolVal}, ${restrictionVal},
          ${testVal}, ${statVal}, NOW(), NOW()
        )
        ON CONFLICT (rule_id) DO UPDATE SET
          allergen_name = EXCLUDED.allergen_name,
          sku_code = EXCLUDED.sku_code,
          risk_level = EXCLUDED.risk_level,
          cleaning_protocol = EXCLUDED.cleaning_protocol,
          protocol = EXCLUDED.protocol,
          changeover_restriction = EXCLUDED.changeover_restriction,
          verification_test = EXCLUDED.verification_test,
          status = EXCLUDED.status,
          updated_at = NOW()
        RETURNING id, rule_id
      `);
            if (res.rows && res.rows.length > 0) {
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
            console.warn("DB createAllergenRule error:", err.message);
        }
        const newAlg = {
            id: dbId || ruleIdVal,
            ruleId: ruleIdVal,
            allergenId: ruleIdVal,
            allergenType: typeVal,
            allergenName: nameVal,
            skuId: skuIdVal,
            skuCode: skuCodeVal,
            riskLevel: riskVal,
            cleaningProtocol: protocolVal,
            protocol: protocolVal,
            changeoverRestriction: restrictionVal,
            verificationTest: testVal,
            status: statVal,
        };
        inMemoryAllergenRules.unshift(newAlg);
        return newAlg;
    }
    async updateAllergenRule(tenantId, id, input) {
        try {
            const nameVal = input.allergenName;
            const skuCodeVal = input.skuCode;
            const skuIdVal = input.skuId;
            const riskVal = input.riskLevel;
            const protocolVal = input.cleaningProtocol || input.protocol;
            const restrictionVal = input.changeoverRestriction;
            const testVal = input.verificationTest;
            const statVal = input.status;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        UPDATE public.allergen_rules
        SET
          allergen_name = COALESCE(${nameVal}, allergen_name),
          sku_code = COALESCE(${skuCodeVal}, sku_code),
          sku_id = COALESCE(${skuIdVal}, sku_id),
          risk_level = COALESCE(${riskVal}, risk_level),
          cleaning_protocol = COALESCE(${protocolVal}, cleaning_protocol),
          protocol = COALESCE(${protocolVal}, protocol),
          changeover_restriction = COALESCE(${restrictionVal}, changeover_restriction),
          verification_test = COALESCE(${testVal}, verification_test),
          status = COALESCE(${statVal}, status),
          updated_at = NOW()
        WHERE id::text = ${id} OR rule_id = ${id} OR allergen_id = ${id}
      `);
        }
        catch (err) {
            console.warn("DB updateAllergenRule error:", err.message);
        }
        const idx = inMemoryAllergenRules.findIndex((a) => a.id === id || a.allergenId === id || a.ruleId === id);
        if (idx !== -1) {
            inMemoryAllergenRules[idx] = {
                ...inMemoryAllergenRules[idx],
                ...input,
                allergenName: input.allergenName || inMemoryAllergenRules[idx].allergenName,
            };
            return inMemoryAllergenRules[idx];
        }
        return { id, ...input };
    }
    async deleteAllergenRule(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.allergen_rules WHERE id::text = ${id} OR rule_id = ${id} OR allergen_id = ${id}`);
        }
        catch (err) {
            console.warn("DB deleteAllergenRule error:", err.message);
        }
        const idx = inMemoryAllergenRules.findIndex((a) => a.id === id || a.allergenId === id || a.ruleId === id);
        if (idx !== -1) {
            const deleted = inMemoryAllergenRules.splice(idx, 1);
            return deleted[0];
        }
        return { id, message: "Allergen rule deleted" };
    }
    // ==========================================
    // 14. SKUs, BOMs, ASSETS, STAFF, SPECS
    // ==========================================
    async listSkus(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT s.*, pf.name AS family_name, pf.code AS family_code
        FROM public.skus s
        LEFT JOIN public.product_families pf ON pf.id = s.family_id
        ORDER BY s.created_at DESC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            if (rows) {
                return rows.map((s) => ({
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
        }
        catch (err) {
            console.warn("DB listSkus error:", err.message);
        }
        return [];
    }
    async createSku(tenantId, input) {
        const newId = `SKU-00${inMemorySkus.length + 1}`;
        const newSku = {
            id: newId,
            skuId: newId,
            skuCode: input.skuCode || input.code || `SKU-500${inMemorySkus.length + 1}`,
            code: input.skuCode || input.code || `SKU-500${inMemorySkus.length + 1}`,
            name: input.name,
            category: input.category || "Finished Goods",
            itemType: input.itemType || "Finished Good",
            familyId: input.familyId || "",
            family: input.family || "",
            uom: input.uom || "Bottles",
            plantId: input.plantId || "PLT-01",
            stdCost: Number(input.stdCost || input.standardCost) || 0.50,
            revision: input.revision || "R1",
            status: input.status || "Active",
            approvalStatus: input.approvalStatus || "Approved",
            shelfLifeDays: Number(input.shelfLifeDays) || 365,
            packConfigCode: input.packConfigCode || "PCK-5001-24",
            packSize: input.packSize || "24 x 500ml",
            eligibleLineIds: input.eligibleLineIds || ["LIN-01", "LIN-02"],
            stdRunRateBPH: Number(input.stdRunRateBPH) || 38000,
            expectedYieldPct: Number(input.expectedYieldPct) || 99.0,
        };
        inMemorySkus.unshift(newSku);
        try {
            // Use tenantId from request; if missing, fallback to first tenant in DB
            let tId = tenantId;
            if (!tId) {
                const [firstTenant] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                tId = firstTenant?.id;
            }
            if (!tId)
                throw new Error("No tenantId available to persist SKU");
            const cat = input.category || newSku.category || "Finished Goods";
            const costRaw = String(newSku.stdCost || "0").replace(/[^\d.]/g, "");
            const [insertedSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
                tenantId: tId,
                plantId: (newSku.plantId && newSku.plantId.includes("-") && newSku.plantId.length > 20) ? newSku.plantId : null,
                skuCode: newSku.skuCode,
                name: newSku.name,
                category: cat,
                uom: newSku.uom,
                standardCost: isNaN(Number(costRaw)) ? "0" : costRaw,
                shelfLifeDays: newSku.shelfLifeDays,
                familyId: isUuidValue(input.familyId) ? input.familyId : null,
                isActive: newSku.status !== "Inactive",
            }).returning();
            if (insertedSku) {
                newSku.id = insertedSku.id;
                newSku.skuId = insertedSku.id;
            }
        }
        catch (err) {
            console.warn("DB insert sku error:", err.message);
            throw new Error(`Database error saving SKU: ${err.message}`);
        }
        return newSku;
    }
    async updateSku(tenantId, id, input) {
        const idx = inMemorySkus.findIndex((s) => matchKey(s, id, ["id", "skuId", "skuCode", "code", "name"]));
        if (idx !== -1) {
            inMemorySkus[idx] = { ...inMemorySkus[idx], ...input, lastUpdated: new Date().toISOString().substring(0, 10) };
        }
        // Persist to PostgreSQL by matching on skuCode or id
        try {
            const cat = input.category !== undefined ? input.category : undefined;
            const updates = {};
            if (input.name)
                updates.name = input.name;
            if (input.skuCode || input.code)
                updates.skuCode = input.skuCode || input.code;
            if (cat)
                updates.category = cat;
            if (input.uom)
                updates.uom = input.uom;
            if (input.familyId !== undefined)
                updates.familyId = isUuidValue(input.familyId) ? input.familyId : null;
            if (input.plantId && input.plantId.includes("-") && input.plantId.length > 20)
                updates.plantId = input.plantId;
            if (input.description !== undefined)
                updates.description = input.description;
            if (input.stdCost !== undefined || input.standardCost !== undefined) {
                const raw = String(input.stdCost || input.standardCost || "0").replace(/[^\d.]/g, "");
                updates.standardCost = isNaN(Number(raw)) ? "0" : raw;
            }
            // DB skus table has no 'status' column — map to is_active boolean
            if (input.status !== undefined)
                updates.isActive = (input.status === "Active" || input.status === "ACTIVE" || input.status === true);
            if (input.isActive !== undefined)
                updates.isActive = Boolean(input.isActive);
            if (Object.keys(updates).length > 0) {
                // Try matching by UUID first, then by skuCode
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
                if (isUuid) {
                    await database_js_1.db.update(masterData_js_1.skus).set(updates).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.id, id));
                }
                else {
                    await database_js_1.db.update(masterData_js_1.skus).set(updates).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, id));
                }
            }
        }
        catch (err) {
            console.warn("DB update sku error:", err.message);
        }
        return idx !== -1 ? inMemorySkus[idx] : { id, ...input };
    }
    async deleteSku(tenantId, id) {
        const idx = inMemorySkus.findIndex((s) => matchKey(s, id, ["id", "skuId", "skuCode", "code", "name"]));
        let deleted = { id, message: "SKU deleted" };
        if (idx !== -1) {
            deleted = inMemorySkus.splice(idx, 1)[0];
        }
        // Persist delete to PostgreSQL
        try {
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
            let targetSkuId = id;
            if (!isUuid) {
                const found = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, id)).limit(1);
                if (found[0]?.id)
                    targetSkuId = found[0].id;
            }
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.inventory_transactions WHERE lot_id IN (SELECT id FROM public.inventory_lots WHERE sku_id::text = ${targetSkuId})`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.inventory_lots WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.batches WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.customer_orders WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.forecasts WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.production_orders WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.quality_specs WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.bom_items WHERE component_sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.boms WHERE sku_id::text = ${targetSkuId}`);
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.skus WHERE id::text = ${targetSkuId} OR sku_code = ${id}`);
        }
        catch (err) {
            console.warn("DB delete sku error:", err.message);
        }
        return deleted;
    }
    async listBoms(tenantId) {
        try {
            // Fetch ALL BOMs from DB (no strict tenant filter) so data is always visible.
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT 
          b.id,
          COALESCE(b.bom_number, b.name, b.id::text) AS bom_number,
          b.name,
          b.version,
          b.batch_size,
          b.batch_uom,
          b.yield_percent,
          b.status,
          COALESCE(b.approval_status, 'Approved') AS approval_status,
          b.created_by,
          b.created_at,
          b.updated_at,
          s.id AS sku_id,
          s.sku_code,
          s.name AS sku_name
        FROM public.boms b
        LEFT JOIN public.skus s ON b.sku_id = s.id
        ORDER BY b.created_at DESC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            if (rows && rows.length > 0) {
                // Also fetch bom_items for each bom
                let allItems = [];
                try {
                    const itemsRes = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
            SELECT 
              bi.id, bi.bom_id, bi.component_sku_id, bi.quantity, bi.scrap_percentage, bi.uom, bi.sequence, bi.stage,
              COALESCE(bi.component_name, s.name) AS component_name,
              COALESCE(bi.sku_code, s.sku_code) AS sku_code
            FROM public.bom_items bi
            LEFT JOIN public.skus s ON bi.component_sku_id = s.id
            ORDER BY bi.sequence ASC
          `);
                    allItems = itemsRes?.rows || (Array.isArray(itemsRes) ? itemsRes : []);
                }
                catch (itemErr) {
                    console.warn("DB list bom_items error:", itemErr.message);
                }
                return rows.map((r) => {
                    const bomItems = allItems.filter((it) => String(it.bom_id) === String(r.id));
                    const components = bomItems.length > 0
                        ? bomItems.map((bi) => ({
                            id: String(bi.id),
                            skuId: bi.component_sku_id ? String(bi.component_sku_id) : undefined,
                            skuCode: bi.sku_code || "ING-1001",
                            name: bi.component_name || "Component Ingredient",
                            quantity: Number(bi.quantity) || 100,
                            uom: bi.uom || "Kg",
                            scrapFactor: `${bi.scrap_percentage || 0}%`,
                            type: bi.stage || "Ingredient"
                        }))
                        : [
                            { id: `cmp-${r.id}`, skuId: r.sku_id ? String(r.sku_id) : "SKU-101", skuCode: r.sku_code || "ING-1001", name: r.sku_name || "Active Recipe Component", quantity: 1, uom: r.batch_uom || "Liters" }
                        ];
                    const statusDisplay = (r.status || "ACTIVE").toUpperCase() === "ACTIVE" ? "Active" : (r.status || "Active");
                    return {
                        id: String(r.id),
                        bomId: String(r.id),
                        bomNumber: r.bom_number || `BOM-${String(r.id).substring(0, 4)}`,
                        finishedSkuId: r.sku_id ? String(r.sku_id) : "SKU-001",
                        finishedSkuCode: r.sku_code || "SKU-5001",
                        finishedSkuName: r.name || r.sku_name || "Finished Meat Product",
                        revision: r.version || "R1",
                        batchSize: `${Number(r.batch_size || 10000).toLocaleString()} ${r.batch_uom || 'LBS'}`,
                        yieldTarget: `${Number(r.yield_percent || 99.0).toFixed(1)}%`,
                        expectedYieldPct: Number(r.yield_percent) || 99.0,
                        status: statusDisplay,
                        approvalStatus: r.approval_status || "Approved",
                        createdBy: r.created_by || "Alex Morgan",
                        lastUpdated: r.updated_at ? new Date(r.updated_at).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
                        components,
                        revisionHistory: [
                            { revision: r.version || "R1", status: r.approval_status || "Approved", createdBy: r.created_by || "Alex Morgan", date: new Date(r.created_at).toISOString().substring(0, 10), changes: "Formulation active in PostgreSQL public.boms", approvedBy: "Dr. Rachel Thorne" }
                        ]
                    };
                });
            }
        }
        catch (err) {
            console.warn("DB listBoms error:", err.message);
        }
        return [];
    }
    async getBomById(tenantId, id) {
        const list = await this.listBoms(tenantId);
        const found = list.find((b) => b.id === id || b.bomId === id || b.bomNumber === id);
        if (!found)
            throw new AppError_js_1.NotFoundError("BOM Recipe");
        return found;
    }
    async createBom(tenantId, input) {
        try {
            // 1. Resolve tenantId
            let resolvedTenantId = tenantId;
            if (resolvedTenantId) {
                const [tCheck] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).where((0, drizzle_orm_1.eq)(tenants_js_1.tenants.id, resolvedTenantId)).limit(1);
                if (!tCheck)
                    resolvedTenantId = undefined;
            }
            if (!resolvedTenantId) {
                const [firstTenant] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = firstTenant?.id;
            }
            if (!resolvedTenantId)
                throw new Error("No tenant available");
            // 2. Resolve or create finished product SKU
            let skuId = null;
            if (input.finishedSkuId || input.skuId) {
                const rawSku = input.finishedSkuId || input.skuId;
                const isUuid = rawSku && rawSku.length === 36 && rawSku.includes("-");
                const condition = isUuid
                    ? (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.id, rawSku), (0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, rawSku), (0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, rawSku))
                    : (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, rawSku), (0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, rawSku));
                const [skuMatch] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where(condition).limit(1);
                if (skuMatch)
                    skuId = skuMatch.id;
            }
            if (!skuId && input.finishedSkuName) {
                const [nameMatch] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where((0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, input.finishedSkuName)).limit(1);
                if (nameMatch)
                    skuId = nameMatch.id;
            }
            if (!skuId) {
                const [fallbackSku] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).limit(1);
                if (fallbackSku) {
                    skuId = fallbackSku.id;
                }
                else {
                    throw new Error("No SKU available in database. Please register an SKU first in SKU Master.");
                }
            }
            // 3. Prepare BOM fields
            const bomNumber = String(input.bomNumber || `BOM-${Math.floor(5000 + Math.random() * 900)}`).trim();
            const name = String(input.finishedSkuName || input.name || bomNumber).trim();
            const version = input.revision || "R1";
            const batchSizeNum = Number(String(input.batchSize || "10000").replace(/[^\d.]/g, "")) || 10000;
            const batchUom = String(input.batchSize || "").toLowerCase().includes("liter") ? "Liters" : "Units";
            const yieldNum = Number(String(input.yieldTarget || input.yieldPercent || "99.0").replace(/[^\d.]/g, "")) || 99.0;
            const status = input.status || "Draft";
            const approvalStatus = input.approvalStatus || (status === "Active" ? "Approved" : "Draft");
            const createdBy = input.createdBy || "Sarah Jenkins";
            // 4. Insert into public.boms
            const [inserted] = await database_js_1.db.insert(masterData_js_1.boms).values({
                tenantId: resolvedTenantId,
                skuId: skuId,
                bomNumber,
                name,
                version,
                batchSize: String(batchSizeNum),
                batchUom,
                yieldPercent: String(yieldNum),
                status,
                approvalStatus,
                createdBy,
                isDefault: true,
            }).returning();
            const newBomId = inserted.id;
            // 5. Insert components
            const componentsRes = [];
            if (Array.isArray(input.components) && input.components.length > 0) {
                for (let i = 0; i < input.components.length; i++) {
                    const comp = input.components[i];
                    let compSkuId = null;
                    if (comp.skuId || comp.skuCode) {
                        const raw = comp.skuId || comp.skuCode;
                        const isUuid = raw && raw.length === 36 && raw.includes("-");
                        const condition = isUuid
                            ? (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.id, raw), (0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, raw), (0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, comp.name || ""))
                            : (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, raw), (0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, comp.name || ""));
                        const [cMatch] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where(condition).limit(1);
                        if (cMatch)
                            compSkuId = cMatch.id;
                    }
                    if (!compSkuId && comp.name) {
                        const [cMatch] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where((0, drizzle_orm_1.ilike)(masterData_js_1.skus.name, comp.name)).limit(1);
                        if (cMatch)
                            compSkuId = cMatch.id;
                    }
                    if (!compSkuId) {
                        try {
                            const [newCompSku] = await database_js_1.db.insert(masterData_js_1.skus).values({
                                tenantId: resolvedTenantId,
                                skuCode: comp.skuCode || `ING-${Date.now().toString().slice(-4)}-${i}`,
                                name: comp.name || "Recipe Component",
                                category: "RAW_MATERIAL",
                                uom: comp.uom || "Kg",
                                standardCost: "5.00",
                                isActive: true,
                            }).returning({ id: masterData_js_1.skus.id });
                            if (newCompSku)
                                compSkuId = newCompSku.id;
                        }
                        catch { }
                    }
                    const [insItem] = await database_js_1.db.insert(masterData_js_1.bomItems).values({
                        bomId: newBomId,
                        componentSkuId: compSkuId || skuId,
                        componentName: comp.name || "Component Ingredient",
                        skuCode: comp.skuCode || "ING-1001",
                        quantity: String(Number(comp.quantity) || 100),
                        scrapPercentage: String(Number(String(comp.scrapFactor || "0.5").replace(/[^\d.]/g, "")) || 0.5),
                        uom: comp.uom || "Kg",
                        sequence: i + 1,
                        stage: comp.type || "MIXING",
                    }).returning();
                    componentsRes.push({
                        id: insItem?.id || `cmp-${i}`,
                        skuId: compSkuId || skuId,
                        skuCode: comp.skuCode || "ING-1001",
                        name: comp.name || "Component Ingredient",
                        quantity: Number(comp.quantity) || 100,
                        uom: comp.uom || "Kg",
                        scrapFactor: `${comp.scrapFactor || "0.5%"}`,
                        type: comp.type || "MIXING"
                    });
                }
            }
            return {
                id: newBomId,
                bomId: newBomId,
                bomNumber,
                finishedSkuId: skuId,
                finishedSkuName: name,
                finishedSkuCode: input.finishedSkuCode || "SKU-5001",
                revision: version,
                batchSize: `${batchSizeNum.toLocaleString()} ${batchUom}`,
                yieldTarget: `${yieldNum.toFixed(1)}%`,
                status: status === "ACTIVE" ? "Active" : status,
                approvalStatus,
                components: componentsRes.length > 0 ? componentsRes : (input.components || []),
                createdBy,
                lastUpdated: new Date().toISOString().substring(0, 10),
                revisionHistory: [
                    { revision: version, status: approvalStatus, createdBy, date: new Date().toISOString().substring(0, 10), changes: "Initial BOM Draft Formulation registered in DB.", approvedBy: approvalStatus === "Approved" ? "Dr. Rachel Thorne" : "-" }
                ]
            };
        }
        catch (err) {
            console.warn("DB createBom error:", err.message);
            throw err;
        }
    }
    async updateBom(tenantId, id, input) {
        try {
            const updates = { updatedAt: new Date() };
            if (input.bomNumber)
                updates.bomNumber = input.bomNumber;
            if (input.finishedSkuName || input.name)
                updates.name = input.finishedSkuName || input.name;
            if (input.batchSize)
                updates.batchSize = String(Number(String(input.batchSize).replace(/[^\d.]/g, "")) || 10000);
            if (input.yieldTarget || input.yieldPercent)
                updates.yieldPercent = String(Number(String(input.yieldTarget || input.yieldPercent).replace(/[^\d.]/g, "")) || 99.0);
            if (input.status)
                updates.status = input.status;
            if (input.approvalStatus)
                updates.approvalStatus = input.approvalStatus;
            if (input.revision)
                updates.version = input.revision;
            const [foundBom] = await database_js_1.db.select().from(masterData_js_1.boms).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.boms.id, id), (0, drizzle_orm_1.eq)(masterData_js_1.boms.bomNumber, id), (0, drizzle_orm_1.eq)(masterData_js_1.boms.name, id))).limit(1);
            if (foundBom) {
                await database_js_1.db.update(masterData_js_1.boms).set(updates).where((0, drizzle_orm_1.eq)(masterData_js_1.boms.id, foundBom.id));
                if (Array.isArray(input.components) && input.components.length > 0) {
                    await database_js_1.db.delete(masterData_js_1.bomItems).where((0, drizzle_orm_1.eq)(masterData_js_1.bomItems.bomId, foundBom.id));
                    for (let i = 0; i < input.components.length; i++) {
                        const comp = input.components[i];
                        await database_js_1.db.insert(masterData_js_1.bomItems).values({
                            bomId: foundBom.id,
                            componentSkuId: foundBom.skuId,
                            componentName: comp.name || "Component Ingredient",
                            skuCode: comp.skuCode || "ING-1001",
                            quantity: String(Number(comp.quantity) || 100),
                            scrapPercentage: String(Number(String(comp.scrapFactor || "0.5").replace(/[^\d.]/g, "")) || 0.5),
                            uom: comp.uom || "Kg",
                            sequence: i + 1,
                            stage: comp.type || "MIXING",
                        });
                    }
                }
            }
            else {
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `
          UPDATE public.boms
          SET 
            bom_number = COALESCE(${updates.bomNumber || null}, bom_number),
            name = COALESCE(${updates.name || null}, name),
            batch_size = COALESCE(${updates.batchSize != null ? updates.batchSize : null}, batch_size),
            yield_percent = COALESCE(${updates.yieldPercent != null ? updates.yieldPercent : null}, yield_percent),
            status = COALESCE(${updates.status || null}, status),
            approval_status = COALESCE(${updates.approvalStatus || null}, approval_status),
            version = COALESCE(${updates.version || null}, version),
            updated_at = now()
          WHERE id::text = ${id} OR bom_number = ${id} OR name = ${id}
        `);
            }
            return { id, ...input, message: "BOM updated in public.boms" };
        }
        catch (err) {
            console.warn("DB updateBom error:", err.message);
            return { id, ...input };
        }
    }
    async deleteBom(tenantId, id) {
        try {
            const [foundBom] = await database_js_1.db.select().from(masterData_js_1.boms).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.boms.id, id), (0, drizzle_orm_1.eq)(masterData_js_1.boms.bomNumber, id), (0, drizzle_orm_1.eq)(masterData_js_1.boms.name, id))).limit(1);
            if (foundBom) {
                await database_js_1.db.delete(masterData_js_1.bomItems).where((0, drizzle_orm_1.eq)(masterData_js_1.bomItems.bomId, foundBom.id));
                await database_js_1.db.delete(masterData_js_1.boms).where((0, drizzle_orm_1.eq)(masterData_js_1.boms.id, foundBom.id));
            }
            else {
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE id::text = ${id} OR bom_number = ${id})`);
                await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.boms WHERE id::text = ${id} OR bom_number = ${id} OR name = ${id}`);
            }
            return { id, message: "BOM deleted from public.boms" };
        }
        catch (err) {
            console.warn("DB deleteBom error:", err.message);
            return { id, message: "BOM deleted" };
        }
    }
    async listAssetTypes(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT id, name, code, description, created_at 
        FROM public.asset_types 
        ORDER BY name ASC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((r) => ({
                id: String(r.id),
                name: r.name,
                code: r.code || "",
                description: r.description || "",
                createdAt: r.created_at
            }));
        }
        catch (e) {
            console.warn("DB listAssetTypes error:", e.message);
            return [];
        }
    }
    async createAssetType(tenantId, input) {
        try {
            const name = String(input.name || "").trim();
            if (!name) {
                throw new Error("Asset type name is required");
            }
            const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
            const description = input.description || "";
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.asset_types (name, code, description, created_at, updated_at)
        VALUES (${name}, ${code}, ${description}, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, updated_at = NOW()
        RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            return {
                id: String(row?.id || ""),
                name: row?.name || name,
                code: row?.code || code,
                description: row?.description || description,
                createdAt: row?.created_at || new Date().toISOString()
            };
        }
        catch (err) {
            console.warn("DB createAssetType error:", err.message);
            throw err;
        }
    }
    async updateAssetType(tenantId, id, input) {
        try {
            const name = String(input.name || "").trim();
            if (!name) {
                throw new Error("Asset type name is required");
            }
            const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
            const description = input.description || "";
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        UPDATE public.asset_types 
        SET name = ${name}, code = ${code}, description = ${description}, updated_at = NOW()
        WHERE id::text = ${id} OR code = ${id}
        RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            return {
                id: String(row?.id || id),
                name: row?.name || name,
                code: row?.code || code,
                description: row?.description || description,
                createdAt: row?.created_at,
                updatedAt: row?.updated_at || new Date().toISOString()
            };
        }
        catch (err) {
            console.warn("DB updateAssetType error:", err.message);
            throw err;
        }
    }
    async deleteAssetType(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.asset_types WHERE id::text = ${id} OR code = ${id} OR name = ${id}`);
            return { id, message: "Asset type deleted successfully" };
        }
        catch (err) {
            console.warn("DB deleteAssetType error:", err.message);
            throw err;
        }
    }
    async listCriticalityLevels(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        SELECT id, name, code, description, created_at 
        FROM public.criticality_levels 
        ORDER BY name ASC
      `);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((r) => ({
                id: String(r.id),
                name: r.name,
                code: r.code || "",
                description: r.description || "",
                createdAt: r.created_at
            }));
        }
        catch (e) {
            console.warn("DB listCriticalityLevels error:", e.message);
            return [];
        }
    }
    async createCriticalityLevel(tenantId, input) {
        try {
            const name = String(input.name || "").trim();
            if (!name) {
                throw new Error("Criticality rating name is required");
            }
            const code = (input.code || name.replace(/[^A-Z0-9]/gi, "").substring(0, 8)).toUpperCase();
            const description = input.description || "";
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.criticality_levels (name, code, description, created_at, updated_at)
        VALUES (${name}, ${code}, ${description}, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, updated_at = NOW()
        RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            return {
                id: String(row?.id || ""),
                name: row?.name || name,
                code: row?.code || code,
                description: row?.description || description,
                createdAt: row?.created_at || new Date().toISOString()
            };
        }
        catch (err) {
            console.warn("DB createCriticalityLevel error:", err.message);
            throw err;
        }
    }
    async deleteCriticalityLevel(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.criticality_levels WHERE id::text = ${id} OR code = ${id} OR name = ${id}`);
            return { id, message: "Criticality level deleted successfully" };
        }
        catch (err) {
            console.warn("DB deleteCriticalityLevel error:", err.message);
            throw err;
        }
    }
    async listAssets(tenantId, plantId) {
        try {
            const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";
            const isUuid = plantId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId);
            let rows;
            if (isUuid) {
                rows = await database_js_1.db.select().from(masterData_js_1.assets).where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(masterData_js_1.assets.tenantId, tId), (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.assets.plantId, plantId), (0, drizzle_orm_1.isNull)(masterData_js_1.assets.plantId)))).orderBy((0, drizzle_orm_1.desc)(masterData_js_1.assets.createdAt));
            }
            else {
                rows = await database_js_1.db.select().from(masterData_js_1.assets).where((0, drizzle_orm_1.eq)(masterData_js_1.assets.tenantId, tId)).orderBy((0, drizzle_orm_1.desc)(masterData_js_1.assets.createdAt));
            }
            if (!rows || rows.length === 0) {
                rows = await database_js_1.db.select().from(masterData_js_1.assets).orderBy((0, drizzle_orm_1.desc)(masterData_js_1.assets.createdAt));
            }
            const linesList = await database_js_1.db.select({ id: masterData_js_1.productionLines.id, name: masterData_js_1.productionLines.name, code: masterData_js_1.productionLines.code }).from(masterData_js_1.productionLines);
            const lineMap = new Map();
            linesList.forEach(l => {
                lineMap.set(l.id, l.name);
            });
            const plantsList = await database_js_1.db.select({ id: tenants_js_1.plants.id, name: tenants_js_1.plants.name, code: tenants_js_1.plants.code }).from(tenants_js_1.plants);
            const plantMap = new Map();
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
        }
        catch (err) {
            console.error("listAssets error:", err.message);
            return [];
        }
    }
    async createAsset(tenantId, input) {
        const tId = tenantId || "aa3183d2-709b-42a8-add1-b2e4b2d873b0";
        let plantId = input.plantId;
        let resolvedPlantName = input.plant ? String(input.plant).trim() : null;
        if (!plantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId)) {
            if (resolvedPlantName) {
                const matchedPlant = await database_js_1.db
                    .select({ id: tenants_js_1.plants.id, name: tenants_js_1.plants.name })
                    .from(tenants_js_1.plants)
                    .where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(tenants_js_1.plants.code, resolvedPlantName), (0, drizzle_orm_1.ilike)(tenants_js_1.plants.name, `%${resolvedPlantName}%`)))
                    .limit(1);
                if (matchedPlant[0]) {
                    plantId = matchedPlant[0].id;
                    resolvedPlantName = matchedPlant[0].name;
                }
            }
            if (!plantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plantId)) {
                const p = await database_js_1.db.select({ id: tenants_js_1.plants.id, name: tenants_js_1.plants.name }).from(tenants_js_1.plants).limit(1);
                plantId = p[0]?.id || "bead41e2-b735-41b8-bd00-bdba1682fb6a";
                if (!resolvedPlantName && p[0]?.name)
                    resolvedPlantName = p[0].name;
            }
        }
        let lineId = input.lineId || null;
        let resolvedLineName = input.line ? String(input.line).trim() : null;
        const rawLineLookup = lineId || resolvedLineName;
        if (rawLineLookup && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawLineLookup)) {
            const pl = await database_js_1.db
                .select({ id: masterData_js_1.productionLines.id, name: masterData_js_1.productionLines.name })
                .from(masterData_js_1.productionLines)
                .where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.productionLines.name, rawLineLookup), (0, drizzle_orm_1.eq)(masterData_js_1.productionLines.code, rawLineLookup), (0, drizzle_orm_1.ilike)(masterData_js_1.productionLines.name, `%${rawLineLookup}%`)))
                .limit(1);
            lineId = pl[0]?.id || null;
            if (pl[0]?.name && !resolvedLineName)
                resolvedLineName = pl[0].name;
        }
        // Preserve explicit custom Asset IDs; auto-generate only if blank or generic placeholder
        let assetCode = input.assetCode || input.assetId || input.id;
        const cleanedCode = assetCode ? String(assetCode).trim().toUpperCase() : "";
        const isBlankOrPlaceholder = !cleanedCode || /^ASSET-\d+$/i.test(cleanedCode);
        let needsAutoCode = isBlankOrPlaceholder;
        if (!needsAutoCode) {
            const existingCheck = await database_js_1.db.select({ id: masterData_js_1.assets.id }).from(masterData_js_1.assets).where((0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(masterData_js_1.assets.tenantId, tId), (0, drizzle_orm_1.eq)(masterData_js_1.assets.assetCode, cleanedCode))).limit(1);
            if (existingCheck[0]) {
                assetCode = cleanedCode;
            }
            else {
                assetCode = cleanedCode;
            }
        }
        if (needsAutoCode) {
            try {
                const existingRes = await database_js_1.db.execute((0, drizzle_orm_1.sql) `SELECT asset_code FROM public.assets`);
                const rows = (existingRes?.rows || (Array.isArray(existingRes) ? existingRes : []));
                let maxNum = 0;
                for (const r of rows) {
                    const match = String(r.asset_code || "").match(/^AST-(\d+)$/i);
                    if (match) {
                        const n = parseInt(match[1], 10);
                        if (n > maxNum)
                            maxNum = n;
                    }
                }
                assetCode = `AST-${String(maxNum + 1).padStart(3, "0")}`;
            }
            catch {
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
        const [inserted] = await database_js_1.db.insert(masterData_js_1.assets).values({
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
            operatingHours: Number.isFinite(operatingHours) ? operatingHours : null,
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
    async updateAsset(tenantId, id, input) {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        const condition = isUuid
            ? (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.assets.id, id), (0, drizzle_orm_1.eq)(masterData_js_1.assets.assetCode, id))
            : (0, drizzle_orm_1.eq)(masterData_js_1.assets.assetCode, id);
        let existing = await database_js_1.db.select().from(masterData_js_1.assets).where(condition);
        if (!existing[0]) {
            const fallback = await database_js_1.db.select().from(masterData_js_1.assets).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.ilike)(masterData_js_1.assets.assetCode, id), (0, drizzle_orm_1.ilike)(masterData_js_1.assets.name, id)));
            if (!fallback[0]) {
                throw new AppError_js_1.NotFoundError(`Asset not found: ${id}`);
            }
            existing = fallback;
        }
        const target = existing[0];
        const updateData = {
            updatedAt: new Date(),
        };
        if (input.name !== undefined)
            updateData.name = String(input.name).trim();
        if (input.assetCode !== undefined || input.newId !== undefined) {
            updateData.assetCode = String(input.assetCode || input.newId).trim();
        }
        if (input.status !== undefined)
            updateData.status = String(input.status).toUpperCase();
        if (input.health !== undefined || input.healthPercent !== undefined) {
            updateData.healthPercent = Number(input.health ?? input.healthPercent);
        }
        if (input.criticality !== undefined || input.criticalLevel !== undefined) {
            updateData.criticalLevel = String(input.criticality || input.criticalLevel);
        }
        if (input.manufacturer !== undefined)
            updateData.manufacturer = input.manufacturer ? String(input.manufacturer).trim() : null;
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
            }
            else {
                const [foundLine] = await database_js_1.db
                    .select({ id: masterData_js_1.productionLines.id })
                    .from(masterData_js_1.productionLines)
                    .where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.productionLines.code, lineVal), (0, drizzle_orm_1.ilike)(masterData_js_1.productionLines.name, `%${lineVal}%`)))
                    .limit(1);
                if (foundLine)
                    updateData.lineId = foundLine.id;
            }
        }
        if (input.location !== undefined)
            updateData.location = input.location ? String(input.location).trim() : null;
        if (input.serialNumber !== undefined)
            updateData.serialNumber = input.serialNumber ? String(input.serialNumber).trim() : null;
        if (input.nameplatePower !== undefined)
            updateData.nameplatePower = input.nameplatePower ? String(input.nameplatePower).trim() : null;
        if (input.ratedSpeed !== undefined)
            updateData.ratedSpeed = input.ratedSpeed ? String(input.ratedSpeed).trim() : null;
        if (input.warrantyExpiry !== undefined)
            updateData.warrantyExpiry = input.warrantyExpiry ? String(input.warrantyExpiry).trim() : null;
        if (input.operatingHours !== undefined || input.runtimeHours !== undefined) {
            const h = input.operatingHours ?? input.runtimeHours;
            updateData.operatingHours = h != null && h !== "" && h !== "null" ? Number(h) : null;
        }
        if (input.commissionDate !== undefined || input.installDate !== undefined || input.installedDate !== undefined) {
            const d = input.commissionDate ?? input.installDate ?? input.installedDate;
            updateData.installDate = d && d !== "null" && d !== "" ? new Date(d) : null;
        }
        const [updated] = await database_js_1.db.update(masterData_js_1.assets).set(updateData).where((0, drizzle_orm_1.eq)(masterData_js_1.assets.id, target.id)).returning();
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
    async deleteAsset(tenantId, id) {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        const condition = isUuid
            ? (0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.assets.id, id), (0, drizzle_orm_1.eq)(masterData_js_1.assets.assetCode, id))
            : (0, drizzle_orm_1.eq)(masterData_js_1.assets.assetCode, id);
        let existing = await database_js_1.db.select().from(masterData_js_1.assets).where(condition);
        if (!existing[0]) {
            const fallback = await database_js_1.db.select().from(masterData_js_1.assets).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.ilike)(masterData_js_1.assets.assetCode, id), (0, drizzle_orm_1.ilike)(masterData_js_1.assets.name, id)));
            if (!fallback[0]) {
                throw new AppError_js_1.NotFoundError(`Asset not found: ${id}`);
            }
            existing = fallback;
        }
        const target = existing[0];
        await database_js_1.db.delete(masterData_js_1.assets).where((0, drizzle_orm_1.eq)(masterData_js_1.assets.id, target.id));
        return {
            success: true,
            id: target.assetCode,
            dbId: target.id,
            message: `Asset ${target.assetCode} (${target.name}) deleted successfully`,
        };
    }
    async listStaff(tenantId, plantId) {
        try {
            let query = (0, drizzle_orm_1.sql) `SELECT * FROM public.staff`;
            if (plantId && plantId !== "ALL") {
                const isUuid = plantId.length === 36 && plantId.includes("-");
                if (isUuid) {
                    query = (0, drizzle_orm_1.sql) `SELECT * FROM public.staff WHERE (plant_id IS NULL OR plant_id = ${plantId}::uuid)`;
                }
                else {
                    query = (0, drizzle_orm_1.sql) `
            SELECT * FROM public.staff 
            WHERE plant_id IS NULL 
               OR plant_id::text = ${plantId}
               OR plant_id IN (SELECT id FROM public.plants WHERE code = ${plantId} OR id::text = ${plantId})
               OR NOT EXISTS (SELECT 1 FROM public.plants WHERE id::text = ${plantId})
          `;
                }
            }
            query = (0, drizzle_orm_1.sql) `${query} ORDER BY created_at DESC`;
            const res = await database_js_1.db.execute(query);
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((s) => ({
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
        }
        catch (err) {
            console.warn("DB listStaff error:", err.message);
            return [];
        }
    }
    async createStaff(tenantId, input) {
        try {
            let resolvedTenantId = tenantId;
            if (!resolvedTenantId) {
                const [t] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = t?.id;
            }
            // Auto-increment code: EMP-001, EMP-002, EMP-003...
            let code = input.employeeCode || input.employeeId;
            const isAutoFormat = !code || code.startsWith("EMP-00") || code.startsWith("EMP-");
            if (isAutoFormat) {
                const existingRes = await database_js_1.db.execute((0, drizzle_orm_1.sql) `SELECT employee_code FROM public.staff`);
                const rows = (existingRes?.rows || (Array.isArray(existingRes) ? existingRes : []));
                let maxNum = 0;
                for (const r of rows) {
                    const match = String(r.employee_code || "").match(/^EMP-(\d+)$/i);
                    if (match) {
                        const n = parseInt(match[1], 10);
                        if (n > maxNum)
                            maxNum = n;
                    }
                }
                code = `EMP-${String(maxNum + 1).padStart(3, '0')}`;
            }
            else {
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
                const [p] = await database_js_1.db.select({ id: tenants_js_1.plants.id }).from(tenants_js_1.plants).limit(1);
                plantId = p?.id || null;
            }
            const skills = JSON.stringify(Array.isArray(input.skills) ? input.skills : []);
            const certs = JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []);
            const status = input.status || "Active";
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.staff (
          tenant_id, plant_id, employee_code, name, designation, role, department, skill_level, email, phone, skills, certifications, is_available, status, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${plantId}, ${code}, ${name}, ${designation}, ${role}, ${department}, ${skillLevel}, ${email}, ${phone}, ${skills}::jsonb, ${certs}::jsonb, true, ${status}, NOW()
        ) RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
            console.warn("DB createStaff error:", err.message);
            throw err;
        }
    }
    async updateStaff(tenantId, id, input) {
        try {
            const skills = JSON.stringify(Array.isArray(input.skills) ? input.skills : []);
            const certs = JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []);
            const isUuid = id && id.length === 36 && id.includes("-");
            const condition = isUuid ? (0, drizzle_orm_1.sql) `id::text = ${id}` : (0, drizzle_orm_1.sql) `employee_code = ${id}`;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        WHERE ${condition}
      `);
            return { id, ...input };
        }
        catch (err) {
            console.warn("DB updateStaff error:", err.message);
            return { id, ...input };
        }
    }
    async deleteStaff(tenantId, id) {
        try {
            const isUuid = id && id.length === 36 && id.includes("-");
            const condition = isUuid ? (0, drizzle_orm_1.sql) `id::text = ${id}` : (0, drizzle_orm_1.sql) `employee_code = ${id}`;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.staff WHERE ${condition}`);
            return { id, message: "Staff member deleted" };
        }
        catch (err) {
            console.warn("DB deleteStaff error:", err.message);
            return { id, message: "Staff member deleted" };
        }
    }
    async listQualitySpecs(tenantId, skuIdFilter) {
        try {
            const dbRows = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const rows = dbRows?.rows || (Array.isArray(dbRows) ? dbRows : []);
            return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listQualitySpecs error:", err.message);
            return [];
        }
    }
    async createQualitySpec(tenantId, input) {
        try {
            let resolvedTenantId = tenantId;
            if (!resolvedTenantId) {
                const [t] = await database_js_1.db.select({ id: tenants_js_1.tenants.id }).from(tenants_js_1.tenants).limit(1);
                resolvedTenantId = t?.id;
            }
            let skuId = input.skuId;
            if (skuId && (!skuId.includes("-") || skuId.length !== 36)) {
                const found = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).where((0, drizzle_orm_1.or)((0, drizzle_orm_1.eq)(masterData_js_1.skus.skuCode, skuId), (0, drizzle_orm_1.eq)(masterData_js_1.skus.name, skuId))).limit(1);
                if (found.length > 0)
                    skuId = found[0].id;
                else {
                    const [anySku] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).limit(1);
                    skuId = anySku?.id;
                }
            }
            if (!skuId) {
                const [anySku] = await database_js_1.db.select({ id: masterData_js_1.skus.id }).from(masterData_js_1.skus).limit(1);
                skuId = anySku?.id;
            }
            const param = String(input.parameter || input.specificationTitle || "Specification").trim();
            const target = String(input.target || "0");
            const min = String(input.min || "0");
            const max = String(input.max || "0");
            const uom = String(input.uom || "").trim();
            const targetNum = Number(target) || 0;
            const minNum = Number(min) || 0;
            const maxNum = Number(max) || 0;
            const isCcp = Boolean(input.isCCP || (input.criticality || "").toLowerCase().includes("ccp"));
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        INSERT INTO public.quality_specs (
          tenant_id, sku_id, parameter_name, target_value, min_tolerance, max_tolerance, uom, is_ccp, created_at
        ) VALUES (
          ${resolvedTenantId || null}, ${skuId || null}, ${param}, ${targetNum}, ${minNum}, ${maxNum}, ${uom}, ${isCcp}, NOW()
        ) RETURNING *
      `);
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
            const newId = row?.id ? String(row.id) : `QSP-${Date.now().toString().slice(-4)}`;
            return {
                id: newId,
                specId: newId.slice(-8),
                skuId: skuId ? String(skuId) : "",
                parameter: param,
                specificationTitle: param,
                target,
                min,
                max,
                uom,
                criticality: isCcp ? "Critical CCP (HACCP-1)" : "Quality Spec",
                isCCP: isCcp,
                testMethod: input.testMethod || "Standard Instrument",
                status: "Active",
                approvalStatus: "Approved",
                createdAt: row?.created_at || new Date().toISOString(),
            };
        }
        catch (err) {
            console.error("DB createQualitySpec error:", err.message);
            throw err;
        }
    }
    async updateQualitySpec(tenantId, id, input) {
        try {
            const isCcp = input.criticality ? Boolean(input.criticality.toLowerCase().includes("ccp")) : undefined;
            const targetVal = input.target !== undefined && input.target !== null ? (Number(input.target) || 0) : null;
            const minVal = input.min !== undefined && input.min !== null ? (Number(input.min) || 0) : null;
            const maxVal = input.max !== undefined && input.max !== null ? (Number(input.max) || 0) : null;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        WHERE id::text = ${id}
           OR id::text LIKE '%' || ${id}
           OR lower(COALESCE(parameter_name, '')) = lower(${id})
      `);
            return { id, ...input };
        }
        catch (err) {
            console.warn("DB updateQualitySpec error:", err.message);
            return { id, ...input };
        }
    }
    async deleteQualitySpec(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.quality_specs
        WHERE id::text = ${id}
           OR id::text LIKE '%' || ${id}
           OR lower(COALESCE(parameter_name, '')) = lower(${id})
      `);
            return { id, message: "Quality specification deleted" };
        }
        catch (err) {
            console.warn("DB deleteQualitySpec error:", err.message);
            return { id, message: "Quality specification deleted" };
        }
    }
    // ==========================================
    // 15. LABOUR STANDARDS & CREW MANNING
    // ==========================================
    async listLabourStandards(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const rows = res?.rows || (Array.isArray(res) ? res : []);
            return rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listLabourStandards error:", err.message);
            return [];
        }
    }
    async createLabourStandard(tenantId, input) {
        try {
            const standardIdVal = String(input.standardId || input.id || `LBR-${Date.now().toString().slice(-4)}`).trim();
            const lineIdVal = String(input.lineId || "LIN-01").trim();
            const lineNameVal = String(input.lineName || "Production Line").trim();
            const crewVal = Number(input.standardCrew) || 8;
            const hoursVal = Number(input.stdLaborHoursPer1kUnits) || 2.0;
            const rawCost = input.directCostPerHour !== undefined ? input.directCostPerHour.toString().trim() : "$25.00";
            const costStr = rawCost.startsWith("$") ? rawCost : `$${rawCost}`;
            const statusVal = String(input.status || "Active").trim();
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const row = res?.rows?.[0] || (Array.isArray(res) ? res[0] : null);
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
        }
        catch (err) {
            console.error("DB createLabourStandard error:", err.message);
            throw err;
        }
    }
    async updateLabourStandard(tenantId, id, input) {
        try {
            let costStr = input.directCostPerHour;
            if (costStr !== undefined) {
                const raw = costStr.toString().trim();
                costStr = raw.startsWith("$") ? raw : `$${raw}`;
            }
            const crewVal = input.standardCrew !== undefined ? Number(input.standardCrew) : null;
            const hoursVal = input.stdLaborHoursPer1kUnits !== undefined ? Number(input.stdLaborHoursPer1kUnits) : null;
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateLabourStandard error:", err.message);
            return { id, ...input };
        }
    }
    async deleteLabourStandard(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.labour_standards
        WHERE id::text = ${id}
           OR standard_id = ${id}
      `);
            return { id, message: "Labour standard deleted" };
        }
        catch (err) {
            console.warn("DB deleteLabourStandard error:", err.message);
            return { id, message: "Labour standard deleted" };
        }
    }
    // ==========================================
    // 17. EMPLOYEE SKILLS MATRIX
    // ==========================================
    async listEmployeeSkills(tenantId, plantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
            const list = Array.isArray(res?.rows)
                ? res.rows.map((r) => ({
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
                const staffRows = await database_js_1.db.select().from(masterData_js_1.staff).where(tenantId ? (0, drizzle_orm_1.eq)(masterData_js_1.staff.tenantId, tenantId) : undefined);
                const existingNames = new Set(list.map((e) => e.name?.toLowerCase()));
                for (const s of staffRows) {
                    const sRecord = s;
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
            }
            catch (staffErr) {
                console.warn("staff lookup in listEmployeeSkills notice:", staffErr.message);
            }
            return list;
        }
        catch (err) {
            console.warn("DB listEmployeeSkills error:", err.message);
        }
        return [];
    }
    async createEmployeeSkill(tenantId, input) {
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
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
            console.warn("DB createEmployeeSkill error:", err.message);
        }
        const createdRecord = {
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
    async updateEmployeeSkill(tenantId, id, input) {
        const skillsJson = input.skills !== undefined ? JSON.stringify(Array.isArray(input.skills) ? input.skills : []) : null;
        const certsJson = input.certifications !== undefined ? JSON.stringify(Array.isArray(input.certifications) ? input.certifications : []) : null;
        const linesJson = input.assignedLineIds !== undefined ? JSON.stringify(Array.isArray(input.assignedLineIds) ? input.assignedLineIds : []) : null;
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateEmployeeSkill error:", err.message);
        }
        const idx = inMemoryEmployeeSkills.findIndex((e) => e.id === id || e.employeeId === id);
        if (idx !== -1) {
            inMemoryEmployeeSkills[idx] = { ...inMemoryEmployeeSkills[idx], ...input, updatedAt: new Date().toISOString() };
            return inMemoryEmployeeSkills[idx];
        }
        return { id, ...input, updatedAt: new Date().toISOString() };
    }
    async deleteEmployeeSkill(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.employee_skills WHERE id::text = ${id} OR employee_id = ${id} OR lower(employee_id) = lower(${id})`);
        }
        catch (err) {
            console.warn("DB deleteEmployeeSkill error:", err.message);
        }
        const idx = inMemoryEmployeeSkills.findIndex((e) => e.id === id || e.employeeId === id);
        if (idx !== -1) {
            const deleted = inMemoryEmployeeSkills.splice(idx, 1);
            return deleted[0];
        }
        return { id, message: "Employee record deleted" };
    }
    // ==========================================
    // 18. HACCP CRITICAL CONTROL POINT (CCP) LIMITS (STRICTLY public.ccp_limits)
    // ==========================================
    async listCCPLimits(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                return res.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listCCPLimits error:", err.message);
        }
        return [];
    }
    async createCCPLimit(tenantId, input) {
        const rawNum = input.ccpNumber || input.id || `CCP-${Date.now().toString().slice(-4)}`;
        const stepVal = input.processStep || "Thermal Pasteurization Hold";
        const hazardVal = input.hazard || "Microbial Contamination Risk";
        const limitVal = input.criticalLimit || "Standard Critical Limit Specification";
        const divertVal = input.autoDivertAction || "Automated Flow Divert Valve";
        const statVal = input.status || "Critical Mandatory";
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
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
    async updateCCPLimit(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateCCPLimit error:", err.message);
        }
        return { id, ...input, updatedAt: new Date().toISOString() };
    }
    async deleteCCPLimit(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.ccp_limits
        WHERE id::text = ${id} OR ccp_number = ${id} OR lower(ccp_number) = lower(${id})
      `);
        }
        catch (err) {
            console.warn("DB deleteCCPLimit error:", err.message);
        }
        return { id, message: "CCP Limit record deleted from database" };
    }
    // ==========================================
    // 19. STORAGE RESOURCES & WAREHOUSE (STRICTLY public.storage_resources)
    // ==========================================
    async listStorageResources(tenantId, plantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                return res.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listStorageResources error:", err.message);
        }
        return [];
    }
    async createStorageResource(tenantId, input) {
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
        let dbId;
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                dbId = res.rows[0].id;
            }
        }
        catch (err) {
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
    async updateStorageResource(tenantId, id, input) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateStorageResource error:", err.message);
        }
        return { id, ...input, updatedAt: new Date().toISOString() };
    }
    async deleteStorageResource(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.storage_resources
        WHERE id::text = ${id} OR resource_id = ${id} OR resource_code = ${id} OR lower(resource_code) = lower(${id})
      `);
        }
        catch (err) {
            console.warn("DB deleteStorageResource error:", err.message);
        }
        return { id, message: "Storage resource deleted from database" };
    }
    // ==========================================
    // 20. STORAGE TYPES (STRICTLY public.storage_types)
    // ==========================================
    async listStorageTypes(tenantId) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
                return res.rows.map((r) => ({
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
        }
        catch (err) {
            console.warn("DB listStorageTypes error:", err.message);
        }
        return [];
    }
    async createStorageType(tenantId, input) {
        const rawCode = (input.typeCode || input.code || `ST-${Date.now().toString().slice(-4)}`).toUpperCase().trim();
        const nameVal = (input.name || "New Storage Type").trim();
        const categoryVal = input.category || "Warehouse Storage";
        const descVal = input.description || "";
        const statusVal = input.status || "Active";
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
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
    async updateStorageType(tenantId, id, input) {
        try {
            const res = await database_js_1.db.execute((0, drizzle_orm_1.sql) `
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
        }
        catch (err) {
            console.warn("DB updateStorageType error:", err.message);
        }
        return { id, ...input, updatedAt: new Date().toISOString() };
    }
    async deleteStorageType(tenantId, id) {
        try {
            await database_js_1.db.execute((0, drizzle_orm_1.sql) `
        DELETE FROM public.storage_types
        WHERE id::text = ${id} OR type_code = ${id} OR lower(type_code) = lower(${id})
      `);
        }
        catch (err) {
            console.warn("DB deleteStorageType error:", err.message);
        }
        return { id, message: "Storage type deleted from database" };
    }
    // ==========================================
    // 16. Staffing Allocations (Stored in DB tenants.settings)
    // ==========================================
    async getStaffingAllocations(tenantId) {
        try {
            const activeTenantId = tenantId || "5bce8458-909a-4dd2-b221-614c32ac7c89";
            const { rows } = await database_js_1.pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
            const settings = rows[0]?.settings || {};
            const allocations = Array.isArray(settings.staffing_allocations) ? settings.staffing_allocations : [];
            return allocations;
        }
        catch (err) {
            console.error("Error fetching staffing allocations from tenants table:", err);
            return [];
        }
    }
    async saveStaffingAllocation(tenantId, input) {
        const activeTenantId = tenantId || "5bce8458-909a-4dd2-b221-614c32ac7c89";
        if (!input.line || !input.line.trim()) {
            throw new AppError_js_1.BusinessRuleError("Production Area / Line is required");
        }
        const { rows } = await database_js_1.pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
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
        const existingIndex = allocations.findIndex((a) => a.id === allocationRecord.id);
        if (existingIndex >= 0) {
            allocations[existingIndex] = { ...allocations[existingIndex], ...allocationRecord };
        }
        else {
            allocations.push(allocationRecord);
        }
        settings.staffing_allocations = allocations;
        await database_js_1.pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), activeTenantId]);
        return allocationRecord;
    }
    async deleteStaffingAllocation(tenantId, id) {
        const activeTenantId = tenantId || "5bce8458-909a-4dd2-b221-614c32ac7c89";
        const { rows } = await database_js_1.pool.query('SELECT settings FROM tenants WHERE id = $1', [activeTenantId]);
        const settings = rows[0]?.settings || {};
        let allocations = Array.isArray(settings.staffing_allocations) ? [...settings.staffing_allocations] : [];
        const filtered = allocations.filter((a) => a.id !== id);
        settings.staffing_allocations = filtered;
        await database_js_1.pool.query('UPDATE tenants SET settings = $1 WHERE id = $2', [JSON.stringify(settings), activeTenantId]);
        return { id, message: "Staffing allocation deleted successfully" };
    }
}
exports.MasterDataService = MasterDataService;
exports.masterDataService = new MasterDataService();
