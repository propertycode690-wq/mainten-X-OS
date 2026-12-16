"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRIVILEGED_ROLE_CODES = exports.CANONICAL_ROLES = void 0;
exports.normalizeRoleDisplayName = normalizeRoleDisplayName;
exports.resolveRoleCodeFromInput = resolveRoleCodeFromInput;
exports.isPrivilegedRole = isPrivilegedRole;
exports.CANONICAL_ROLES = [
    { code: "admin", name: "System Administrator", aliases: ["system_admin", "super_admin", "system administrator", "administrator"], isPrivileged: true },
    { code: "company_admin", name: "Company Administrator", aliases: ["company_administrator", "company admin", "company administrator"], isPrivileged: true },
    { code: "plant_manager", name: "Plant Manager", aliases: ["plant manager"] },
    { code: "planner", name: "Planner / Scheduler", aliases: ["planner / scheduler", "production planner", "scheduler"] },
    { code: "warehouse", name: "Warehouse / Receiver", aliases: ["warehouse / receiver", "warehouse specialist", "warehouse manager", "receiver"] },
    { code: "maintenance", name: "Maintenance", aliases: ["maintenance lead", "maintenance manager / lead", "maintenance tech"] },
    { code: "supervisor", name: "Operations Supervisor", aliases: ["operations supervisor", "production supervisor", "shift supervisor"] },
    { code: "line_lead", name: "Line Lead", aliases: ["line lead", "lead hand"] },
    { code: "operator", name: "Line Operator", aliases: ["line operator", "operator / line tech", "hmi operator"] },
    { code: "quality", name: "Quality / QA", aliases: ["quality / qa", "qa_manager", "quality manager", "qa manager", "quality analyst", "qa"] },
    { code: "ci_engineer", name: "CI / Engineering", aliases: ["ci / engineering", "ci engineer", "continuous improvement"] },
    { code: "executive", name: "Executive", aliases: ["executive", "coo", "ceo"] },
];
exports.PRIVILEGED_ROLE_CODES = new Set([
    "master_admin",
    "super_admin",
    "system_admin",
    "admin",
    "company_admin",
    "company_administrator",
]);
function normalizeRoleDisplayName(code, rawName) {
    const cLower = String(code || "").trim().toLowerCase();
    const nLower = String(rawName || "").trim().toLowerCase();
    if (cLower === "master_admin" || nLower === "master admin" || nLower === "master administrator") {
        return "Master Admin";
    }
    for (const def of exports.CANONICAL_ROLES) {
        if (cLower === def.code ||
            nLower === def.name.toLowerCase() ||
            def.aliases.includes(cLower) ||
            def.aliases.includes(nLower)) {
            return def.name;
        }
    }
    return String(rawName || code || "Line Operator").trim();
}
function resolveRoleCodeFromInput(rawInput) {
    const clean = String(rawInput || "").trim().toLowerCase();
    if (!clean)
        return null;
    if (clean === "master_admin" || clean === "master admin" || clean === "master administrator")
        return "master_admin";
    const underscored = clean.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    for (const def of exports.CANONICAL_ROLES) {
        if (clean === def.code ||
            underscored === def.code ||
            clean === def.name.toLowerCase() ||
            def.aliases.includes(clean) ||
            def.aliases.includes(underscored)) {
            return def.code;
        }
    }
    return null;
}
function isPrivilegedRole(codeOrName) {
    const clean = String(codeOrName || "").trim().toLowerCase();
    const underscored = clean.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (exports.PRIVILEGED_ROLE_CODES.has(clean) || exports.PRIVILEGED_ROLE_CODES.has(underscored))
        return true;
    const resolved = resolveRoleCodeFromInput(clean);
    return resolved ? exports.PRIVILEGED_ROLE_CODES.has(resolved) : false;
}
