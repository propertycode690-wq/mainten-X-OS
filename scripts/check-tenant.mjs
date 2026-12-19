#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MODULES_DIR = path.join(ROOT, "src", "modules");
const SCHEMA_DIR = path.join(ROOT, "src", "db", "schema");

/**
 * Global lookup / junction tables that intentionally do NOT have a `tenant_id` column.
 * Every entry must carry a clear justification.
 */
const GLOBAL_LOOKUP_ALLOWLIST = {
  // Global SaaS / Platform tables
  plans: "Global SaaS subscription plan catalog",
  platform_settings: "Global platform-wide configuration",
  platformSettings: "Global platform-wide configuration",

  // Global RBAC catalog & junction tables (scoped via parent user_id / role_id)
  permissions: "Global RBAC permission catalog",
  role_permissions: "Junction table (role_id -> permission_id); scoped via role ownership",
  rolePermissions: "Junction table (role_id -> permission_id); scoped via role ownership",
  user_roles: "Junction table (user_id -> role_id); scoped via user ownership in tenant",
  userRoles: "Junction table (user_id -> role_id); scoped via user ownership in tenant",

  // Parent-child tables without their own tenant_id column (scoped via parent tenant-owned FK)
  batch_steps: "Child of batches (batch_id); parent batch verified for tenant before write",
  batchSteps: "Child of batches (batch_id); parent batch verified for tenant before write",
  ccp_limits: "Schema currently lacks tenant_id column (P1-01 DB migration dependency)",
  ccpLimits: "Schema currently lacks tenant_id column (P1-01 DB migration dependency)",
  bom_items: "Child of boms (bom_id); parent BOM verified for tenant before write",
  bomItems: "Child of boms (bom_id); parent BOM verified for tenant before write",
  routing_operations: "Child of routings (routing_id); parent routing verified for tenant before write",
  routingOperations: "Child of routings (routing_id); parent routing verified for tenant before write",
  pm_checklist_items: "Child of pm_checklists (checklist_id); parent checklist verified for tenant",
  pmChecklistItems: "Child of pm_checklists (checklist_id); parent checklist verified for tenant",
  work_order_parts: "Child of work_orders (work_order_id); parent WO verified for tenant",
  workOrderParts: "Child of work_orders (work_order_id); parent WO verified for tenant",
  work_order_tasks: "Child of work_orders (work_order_id); parent WO verified for tenant",
  workOrderTasks: "Child of work_orders (work_order_id); parent WO verified for tenant",
  shipment_lines: "Child of shipment_orders (shipment_order_id); parent order verified for tenant",
  shipmentLines: "Child of shipment_orders (shipment_order_id); parent order verified for tenant",
  purchase_order_items: "Child of purchase_orders (purchase_order_id); parent PO verified for tenant",
  purchaseOrderItems: "Child of purchase_orders (purchase_order_id); parent PO verified for tenant",
  support_ticket_messages: "Child of support_tickets (ticket_id)",
  supportTicketMessages: "Child of support_tickets (ticket_id)",
  tenants: "Root tenant table itself (scoped by id = tenantId)",
  routing_steps: "Child of routings (routing_id); parent routing verified for tenant before write",
  routingSteps: "Child of routings (routing_id); parent routing verified for tenant before write",

  // Legacy master-data lookup tables without a tenant_id column
  companies: "Legacy table without tenant_id column",
  lines: "Legacy mirror of production_lines without tenant_id column (scoped via production_lines id)",
  operations: "Legacy master-data table without tenant_id column",
  uoms: "Global UOM lookup table without tenant_id column",
  packaging: "Legacy packaging lookup table without tenant_id column",
  line_targets: "Legacy line targets table without tenant_id column",
  changeover_rules: "Legacy changeover matrix table without tenant_id column",
  sanitation_classes: "Legacy sanitation classes lookup without tenant_id column",
  asset_types: "Global asset types lookup without tenant_id column",
  criticality_levels: "Global criticality levels lookup without tenant_id column",
  labour_standards: "Legacy labour standards table without tenant_id column",
  employee_skills: "Legacy employee skills table without tenant_id column",
  storage_resources: "Legacy storage resources table without tenant_id column",
  storage_types: "Global storage types lookup without tenant_id column",
};

/**
 * Modules that are intentionally cross-tenant or pre-tenant by design.
 */
const ALLOWED_MODULES = new Set([
  "master", // Master Admin (platform operator) manages tenants/plans/tickets across organizations
]);

function walkTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      results.push(full);
    }
  }
  return results;
}

