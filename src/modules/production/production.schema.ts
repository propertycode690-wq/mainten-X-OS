import { z } from "zod";

export const orderTypeEnum = z.enum(["PROCESSING", "PACKAGING"]);
export const orderStatusEnum = z.enum([
  "PLANNED",
  "SCHEDULED",
  "RELEASED",
  "RUNNING",
  "PAUSED",
  "COMPLETED",
  "QA_PENDING",
  "RELEASED_TO_WAREHOUSE",
  "CANCELLED",
]);

export const createProductionOrderSchema = z.object({
  orderNumber: z.string().min(2, "Order number must be at least 2 characters"),
  companyId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
  parentProductionOrderId: z.string().uuid().optional().nullable(),
  apsScheduleId: z.string().uuid().optional().nullable(),
  skuId: z.string().uuid("A valid SKU ID (UUID) is required"),
  bomId: z.string().uuid().optional().nullable(),
  recipeId: z.string().uuid().optional().nullable(),
  routingId: z.string().uuid().optional().nullable(),
  recipe: z.string().min(1).optional().nullable(),
  bom: z.string().min(1).optional().nullable(),
  routingCode: z.string().min(1).optional().nullable(),
  routing: z.string().min(1).optional().nullable(),
  lineId: z.string().uuid().optional().nullable(),
  orderType: z.preprocess((val: any) => {
    if (typeof val === "string") return val.trim().toUpperCase();
    return val;
  }, z.enum(["PROCESSING", "PACKAGING"], {
    errorMap: () => ({ message: "order_type is required and must be either 'PROCESSING' or 'PACKAGING'" }),
  })),
  quantity: z.coerce.number().positive("Quantity must be greater than 0").optional(),
  targetQuantity: z.coerce.number().positive("Target quantity must be greater than 0").optional(),
  plannedQuantity: z.coerce.number().positive().optional(),
  uom: z.string().min(1).default("Units"),
  status: z.preprocess((val: any) => {
    if (!val) return "PLANNED";
    const s = String(val).toUpperCase().replace(/\s+/g, "_");
    if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START") return "RUNNING";
    if (s === "COMPLETE" || s === "DONE") return "COMPLETED";
    if (s === "PLAN") return "PLANNED";
    if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD") return "PAUSED";
    return s;
  }, orderStatusEnum).default("PLANNED"),
  plannedStart: z.string().optional(),
  plannedEnd: z.string().optional(),
  createdBy: z.string().uuid().optional().nullable(),
  priority: z.preprocess((val: any) => {
    if (!val) return "NORMAL";
    const upper = String(val).toUpperCase();
    if (upper === "HIGH" || upper === "URGENT") return "URGENT";
    if (upper === "LOW") return "LOW";
    return "NORMAL";
  }, z.enum(["URGENT", "NORMAL", "LOW"])).default("NORMAL"),
  notes: z.string().optional().nullable(),
}).refine((data) => {
  if (data.plannedStart && data.plannedEnd) {
    return new Date(data.plannedEnd).getTime() > new Date(data.plannedStart).getTime();
  }
  return true;
}, {
  message: "planned_end must be greater than planned_start",
  path: ["plannedEnd"],
}).transform((data) => {
  const now = new Date();
  const start = data.plannedStart ? new Date(data.plannedStart) : now;
  const end = data.plannedEnd ? new Date(data.plannedEnd) : new Date(start.getTime() + 8 * 3600000);
  const qty = data.quantity || data.targetQuantity || data.plannedQuantity || 1000;
  return {
    ...data,
    targetQuantity: qty,
    plannedStart: start.toISOString(),
    plannedEnd: end.toISOString(),
  };
});

export type CreateProductionOrderInput = z.infer<typeof createProductionOrderSchema>;

