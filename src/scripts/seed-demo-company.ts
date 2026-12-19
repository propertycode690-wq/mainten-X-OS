import bcrypt from "bcryptjs";
import { and, eq, isNull, or } from "drizzle-orm";
import { db, pool } from "../config/database.js";
import {
  tenants,
  plants,
  users,
  roles,
  userRoles,
  subscriptions,
  tenantModules,
  productionLines,
  skus,
  boms,
  bomItems,
  suppliers,
  inventoryLots,
  qualitySpecs,
  assets,
  pmSchedules,
} from "../db/schema/index.js";
import { authService } from "../modules/auth/auth.service.js";
import { CORE_MODULES } from "../config/planModules.js";
import { adminService } from "../modules/admin/admin.service.js";

const DEMO_TENANT_ID = "00000000-0000-4000-8000-00000000d300";
const DEMO_PLANT_ID = "00000000-0000-4000-8000-00000000d301";
const DEMO_LINE_PROC_ID = "00000000-0000-4000-8000-00000000d311";
const DEMO_LINE_PACK_ID = "00000000-0000-4000-8000-00000000d312";
const DEMO_SKU_RM_ID = "00000000-0000-4000-8000-00000000d321";
const DEMO_SKU_FG_ID = "00000000-0000-4000-8000-00000000d322";
const DEMO_BOM_ID = "00000000-0000-4000-8000-00000000d331";
const DEMO_SUPPLIER_ID = "00000000-0000-4000-8000-00000000d341";
const DEMO_RM_LOT_ID = "00000000-0000-4000-8000-00000000d351";
const DEMO_CCP_SPEC_ID = "00000000-0000-4000-8000-00000000d361";
const DEMO_ASSET_1_ID = "00000000-0000-4000-8000-00000000d371";
const DEMO_ASSET_2_ID = "00000000-0000-4000-8000-00000000d372";
const DEMO_PM_PLAN_ID = "00000000-0000-4000-8000-00000000d381";

export const DEMO_PASSWORD = "DemoUser123!";
export const DEMO_PIN = "4829";

const DEMO_USERS = [
  { roleCode: "admin", email: "admin@demomeats.local", firstName: "Demo", lastName: "Admin" },
  { roleCode: "planner", email: "planner@demomeats.local", firstName: "Demo", lastName: "Planner" },
  { roleCode: "warehouse", email: "warehouse@demomeats.local", firstName: "Demo", lastName: "Warehouse" },
  { roleCode: "operator", email: "operator@demomeats.local", firstName: "Demo", lastName: "Operator" },
  { roleCode: "line_lead", email: "linelead@demomeats.local", firstName: "Demo", lastName: "LineLead" },
  { roleCode: "supervisor", email: "supervisor@demomeats.local", firstName: "Demo", lastName: "Supervisor" },
  { roleCode: "quality", email: "quality@demomeats.local", firstName: "Demo", lastName: "Quality" },
  { roleCode: "maintenance", email: "maintenance@demomeats.local", firstName: "Demo", lastName: "Maintenance" },
  { roleCode: "ci_engineer", email: "ci@demomeats.local", firstName: "Demo", lastName: "CIEngineer" },
  { roleCode: "plant_manager", email: "plantmanager@demomeats.local", firstName: "Demo", lastName: "PlantManager" },
  { roleCode: "executive", email: "executive@demomeats.local", firstName: "Demo", lastName: "Executive" },
];

