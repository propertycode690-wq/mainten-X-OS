export interface MRPCalculationInput {
  demand: number;
  onHandStock?: number;
  availableStock: number;
  reservedStock: number;
  scheduledReceipts: number;
  safetyStock: number;
}

export interface BomRequirementInput {
  parentDemandQty: number;
  batchSize: number;
  componentQtyPerBatch: number;
  scrapPercentage?: number;
  yieldPercent?: number;
  uomConversionFactor?: number;
}

export interface BomRequirementOutput {
  baseRequirement: number;
  scrapMultiplier: number;
  yieldDivisor: number;
  grossRequirement: number;
  formula: string;
}

export interface MRPCalculationTrace {
  grossRequirement: number;
  safetyStock: number;
  totalRequired: number;
  onHandStock: number;
  reservedStock: number;
  unreservedAvailableStock: number;
  incomingStock: number;
  effectiveSupply: number;
  netShortage: number;
  formula: string;
}

export interface MRPCalculationOutput {
  netRequirement: number;
  netShortage: number;
  unreservedAvailableStock: number;
  effectiveSupply: number;
  totalRequired: number;
  hasShortage: boolean;
  plannedOrderQuantity: number;
  trace: MRPCalculationTrace;
}

function assertNonNegativeFinite(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a finite non-negative number (received ${value}).`);
  }
  return value;
}

/**
 * Computes gross component consumption from parent SKU demand using batch scaling,
 * component scrap %, BOM yield loss %, and centralized UOM conversion factor.
 */
export function calculateBomComponentConsumption(input: BomRequirementInput): BomRequirementOutput {
  const parentDemandQty = assertNonNegativeFinite(input.parentDemandQty, "Parent demand quantity");
  const batchSize = assertNonNegativeFinite(input.batchSize, "BOM batch size");
  if (batchSize <= 0) {
    throw new Error(`BOM batch size must be positive (received ${batchSize}).`);
  }
  const componentQtyPerBatch = assertNonNegativeFinite(input.componentQtyPerBatch, "BOM component quantity");
  const scrapPct = assertNonNegativeFinite(input.scrapPercentage ?? 0, "BOM scrap percentage");
  const yieldPct = input.yieldPercent ?? 100;
  if (!Number.isFinite(yieldPct) || yieldPct <= 0 || yieldPct > 100) {
    throw new Error(`BOM yield percentage must be between 0 (exclusive) and 100 (received ${yieldPct}).`);
  }
  const uomFactor = input.uomConversionFactor ?? 1;
  if (!Number.isFinite(uomFactor) || uomFactor <= 0) {
    throw new Error(`UOM conversion factor must be positive (received ${uomFactor}).`);
  }

  const batchRatio = parentDemandQty / batchSize;
  const baseRequirement = batchRatio * componentQtyPerBatch * uomFactor;
  const scrapMultiplier = 1 + scrapPct / 100;
  const yieldDivisor = yieldPct / 100;
  const grossRequirement = Number(((baseRequirement * scrapMultiplier) / yieldDivisor).toFixed(4));

  return {
    baseRequirement: Number(baseRequirement.toFixed(4)),
    scrapMultiplier: Number(scrapMultiplier.toFixed(6)),
    yieldDivisor: Number(yieldDivisor.toFixed(6)),
    grossRequirement,
    formula: `(${parentDemandQty} / ${batchSize}) × ${componentQtyPerBatch} × ${uomFactor} × (1 + ${scrapPct}% scrap) / (${yieldPct}% yield) = ${grossRequirement}`,
  };
}

/**
 * Standard MRP netting formula:
 * - Unreserved Available Stock = max(0, onHandStock - reservedStock)
 * - Effective Supply = Unreserved Available Stock + Incoming Stock (Scheduled Receipts)
 * - Total Required = Gross Requirement + Safety Stock
 * - Net Shortage = max(0, Total Required - Effective Supply)
 */
export function calculateNetRequirements(input: MRPCalculationInput): MRPCalculationOutput {
  const demand = assertNonNegativeFinite(input.demand, "Gross demand");
  const onHandStock = assertNonNegativeFinite(input.onHandStock ?? input.availableStock, "On-hand stock");
  const reservedStock = assertNonNegativeFinite(input.reservedStock, "Reserved stock");
  const scheduledReceipts = assertNonNegativeFinite(input.scheduledReceipts, "Scheduled receipts");
  const safetyStock = assertNonNegativeFinite(input.safetyStock, "Safety stock");

  const unreservedAvailableStock = Number(Math.max(0, onHandStock - reservedStock).toFixed(4));
  const effectiveSupply = Number((unreservedAvailableStock + scheduledReceipts).toFixed(4));
  const totalRequired = Number((demand + safetyStock).toFixed(4));
  const netShortage = Number(Math.max(0, totalRequired - effectiveSupply).toFixed(4));

  return {
    netRequirement: netShortage,
    netShortage,
    unreservedAvailableStock,
    effectiveSupply,
    totalRequired,
    hasShortage: netShortage > 0,
    plannedOrderQuantity: netShortage,
    trace: {
      grossRequirement: demand,
      safetyStock,
      totalRequired,
      onHandStock,
      reservedStock,
      unreservedAvailableStock,
      incomingStock: scheduledReceipts,
      effectiveSupply,
      netShortage,
      formula: `max(0, (${demand} gross + ${safetyStock} safety) - (max(0, ${onHandStock} on-hand - ${reservedStock} reserved) + ${scheduledReceipts} incoming)) = ${netShortage}`,
    },
  };
}