export const updateProductionOrderSchema = z.object({
  orderNumber: z.string().min(2).optional(),
  companyId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
  parentProductionOrderId: z.string().uuid().optional().nullable(),
  apsScheduleId: z.string().uuid().optional().nullable(),
  skuId: z.string().uuid().optional(),
  bomId: z.string().uuid().optional().nullable(),
  recipeId: z.string().uuid().optional().nullable(),
  routingId: z.string().uuid().optional().nullable(),
  recipe: z.string().min(1).optional().nullable(),
  bom: z.string().min(1).optional().nullable(),
  routingCode: z.string().min(1).optional().nullable(),
  routing: z.string().min(1).optional().nullable(),
  lineId: z.string().uuid().optional().nullable(),
  orderType: z.preprocess((val: any) => {
    if (val === undefined) return undefined;
    if (typeof val === "string") return val.trim().toUpperCase();
    return val;
  }, z.enum(["PROCESSING", "PACKAGING"], {
    errorMap: () => ({ message: "order_type must be either 'PROCESSING' or 'PACKAGING'" }),
  }).optional()),
  quantity: z.coerce.number().positive().optional(),
  targetQuantity: z.coerce.number().positive().optional(),
  uom: z.string().min(1).optional(),
  status: z.preprocess((val: any) => {
    if (!val) return undefined;
    const s = String(val).toUpperCase().replace(/\s+/g, "_");
    if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START") return "RUNNING";
    if (s === "COMPLETE" || s === "DONE") return "COMPLETED";
    if (s === "PLAN") return "PLANNED";
    if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD") return "PAUSED";
    return s;
  }, orderStatusEnum.optional()),
  plannedStart: z.string().optional(),
  plannedEnd: z.string().optional(),
  actualStart: z.string().optional().nullable(),
  actualEnd: z.string().optional().nullable(),
  priority: z.enum(["URGENT", "NORMAL", "LOW"]).optional(),
  notes: z.string().optional().nullable(),
}).refine((data) => {
  if (data.plannedStart && data.plannedEnd) {
    return new Date(data.plannedEnd).getTime() > new Date(data.plannedStart).getTime();
  }
  return true;
}, {
  message: "planned_end must be greater than planned_start",
  path: ["plannedEnd"],
});

export type UpdateProductionOrderInput = z.infer<typeof updateProductionOrderSchema>;

export const updateOrderStatusSchema = z.object({
  status: z.preprocess((val: any) => {
    if (!val) return "RUNNING";
    const s = String(val).toUpperCase().replace(/\s+/g, "_");
    if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START") return "RUNNING";
    if (s === "COMPLETE" || s === "DONE") return "COMPLETED";
    if (s === "PLAN") return "PLANNED";
    if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD") return "PAUSED";
    return s;
  }, z.enum([
    "PLANNED",
    "SCHEDULED",
    "RELEASED",
    "RUNNING",
    "PAUSED",
    "COMPLETED",
    "QA_PENDING",
    "RELEASED_TO_WAREHOUSE",
    "CANCELLED",
  ])),
});

export const updateBatchStepSchema = z.object({
  stepNumber: z.coerce.number().min(1).max(6),
  parameters: z.record(z.any()).default({}),
  notes: z.string().optional(),
});

export type UpdateBatchStepInput = z.infer<typeof updateBatchStepSchema>;

export const recordOperatorEntrySchema = z.object({
  orderId: z.string().uuid(),
  lineId: z.string().uuid(),
  shiftCode: z.string().default("SHIFT_A"),
  goodUnitsIncrement: z.coerce.number().int().positive(),
  scrapUnitsIncrement: z.coerce.number().int().default(0),
});

export type RecordOperatorEntryInput = z.infer<typeof recordOperatorEntrySchema>;

export const logDowntimeSchema = z.object({
  lineId: z.string().uuid(),
  assetId: z.string().uuid().optional(),
  orderId: z.string().uuid().optional(),
  reasonCode: z.string().min(2),
  category: z.string().default("UNPLANNED_STOPPAGE"),
  durationMinutes: z.coerce.number().int().positive(),
  comments: z.string().optional(),
});

export type LogDowntimeInput = z.infer<typeof logDowntimeSchema>;

export const recordRawMaterialConsumptionSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return val;
  return {
    processingOrderId: val.processing_order_id || val.processingOrderId,
    rawMaterialId: val.raw_material_id || val.rawMaterialId || val.material_id || val.materialId,
    inventoryLotId: val.inventory_lot_id || val.inventoryLotId || val.lot_id || val.lotId || val.raw_material_lot_id || val.rawMaterialLotId,
    quantity: val.actual_consumed_quantity !== undefined ? val.actual_consumed_quantity : val.quantity,
    uom: val.uom || val.UOM,
    companyId: val.company_id || val.companyId,
    plantId: val.plant_id || val.plantId,
    consumedAt: val.consumed_at || val.consumedAt,
    notes: val.notes
  };
}, z.object({
  processingOrderId: z.string().uuid("A valid processing_order_id (UUID) is required").optional(),
  rawMaterialId: z.string().uuid("A valid raw_material_id (UUID) is required"),
  inventoryLotId: z.string().uuid("A valid inventory_lot_id (UUID) is required"),
  quantity: z.coerce.number().positive("Actual consumed quantity must be greater than 0"),
  uom: z.string().min(1, "UOM is required"),
  companyId: z.string().uuid("A valid company_id (UUID) is required").optional().nullable(),
  plantId: z.string().uuid("A valid plant_id (UUID) is required").optional().nullable(),
  consumedAt: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
}));

