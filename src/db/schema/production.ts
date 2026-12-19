import { pgTable, uuid, varchar, text, timestamp, numeric, integer, jsonb, boolean, unique, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tenants, plants, companies } from "./tenants";
import { skus, boms, bomItems, routings, routingSteps, productionLines, assets, staff } from "./masterData";
import { apsSchedules } from "./planning";
import { users } from "./users";

export const productionOrders = pgTable("production_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  parentProductionOrderId: uuid("parent_production_order_id").references((): any => productionOrders.id, { onDelete: "set null" }),
  apsScheduleId: uuid("aps_schedule_id").references(() => apsSchedules.id, { onDelete: "set null" }),
  orderNumber: varchar("order_number", { length: 100 }).notNull(), // "PO-2026-001"
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  bomId: uuid("bom_id").references(() => boms.id, { onDelete: "set null" }),
  recipeId: uuid("recipe_id"),
  routingId: uuid("routing_id").references(() => routings.id, { onDelete: "set null" }),
  recipe: varchar("recipe", { length: 255 }),
  bom: varchar("bom", { length: 255 }),
  routingCode: varchar("routing_code", { length: 255 }),
  lineId: uuid("line_id").references(() => productionLines.id, { onDelete: "restrict" }),
  orderType: varchar("order_type", { length: 50 }).default("PROCESSING").notNull(), // PROCESSING | PACKAGING
  uom: varchar("uom", { length: 50 }).default("Units").notNull(),
  targetQuantity: numeric("target_quantity", { precision: 12, scale: 2 }).notNull(),
  producedQuantity: numeric("produced_quantity", { precision: 12, scale: 2 }).default("0.00").notNull(),
  scrapQuantity: numeric("scrap_quantity", { precision: 12, scale: 2 }).default("0.00").notNull(),
  status: varchar("status", { length: 50 }).default("PLANNED").notNull(), // PLANNED -> SCHEDULED -> RELEASED -> RUNNING -> COMPLETED -> QA_PENDING -> RELEASED_TO_WAREHOUSE
  priority: varchar("priority", { length: 50 }).default("NORMAL"),
  plannedStart: timestamp("planned_start").notNull(),
  plannedEnd: timestamp("planned_end").notNull(),
  actualStart: timestamp("actual_start"),
  actualEnd: timestamp("actual_end"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  unique("production_orders_tenant_order_unique").on(t.tenantId, t.orderNumber),
  check("chk_prod_orders_order_type", sql`order_type IN ('PROCESSING', 'PACKAGING')`),
]);