function getSchemaTablesWithoutTenant() {
  const noTenant = new Set();
  if (!fs.existsSync(SCHEMA_DIR)) return noTenant;
  for (const f of fs.readdirSync(SCHEMA_DIR)) {
    if (!f.endsWith(".ts") || f === "index.ts") continue;
    const txt = fs.readFileSync(path.join(SCHEMA_DIR, f), "utf8");
    const matches = [...txt.matchAll(/export const (\w+)\s*=\s*pgTable\(\s*["'](\w+)["']([\s\S]*?)(?=\nexport const |\n$)/g)];
    for (const m of matches) {
      const [, varName, sqlName, body] = m;
      if (!/tenant_id|tenantId/.test(body)) {
        noTenant.add(varName);
        noTenant.add(sqlName);
      }
    }
  }
  return noTenant;
}

function normalizeTable(raw) {
  return raw.replace(/^public\./i, "").replace(/["'`]/g, "").trim();
}

function isAllowlistedTable(table) {
  const clean = normalizeTable(table);
  return Boolean(GLOBAL_LOOKUP_ALLOWLIST[clean]);
}

function lineNumberAt(text, index) {
  return text.slice(0, index).split("\n").length;
}

function extractStatementWindow(text, startIdx, maxChars = 2000) {
  const slice = text.slice(startIdx, startIdx + maxChars);
  // Stop at semicolon if one appears after the start of the call
  const semi = slice.indexOf(";");
  return semi > 0 ? slice.slice(0, semi + 1) : slice;
}

function hasTenantConditionInDrizzle(windowText) {
  // Look inside .where(...) or a variable passed to .where(whereClause)
  return (
    /\b(tenantId|tenant_id|tId|validTenantId|effectiveTenantId|whereClause|tenantFilter|validTenant)\b/.test(windowText)
  );
}

function hasTenantConditionInSql(sqlText) {
  return /tenant_id/i.test(sqlText);
}

function scanFile(filePath, noTenantSchemaTables) {
  const rel = path.relative(ROOT, filePath).replace(/\\/g, "/");
  const modMatch = rel.match(/^src\/modules\/([^/]+)\//);
  const modName = modMatch ? modMatch[1] : "unknown";
  if (ALLOWED_MODULES.has(modName)) return [];

  const rawText = fs.readFileSync(filePath, "utf8");
  // Strip single-line comments while preserving newlines so apostrophes in comments don't break string matching
  const text = rawText.replace(/\/\/[^\n]*/g, "");
  const findings = [];

  // 1. Drizzle db.update(table) / db.delete(table) / tx.update(table) / tx.delete(table)
  const drizzleWriteRe = /\b(?:db|tx)\s*\.\s*(update|delete)\s*\(\s*([a-zA-Z0-9_]+)\s*\)/g;
  for (const m of text.matchAll(drizzleWriteRe)) {
    const [, op, table] = m;
    if (isAllowlistedTable(table)) continue;
    const line = lineNumberAt(text, m.index);
    const win = extractStatementWindow(text, m.index, 2000);
    if (!hasTenantConditionInDrizzle(win)) {
      findings.push({
        module: modName,
        file: rel,
        line,
        kind: `drizzle.${op}`,
        table,
        detail: noTenantSchemaTables.has(table)
          ? `Drizzle ${op}(${table}) missing tenantId filter (note: check schema)`
          : `Drizzle ${op}(${table}) missing tenantId filter`,
      });
    }
  }

  // 2. Raw SQL UPDATE / DELETE / INSERT...SELECT inside template literals or strings
  // Match SQL strings passed to query(...) or sql`...` or standalone string literals
  const rawSqlRe = /(?:`([^`]+)`|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')/g;
  for (const m of text.matchAll(rawSqlRe)) {
    const sqlStr = m[1] ?? m[2] ?? m[3] ?? "";
    if (!sqlStr) continue;

    // UPDATE <table> SET ...
    const updMatch = sqlStr.match(/\bUPDATE\s+([a-zA-Z0-9_."]+)\s+SET\b/i);
    if (updMatch) {
      const table = normalizeTable(updMatch[1]);
      if (!isAllowlistedTable(table) && !hasTenantConditionInSql(sqlStr)) {
        findings.push({
          module: modName,
          file: rel,
          line: lineNumberAt(text, m.index),
          kind: "raw.UPDATE",
          table,
          detail: `Raw UPDATE ${table} without tenant_id`,
        });
      }
      continue;
    }

    // DELETE FROM <table> ...
    const delMatch = sqlStr.match(/\bDELETE\s+FROM\s+([a-zA-Z0-9_."]+)\b/i);
    if (delMatch) {
      const table = normalizeTable(delMatch[1]);
      if (!isAllowlistedTable(table) && !hasTenantConditionInSql(sqlStr)) {
        findings.push({
          module: modName,
          file: rel,
          line: lineNumberAt(text, m.index),
          kind: "raw.DELETE",
          table,
          detail: `Raw DELETE FROM ${table} without tenant_id`,
        });
      }
      continue;
    }

    // INSERT INTO ... SELECT ... FROM <table>
    const insSelMatch = sqlStr.match(/\bINSERT\s+INTO\s+[a-zA-Z0-9_."]+\s*[\s\S]*?\bSELECT\b[\s\S]*?\bFROM\s+([a-zA-Z0-9_."]+)\b/i);
    if (insSelMatch) {
      const table = normalizeTable(insSelMatch[1]);
      if (!isAllowlistedTable(table) && !hasTenantConditionInSql(sqlStr)) {
        findings.push({
          module: modName,
          file: rel,
          line: lineNumberAt(text, m.index),
          kind: "raw.INSERT_SELECT",
          table,
          detail: `Raw INSERT...SELECT from ${table} without tenant_id`,
        });
      }
    }
  }

  return findings;
}

const noTenantSchemaTables = getSchemaTablesWithoutTenant();
const files = walkTsFiles(MODULES_DIR);
const allFindings = [];

for (const f of files) {
  allFindings.push(...scanFile(f, noTenantSchemaTables));
}

const byModule = new Map();
for (const f of allFindings) {
  byModule.set(f.module, (byModule.get(f.module) || 0) + 1);
}

console.log("=== check:tenant summary ===");
if (allFindings.length === 0) {
  console.log("0 tenant-isolation write problems found.");
  process.exit(0);
}

const summaryRows = [...byModule.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([module, count]) => ({ module, count }));
console.table(summaryRows);
console.log(`Total findings: ${allFindings.length}\n`);

for (const f of allFindings.slice(0, 120)) {
  console.log(`${f.file}:${f.line} [${f.kind}] ${f.detail}`);
}
if (allFindings.length > 120) {
  console.log(`... and ${allFindings.length - 120} more (pass --all to print all)`);
}

if (process.argv.includes("--all")) {
  for (const f of allFindings.slice(120)) {
    console.log(`${f.file}:${f.line} [${f.kind}] ${f.detail}`);
  }
}

process.exit(1);