export type RecordRawMaterialConsumptionInput = z.infer<typeof recordRawMaterialConsumptionSchema>;

export const deductInventorySchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    companyId: val.company_id || val.companyId,
    plantId: val.plant_id || val.plantId,
  };
}, z.object({
  companyId: z.string().uuid("A valid company_id (UUID) is required").optional().nullable(),
  plantId: z.string().uuid("A valid plant_id (UUID) is required").optional().nullable(),
}));

export type DeductInventoryInput = z.infer<typeof deductInventorySchema>;

export const recordProcessParameterItemSchema = z.object({
  parameterName: z.string().min(1, "Parameter name is required"),
  parameterId: z.string().optional().nullable(),
  targetValue: z.coerce.number().optional().nullable(),
  minimumValue: z.coerce.number().optional().nullable(),
  maximumValue: z.coerce.number().optional().nullable(),
  actualValue: z.coerce.number({ invalid_type_error: "Actual value must be a valid number" }),
  uom: z.string().min(1, "UOM is required"),
  recordedBy: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const recordProcessParameterSchema = z.union([
  recordProcessParameterItemSchema,
  z.array(recordProcessParameterItemSchema),
  z.object({
    companyId: z.string().uuid().optional().nullable(),
    plantId: z.string().uuid().optional().nullable(),
    items: z.array(recordProcessParameterItemSchema),
  }),
]);

export type RecordProcessParameterInput = z.infer<typeof recordProcessParameterSchema>;

// TASK 29: Scrap / Loss Recording Schema
export const recordScrapLossSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    processingBatchStepId: val.processing_batch_step_id || val.processingBatchStepId || val.stepId || val.step_id || null,
    lossCategory: val.loss_category || val.lossCategory || val.category,
    quantity: val.quantity !== undefined ? Number(val.quantity) : undefined,
    uom: val.uom ? String(val.uom).trim().toUpperCase() : undefined,
    reason: val.reason || val.reasonCode || val.reason_code,
    notes: val.notes || val.comment || null,
    recordedAt: val.recorded_at || val.recordedAt || null,
    companyId: val.company_id || val.companyId || null,
    plantId: val.plant_id || val.plantId || null,
  };
}, z.object({
  processingBatchStepId: z.string().uuid("Invalid step ID format").optional().nullable(),
  lossCategory: z.string().min(1, "Loss category is required").max(100),
  quantity: z.coerce.number().positive("Loss quantity must be greater than 0"),
  uom: z.string().min(1, "UOM is required").max(50),
  reason: z.string().min(1, "Reason is required").max(255),
  notes: z.string().optional().nullable(),
  recordedAt: z.string().optional().nullable(),
  companyId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
}));

export type RecordScrapLossInput = z.infer<typeof recordScrapLossSchema>;

// TASK 30: Equipment Usage Recording Schema
export const recordEquipmentUsageSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    equipmentId: val.equipment_id || val.equipmentId || val.asset_id || val.assetId || val.machine_id || val.machineId,
    processingBatchStepId: val.processing_batch_step_id || val.processingBatchStepId || val.stepId || val.step_id || null,
    startedAt: val.started_at || val.startedAt || val.start_time || val.startTime,
    endedAt: val.ended_at || val.endedAt || val.end_time || val.endTime || null,
    actualDuration: val.actual_duration !== undefined ? Number(val.actual_duration) : (val.actualDuration !== undefined ? Number(val.actualDuration) : undefined),
    durationUnit: val.duration_unit || val.durationUnit || "MINUTES",
    status: val.status ? String(val.status).trim().toUpperCase() : undefined,
    notes: val.notes || val.comment || null,
    recordedBy: val.recorded_by || val.recordedBy || null,
    companyId: val.company_id || val.companyId || null,
    plantId: val.plant_id || val.plantId || null,
  };
}, z.object({
  equipmentId: z.string().min(1, "Equipment ID is required"),
  processingBatchStepId: z.string().uuid("Invalid step ID format").optional().nullable(),
  startedAt: z.string().min(1, "Usage start time is required"),
  endedAt: z.string().optional().nullable(),
  actualDuration: z.coerce.number().nonnegative("Actual duration must be non-negative").optional().nullable(),
  durationUnit: z.string().default("MINUTES"),
  status: z.enum(["IN_PROGRESS", "COMPLETED", "PAUSED", "CANCELLED"]).optional(),
  notes: z.string().optional().nullable(),
  recordedBy: z.string().optional().nullable(),
  companyId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
})).refine((data) => {
  if (data.startedAt && data.endedAt) {
    const startMs = new Date(data.startedAt).getTime();
    const endMs = new Date(data.endedAt).getTime();
    if (!isNaN(startMs) && !isNaN(endMs)) {
      return endMs >= startMs;
    }
  }
  return true;
}, {
  message: "Usage end time cannot be earlier than start time",
  path: ["endedAt"],
});

