"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordBatchCcpCheckSchema = exports.evaluateCcpCheckSchema = exports.completeBatchSchema = exports.recordLabourSchema = exports.recordEquipmentUsageSchema = exports.recordScrapLossSchema = exports.recordProcessParameterSchema = exports.recordProcessParameterItemSchema = exports.deductInventorySchema = exports.recordRawMaterialConsumptionSchema = exports.logDowntimeSchema = exports.recordOperatorEntrySchema = exports.updateBatchStepSchema = exports.updateOrderStatusSchema = exports.updateProductionOrderSchema = exports.createProductionOrderSchema = exports.orderStatusEnum = exports.orderTypeEnum = void 0;
const zod_1 = require("zod");
exports.orderTypeEnum = zod_1.z.enum(["PROCESSING", "PACKAGING"]);
exports.orderStatusEnum = zod_1.z.enum([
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
exports.createProductionOrderSchema = zod_1.z.object({
    orderNumber: zod_1.z.string().min(2, "Order number must be at least 2 characters"),
    companyId: zod_1.z.string().uuid().optional().nullable(),
    plantId: zod_1.z.string().uuid().optional().nullable(),
    parentProductionOrderId: zod_1.z.string().uuid().optional().nullable(),
    apsScheduleId: zod_1.z.string().uuid().optional().nullable(),
    skuId: zod_1.z.string().uuid("A valid SKU ID (UUID) is required"),
    bomId: zod_1.z.string().uuid().optional().nullable(),
    recipeId: zod_1.z.string().uuid().optional().nullable(),
    routingId: zod_1.z.string().uuid().optional().nullable(),
    recipe: zod_1.z.string().min(1).optional().nullable(),
    bom: zod_1.z.string().min(1).optional().nullable(),
    routingCode: zod_1.z.string().min(1).optional().nullable(),
    routing: zod_1.z.string().min(1).optional().nullable(),
    lineId: zod_1.z.string().uuid().optional().nullable(),
    orderType: zod_1.z.preprocess((val) => {
        if (typeof val === "string")
            return val.trim().toUpperCase();
        return val;
    }, zod_1.z.enum(["PROCESSING", "PACKAGING"], {
        errorMap: () => ({ message: "order_type is required and must be either 'PROCESSING' or 'PACKAGING'" }),
    })),
    quantity: zod_1.z.coerce.number().positive("Quantity must be greater than 0").optional(),
    targetQuantity: zod_1.z.coerce.number().positive("Target quantity must be greater than 0").optional(),
    plannedQuantity: zod_1.z.coerce.number().positive().optional(),
    uom: zod_1.z.string().min(1).default("Units"),
    status: zod_1.z.preprocess((val) => {
        if (!val)
            return "PLANNED";
        const s = String(val).toUpperCase().replace(/\s+/g, "_");
        if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START")
            return "RUNNING";
        if (s === "COMPLETE" || s === "DONE")
            return "COMPLETED";
        if (s === "PLAN")
            return "PLANNED";
        if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD")
            return "PAUSED";
        return s;
    }, exports.orderStatusEnum).default("PLANNED"),
    plannedStart: zod_1.z.string().optional(),
    plannedEnd: zod_1.z.string().optional(),
    createdBy: zod_1.z.string().uuid().optional().nullable(),
    priority: zod_1.z.preprocess((val) => {
        if (!val)
            return "NORMAL";
        const upper = String(val).toUpperCase();
        if (upper === "HIGH" || upper === "URGENT")
            return "URGENT";
        if (upper === "LOW")
            return "LOW";
        return "NORMAL";
    }, zod_1.z.enum(["URGENT", "NORMAL", "LOW"])).default("NORMAL"),
    notes: zod_1.z.string().optional().nullable(),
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
exports.updateProductionOrderSchema = zod_1.z.object({
    orderNumber: zod_1.z.string().min(2).optional(),
    companyId: zod_1.z.string().uuid().optional().nullable(),
    plantId: zod_1.z.string().uuid().optional().nullable(),
    parentProductionOrderId: zod_1.z.string().uuid().optional().nullable(),
    apsScheduleId: zod_1.z.string().uuid().optional().nullable(),
    skuId: zod_1.z.string().uuid().optional(),
    bomId: zod_1.z.string().uuid().optional().nullable(),
    recipeId: zod_1.z.string().uuid().optional().nullable(),
    routingId: zod_1.z.string().uuid().optional().nullable(),
    recipe: zod_1.z.string().min(1).optional().nullable(),
    bom: zod_1.z.string().min(1).optional().nullable(),
    routingCode: zod_1.z.string().min(1).optional().nullable(),
    routing: zod_1.z.string().min(1).optional().nullable(),
    lineId: zod_1.z.string().uuid().optional().nullable(),
    orderType: zod_1.z.preprocess((val) => {
        if (val === undefined)
            return undefined;
        if (typeof val === "string")
            return val.trim().toUpperCase();
        return val;
    }, zod_1.z.enum(["PROCESSING", "PACKAGING"], {
        errorMap: () => ({ message: "order_type must be either 'PROCESSING' or 'PACKAGING'" }),
    }).optional()),
    quantity: zod_1.z.coerce.number().positive().optional(),
    targetQuantity: zod_1.z.coerce.number().positive().optional(),
    uom: zod_1.z.string().min(1).optional(),
    status: zod_1.z.preprocess((val) => {
        if (!val)
            return undefined;
        const s = String(val).toUpperCase().replace(/\s+/g, "_");
        if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START")
            return "RUNNING";
        if (s === "COMPLETE" || s === "DONE")
            return "COMPLETED";
        if (s === "PLAN")
            return "PLANNED";
        if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD")
            return "PAUSED";
        return s;
    }, exports.orderStatusEnum.optional()),
    plannedStart: zod_1.z.string().optional(),
    plannedEnd: zod_1.z.string().optional(),
    actualStart: zod_1.z.string().optional().nullable(),
    actualEnd: zod_1.z.string().optional().nullable(),
    priority: zod_1.z.enum(["URGENT", "NORMAL", "LOW"]).optional(),
    notes: zod_1.z.string().optional().nullable(),
}).refine((data) => {
    if (data.plannedStart && data.plannedEnd) {
        return new Date(data.plannedEnd).getTime() > new Date(data.plannedStart).getTime();
    }
    return true;
}, {
    message: "planned_end must be greater than planned_start",
    path: ["plannedEnd"],
});
exports.updateOrderStatusSchema = zod_1.z.object({
    status: zod_1.z.preprocess((val) => {
        if (!val)
            return "RUNNING";
        const s = String(val).toUpperCase().replace(/\s+/g, "_");
        if (s === "IN_PROGRESS" || s === "INPROGRESS" || s === "ACTIVE" || s === "START")
            return "RUNNING";
        if (s === "COMPLETE" || s === "DONE")
            return "COMPLETED";
        if (s === "PLAN")
            return "PLANNED";
        if (s === "PAUSE" || s === "PAUSED" || s === "HOLD" || s === "ON_HOLD")
            return "PAUSED";
        return s;
    }, zod_1.z.enum([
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
exports.updateBatchStepSchema = zod_1.z.object({
    stepNumber: zod_1.z.coerce.number().min(1).max(6),
    parameters: zod_1.z.record(zod_1.z.any()).default({}),
    notes: zod_1.z.string().optional(),
});
exports.recordOperatorEntrySchema = zod_1.z.object({
    orderId: zod_1.z.string().uuid(),
    lineId: zod_1.z.string().uuid(),
    shiftCode: zod_1.z.string().default("SHIFT_A"),
    goodUnitsIncrement: zod_1.z.coerce.number().int().positive(),
    scrapUnitsIncrement: zod_1.z.coerce.number().int().default(0),
});
exports.logDowntimeSchema = zod_1.z.object({
    lineId: zod_1.z.string().uuid(),
    assetId: zod_1.z.string().uuid().optional(),
    orderId: zod_1.z.string().uuid().optional(),
    reasonCode: zod_1.z.string().min(2),
    category: zod_1.z.string().default("UNPLANNED_STOPPAGE"),
    durationMinutes: zod_1.z.coerce.number().int().positive(),
    comments: zod_1.z.string().optional(),
});
exports.recordRawMaterialConsumptionSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return val;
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
}, zod_1.z.object({
    processingOrderId: zod_1.z.string().uuid("A valid processing_order_id (UUID) is required").optional(),
    rawMaterialId: zod_1.z.string().uuid("A valid raw_material_id (UUID) is required"),
    inventoryLotId: zod_1.z.string().uuid("A valid inventory_lot_id (UUID) is required"),
    quantity: zod_1.z.coerce.number().positive("Actual consumed quantity must be greater than 0"),
    uom: zod_1.z.string().min(1, "UOM is required"),
    companyId: zod_1.z.string().uuid("A valid company_id (UUID) is required").optional().nullable(),
    plantId: zod_1.z.string().uuid("A valid plant_id (UUID) is required").optional().nullable(),
    consumedAt: zod_1.z.string().optional().nullable(),
    notes: zod_1.z.string().optional().nullable(),
}));
exports.deductInventorySchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
    return {
        companyId: val.company_id || val.companyId,
        plantId: val.plant_id || val.plantId,
    };
}, zod_1.z.object({
    companyId: zod_1.z.string().uuid("A valid company_id (UUID) is required").optional().nullable(),
    plantId: zod_1.z.string().uuid("A valid plant_id (UUID) is required").optional().nullable(),
}));
exports.recordProcessParameterItemSchema = zod_1.z.object({
    parameterName: zod_1.z.string().min(1, "Parameter name is required"),
    parameterId: zod_1.z.string().optional().nullable(),
    targetValue: zod_1.z.coerce.number().optional().nullable(),
    minimumValue: zod_1.z.coerce.number().optional().nullable(),
    maximumValue: zod_1.z.coerce.number().optional().nullable(),
    actualValue: zod_1.z.coerce.number({ invalid_type_error: "Actual value must be a valid number" }),
    uom: zod_1.z.string().min(1, "UOM is required"),
    recordedBy: zod_1.z.string().optional().nullable(),
    notes: zod_1.z.string().optional().nullable(),
});
exports.recordProcessParameterSchema = zod_1.z.union([
    exports.recordProcessParameterItemSchema,
    zod_1.z.array(exports.recordProcessParameterItemSchema),
    zod_1.z.object({
        companyId: zod_1.z.string().uuid().optional().nullable(),
        plantId: zod_1.z.string().uuid().optional().nullable(),
        items: zod_1.z.array(exports.recordProcessParameterItemSchema),
    }),
]);
// TASK 29: Scrap / Loss Recording Schema
exports.recordScrapLossSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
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
}, zod_1.z.object({
    processingBatchStepId: zod_1.z.string().uuid("Invalid step ID format").optional().nullable(),
    lossCategory: zod_1.z.string().min(1, "Loss category is required").max(100),
    quantity: zod_1.z.coerce.number().positive("Loss quantity must be greater than 0"),
    uom: zod_1.z.string().min(1, "UOM is required").max(50),
    reason: zod_1.z.string().min(1, "Reason is required").max(255),
    notes: zod_1.z.string().optional().nullable(),
    recordedAt: zod_1.z.string().optional().nullable(),
    companyId: zod_1.z.string().uuid().optional().nullable(),
    plantId: zod_1.z.string().uuid().optional().nullable(),
}));
// TASK 30: Equipment Usage Recording Schema
exports.recordEquipmentUsageSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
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
}, zod_1.z.object({
    equipmentId: zod_1.z.string().min(1, "Equipment ID is required"),
    processingBatchStepId: zod_1.z.string().uuid("Invalid step ID format").optional().nullable(),
    startedAt: zod_1.z.string().min(1, "Usage start time is required"),
    endedAt: zod_1.z.string().optional().nullable(),
    actualDuration: zod_1.z.coerce.number().nonnegative("Actual duration must be non-negative").optional().nullable(),
    durationUnit: zod_1.z.string().default("MINUTES"),
    status: zod_1.z.enum(["IN_PROGRESS", "COMPLETED", "PAUSED", "CANCELLED"]).optional(),
    notes: zod_1.z.string().optional().nullable(),
    recordedBy: zod_1.z.string().optional().nullable(),
    companyId: zod_1.z.string().uuid().optional().nullable(),
    plantId: zod_1.z.string().uuid().optional().nullable(),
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
// TASK 31: Labour Recording Schema
exports.recordLabourSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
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
}, zod_1.z.object({
    employeeId: zod_1.z.string().min(1, "Employee ID is required"),
    processingBatchStepId: zod_1.z.string().uuid("Invalid step ID format").optional().nullable(),
    startedAt: zod_1.z.string().min(1, "Work start time is required"),
    endedAt: zod_1.z.string().min(1, "Work end time is required"),
    actualDuration: zod_1.z.coerce.number().nonnegative("Actual labour duration must be non-negative").optional().nullable(),
    durationUnit: zod_1.z.string().default("MINUTES"),
    activityRole: zod_1.z.string().optional().nullable(),
    status: zod_1.z.enum(["IN_PROGRESS", "COMPLETED", "PAUSED", "CANCELLED"]).default("COMPLETED").optional(),
    notes: zod_1.z.string().optional().nullable(),
    recordedBy: zod_1.z.string().optional().nullable(),
    companyId: zod_1.z.string().uuid().optional().nullable(),
    plantId: zod_1.z.string().uuid().optional().nullable(),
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
// TASK 32: Batch Completion Schema
exports.completeBatchSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
    return {
        notes: val.notes || val.completionNotes || val.comment || null,
        actualQuantity: val.actual_quantity !== undefined ? Number(val.actual_quantity) : (val.actualQuantity !== undefined ? Number(val.actualQuantity) : undefined),
        completedAt: val.completed_at || val.completedAt || null,
    };
}, zod_1.z.object({
    notes: zod_1.z.string().optional().nullable(),
    actualQuantity: zod_1.z.coerce.number().positive("Actual quantity must be greater than 0").optional().nullable(),
    completedAt: zod_1.z.string().optional().nullable(),
}));
// TASK 34: CCP Pass / Fail Workflow Schemas
exports.evaluateCcpCheckSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
    return {
        measuredValue: val.measured_value !== undefined ? (val.measured_value === "" || val.measured_value === null ? null : Number(val.measured_value)) : (val.measuredValue !== undefined ? (val.measuredValue === "" || val.measuredValue === null ? null : Number(val.measuredValue)) : (val.actualValue !== undefined ? (val.actualValue === "" || val.actualValue === null ? null : Number(val.actualValue)) : undefined)),
        manualResult: val.manual_result || val.manualResult || (val.result && ["PASS", "FAIL"].includes(String(val.result).toUpperCase()) ? String(val.result).toUpperCase() : undefined),
        uom: val.uom !== undefined && val.uom !== null ? String(val.uom).trim() : undefined,
        notes: val.notes || val.evidence || val.evaluationNotes || null,
        evidence: val.evidence || val.notes || null,
        correctionReason: val.correction_reason || val.correctionReason || null,
        isCorrection: Boolean(val.isCorrection || val.is_correction),
    };
}, zod_1.z.object({
    measuredValue: zod_1.z.number().optional().nullable(),
    manualResult: zod_1.z.enum(["PASS", "FAIL"]).optional().nullable(),
    uom: zod_1.z.string().optional().nullable(),
    notes: zod_1.z.string().optional().nullable(),
    evidence: zod_1.z.string().optional().nullable(),
    correctionReason: zod_1.z.string().optional().nullable(),
    isCorrection: zod_1.z.boolean().optional().default(false),
}));
exports.recordBatchCcpCheckSchema = zod_1.z.preprocess((val) => {
    if (typeof val !== "object" || val === null)
        return {};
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
}, zod_1.z.object({
    stepId: zod_1.z.string().optional().nullable(),
    specId: zod_1.z.string().optional().nullable(),
    ccpCode: zod_1.z.string().min(1, "CCP Code is required"),
    ccpName: zod_1.z.string().min(1, "CCP Name is required"),
    checkType: zod_1.z.enum(["NUMERIC", "MANUAL"]).default("NUMERIC"),
    targetValue: zod_1.z.number().optional().nullable(),
    measuredValue: zod_1.z.number().optional().nullable(),
    criticalLimitMin: zod_1.z.number().optional().nullable(),
    criticalLimitMax: zod_1.z.number().optional().nullable(),
    manualResult: zod_1.z.enum(["PASS", "FAIL"]).optional().nullable(),
    uom: zod_1.z.string().min(1, "UOM is required"),
    equipment: zod_1.z.string().optional().nullable(),
    location: zod_1.z.string().optional().nullable(),
    testMethod: zod_1.z.string().optional().nullable(),
    criticalLimit: zod_1.z.string().optional().nullable(),
    correctiveAction: zod_1.z.string().optional().nullable(),
    notes: zod_1.z.string().optional().nullable(),
}));
