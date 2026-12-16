import { z } from "zod";

const positiveQty = (field: string) =>
  z.coerce
    .number({ invalid_type_error: `${field} must be a valid number` })
    .finite(`${field} must be a finite number`)
    .positive(`${field} must be greater than 0`);

const nonNegativeQty = (field: string) =>
  z.coerce
    .number({ invalid_type_error: `${field} must be a valid number` })
    .finite(`${field} must be a finite number`)
    .min(0, `${field} cannot be negative`);

const customerOrderBaseSchema = z.object({
  orderNumber: z.string().optional(),
  customer: z.string().optional(),
  customerName: z.string().optional(),
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  productCode: z.string().optional(),
  itemCode: z.string().optional(),
  productName: z.string().optional(),
  itemName: z.string().optional(),
  quantity: positiveQty("Quantity"),
  uom: z.string().optional(),
  unit: z.string().optional(),
  priority: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? (val.trim().charAt(0).toUpperCase() + val.trim().slice(1).toLowerCase()) : "Normal"),
    z.string().default("Normal")
  ),
  requestedDate: z.string().optional(),
  requestedShipDate: z.string().optional(),
  deliveryAddress: z.string().optional(),
  notes: z.string().optional(),
  plantId: z.string().optional(),
  status: z.string().default("Open").optional(),
});

export const createCustomerOrderSchema = customerOrderBaseSchema
  .refine((data) => Boolean((data.customer || data.customerName || "").trim()), {
    message: "customer or customerName is required",
  })
  .refine((data) => Boolean(data.skuId || data.itemId || data.productCode || data.itemCode), {
    message: "A valid Product SKU reference (skuId or itemCode/productCode) is required",
  });

export type CreateCustomerOrderInput = z.infer<typeof customerOrderBaseSchema>;

export const updateCustomerOrderSchema = z.object({
  orderNumber: z.string().optional(),
  customer: z.string().optional(),
  customerName: z.string().optional(),
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  productCode: z.string().optional(),
  itemCode: z.string().optional(),
  productName: z.string().optional(),
  itemName: z.string().optional(),
  quantity: positiveQty("Quantity").optional(),
  uom: z.string().optional(),
  unit: z.string().optional(),
  priority: z.string().optional(),
  requestedDate: z.string().optional(),
  requestedShipDate: z.string().optional(),
  deliveryAddress: z.string().optional(),
  notes: z.string().optional(),
  plantId: z.string().optional(),
  status: z.string().optional(),
});

export type UpdateCustomerOrderInput = z.infer<typeof updateCustomerOrderSchema>;

export const createForecastSchema = z.object({
  period: z.string().default("2026-W36"),
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  productCode: z.string().optional(),
  itemCode: z.string().optional(),
  productName: z.string().optional(),
  itemName: z.string().optional(),
  historicalDemand: nonNegativeQty("Historical Demand").optional(),
  baselineForecast: nonNegativeQty("Baseline Forecast").optional(),
  baselineDemand: nonNegativeQty("Baseline Demand").optional(),
  overrideQuantity: z.coerce
    .number({ invalid_type_error: "Override Quantity must be a valid number" })
    .refine((v) => Number.isFinite(v), { message: "Override Quantity must be a finite number" })
    .default(0),
  finalForecast: nonNegativeQty("Final Forecast").optional(),
  uom: z.string().optional(),
  unit: z.string().optional(),
  method: z.string().optional(),
  modelType: z.string().optional(),
  reason: z.string().optional(),
  justification: z.string().optional(),
  owner: z.string().optional(),
  status: z.string().default("Submitted"),
  plantId: z.string().optional(),
}).refine((data) => {
  const base = data.baselineDemand ?? data.baselineForecast ?? 0;
  const computedFinal = data.finalForecast ?? (base + (data.overrideQuantity ?? 0));
  return computedFinal >= 0;
}, {
  message: "Final forecast cannot be negative",
});

export type CreateForecastInput = z.infer<typeof createForecastSchema>;

export const updateForecastSchema = z.object({
  period: z.string().optional(),
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  baselineForecast: nonNegativeQty("Baseline Forecast").optional(),
  baselineDemand: nonNegativeQty("Baseline Demand").optional(),
  overrideQuantity: z.coerce
    .number({ invalid_type_error: "Override Quantity must be a valid number" })
    .refine((v) => Number.isFinite(v), { message: "Override Quantity must be a finite number" })
    .optional(),
  finalForecast: nonNegativeQty("Final Forecast").optional(),
  uom: z.string().optional(),
  unit: z.string().optional(),
  method: z.string().optional(),
  modelType: z.string().optional(),
  reason: z.string().optional(),
  justification: z.string().optional(),
  owner: z.string().optional(),
  status: z.string().optional(),
});

export type UpdateForecastInput = z.infer<typeof updateForecastSchema>;

export const runForecastSchema = z.object({
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  period: z.string().default("2026-W36"),
  alpha: z.coerce.number().min(0.01).max(1.0).default(0.25),
  promoUpliftPercent: nonNegativeQty("Promo Uplift Percent").max(500).default(0),
  method: z.string().optional(),
});

