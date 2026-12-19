import { relations } from "drizzle-orm";
import { tenants, plants, companies } from "./schema/tenants.js";
import { users, roles, permissions, userRoles, rolePermissions } from "./schema/users.js";
import { skus, boms, bomItems, productionLines, workCenters, assets, routings, routingSteps } from "./schema/masterData.js";
import { customerOrders, apsSchedules, mrpRequirements } from "./schema/planning.js";
import { productionOrders, batches, batchSteps, downtimeLogs, shiftLogs } from "./schema/production.js";
import { ccpChecks, qaReleases } from "./schema/quality.js";
import { inventoryLots, inventoryTransactions } from "./schema/warehouse.js";
import { lotGenealogies } from "./schema/traceability.js";
import { workOrders, pmSchedules, spareParts } from "./schema/maintenance.js";

export const tenantsRelations = relations(tenants, ({ many }) => ({
  plants: many(plants),
  users: many(users),
  skus: many(skus),
  routings: many(routings),
}));

export const plantsRelations = relations(plants, ({ one, many }) => ({
  tenant: one(tenants, { fields: [plants.tenantId], references: [tenants.id] }),
  lines: many(productionLines),
  assets: many(assets),
  routings: many(routings),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  tenant: one(tenants, { fields: [users.tenantId], references: [tenants.id] }),
  userRoles: many(userRoles),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  userRoles: many(userRoles),
  rolePermissions: many(rolePermissions),
}));

export const skusRelations = relations(skus, ({ many }) => ({
  boms: many(boms),
  productionOrders: many(productionOrders),
  inventoryLots: many(inventoryLots),
  routings: many(routings),
}));

export const bomsRelations = relations(boms, ({ one, many }) => ({
  sku: one(skus, { fields: [boms.skuId], references: [skus.id] }),
  items: many(bomItems),
}));

export const bomItemsRelations = relations(bomItems, ({ one }) => ({
  bom: one(boms, { fields: [bomItems.bomId], references: [boms.id] }),
  componentSku: one(skus, { fields: [bomItems.componentSkuId], references: [skus.id] }),
}));

export const productionOrdersRelations = relations(productionOrders, ({ one, many }) => ({
  tenant: one(tenants, { fields: [productionOrders.tenantId], references: [tenants.id] }),
  plant: one(plants, { fields: [productionOrders.plantId], references: [plants.id] }),
  company: one(companies, { fields: [productionOrders.companyId], references: [companies.id] }),
  sku: one(skus, { fields: [productionOrders.skuId], references: [skus.id] }),
  line: one(productionLines, { fields: [productionOrders.lineId], references: [productionLines.id] }),
  creator: one(users, { fields: [productionOrders.createdBy], references: [users.id] }),
  parent: one(productionOrders, { fields: [productionOrders.parentProductionOrderId], references: [productionOrders.id], relationName: "orderHierarchy" }),
  children: many(productionOrders, { relationName: "orderHierarchy" }),
  bom: one(boms, { fields: [productionOrders.bomId], references: [boms.id] }),
  apsSchedule: one(apsSchedules, { fields: [productionOrders.apsScheduleId], references: [apsSchedules.id] }),
  batches: many(batches),
}));

export const apsSchedulesRelations = relations(apsSchedules, ({ one, many }) => ({
  tenant: one(tenants, { fields: [apsSchedules.tenantId], references: [tenants.id] }),
  plant: one(plants, { fields: [apsSchedules.plantId], references: [plants.id] }),
  company: one(companies, { fields: [apsSchedules.companyId], references: [companies.id] }),
  line: one(productionLines, { fields: [apsSchedules.lineId], references: [productionLines.id] }),
  sku: one(skus, { fields: [apsSchedules.skuId], references: [skus.id] }),
  productionOrders: many(productionOrders),
}));

export const batchesRelations = relations(batches, ({ one, many }) => ({
  productionOrder: one(productionOrders, { fields: [batches.productionOrderId], references: [productionOrders.id] }),
  sku: one(skus, { fields: [batches.skuId], references: [skus.id] }),
  steps: many(batchSteps),
  ccpChecks: many(ccpChecks),
  qaRelease: one(qaReleases, { fields: [batches.id], references: [qaReleases.batchId] }),
}));

export const batchStepsRelations = relations(batchSteps, ({ one }) => ({
  batch: one(batches, { fields: [batchSteps.batchId], references: [batches.id] }),
  operator: one(users, { fields: [batchSteps.operatorId], references: [users.id] }),
}));

export const ccpChecksRelations = relations(ccpChecks, ({ one }) => ({
  batch: one(batches, { fields: [ccpChecks.batchId], references: [batches.id] }),
  line: one(productionLines, { fields: [ccpChecks.lineId], references: [productionLines.id] }),
}));

export const inventoryLotsRelations = relations(inventoryLots, ({ one, many }) => ({
  sku: one(skus, { fields: [inventoryLots.skuId], references: [skus.id] }),
  transactions: many(inventoryTransactions),
  parentGenealogies: many(lotGenealogies, { relationName: "parentLot" }),
  childGenealogies: many(lotGenealogies, { relationName: "childLot" }),
}));

export const workOrdersRelations = relations(workOrders, ({ one }) => ({
  asset: one(assets, { fields: [workOrders.assetId], references: [assets.id] }),
  assignedUser: one(users, { fields: [workOrders.assignedTo], references: [users.id] }),
}));

export const routingsRelations = relations(routings, ({ one, many }) => ({
  tenant: one(tenants, { fields: [routings.tenantId], references: [tenants.id] }),
  plant: one(plants, { fields: [routings.plantId], references: [plants.id] }),
  sku: one(skus, { fields: [routings.skuId], references: [skus.id] }),
  line: one(productionLines, { fields: [routings.lineId], references: [productionLines.id] }),
  steps: many(routingSteps),
}));

export const routingStepsRelations = relations(routingSteps, ({ one }) => ({
  routing: one(routings, { fields: [routingSteps.routingId], references: [routings.id] }),
  workCenter: one(workCenters, { fields: [routingSteps.workCenterId], references: [workCenters.id] }),
}));

export const inventoryTransactionsRelations = relations(inventoryTransactions, ({ one }) => ({
  lot: one(inventoryLots, { fields: [inventoryTransactions.lotId], references: [inventoryLots.id] }),
  performedByUser: one(users, { fields: [inventoryTransactions.performedBy], references: [users.id] }),
}));