export async function seedDemoCompany() {
  // 1. Tenant
  await db
    .insert(tenants)
    .values({
      id: DEMO_TENANT_ID,
      name: "Demo Meats Pvt Ltd",
      slug: "demo-meats-pvt-ltd",
      industry: "Meat & Food Processing",
      status: "ACTIVE",
    })
    .onConflictDoNothing();

  // 2. Active Enterprise Subscription & All Modules Enabled
  const existingSub = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(eq(subscriptions.tenantId, DEMO_TENANT_ID))
    .limit(1);
  if (existingSub.length === 0) {
    let planRes = await pool.query(`SELECT id, name FROM public.plans WHERE LOWER(name) LIKE '%enterprise%' OR LOWER(id) LIKE '%enterprise%' LIMIT 1`);
    if (planRes.rows.length === 0) {
      planRes = await pool.query(`SELECT id, name FROM public.plans LIMIT 1`);
    }
    let planId = planRes.rows[0]?.id;
    let planName = planRes.rows[0]?.name || "Enterprise";
    if (!planId) {
      const insPlan = await pool.query(
        `INSERT INTO public.plans (id, name, modules) VALUES ('enterprise', 'Enterprise', $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name RETURNING id, name`,
        [JSON.stringify(CORE_MODULES)]
      );
      planId = insPlan.rows[0].id;
      planName = insPlan.rows[0].name;
    }
    await db.insert(subscriptions).values({
      tenantId: DEMO_TENANT_ID,
      planId,
      planName,
      billingCycle: "ANNUAL",
      amount: "0.00",
      status: "ACTIVE",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 365 * 86400000),
    });
  }
  for (const mod of CORE_MODULES) {
    await db
      .insert(tenantModules)
      .values({ tenantId: DEMO_TENANT_ID, moduleKey: mod, isEnabled: true })
      .onConflictDoNothing();
  }

  // 3. 1 Plant + 2 Lines
  await db
    .insert(plants)
    .values({
      id: DEMO_PLANT_ID,
      tenantId: DEMO_TENANT_ID,
      code: "DM-PLT-01",
      name: "Demo Processing Plant 1",
      city: "Chicago",
      state: "IL",
      country: "USA",
    })
    .onConflictDoNothing();

  await db
    .insert(productionLines)
    .values([
      {
        id: DEMO_LINE_PROC_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        code: "DM-LINE-01",
        name: "Processing Line 1",
        lineType: "PROCESSING",
        status: "RUNNING",
        targetRate: "500.00",
        uom: "kg/hr",
      },
      {
        id: DEMO_LINE_PACK_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        code: "DM-LINE-02",
        name: "Packaging Line 1",
        lineType: "PACKAGING",
        status: "RUNNING",
        targetRate: "1200.00",
        uom: "Packs/hr",
      },
    ])
    .onConflictDoNothing();

  // 4. Users for every role + PIN set via authService.setDigitalSignaturePin
  const pwHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const seededUsers: Record<string, { id: string; email: string }> = {};

  for (const u of DEMO_USERS) {
    let [roleRow] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.code, u.roleCode), or(isNull(roles.tenantId), eq(roles.tenantId, DEMO_TENANT_ID))))
      .limit(1);
    if (!roleRow) {
      [roleRow] = await db
        .insert(roles)
        .values({ tenantId: DEMO_TENANT_ID, code: u.roleCode, name: u.roleCode.replace(/_/g, " "), isSystem: false })
        .returning();
    }

    let [userRow] = await db.select().from(users).where(eq(users.email, u.email)).limit(1);
    if (!userRow) {
      [userRow] = await db
        .insert(users)
        .values({
          tenantId: DEMO_TENANT_ID,
          plantId: DEMO_PLANT_ID,
          email: u.email,
          passwordHash: pwHash,
          firstName: u.firstName,
          lastName: u.lastName,
          roleId: roleRow.id,
          status: "ACTIVE",
        })
        .returning();
    } else if (userRow.roleId !== roleRow.id) {
      await db.update(users).set({ roleId: roleRow.id }).where(and(eq(users.id, userRow.id), eq(users.tenantId, DEMO_TENANT_ID)));
      await db.delete(userRoles).where(eq(userRoles.userId, userRow.id));
    }

    await db
      .insert(userRoles)
      .values({ userId: userRow.id, roleId: roleRow.id, plantId: DEMO_PLANT_ID })
      .onConflictDoNothing();

    await authService.setDigitalSignaturePin(userRow.id, DEMO_TENANT_ID, DEMO_PASSWORD, DEMO_PIN);
    seededUsers[u.roleCode] = { id: userRow.id, email: userRow.email };
  }

  // 5. SKUs + BOM
  await db
    .insert(skus)
    .values([
      {
        id: DEMO_SKU_RM_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        skuCode: "DM-RM-BEEF-01",
        name: "Beef Trim 80/20",
        category: "Raw Materials",
        uom: "kg",
        shelfLifeDays: 14,
      },
      {
        id: DEMO_SKU_FG_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        skuCode: "DM-FG-STRIP-01",
        name: "Demo Smoked Beef Strips 250g",
        category: "Finished Goods",
        uom: "Packs",
        shelfLifeDays: 90,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(boms)
    .values({
      id: DEMO_BOM_ID,
      tenantId: DEMO_TENANT_ID,
      plantId: DEMO_PLANT_ID,
      bomNumber: "BOM-DM-001",
      name: "Smoked Beef Strips BOM v1.0",
      skuId: DEMO_SKU_FG_ID,
      version: "1.0",
      status: "ACTIVE",
      batchSize: "100.00",
      uom: "Packs",
    })
    .onConflictDoNothing();

  const existingBomItems = await db
    .select({ id: bomItems.id })
    .from(bomItems)
    .where(eq(bomItems.bomId, DEMO_BOM_ID))
    .limit(1);
  if (existingBomItems.length === 0) {
    await db.insert(bomItems).values({
      bomId: DEMO_BOM_ID,
      componentSkuId: DEMO_SKU_RM_ID,
      componentName: "Beef Trim 80/20",
      skuCode: "DM-RM-BEEF-01",
      quantity: "0.3000",
      uom: "kg",
      scrapPercentage: "2.00",
    });
  }

  // 6. Supplier + Raw Material Stock
  await db
    .insert(suppliers)
    .values({
      id: DEMO_SUPPLIER_ID,
      tenantId: DEMO_TENANT_ID,
      supplierCode: "SUP-DM-01",
      name: "Midwest Ranchers Co.",
      category: "Raw Meat",
      status: "APPROVED",
    })
    .onConflictDoNothing();

  await db
    .insert(inventoryLots)
    .values({
      id: DEMO_RM_LOT_ID,
      tenantId: DEMO_TENANT_ID,
      plantId: DEMO_PLANT_ID,
      skuId: DEMO_SKU_RM_ID,
      lotNumber: "LOT-DM-RM-001",
      lotType: "RAW_MATERIAL",
      supplierName: "Midwest Ranchers Co.",
      initialQuantity: "500.0000",
      currentQuantity: "500.0000",
      uom: "kg",
      status: "RELEASED",
      expiryDate: new Date(Date.now() + 14 * 86400000),
    })
    .onConflictDoNothing();

  // 7. Quality Specs with CCP Limits
  await db
    .insert(qualitySpecs)
    .values({
      id: DEMO_CCP_SPEC_ID,
      tenantId: DEMO_TENANT_ID,
      specId: "CCP-COOK-01",
      skuId: DEMO_SKU_FG_ID,
      parameter: "Thermal Cook Core Temp",
      parameterName: "Thermal Cook Core Temp",
      min: "72",
      max: "85",
      minTolerance: "72",
      maxTolerance: "85",
      targetValue: "76",
      uom: "C",
      criticality: "CCP",
      isCcp: true,
    })
    .onConflictDoNothing();

  // 8. Assets + PM Plan
  await db
    .insert(assets)
    .values([
      {
        id: DEMO_ASSET_1_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        lineId: DEMO_LINE_PROC_ID,
        assetId: "DM-AST-01",
        assetCode: "DM-AST-01",
        name: "Smokehouse Oven #1",
        category: "Thermal Processing",
        status: "RUNNING",
      },
      {
        id: DEMO_ASSET_2_ID,
        tenantId: DEMO_TENANT_ID,
        plantId: DEMO_PLANT_ID,
        lineId: DEMO_LINE_PACK_ID,
        assetId: "DM-AST-02",
        assetCode: "DM-AST-02",
        name: "Vacuum Sealer #1",
        category: "Packaging",
        status: "RUNNING",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(pmSchedules)
    .values({
      id: DEMO_PM_PLAN_ID,
      tenantId: DEMO_TENANT_ID,
      plantId: DEMO_PLANT_ID,
      assetId: DEMO_ASSET_1_ID,
      scheduleCode: "PM-DM-001",
      title: "Weekly Smokehouse Thermal Calibration",
      frequency: "WEEKLY",
      intervalDays: 7,
      nextDueDate: new Date(Date.now() + 7 * 86400000),
      status: "SCHEDULED",
    })
    .onConflictDoNothing();

  // Default role permissions (only for roles that have none yet).
  await adminService.ensurePermissionsSeeded();

  return {
    tenantId: DEMO_TENANT_ID,
    plantId: DEMO_PLANT_ID,
    lines: { processing: DEMO_LINE_PROC_ID, packaging: DEMO_LINE_PACK_ID },
    skus: { raw: DEMO_SKU_RM_ID, finished: DEMO_SKU_FG_ID },
    bomId: DEMO_BOM_ID,
    supplierId: DEMO_SUPPLIER_ID,
    rawLotId: DEMO_RM_LOT_ID,
    ccpSpecId: DEMO_CCP_SPEC_ID,
    assets: { oven: DEMO_ASSET_1_ID, sealer: DEMO_ASSET_2_ID },
    pmPlanId: DEMO_PM_PLAN_ID,
    users: seededUsers,
  };
}

if (process.argv[1]?.endsWith("seed-demo-company.ts")) {
  seedDemoCompany()
    .then((res) => {
      console.log("✅ Seeded Demo Meats Pvt Ltd:", {
        tenantId: res.tenantId,
        plantId: res.plantId,
        usersCount: Object.keys(res.users).length,
      });
      return pool.end();
    })
    .catch((err) => {
      console.error("❌ Demo seed failed:", err);
      process.exit(1);
    });
}
