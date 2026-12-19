import { createHash, randomUUID } from "node:crypto";

/**
 * Seals a QA audit-trail row: a unique event code and a SHA-256 digest of the recorded
 * content (company, plant, who, what, which entity, when), so the stored hash can be
 * recomputed from the row itself instead of being a random placeholder.
 */
export function sealQaAudit<T extends Record<string, any>>(row: T): T & { eventCode: string; hashSha256: string } {
  const eventCode = `AUD-${randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
  const content = {
    tenantId: row.tenantId ?? null,
    plantId: row.plantId ?? null,
    eventCode,
    userName: row.userName ?? null,
    actionText: row.actionText ?? null,
    entityType: row.entityType ?? null,
    entityId: row.entityId ?? null,
    timestampStr: row.timestampStr ?? null,
  };
  const hashSha256 = `sha256:${createHash("sha256").update(JSON.stringify(content)).digest("hex")}`;
  return { ...row, eventCode, hashSha256 };
}
