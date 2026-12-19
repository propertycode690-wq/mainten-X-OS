import { FastifyInstance } from "fastify";
import { iotController } from "./iot.controller.js";
import { authenticate } from "../../middleware/authenticate.js";
import { authenticateGateway } from "../../middleware/authenticateGateway.js";
import { isOriginAllowed } from "../../plugins/cors.js";

export async function iotRoutes(fastify: FastifyInstance) {
  // 1. High-frequency Edge Telemetry Ingestion (Per-Gateway API Key required)
  fastify.post(
    "/telemetry/ingest",
    {
      preHandler: [authenticateGateway],
      config: {
        rateLimit: {
          max: 300,
          timeWindow: "1 minute",
        },
      },
      schema: {
        tags: ["Industrial IoT & Telemetry"],
        summary: "Ingest & Normalize Machine Telemetry (OPC-UA, MQTT, Modbus, Edge Gateways)",
      },
    },
    iotController.ingest.bind(iotController)
  );

  // 2. Short-lived SSE stream token & Real-time Live SSE Telemetry Stream
  fastify.get(
    "/telemetry/stream-token",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Industrial IoT & Telemetry"],
        summary: "Issue short-lived 60s token for SSE telemetry stream",
      },
    },
    iotController.issueStreamToken.bind(iotController)
  );

  fastify.get(
    "/telemetry/stream",
    {
      schema: {
        tags: ["Industrial IoT & Telemetry"],
        summary: "Real-Time Server-Sent Events (SSE) Live Telemetry Stream",
      },
    },
    iotController.stream.bind(iotController)
  );

  fastify.options(
    "/telemetry/stream",
    async (request, reply) => {
      const origin = request.headers.origin as string | undefined;
      if (origin && !isOriginAllowed(origin)) {
        return reply.status(403).send({ success: false, message: "Origin not allowed by CORS policy" });
      }
      if (origin) {
        reply.header("Access-Control-Allow-Origin", origin);
        reply.header("Access-Control-Allow-Credentials", "true");
        reply.header("Access-Control-Allow-Methods", "GET, OPTIONS");
        reply.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, Accept");
      }
      return reply.status(204).send();
    }
  );

  // 3–5. Authenticated Telemetry Queries & Gateways
  fastify.register(async (authReadScope) => {
    authReadScope.addHook("preHandler", authenticate);

    authReadScope.get(
      "/telemetry/latest",
      {
        schema: {
          tags: ["Industrial IoT & Telemetry"],
          summary: "Get Latest Normalized Telemetry Snapshot for Shopfloor Machines",
        },
      },
      iotController.getLatest.bind(iotController)
    );

    authReadScope.get(
      "/telemetry/history/:assetCode",
      {
        schema: {
          tags: ["Industrial IoT & Telemetry"],
          summary: "Query Historical Telemetry Logs for Specific Asset",
        },
      },
      iotController.getHistory.bind(iotController)
    );

    authReadScope.get(
      "/gateways",
      {
        schema: {
          tags: ["Industrial IoT & Telemetry"],
          summary: "List Configured Industrial Edge Gateways and Brokers",
        },
      },
      iotController.getGateways.bind(iotController)
    );
  });

  // 6. Simulator Control Endpoints (Authenticated)
  fastify.register(async (authScope) => {
    authScope.addHook("preHandler", authenticate);

    authScope.post(
      "/simulator/start",
      {
        schema: {
          tags: ["Industrial IoT & Telemetry"],
          summary: "Start High-Frequency Synthetic Telemetry Simulator",
        },
      },
      iotController.startSimulator.bind(iotController)
    );

    authScope.post(
      "/simulator/stop",
      {
        schema: {
          tags: ["Industrial IoT & Telemetry"],
          summary: "Stop High-Frequency Synthetic Telemetry Simulator",
        },
      },
      iotController.stopSimulator.bind(iotController)
    );
  });
}
