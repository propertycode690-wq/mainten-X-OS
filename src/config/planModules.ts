export const CORE_MODULES = [
  "plan",
  "produce",
  "verify",
  "maintain",
  "move",
  "people",
  "improve",
  "intelligence",
] as const;

export type ModuleKey = (typeof CORE_MODULES)[number];

const ALL_MODULES: ModuleKey[] = [...CORE_MODULES];

export const CANONICAL_PLAN_MODULES: Record<string, ModuleKey[]> = {
  // Rule D1: TRIAL / Plant Pilot includes produce + verify
  pilot: ["produce", "verify"],
  "plant pilot": ["produce", "verify"],
  "plant-pilot": ["produce", "verify"],
  "plant pilot (7-day trial)": ["produce", "verify"],
  trial: ["produce", "verify"],

  starter: ["produce", "verify"],
  "individual modules": ["produce", "verify"],
  "individual-modules": ["produce", "verify"],

  standard: ["plan", "produce", "verify", "maintain", "move"],
  bundles: ["plan", "produce", "verify", "maintain", "move"],
  "bundles (most popular)": ["plan", "produce", "verify", "maintain", "move"],
  advanced: ["plan", "produce", "verify", "maintain", "move"],

  enterprise: ALL_MODULES,
  "maintenx os complete": ALL_MODULES,
  "maintenx-complete": ALL_MODULES,

  custom: ["produce", "verify"],
};

export function getAllowedModulesForPlan(
  planNameOrId?: string | null,
  fallbackPlan?: string | null
): ModuleKey[] {
  const resolveSingle = (raw?: string | null): ModuleKey[] | null => {
    const key = (raw || "").toLowerCase().trim();
    if (!key) return null;
    if (CANONICAL_PLAN_MODULES[key]) {
      return CANONICAL_PLAN_MODULES[key];
    }
    if (key.includes("complete") || key.includes("enterprise")) {
      return ALL_MODULES;
    }
    if (key.includes("bundle") || key.includes("standard") || key.includes("advanced")) {
      return ["plan", "produce", "verify", "maintain", "move"];
    }
    if (key.includes("individual") || key.includes("starter") || key.includes("pilot") || key.includes("trial")) {
      return ["produce", "verify"];
    }
    return null;
  };

  return resolveSingle(planNameOrId) || resolveSingle(fallbackPlan) || ["produce", "verify"];
}

export function buildModulesMap(allowed: readonly string[]): Record<ModuleKey, boolean> {
  return {
    plan: allowed.includes("plan"),
    produce: allowed.includes("produce"),
    verify: allowed.includes("verify"),
    maintain: allowed.includes("maintain"),
    move: allowed.includes("move"),
    people: allowed.includes("people"),
    improve: allowed.includes("improve"),
    intelligence: allowed.includes("intelligence"),
  };
}
