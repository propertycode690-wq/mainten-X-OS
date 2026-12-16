export const STANDARD_PLANNING_UOMS = ["KG", "LB", "Units", "Pallets"] as const;
export type StandardPlanningUom = (typeof STANDARD_PLANNING_UOMS)[number];

export type UomFamily = "WEIGHT" | "COUNT" | "VOLUME" | "CUSTOM";

export interface UomDefinition {
  code: string;
  canonical: string;
  label: string;
  family: UomFamily;
  /** Multiplier to convert 1 unit of this UOM into its family base unit (KG, Units, or Liters). */
  toBaseFactor: number;
  baseUnit: string;
}

export interface CustomUomRow {
  code?: string | null;
  name?: string | null;
  baseUnit?: string | null;
  base_unit?: string | null;
  conversionFactor?: number | string | null;
  conversion_factor?: number | string | null;
}

export interface ConversionResult {
  inputQuantity: number;
  convertedQuantity: number;
  fromUom: string;
  toUom: string;
  normalizedFromUom: string;
  normalizedToUom: string;
  conversionFactor: number;
  compatible: boolean;
  converted: boolean;
  formula: string;
  error?: string;
}

// Exact metric/imperial & packaging base definitions
const BASE_UOM_TABLE: Record<string, UomDefinition> = {
  KG: {
    code: "KG",
    canonical: "KG",
    label: "Kilograms (KG)",
    family: "WEIGHT",
    toBaseFactor: 1,
    baseUnit: "KG",
  },
  G: {
    code: "G",
    canonical: "G",
    label: "Grams (G)",
    family: "WEIGHT",
    toBaseFactor: 0.001,
    baseUnit: "KG",
  },
  LB: {
    code: "LB",
    canonical: "LB",
    label: "Pounds (LB)",
    family: "WEIGHT",
    toBaseFactor: 0.45359237,
    baseUnit: "KG",
  },
  UNITS: {
    code: "Units",
    canonical: "Units",
    label: "Units",
    family: "COUNT",
    toBaseFactor: 1,
    baseUnit: "Units",
  },
  CASES: {
    code: "Cases",
    canonical: "Cases",
    label: "Cases (24 Units)",
    family: "COUNT",
    toBaseFactor: 24,
    baseUnit: "Units",
  },
  PALLETS: {
    code: "Pallets",
    canonical: "Pallets",
    label: "Pallets (1,200 Units)",
    family: "COUNT",
    toBaseFactor: 1200,
    baseUnit: "Units",
  },
  LITERS: {
    code: "Liters",
    canonical: "Liters",
    label: "Liters",
    family: "VOLUME",
    toBaseFactor: 1,
    baseUnit: "Liters",
  },
  ML: {
    code: "mL",
    canonical: "mL",
    label: "Milliliters (mL)",
    family: "VOLUME",
    toBaseFactor: 0.001,
    baseUnit: "Liters",
  },
};

const ALIAS_MAP: Record<string, string> = {
  kg: "KG",
  kgs: "KG",
  kilogram: "KG",
  kilograms: "KG",
  g: "G",
  gm: "G",
  gms: "G",
  gram: "G",
  grams: "G",
  lb: "LB",
  lbs: "LB",
  pound: "LB",
  pounds: "LB",
  unit: "Units",
  units: "Units",
  ea: "Units",
  each: "Units",
  pc: "Units",
  pcs: "Units",
  piece: "Units",
  pieces: "Units",
  bottle: "Units",
  bottles: "Units",
  can: "Units",
  cans: "Units",
  case: "Cases",
  cases: "Cases",
  pallet: "Pallets",
  pallets: "Pallets",
  plt: "Pallets",
  l: "Liters",
  liter: "Liters",
  liters: "Liters",
  litre: "Liters",
  litres: "Liters",
  ml: "mL",
  milliliter: "mL",
  milliliters: "mL",
};

/**
 * Normalizes legacy & mixed UOM strings into canonical display/comparison codes
 * while preserving exact unknown custom codes if not aliased.
 */
export function normalizeUom(raw?: string | null, fallback = "Units"): string {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned) return fallback;
  const key = cleaned.toLowerCase();
  if (ALIAS_MAP[key]) return ALIAS_MAP[key];
  return cleaned;
}

/**
 * Maps a unit string strictly to one of the 4 standardized planning units
 * (`KG`, `LB`, `Units`, `Pallets`) when compatible, or returns normalized UOM.
 */
export function standardizePlanningUom(raw?: string | null): string {
  const norm = normalizeUom(raw, "Units");
  if (norm === "KG" || norm === "LB" || norm === "Units" || norm === "Pallets") {
    return norm;
  }
  if (norm === "G") return "KG";
  if (norm === "Cases") return "Units";
  return norm;
}

function resolveDefinition(
  uom: string,
  customMap?: Map<string, UomDefinition>
): UomDefinition | null {
  const trimmed = String(uom || "").trim();
  if (!trimmed) return null;
  if (customMap) {
    const exact = customMap.get(trimmed.toUpperCase());
    if (exact) return exact;
  }
  const normalized = normalizeUom(trimmed);
  const direct = BASE_UOM_TABLE[normalized.toUpperCase()];
  if (direct) return direct;
  if (customMap) {
    const normalizedCustom = customMap.get(normalized.toUpperCase());
    if (normalizedCustom) return normalizedCustom;
  }
  return null;
}

/**
 * Builds an enriched conversion table combining built-in definitions with rows from `public.uoms`.
 */
