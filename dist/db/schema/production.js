"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.batchLabourRecords = exports.batchEquipmentUsageRecords = exports.batchScrapLossRecords = exports.batchYieldRecords = exports.batchProcessingTimes = exports.batchProcessParameters = exports.batchWeighings = exports.recipeExecutions = exports.processingBatchSteps = exports.shiftLogs = exports.downtimeLogs = exports.batchSteps = exports.batches = exports.productionOrders = void 0;
const pg_core_1 = require("drizzle-orm/pg-core");
const drizzle_orm_1 = require("drizzle-orm");
const tenants_1 = require("./tenants");
const masterData_1 = require("./masterData");
const planning_1 = require("./planning");
const users_1 = require("./users");
exports.productionOrders = (0, pg_core_1.pgTable)("production_orders", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    parentProductionOrderId: (0, pg_core_1.uuid)("parent_production_order_id").references(() => exports.productionOrders.id, { onDelete: "set null" }),
    apsScheduleId: (0, pg_core_1.uuid)("aps_schedule_id").references(() => planning_1.apsSchedules.id, { onDelete: "set null" }),
    orderNumber: (0, pg_core_1.varchar)("order_number", { length: 100 }).notNull(), // "PO-2026-001"
    skuId: (0, pg_core_1.uuid)("sku_id").references(() => masterData_1.skus.id, { onDelete: "restrict" }).notNull(),
    bomId: (0, pg_core_1.uuid)("bom_id").references(() => masterData_1.boms.id, { onDelete: "set null" }),
    recipeId: (0, pg_core_1.uuid)("recipe_id"),
    routingId: (0, pg_core_1.uuid)("routing_id").references(() => masterData_1.routings.id, { onDelete: "set null" }),
    recipe: (0, pg_core_1.varchar)("recipe", { length: 255 }),
    bom: (0, pg_core_1.varchar)("bom", { length: 255 }),
    routingCode: (0, pg_core_1.varchar)("routing_code", { length: 255 }),
    lineId: (0, pg_core_1.uuid)("line_id").references(() => masterData_1.productionLines.id, { onDelete: "restrict" }),
    orderType: (0, pg_core_1.varchar)("order_type", { length: 50 }).default("PROCESSING").notNull(), // PROCESSING | PACKAGING
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).default("Units").notNull(),
    targetQuantity: (0, pg_core_1.numeric)("target_quantity", { precision: 12, scale: 2 }).notNull(),
    producedQuantity: (0, pg_core_1.numeric)("produced_quantity", { precision: 12, scale: 2 }).default("0.00").notNull(),
    scrapQuantity: (0, pg_core_1.numeric)("scrap_quantity", { precision: 12, scale: 2 }).default("0.00").notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("PLANNED").notNull(), // PLANNED -> SCHEDULED -> RELEASED -> RUNNING -> COMPLETED -> QA_PENDING -> RELEASED_TO_WAREHOUSE
    priority: (0, pg_core_1.varchar)("priority", { length: 50 }).default("NORMAL"),
    plannedStart: (0, pg_core_1.timestamp)("planned_start").notNull(),
    plannedEnd: (0, pg_core_1.timestamp)("planned_end").notNull(),
    actualStart: (0, pg_core_1.timestamp)("actual_start"),
    actualEnd: (0, pg_core_1.timestamp)("actual_end"),
    createdBy: (0, pg_core_1.uuid)("created_by").references(() => users_1.users.id, { onDelete: "set null" }),
    notes: (0, pg_core_1.text)("notes"),
    createdAt: (0, pg_core_1.timestamp)("created_at").defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at").defaultNow().notNull(),
}, (t) => [
    (0, pg_core_1.unique)("production_orders_tenant_order_unique").on(t.tenantId, t.orderNumber),
    (0, pg_core_1.check)("chk_prod_orders_order_type", (0, drizzle_orm_1.sql) `order_type IN ('PROCESSING', 'PACKAGING')`),
]);
exports.batches = (0, pg_core_1.pgTable)("batches", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    productionOrderId: (0, pg_core_1.uuid)("production_order_id").references(() => exports.productionOrders.id, { onDelete: "cascade" }).notNull(),
    batchNumber: (0, pg_core_1.varchar)("batch_number", { length: 100 }).notNull().unique(), // "BAT-2026-0885"
    skuId: (0, pg_core_1.uuid)("sku_id").references(() => masterData_1.skus.id, { onDelete: "restrict" }).notNull(),
    recipeVersion: (0, pg_core_1.varchar)("recipe_version", { length: 50 }).default("v1.0").notNull(),
    tankNumber: (0, pg_core_1.varchar)("tank_number", { length: 50 }).default("T-01"),
    targetVolume: (0, pg_core_1.numeric)("target_volume", { precision: 12, scale: 2 }).notNull(),
    actualVolume: (0, pg_core_1.numeric)("actual_volume", { precision: 12, scale: 2 }).default("0.00"),
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).default("Liters").notNull(),
    currentStep: (0, pg_core_1.integer)("current_step").default(1).notNull(), // 1 to 6
    progressPercent: (0, pg_core_1.integer)("progress_percent").default(0).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("Draft").notNull(), // "Draft", "In Process", "Mixing", "Packaging", "Completed", "QA Pending", "Released"
    startedAt: (0, pg_core_1.timestamp)("started_at"),
    completedAt: (0, pg_core_1.timestamp)("completed_at"),
    completedBy: (0, pg_core_1.varchar)("completed_by", { length: 100 }),
    completedByUserId: (0, pg_core_1.uuid)("completed_by_user_id").references(() => users_1.users.id, { onDelete: "set null" }),
    createdAt: (0, pg_core_1.timestamp)("created_at").defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at").defaultNow().notNull(),
});
exports.batchSteps = (0, pg_core_1.pgTable)("batch_steps", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    batchId: (0, pg_core_1.uuid)("batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    stepNumber: (0, pg_core_1.integer)("step_number").notNull(), // 1=Scan, 2=Weigh, 3=Mix, 4=CCP, 5=Package, 6=Complete
    stepName: (0, pg_core_1.varchar)("step_name", { length: 255 }).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("PENDING").notNull(), // "PENDING", "IN_PROGRESS", "COMPLETED", "VERIFIED"
    operatorId: (0, pg_core_1.uuid)("operator_id").references(() => users_1.users.id, { onDelete: "set null" }),
    verifiedBy: (0, pg_core_1.uuid)("verified_by").references(() => users_1.users.id, { onDelete: "set null" }),
    parameters: (0, pg_core_1.jsonb)("parameters").default({}), // Recorded weights, sensor temps, scanned barcodes
    startedAt: (0, pg_core_1.timestamp)("started_at"),
    completedAt: (0, pg_core_1.timestamp)("completed_at"),
    notes: (0, pg_core_1.text)("notes"),
});
exports.downtimeLogs = (0, pg_core_1.pgTable)("downtime_logs", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    lineId: (0, pg_core_1.uuid)("line_id").references(() => masterData_1.productionLines.id, { onDelete: "cascade" }).notNull(),
    assetId: (0, pg_core_1.uuid)("asset_id").references(() => masterData_1.assets.id, { onDelete: "set null" }),
    orderId: (0, pg_core_1.uuid)("order_id").references(() => exports.productionOrders.id, { onDelete: "set null" }),
    reasonCode: (0, pg_core_1.varchar)("reason_code", { length: 100 }).notNull(), // "MICRO_JAM", "CHANGEOVER", "NO_MATERIAL", "CIP_CLEANING"
    category: (0, pg_core_1.varchar)("category", { length: 100 }).default("UNPLANNED_STOPPAGE").notNull(),
    startTime: (0, pg_core_1.timestamp)("start_time").notNull(),
    endTime: (0, pg_core_1.timestamp)("end_time"),
    durationMinutes: (0, pg_core_1.integer)("duration_minutes").default(0).notNull(),
    comments: (0, pg_core_1.text)("comments"),
    loggedBy: (0, pg_core_1.uuid)("logged_by").references(() => users_1.users.id, { onDelete: "set null" }),
    createdAt: (0, pg_core_1.timestamp)("created_at").defaultNow().notNull(),
});
exports.shiftLogs = (0, pg_core_1.pgTable)("shift_logs", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    lineId: (0, pg_core_1.uuid)("line_id").references(() => masterData_1.productionLines.id, { onDelete: "cascade" }).notNull(),
    orderId: (0, pg_core_1.uuid)("order_id").references(() => exports.productionOrders.id, { onDelete: "cascade" }).notNull(),
    shiftCode: (0, pg_core_1.varchar)("shift_code", { length: 50 }).notNull(),
    operatorId: (0, pg_core_1.uuid)("operator_id").references(() => users_1.users.id, { onDelete: "set null" }).notNull(),
    hourWindow: (0, pg_core_1.varchar)("hour_window", { length: 50 }).notNull(), // "06:00 - 07:00"
    goodUnitsProduced: (0, pg_core_1.integer)("good_units_produced").default(0).notNull(),
    scrapUnitsProduced: (0, pg_core_1.integer)("scrap_units_produced").default(0).notNull(),
    loggedAt: (0, pg_core_1.timestamp)("logged_at").defaultNow().notNull(),
});
exports.processingBatchSteps = (0, pg_core_1.pgTable)("processing_batch_steps", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    routingStepId: (0, pg_core_1.uuid)("routing_step_id").references(() => masterData_1.routingSteps.id, { onDelete: "restrict" }).notNull(),
    stepName: (0, pg_core_1.varchar)("step_name", { length: 255 }).notNull(),
    sequence: (0, pg_core_1.integer)("sequence").notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("PLANNED").notNull(),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
    (0, pg_core_1.unique)("processing_batch_steps_batch_routing_step_unique").on(t.processingBatchId, t.routingStepId),
]);
exports.recipeExecutions = (0, pg_core_1.pgTable)("recipe_executions", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    recipeId: (0, pg_core_1.uuid)("recipe_id").references(() => masterData_1.boms.id, { onDelete: "cascade" }).notNull(),
    bomId: (0, pg_core_1.uuid)("bom_id").references(() => masterData_1.boms.id, { onDelete: "cascade" }),
    recipeComponentId: (0, pg_core_1.uuid)("recipe_component_id").references(() => masterData_1.bomItems.id, { onDelete: "restrict" }).notNull(),
    componentSkuId: (0, pg_core_1.uuid)("component_sku_id").references(() => masterData_1.skus.id, { onDelete: "restrict" }),
    componentName: (0, pg_core_1.varchar)("component_name", { length: 255 }),
    skuCode: (0, pg_core_1.varchar)("sku_code", { length: 100 }),
    requiredQuantity: (0, pg_core_1.numeric)("required_quantity", { precision: 14, scale: 4 }).notNull(),
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).default("KG").notNull(),
    sequence: (0, pg_core_1.integer)("sequence").default(1).notNull(),
    stage: (0, pg_core_1.varchar)("stage", { length: 100 }).default("MIXING"),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("IN_PROGRESS").notNull(), // PENDING -> IN_PROGRESS -> COMPLETED
    startedAt: (0, pg_core_1.timestamp)("started_at", { withTimezone: true }).defaultNow(),
    completedAt: (0, pg_core_1.timestamp)("completed_at", { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
    (0, pg_core_1.unique)("recipe_executions_batch_component_unique").on(t.processingBatchId, t.recipeComponentId),
]);
exports.batchWeighings = (0, pg_core_1.pgTable)("batch_weighings", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    recipeExecutionId: (0, pg_core_1.uuid)("recipe_execution_id").references(() => exports.recipeExecutions.id, { onDelete: "set null" }),
    recipeComponentId: (0, pg_core_1.uuid)("recipe_component_id").references(() => masterData_1.bomItems.id, { onDelete: "restrict" }).notNull(),
    material: (0, pg_core_1.varchar)("material", { length: 255 }).notNull(),
    skuCode: (0, pg_core_1.varchar)("sku_code", { length: 100 }),
    plannedQuantity: (0, pg_core_1.numeric)("planned_quantity", { precision: 14, scale: 4 }).notNull(),
    actualWeighedQuantity: (0, pg_core_1.numeric)("actual_weighed_quantity", { precision: 14, scale: 4 }).notNull(),
    variance: (0, pg_core_1.numeric)("variance", { precision: 14, scale: 4 }).notNull(),
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).default("KG").notNull(),
    weighedAt: (0, pg_core_1.timestamp)("weighed_at", { withTimezone: true }).defaultNow().notNull(),
    weighedBy: (0, pg_core_1.varchar)("weighed_by", { length: 100 }).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("WEIGHED").notNull(),
    notes: (0, pg_core_1.text)("notes"),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
    (0, pg_core_1.unique)("batch_weighings_batch_component_unique").on(t.processingBatchId, t.recipeComponentId),
]);
exports.batchProcessParameters = (0, pg_core_1.pgTable)("batch_process_parameters", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    processingBatchStepId: (0, pg_core_1.uuid)("processing_batch_step_id").references(() => exports.processingBatchSteps.id, { onDelete: "cascade" }).notNull(),
    parameterName: (0, pg_core_1.varchar)("parameter_name", { length: 255 }).notNull(),
    parameterId: (0, pg_core_1.varchar)("parameter_id", { length: 100 }),
    targetValue: (0, pg_core_1.numeric)("target_value", { precision: 14, scale: 4 }),
    minimumValue: (0, pg_core_1.numeric)("minimum_value", { precision: 14, scale: 4 }),
    maximumValue: (0, pg_core_1.numeric)("maximum_value", { precision: 14, scale: 4 }),
    actualValue: (0, pg_core_1.numeric)("actual_value", { precision: 14, scale: 4 }).notNull(),
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).notNull(),
    recordedAt: (0, pg_core_1.timestamp)("recorded_at", { withTimezone: true }).defaultNow().notNull(),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("WITHIN_RANGE").notNull(), // WITHIN_RANGE | OUT_OF_RANGE
    notes: (0, pg_core_1.text)("notes"),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
    (0, pg_core_1.unique)("batch_process_params_step_param_unique").on(t.processingBatchStepId, t.parameterName),
]);
exports.batchProcessingTimes = (0, pg_core_1.pgTable)("batch_processing_times", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    processingBatchStepId: (0, pg_core_1.uuid)("processing_batch_step_id").references(() => exports.processingBatchSteps.id, { onDelete: "cascade" }).notNull(),
    startedAt: (0, pg_core_1.timestamp)("started_at", { withTimezone: true }).notNull(),
    endedAt: (0, pg_core_1.timestamp)("ended_at", { withTimezone: true }),
    actualDuration: (0, pg_core_1.numeric)("actual_duration", { precision: 12, scale: 2 }),
    durationUnit: (0, pg_core_1.varchar)("duration_unit", { length: 50 }).default("MINUTES").notNull(),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("IN_PROGRESS").notNull(), // IN_PROGRESS | COMPLETED
    notes: (0, pg_core_1.text)("notes"),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
exports.batchYieldRecords = (0, pg_core_1.pgTable)("batch_yield_records", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    actualInputQuantity: (0, pg_core_1.numeric)("actual_input_quantity", { precision: 14, scale: 4 }).notNull(),
    actualGoodOutputQuantity: (0, pg_core_1.numeric)("actual_good_output_quantity", { precision: 14, scale: 4 }).notNull(),
    inputUom: (0, pg_core_1.varchar)("input_uom", { length: 50 }).notNull(),
    outputUom: (0, pg_core_1.varchar)("output_uom", { length: 50 }).notNull(),
    yieldPercent: (0, pg_core_1.numeric)("yield_percent", { precision: 7, scale: 4 }).notNull(),
    expectedYieldPercent: (0, pg_core_1.numeric)("expected_yield_percent", { precision: 7, scale: 4 }),
    variance: (0, pg_core_1.numeric)("variance", { precision: 7, scale: 4 }),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("RECORDED").notNull(),
    notes: (0, pg_core_1.text)("notes"),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
exports.batchScrapLossRecords = (0, pg_core_1.pgTable)("batch_scrap_loss_records", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    processingBatchStepId: (0, pg_core_1.uuid)("processing_batch_step_id").references(() => exports.processingBatchSteps.id, { onDelete: "set null" }),
    lossCategory: (0, pg_core_1.varchar)("loss_category", { length: 100 }).notNull(),
    quantity: (0, pg_core_1.numeric)("quantity", { precision: 14, scale: 4 }).notNull(),
    uom: (0, pg_core_1.varchar)("uom", { length: 50 }).notNull(),
    reason: (0, pg_core_1.varchar)("reason", { length: 255 }).notNull(),
    notes: (0, pg_core_1.text)("notes"),
    recordedAt: (0, pg_core_1.timestamp)("recorded_at", { withTimezone: true }).defaultNow().notNull(),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }).notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("RECORDED").notNull(),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
exports.batchEquipmentUsageRecords = (0, pg_core_1.pgTable)("batch_equipment_usage_records", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    processingBatchStepId: (0, pg_core_1.uuid)("processing_batch_step_id").references(() => exports.processingBatchSteps.id, { onDelete: "set null" }),
    equipmentId: (0, pg_core_1.uuid)("equipment_id").references(() => masterData_1.assets.id, { onDelete: "restrict" }).notNull(),
    startedAt: (0, pg_core_1.timestamp)("started_at", { withTimezone: true }).notNull(),
    endedAt: (0, pg_core_1.timestamp)("ended_at", { withTimezone: true }),
    actualDuration: (0, pg_core_1.numeric)("actual_duration", { precision: 12, scale: 2 }),
    durationUnit: (0, pg_core_1.varchar)("duration_unit", { length: 50 }).default("MINUTES").notNull(),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("COMPLETED").notNull(), // IN_PROGRESS | COMPLETED
    notes: (0, pg_core_1.text)("notes"),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }).notNull(),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