export const batches = pgTable("batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  productionOrderId: uuid("production_order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  batchNumber: varchar("batch_number", { length: 100 }).notNull().unique(), // "BAT-2026-0885"
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  recipeVersion: varchar("recipe_version", { length: 50 }).default("v1.0").notNull(),
  tankNumber: varchar("tank_number", { length: 50 }).default("T-01"),
  targetVolume: numeric("target_volume", { precision: 12, scale: 2 }).notNull(),
  actualVolume: numeric("actual_volume", { precision: 12, scale: 2 }).default("0.00"),
  uom: varchar("uom", { length: 50 }).default("Liters").notNull(),
  currentStep: integer("current_step").default(1).notNull(), // 1 to 6
  progressPercent: integer("progress_percent").default(0).notNull(),
  status: varchar("status", { length: 50 }).default("Draft").notNull(), // "Draft", "In Process", "Mixing", "Packaging", "Completed", "QA Pending", "Released"
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  completedBy: varchar("completed_by", { length: 100 }),
  completedByUserId: uuid("completed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const batchSteps = pgTable("batch_steps", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  stepNumber: integer("step_number").notNull(), // 1=Scan, 2=Weigh, 3=Mix, 4=CCP, 5=Package, 6=Complete
  stepName: varchar("step_name", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("PENDING").notNull(), // "PENDING", "IN_PROGRESS", "COMPLETED", "VERIFIED"
  operatorId: uuid("operator_id").references(() => users.id, { onDelete: "set null" }),
  verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
  parameters: jsonb("parameters").default({}), // Recorded weights, sensor temps, scanned barcodes
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  notes: text("notes"),
});

export const downtimeLogs = pgTable("downtime_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  lineId: uuid("line_id").references(() => productionLines.id, { onDelete: "cascade" }).notNull(),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  orderId: uuid("order_id").references(() => productionOrders.id, { onDelete: "set null" }),
  reasonCode: varchar("reason_code", { length: 100 }).notNull(), // "MICRO_JAM", "CHANGEOVER", "NO_MATERIAL", "CIP_CLEANING"
  category: varchar("category", { length: 100 }).default("UNPLANNED_STOPPAGE").notNull(),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time"),
  durationMinutes: integer("duration_minutes").default(0).notNull(),
  comments: text("comments"),
  loggedBy: uuid("logged_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const shiftLogs = pgTable("shift_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  lineId: uuid("line_id").references(() => productionLines.id, { onDelete: "cascade" }).notNull(),
  orderId: uuid("order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  shiftCode: varchar("shift_code", { length: 50 }).notNull(),
  operatorId: uuid("operator_id").references(() => users.id, { onDelete: "set null" }).notNull(),
  hourWindow: varchar("hour_window", { length: 50 }).notNull(), // "06:00 - 07:00"
  goodUnitsProduced: integer("good_units_produced").default(0).notNull(),
  scrapUnitsProduced: integer("scrap_units_produced").default(0).notNull(),
  loggedAt: timestamp("logged_at").defaultNow().notNull(),
});

export const processingBatchSteps = pgTable("processing_batch_steps", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  routingStepId: uuid("routing_step_id").references(() => routingSteps.id, { onDelete: "restrict" }).notNull(),
  stepName: varchar("step_name", { length: 255 }).notNull(),
  sequence: integer("sequence").notNull(),
  status: varchar("status", { length: 50 }).default("PLANNED").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("processing_batch_steps_batch_routing_step_unique").on(t.processingBatchId, t.routingStepId),
]);

export const recipeExecutions = pgTable("recipe_executions", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  recipeId: uuid("recipe_id").references(() => boms.id, { onDelete: "cascade" }).notNull(),
  bomId: uuid("bom_id").references(() => boms.id, { onDelete: "cascade" }),
  recipeComponentId: uuid("recipe_component_id").references(() => bomItems.id, { onDelete: "restrict" }).notNull(),
  componentSkuId: uuid("component_sku_id").references(() => skus.id, { onDelete: "restrict" }),
  componentName: varchar("component_name", { length: 255 }),
  skuCode: varchar("sku_code", { length: 100 }),
  requiredQuantity: numeric("required_quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).default("KG").notNull(),
  sequence: integer("sequence").default(1).notNull(),
  stage: varchar("stage", { length: 100 }).default("MIXING"),
  status: varchar("status", { length: 50 }).default("IN_PROGRESS").notNull(), // PENDING -> IN_PROGRESS -> COMPLETED
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("recipe_executions_batch_component_unique").on(t.processingBatchId, t.recipeComponentId),
]);

export const batchWeighings = pgTable("batch_weighings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  recipeExecutionId: uuid("recipe_execution_id").references(() => recipeExecutions.id, { onDelete: "set null" }),
  recipeComponentId: uuid("recipe_component_id").references(() => bomItems.id, { onDelete: "restrict" }).notNull(),
  material: varchar("material", { length: 255 }).notNull(),
  skuCode: varchar("sku_code", { length: 100 }),
  plannedQuantity: numeric("planned_quantity", { precision: 14, scale: 4 }).notNull(),
  actualWeighedQuantity: numeric("actual_weighed_quantity", { precision: 14, scale: 4 }).notNull(),
  variance: numeric("variance", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).default("KG").notNull(),
  weighedAt: timestamp("weighed_at", { withTimezone: true }).defaultNow().notNull(),
  weighedBy: varchar("weighed_by", { length: 100 }).notNull(),
  status: varchar("status", { length: 50 }).default("WEIGHED").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("batch_weighings_batch_component_unique").on(t.processingBatchId, t.recipeComponentId),
]);