export type RunForecastInput = z.infer<typeof runForecastSchema>;

export const createPromotionSchema = z.object({
  title: z.string().optional(),
  name: z.string().optional(),
  skuId: z.string().optional(),
  productCode: z.string().optional(),
  productName: z.string().optional(),
  upliftPercent: z.coerce.number().default(10),
  projectedUnits: z.coerce.number().default(5000),
  incrementalUnits: z.coerce.number().optional(),
  duration: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  channel: z.string().optional(),
  status: z.string().default("ACTIVE"),
});

export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;

export const updatePromotionSchema = z.object({
  title: z.string().optional(),
  name: z.string().optional(),
  skuId: z.string().optional(),
  duration: z.string().optional(),
  channel: z.string().optional(),
  status: z.string().optional(),
  upliftPercent: z.coerce.number().optional(),
  projectedUnits: z.coerce.number().optional(),
  incrementalUnits: z.coerce.number().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;

export const createApsScheduleSchema = z.object({
  scheduleId: z.string().optional(),
  orderNumber: z.string().optional(),
  productionOrderId: z.string().optional(),
  mrpRequirementId: z.string().optional(),
  lineId: z.string().optional(),
  shiftId: z.string().optional(),
  orderId: z.string().optional(),
  skuId: z.string().optional(),
  productCode: z.string().optional(),
  productName: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  quantity: positiveQty("Quantity").optional(),
  targetQuantity: positiveQty("Target Quantity").optional(),
  runRate: nonNegativeQty("Run Rate").optional(),
  changeoverMinutes: nonNegativeQty("Changeover Minutes").default(30),
  cipRequired: z.boolean().default(false),
  workingDays: z.coerce.number().int().min(1).max(31).default(5),
  shiftsPerDay: z.coerce.number().int().min(1).max(4).optional(),
  materialShortageOverride: z.boolean().default(false),
  overrideAuthorizedBy: z.string().optional(),
  overrideRole: z.string().optional(),
  overrideReason: z.string().optional(),
  status: z.string().optional(),
  notes: z.string().optional(),
});

export type CreateApsScheduleInput = z.infer<typeof createApsScheduleSchema>;

export const updateApsScheduleSchema = z.object({
  lineId: z.string().optional(),
  shiftId: z.string().optional(),
  mrpRequirementId: z.string().optional(),
  skuId: z.string().optional(),
  productCode: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  quantity: positiveQty("Quantity").optional(),
  targetQuantity: positiveQty("Target Quantity").optional(),
  changeoverMinutes: nonNegativeQty("Changeover Minutes").optional(),
  cipRequired: z.boolean().optional(),
  workingDays: z.coerce.number().int().min(1).max(31).optional(),
  shiftsPerDay: z.coerce.number().int().min(1).max(4).optional(),
  materialShortageOverride: z.boolean().optional(),
  overrideAuthorizedBy: z.string().optional(),
  overrideRole: z.string().optional(),
  overrideReason: z.string().optional(),
  status: z.string().optional(),
  notes: z.string().optional(),
});

export type UpdateApsScheduleInput = z.infer<typeof updateApsScheduleSchema>;

export const createPromotionCampaignSchema = z.object({
  name: z.string().min(2),
  skuId: z.string().min(1),
  upliftPercent: z.coerce.number().min(0),
  incrementalUnits: z.coerce.number().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  duration: z.string().optional(),
  channel: z.string().optional(),
  status: z.string().optional(),
});

export type CreatePromotionCampaignInput = z.infer<typeof createPromotionCampaignSchema>;

export const rescheduleApsScheduleSchema = z.object({
  scheduleId: z.string().optional(),
  lineId: z.string().optional(),
  shiftId: z.string().optional(),
  startTime: z.string(),
  endTime: z.string().optional(),
  quantity: positiveQty("Quantity").optional(),
  targetQuantity: positiveQty("Target Quantity").optional(),
  workingDays: z.coerce.number().int().min(1).max(31).optional(),
  shiftsPerDay: z.coerce.number().int().min(1).max(4).optional(),
  materialShortageOverride: z.boolean().optional(),
  overrideAuthorizedBy: z.string().optional(),
  overrideRole: z.string().optional(),
  overrideReason: z.string().optional(),
  reason: z.string().optional(),
});

export type RescheduleApsScheduleInput = z.infer<typeof rescheduleApsScheduleSchema>;

export const splitApsScheduleSchema = z.object({
  scheduleId: z.string().optional(),
  splitCount: z.coerce.number().min(2).default(2),
  notes: z.string().optional(),
});

export type SplitApsScheduleInput = z.infer<typeof splitApsScheduleSchema>;

export const optimizeApsScheduleSchema = z.object({
  plantId: z.string().optional(),
  horizon: z.string().default("Week 36"),
  strategy: z.string().default("MINIMIZE_CHANGEOVERS"),
});

export type OptimizeApsScheduleInput = z.infer<typeof optimizeApsScheduleSchema>;


export const updateShipmentStatusSchema = z.object({
  status: z.string(),
});

export type UpdateShipmentStatusInput = z.infer<typeof updateShipmentStatusSchema>;

export const runMrpEngineSchema = z.object({
  period: z.string().default("Next 7 Days (W36 - W37)"),
  plantId: z.string().optional(),
  productId: z.string().default("ALL"),
});

export type RunMrpEngineInput = z.infer<typeof runMrpEngineSchema>;

export const updateMrpRequirementSchema = z.object({
  grossRequirement: nonNegativeQty("Gross Requirement").optional(),
  grossDemand: nonNegativeQty("Gross Demand").optional(),
  safetyStock: nonNegativeQty("Safety Stock").optional(),
  availableStock: nonNegativeQty("Available Stock").optional(),
  reservedStock: nonNegativeQty("Reserved Stock").optional(),
  scheduledReceipts: nonNegativeQty("Incoming Stock").optional(),
  inboundSupply: nonNegativeQty("Incoming Stock").optional(),
  incomingStock: nonNegativeQty("Incoming Stock").optional(),
  netShortage: nonNegativeQty("Net Shortage").optional(),
  netRequirement: nonNegativeQty("Net Requirement").optional(),
  uom: z.string().optional(),
  unit: z.string().optional(),
  status: z.string().optional(),
  riskLevel: z.string().optional(),
  suggestedAction: z.string().optional(),
  materialName: z.string().optional(),
  name: z.string().optional(),
  category: z.string().optional(),
});

export type UpdateMrpRequirementInput = z.infer<typeof updateMrpRequirementSchema>;

export const createPurchaseRequisitionSchema = z.object({
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  skuCode: z.string().optional(),
  itemCode: z.string().optional(),
  name: z.string().optional(),
  itemName: z.string().optional(),
  quantity: positiveQty("Requisition Quantity"),
  uom: z.string().default("Units"),
  unit: z.string().optional(),
  priority: z.string().default("Expedite"),
  vendorName: z.string().optional(),
  notes: z.string().optional(),
  plantId: z.string().optional(),
});

export type CreatePurchaseRequisitionInput = z.infer<typeof createPurchaseRequisitionSchema>;

export const expediteShortageSchema = z.object({
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  skuCode: z.string().optional(),
  itemCode: z.string().optional(),
  name: z.string().optional(),
  expediteMode: z.string().default("Air/Express Freight"),
  leadTimeReductionHours: positiveQty("Lead Time Reduction Hours").default(48),
  vendorName: z.string().optional(),
  notes: z.string().optional(),
});

export type ExpediteShortageInput = z.infer<typeof expediteShortageSchema>;

export const updateSafetyStockPolicySchema = z.object({
  skuId: z.string().optional(),
  itemId: z.string().optional(),
  skuCode: z.string().optional(),
  itemCode: z.string().optional(),
  safetyStock: nonNegativeQty("Safety Stock"),
  serviceLevelTarget: nonNegativeQty("Service Level Target").max(100).default(99.0),
  category: z.string().optional(),
});

export type UpdateSafetyStockPolicyInput = z.infer<typeof updateSafetyStockPolicySchema>;

export const mitigateServiceRiskSchema = z.object({
  riskId: z.string(),
  riskTitle: z.string().optional(),
  actionProtocol: z.string().optional(),
  authorizedBy: z.string().default("Alex Morgan (Plant Manager)"),
  notes: z.string().optional(),
});

export type MitigateServiceRiskInput = z.infer<typeof mitigateServiceRiskSchema>;

export const createScheduleVersionSchema = z.object({
  title: z.string().min(1, "Title is required"),
  reason: z.string().optional(),
  createdBy: z.string().default("Alex Morgan (Plant Manager)"),
  status: z.string().default("Draft"),
});

export type CreateScheduleVersionInput = z.infer<typeof createScheduleVersionSchema>;

export const validateScheduleSchema = z.object({
  scheduleId: z.string().optional(),
  versionId: z.string().optional(),
  horizon: z.string().default("Week 36"),
});

export type ValidateScheduleInput = z.infer<typeof validateScheduleSchema>;

export const publishScheduleSchema = z.object({
  versionId: z.string().min(1, "Version ID is required"),
  publishedBy: z.string().default("Alex Morgan (Plant Manager)"),
  notes: z.string().optional(),
});

export type PublishScheduleInput = z.infer<typeof publishScheduleSchema>;

export const createShipmentSchema = z.object({
  customer: z.string().optional(),
  customerName: z.string().optional(),
  destination: z.string().optional(),
  customerOrderId: z.string().optional(),
  orderId: z.string().optional(),
  orderRef: z.string().optional(),
  orderNumber: z.string().optional(),
  skuId: z.string().optional(),
  productCode: z.string().optional(),
  quantity: positiveQty("Shipment Quantity").optional(),
  uom: z.string().optional(),
  unit: z.string().optional(),
  carrier: z.string().optional(),
  mode: z.string().optional(),
  pallets: nonNegativeQty("Pallets").optional(),
  units: z.union([z.string(), z.coerce.number()]).optional(),
  scheduledDate: z.string().optional(),
  dockDoor: z.string().optional(),
  plantId: z.string().optional(),
  status: z.string().default("Booked"),
});

export type CreateShipmentInput = z.infer<typeof createShipmentSchema>;


