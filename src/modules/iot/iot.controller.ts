import { FastifyReply, FastifyRequest } from "fastify";
import { machineDataService } from "./services/machineData.service.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";
import { ValidationError, UnauthorizedError, ForbiddenError } from "../../shared/errors/AppError.js";
import { isOriginAllowed } from "../../plugins/cors.js";

export class IoTController {
  async ingest(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    if (!body || typeof body !== "object") {
      throw new ValidationError("Telemetry payload must be a valid JSON object.");
    }

    const gateway = (request as any).gateway;
    const normalized = await machineDataService.ingest(body, gateway?.tenantId, gateway?.plantId);
    return reply.status(201).send(formatSuccess(normalized, "Telemetry event normalized and ingested."));
  }

  async getLatest(request: FastifyRequest<{ Querystring: { assetCode?: string } }>, reply: FastifyReply) {
    const { assetCode } = request.query;
    const telemetry = machineDataService.getLatestTelemetry(assetCode, (request as any).user?.tenantId);
    return reply.send(formatSuccess(telemetry));
  }

  async getHistory(
    request: FastifyRequest<{ Params: { assetCode: string }; Querystring: { limit?: string } }>,
    reply: FastifyReply
  ) {
    const { assetCode } = request.params;
    const limit = parseInt(request.query.limit || "50", 10);
    const history = await machineDataService.getHistory(assetCode, limit, (request as any).user?.tenantId);
    return reply.send(formatSuccess(history));
  }

  async issueStreamToken(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as any).user;
    if (!user?.userId || !user?.tenantId) {
      throw new UnauthorizedError("Authenticated user required for stream token.");
    }
    const token = await reply.jwtSign(
      {
        userId: user.userId,
        email: user.email || "",
        tenantId: user.tenantId,
        role: user.role || "",
        permissions: Array.isArray(user.permissions) ? user.permissions : [],
      },
      { expiresIn: "60s" }
    );
    return reply.send(formatSuccess({ token, expiresInSeconds: 60 }));
  }

  async stream(request: FastifyRequest, reply: FastifyReply) {
    const origin = request.headers.origin as string | undefined;
    if (origin && !isOriginAllowed(origin)) {
      throw new ForbiddenError(`Origin ${origin} is not allowed by CORS policy`);
    }

    const queryToken = (request.query as any)?.token as string | undefined;
    if (queryToken) {
      try {
        const decoded: any = request.server.jwt.verify(queryToken);
        if (!decoded?.tenantId) {
          throw new UnauthorizedError("Invalid stream token.");
        }
      } catch {
        throw new UnauthorizedError("Invalid or expired IoT stream token.");
      }
    } else {
      try {
        await request.jwtVerify();
      } catch {
        throw new UnauthorizedError("Authentication or valid stream token is required for telemetry stream.");
      }
    }

    if (origin) {
      reply.raw.setHeader("Access-Control-Allow-Origin", origin);
      reply.raw.setHeader("Access-Control-Allow-Credentials", "true");
      reply.raw.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      reply.raw.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, Accept");
    }

    // Set headers for Server-Sent Events (SSE)
    reply.raw.setHeader("Content-Type", "text/event-stream");
    reply.raw.setHeader("Cache-Control", "no-cache, no-transform");
    reply.raw.setHeader("Connection", "keep-alive");
    reply.raw.setHeader("X-Accel-Buffering", "no");

    machineDataService.addSseSubscriber(reply);
  }

  async startSimulator(_request: FastifyRequest, reply: FastifyReply) {
    const result = await machineDataService.startSimulator();
    return reply.send(formatSuccess(result));
  }

  async stopSimulator(_request: FastifyRequest, reply: FastifyReply) {
    const result = await machineDataService.stopSimulator();
    return reply.send(formatSuccess(result));
  }

  async getGateways(request: FastifyRequest, reply: FastifyReply) {
    const gateways = await machineDataService.listGateways((request as any).user?.tenantId);
    return reply.send(formatSuccess(gateways));
  }
}

export const iotController = new IoTController();