export const batchProcessParameters = pgTable("batch_process_parameters", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  processingBatchStepId: uuid("processing_batch_step_id").references(() => processingBatchSteps.id, { onDelete: "cascade" }).notNull(),
  parameterName: varchar("parameter_name", { length: 255 }).notNull(),
  parameterId: varchar("parameter_id", { length: 100 }),
  targetValue: numeric("target_value", { precision: 14, scale: 4 }),
  minimumValue: numeric("minimum_value", { precision: 14, scale: 4 }),
  maximumValue: numeric("maximum_value", { precision: 14, scale: 4 }),
  actualValue: numeric("actual_value", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  recordedBy: varchar("recorded_by", { length: 255 }),
  status: varchar("status", { length: 50 }).default("WITHIN_RANGE").notNull(), // WITHIN_RANGE | OUT_OF_RANGE
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("batch_process_params_step_param_unique").on(t.processingBatchStepId, t.parameterName),
]);

export const batchProcessingTimes = pgTable("batch_processing_times", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  processingBatchStepId: uuid("processing_batch_step_id").references(() => processingBatchSteps.id, { onDelete: "cascade" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  actualDuration: numeric("actual_duration", { precision: 12, scale: 2 }),
  durationUnit: varchar("duration_unit", { length: 50 }).default("MINUTES").notNull(),
  recordedBy: varchar("recorded_by", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("IN_PROGRESS").notNull(), // IN_PROGRESS | COMPLETED
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const batchYieldRecords = pgTable("batch_yield_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  actualInputQuantity: numeric("actual_input_quantity", { precision: 14, scale: 4 }).notNull(),
  actualGoodOutputQuantity: numeric("actual_good_output_quantity", { precision: 14, scale: 4 }).notNull(),
  inputUom: varchar("input_uom", { length: 50 }).notNull(),
  outputUom: varchar("output_uom", { length: 50 }).notNull(),
  yieldPercent: numeric("yield_percent", { precision: 7, scale: 4 }).notNull(),
  expectedYieldPercent: numeric("expected_yield_percent", { precision: 7, scale: 4 }),
  variance: numeric("variance", { precision: 7, scale: 4 }),
  recordedBy: varchar("recorded_by", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("RECORDED").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const batchScrapLossRecords = pgTable("batch_scrap_loss_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  processingBatchStepId: uuid("processing_batch_step_id").references(() => processingBatchSteps.id, { onDelete: "set null" }),
  lossCategory: varchar("loss_category", { length: 100 }).notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  reason: varchar("reason", { length: 255 }).notNull(),
  notes: text("notes"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  recordedBy: varchar("recorded_by", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).default("RECORDED").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const batchEquipmentUsageRecords = pgTable("batch_equipment_usage_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  processingBatchStepId: uuid("processing_batch_step_id").references(() => processingBatchSteps.id, { onDelete: "set null" }),
  equipmentId: uuid("equipment_id").references(() => assets.id, { onDelete: "restrict" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  actualDuration: numeric("actual_duration", { precision: 12, scale: 2 }),
  durationUnit: varchar("duration_unit", { length: 50 }).default("MINUTES").notNull(),
  status: varchar("status", { length: 50 }).default("COMPLETED").notNull(), // IN_PROGRESS | COMPLETED
  notes: text("notes"),
  recordedBy: varchar("recorded_by", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const batchLabourRecords = pgTable("batch_labour_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingBatchId: uuid("processing_batch_id").references(() => batches.id, { onDelete: "cascade" }).notNull(),
  processingBatchStepId: uuid("processing_batch_step_id").references(() => processingBatchSteps.id, { onDelete: "set null" }),
  employeeId: uuid("employee_id").references(() => staff.id, { onDelete: "restrict" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
  actualDuration: numeric("actual_duration", { precision: 12, scale: 2 }).notNull(),
  durationUnit: varchar("duration_unit", { length: 50 }).default("MINUTES").notNull(),
  activityRole: varchar("activity_role", { length: 100 }),
  status: varchar("status", { length: 50 }).default("COMPLETED").notNull(), // IN_PROGRESS | COMPLETED
  notes: text("notes"),
  recordedBy: varchar("recorded_by", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});





