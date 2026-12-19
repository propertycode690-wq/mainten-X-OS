import fp from "fastify-plugin";
import cors from "@fastify/cors";
import { env } from "../config/env.js";

export function getAllowedCorsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS || env.CORS_ORIGIN || "";
  return raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const allowedOrigins = getAllowedCorsOrigins();
  const isProd = process.env.NODE_ENV === "production";
  if (allowedOrigins.includes(origin)) return true;
  if (!isProd && allowedOrigins.includes("*")) return true;
  return false;
}

export default fp(async (fastify) => {
  await fastify.register(cors, {
    origin: (origin, cb) => {
      if (isOriginAllowed(origin)) {
        return cb(null, true);
      }
      return cb(new Error(`Origin ${origin} is not allowed by CORS policy`), false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Gateway-Key",
      "X-API-Key",
      "X-Tenant-ID",
      "X-Tenant-Id",
      "x-tenant-id",
      "X-Tenant-Name",
      "x-tenant-name",
      "X-Plant-ID",
      "x-plant-id",
      "Accept",
      "Origin",
      "X-Requested-With",
    ],
  });
});
