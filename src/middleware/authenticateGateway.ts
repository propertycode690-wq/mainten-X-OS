import crypto from "crypto";
import { FastifyReply, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import { db } from "../config/database.js";
import { gatewayApiKeys } from "../db/schema/index.js";
import { UnauthorizedError } from "../shared/errors/AppError.js";

export async function authenticateGateway(request: FastifyRequest, _reply: FastifyReply) {
  const rawHeader =
    (request.headers["x-gateway-key"] as string | undefined) ||
    (request.headers["x-api-key"] as string | undefined) ||
    (request.headers.authorization?.startsWith("Bearer ")
      ? request.headers.authorization.slice(7)
      : undefined);

  const rawKey = String(rawHeader || "").trim();
  if (!rawKey) {
    throw new UnauthorizedError("Gateway API key is required for telemetry ingest.");
  }

  const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
  const [keyRow] = await db
    .select()
    .from(gatewayApiKeys)
    .where(and(eq(gatewayApiKeys.keyHash, keyHash), eq(gatewayApiKeys.isActive, true)))
    .limit(1);

  if (!keyRow) {
    throw new UnauthorizedError("Invalid or revoked Gateway API key.");
  }

  (request as any).gateway = {
    id: keyRow.id,
    tenantId: keyRow.tenantId,
    plantId: keyRow.plantId,
    gatewayId: keyRow.gatewayId,
    name: keyRow.name,
  };

  db.update(gatewayApiKeys)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(gatewayApiKeys.id, keyRow.id), eq(gatewayApiKeys.tenantId, keyRow.tenantId)))
    .catch(() => {});
}