export type RecordEquipmentUsageInput = z.infer<typeof recordEquipmentUsageSchema>;

// TASK 31: Labour Recording Schema
export const recordLabourSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    employeeId: val.employee_id || val.employeeId || val.staff_id || val.staffId || val.worker_id || val.workerId,
    processingBatchStepId: val.processing_batch_step_id || val.processingBatchStepId || val.stepId || val.step_id || null,
    startedAt: val.started_at || val.startedAt || val.start_time || val.startTime || val.work_start_time || val.workStartTime,
    endedAt: val.ended_at || val.endedAt || val.end_time || val.endTime || val.work_end_time || val.workEndTime,
    actualDuration: val.actual_duration !== undefined ? Number(val.actual_duration) : (val.actualDuration !== undefined ? Number(val.actualDuration) : undefined),
    durationUnit: val.duration_unit || val.durationUnit || "MINUTES",
    activityRole: val.activity_role || val.activityRole || val.activity || val.role || null,
    status: val.status ? String(val.status).trim().toUpperCase() : undefined,
    notes: val.notes || val.comment || null,
    recordedBy: val.recorded_by || val.recordedBy || null,
    companyId: val.company_id || val.companyId || null,
    plantId: val.plant_id || val.plantId || null,
  };
}, z.object({
  employeeId: z.string().min(1, "Employee ID is required"),
  processingBatchStepId: z.string().uuid("Invalid step ID format").optional().nullable(),
  startedAt: z.string().min(1, "Work start time is required"),
  endedAt: z.string().min(1, "Work end time is required"),
  actualDuration: z.coerce.number().nonnegative("Actual labour duration must be non-negative").optional().nullable(),
  durationUnit: z.string().default("MINUTES"),
  activityRole: z.string().optional().nullable(),
  status: z.enum(["IN_PROGRESS", "COMPLETED", "PAUSED", "CANCELLED"]).default("COMPLETED").optional(),
  notes: z.string().optional().nullable(),
  recordedBy: z.string().optional().nullable(),
  companyId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
})).refine((data) => {
  if (data.startedAt && data.endedAt) {
    const startMs = new Date(data.startedAt).getTime();
    const endMs = new Date(data.endedAt).getTime();
    if (!isNaN(startMs) && !isNaN(endMs)) {
      return endMs >= startMs;
    }
  }
  return true;
}, {
  message: "Work end time cannot be earlier than start time",
  path: ["endedAt"],
});

export type RecordLabourInput = z.infer<typeof recordLabourSchema>;

// TASK 32: Batch Completion Schema
export const completeBatchSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    notes: val.notes || val.completionNotes || val.comment || null,
    actualQuantity: val.actual_quantity !== undefined ? Number(val.actual_quantity) : (val.actualQuantity !== undefined ? Number(val.actualQuantity) : undefined),
    completedAt: val.completed_at || val.completedAt || null,
  };
}, z.object({
  notes: z.string().optional().nullable(),
  actualQuantity: z.coerce.number().positive("Actual quantity must be greater than 0").optional().nullable(),
  completedAt: z.string().optional().nullable(),
}));

export type CompleteBatchInput = z.infer<typeof completeBatchSchema>;