exports.batchLabourRecords = (0, pg_core_1.pgTable)("batch_labour_records", {
    id: (0, pg_core_1.uuid)("id").defaultRandom().primaryKey(),
    tenantId: (0, pg_core_1.uuid)("tenant_id").references(() => tenants_1.tenants.id, { onDelete: "cascade" }).notNull(),
    companyId: (0, pg_core_1.uuid)("company_id").references(() => tenants_1.companies.id, { onDelete: "set null" }),
    plantId: (0, pg_core_1.uuid)("plant_id").references(() => tenants_1.plants.id, { onDelete: "cascade" }).notNull(),
    processingBatchId: (0, pg_core_1.uuid)("processing_batch_id").references(() => exports.batches.id, { onDelete: "cascade" }).notNull(),
    processingBatchStepId: (0, pg_core_1.uuid)("processing_batch_step_id").references(() => exports.processingBatchSteps.id, { onDelete: "set null" }),
    employeeId: (0, pg_core_1.uuid)("employee_id").references(() => masterData_1.staff.id, { onDelete: "restrict" }).notNull(),
    startedAt: (0, pg_core_1.timestamp)("started_at", { withTimezone: true }).notNull(),
    endedAt: (0, pg_core_1.timestamp)("ended_at", { withTimezone: true }).notNull(),
    actualDuration: (0, pg_core_1.numeric)("actual_duration", { precision: 12, scale: 2 }).notNull(),
    durationUnit: (0, pg_core_1.varchar)("duration_unit", { length: 50 }).default("MINUTES").notNull(),
    activityRole: (0, pg_core_1.varchar)("activity_role", { length: 100 }),
    status: (0, pg_core_1.varchar)("status", { length: 50 }).default("COMPLETED").notNull(), // IN_PROGRESS | COMPLETED
    notes: (0, pg_core_1.text)("notes"),
    recordedBy: (0, pg_core_1.varchar)("recorded_by", { length: 255 }).notNull(),
    createdAt: (0, pg_core_1.timestamp)("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: (0, pg_core_1.timestamp)("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