export function buildUomLookup(dbUoms: CustomUomRow[] = []): Map<string, UomDefinition> {
  const map = new Map<string, UomDefinition>();
  for (const [k, def] of Object.entries(BASE_UOM_TABLE)) {
    map.set(k, def);
  }
  for (const row of dbUoms) {
    const code = String(row.code || "").trim();
    if (!code) continue;
    const baseRaw = row.baseUnit ?? row.base_unit ?? "Units";
    const normBase = normalizeUom(baseRaw, "Units");
    const baseDef = BASE_UOM_TABLE[normBase.toUpperCase()];
    const rawFactor = Number(row.conversionFactor ?? row.conversion_factor ?? 1);
    const factor = Number.isFinite(rawFactor) && rawFactor > 0 ? rawFactor : 1;

    // Built-in standards keep exact precision unless explicitly overridden meaningfully
    if (BASE_UOM_TABLE[code.toUpperCase()] && !["CASE-01", "CASE3"].includes(code.toUpperCase())) {
      continue;
    }

    if (baseDef) {
      map.set(code.toUpperCase(), {
        code,
        canonical: code,
        label: row.name ? `${code} (${row.name})` : code,
        family: baseDef.family,
        toBaseFactor: factor * baseDef.toBaseFactor,
        baseUnit: baseDef.baseUnit,
      });
    }
  }
  return map;
}

/**
 * Converts a finite quantity between UOMs using the centralized conversion table.
 * Rejects NaN, non-finite inputs, or incompatible physical dimensions without silent distortion.
 */
export function convertQuantity(
  quantity: number,
  fromUomRaw?: string | null,
  toUomRaw?: string | null,
  options?: {
    customUoms?: CustomUomRow[];
    unitsPerPack?: number;
    unitsPerPallet?: number;
    precision?: number;
  }
): ConversionResult {
  const precision = options?.precision ?? 4;
  const fromUom = String(fromUomRaw || "Units").trim() || "Units";
  const toUom = String(toUomRaw || fromUom).trim() || fromUom;
  const normalizedFrom = normalizeUom(fromUom);
  const normalizedTo = normalizeUom(toUom);

  if (!Number.isFinite(quantity)) {
    return {
      inputQuantity: quantity,
      convertedQuantity: NaN,
      fromUom,
      toUom,
      normalizedFromUom: normalizedFrom,
      normalizedToUom: normalizedTo,
      conversionFactor: NaN,
      compatible: false,
      converted: false,
      formula: "Invalid non-finite quantity",
      error: "Quantity must be a finite number.",
    };
  }

  // Exact match or same canonical unit (e.g. Bottles <-> Units <-> Pcs, Kg <-> KG, lbs <-> LB)
  if (fromUom.toUpperCase() === toUom.toUpperCase() || normalizedFrom.toUpperCase() === normalizedTo.toUpperCase()) {
    const rounded = Number(quantity.toFixed(precision));
    return {
      inputQuantity: quantity,
      convertedQuantity: rounded,
      fromUom,
      toUom,
      normalizedFromUom: normalizedFrom,
      normalizedToUom: normalizedTo,
      conversionFactor: 1,
      compatible: true,
      converted: fromUom !== toUom,
      formula: `${quantity} ${fromUom} × 1 = ${rounded} ${toUom}`,
    };
  }

  const customMap = buildUomLookup(options?.customUoms || []);

  // Optional packaging-specific overrides (e.g., SKU-specific Units/Case or Units/Pallet)
  if (options?.unitsPerPack && options.unitsPerPack > 0) {
    customMap.set("CASES", {
      code: "Cases",
      canonical: "Cases",
      label: `Cases (${options.unitsPerPack} Units)`,
      family: "COUNT",
      toBaseFactor: options.unitsPerPack,
      baseUnit: "Units",
    });
  }
  if (options?.unitsPerPallet && options.unitsPerPallet > 0) {
    customMap.set("PALLETS", {
      code: "Pallets",
      canonical: "Pallets",
      label: `Pallets (${options.unitsPerPallet} Units)`,
      family: "COUNT",
      toBaseFactor: options.unitsPerPallet,
      baseUnit: "Units",
    });
  }

  const fromDef = resolveDefinition(fromUom, customMap);
  const toDef = resolveDefinition(toUom, customMap);

  if (!fromDef || !toDef || fromDef.family !== toDef.family) {
    return {
      inputQuantity: quantity,
      convertedQuantity: quantity,
      fromUom,
      toUom,
      normalizedFromUom: normalizedFrom,
      normalizedToUom: normalizedTo,
      conversionFactor: 1,
      compatible: false,
      converted: false,
      formula: `Incompatible UOM conversion: ${fromUom} -> ${toUom}`,
      error: `Cannot convert between incompatible units '${fromUom}' (${fromDef?.family ?? "UNKNOWN"}) and '${toUom}' (${toDef?.family ?? "UNKNOWN"}).`,
    };
  }

  const factor = Number((fromDef.toBaseFactor / toDef.toBaseFactor).toFixed(8));
  const convertedQuantity = Number((quantity * factor).toFixed(precision));

  return {
    inputQuantity: quantity,
    convertedQuantity,
    fromUom,
    toUom,
    normalizedFromUom: normalizedFrom,
    normalizedToUom: normalizedTo,
    conversionFactor: factor,
    compatible: true,
    converted: true,
    formula: `${quantity} ${fromUom} × ${factor} = ${convertedQuantity} ${toUom}`,
  };
}