// TASK 34: CCP Pass / Fail Workflow Schemas
export const evaluateCcpCheckSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    measuredValue: val.measured_value !== undefined ? (val.measured_value === "" || val.measured_value === null ? null : Number(val.measured_value)) : (val.measuredValue !== undefined ? (val.measuredValue === "" || val.measuredValue === null ? null : Number(val.measuredValue)) : (val.actualValue !== undefined ? (val.actualValue === "" || val.actualValue === null ? null : Number(val.actualValue)) : undefined)),
    manualResult: val.manual_result || val.manualResult || (val.result && ["PASS", "FAIL"].includes(String(val.result).toUpperCase()) ? String(val.result).toUpperCase() : undefined),
    uom: val.uom !== undefined && val.uom !== null ? String(val.uom).trim() : undefined,
    notes: val.notes || val.evidence || val.evaluationNotes || null,
    evidence: val.evidence || val.notes || null,
    correctionReason: val.correction_reason || val.correctionReason || null,
    isCorrection: Boolean(val.isCorrection || val.is_correction),
  };
}, z.object({
  measuredValue: z.number().optional().nullable(),
  manualResult: z.enum(["PASS", "FAIL"]).optional().nullable(),
  uom: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  evidence: z.string().optional().nullable(),
  correctionReason: z.string().optional().nullable(),
  isCorrection: z.boolean().optional().default(false),
}));

export type EvaluateCcpCheckInput = z.infer<typeof evaluateCcpCheckSchema>;

export const recordBatchCcpCheckSchema = z.preprocess((val: any) => {
  if (typeof val !== "object" || val === null) return {};
  return {
    stepId: val.stepId || val.step_id || null,
    specId: val.specId || val.spec_id || null,
    ccpCode: val.ccpCode || val.ccp_code || val.code || "CCP-01",
    ccpName: val.ccpName || val.ccp_name || val.name || "Critical Control Point",
    checkType: String(val.checkType || val.check_type || "NUMERIC").toUpperCase(),
    targetValue: val.targetValue !== undefined ? (val.targetValue === "" || val.targetValue === null ? null : Number(val.targetValue)) : (val.target_value !== undefined ? (val.target_value === "" || val.target_value === null ? null : Number(val.target_value)) : null),
    measuredValue: val.measuredValue !== undefined ? (val.measuredValue === "" || val.measuredValue === null ? null : Number(val.measuredValue)) : (val.actualValue !== undefined ? (val.actualValue === "" || val.actualValue === null ? null : Number(val.actualValue)) : null),
    criticalLimitMin: val.criticalLimitMin !== undefined ? (val.criticalLimitMin === "" || val.criticalLimitMin === null ? null : Number(val.criticalLimitMin)) : (val.critical_limit_min !== undefined ? (val.critical_limit_min === "" || val.critical_limit_min === null ? null : Number(val.critical_limit_min)) : null),
    criticalLimitMax: val.criticalLimitMax !== undefined ? (val.criticalLimitMax === "" || val.criticalLimitMax === null ? null : Number(val.criticalLimitMax)) : (val.critical_limit_max !== undefined ? (val.critical_limit_max === "" || val.critical_limit_max === null ? null : Number(val.critical_limit_max)) : null),
    manualResult: val.manualResult || val.manual_result || null,
    uom: val.uom || "°C",
    equipment: val.equipment || null,
    location: val.location || null,
    testMethod: val.testMethod || val.test_method || null,
    criticalLimit: val.criticalLimit || val.critical_limit || null,
    correctiveAction: val.correctiveAction || val.corrective_action || null,
    notes: val.notes || null,
  };
}, z.object({
  stepId: z.string().optional().nullable(),
  specId: z.string().optional().nullable(),
  ccpCode: z.string().min(1, "CCP Code is required"),
  ccpName: z.string().min(1, "CCP Name is required"),
  checkType: z.enum(["NUMERIC", "MANUAL"]).default("NUMERIC"),
  targetValue: z.number().optional().nullable(),
  measuredValue: z.number().optional().nullable(),
  criticalLimitMin: z.number().optional().nullable(),
  criticalLimitMax: z.number().optional().nullable(),
  manualResult: z.enum(["PASS", "FAIL"]).optional().nullable(),
  uom: z.string().min(1, "UOM is required"),
  equipment: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  testMethod: z.string().optional().nullable(),
  criticalLimit: z.string().optional().nullable(),
  correctiveAction: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
}));

export type RecordBatchCcpCheckInput = z.infer<typeof recordBatchCcpCheckSchema>;

