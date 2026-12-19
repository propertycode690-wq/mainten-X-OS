import { z } from "zod";
import * as dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";

// Locate backend/.env without import.meta (the build output is CommonJS, where
// import.meta and a redeclared __dirname crash the server at startup).
// Real environment variables (e.g. Railway dashboard values) always take
// precedence over the local .env file: dotenv does not override by default.
const envCandidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "backend", ".env"),
];
const envFilePath = envCandidates.find((candidate) => fs.existsSync(candidate));
if (envFilePath) {
  dotenv.config({ path: envFilePath });
}

const DEFAULT_JWT_SECRET = "super-secure-maintenx-os-jwt-secret-key-2026-manufacturing-cloud";
const DEFAULT_JWT_REFRESH_SECRET = "super-secure-maintenx-os-refresh-secret-key-2026-token";
const DEFAULT_DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/maintenx_os";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().default(DEFAULT_DATABASE_URL),
  JWT_SECRET: z.string().min(16).default(DEFAULT_JWT_SECRET),
  JWT_REFRESH_SECRET: z.string().min(16).default(DEFAULT_JWT_REFRESH_SECRET),
  JWT_EXPIRES_IN: z.string().default("1d"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  CORS_ORIGIN: z.string().default("http://localhost:5173,http://localhost:3000"),
  RATE_LIMIT_MAX: z.coerce.number().default(1000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function validateProductionEnv(raw: NodeJS.ProcessEnv): string[] {
  if (raw.NODE_ENV !== "production") return [];
  const errors: string[] = [];

  const jwt = (raw.JWT_SECRET || "").trim();
  if (!jwt || jwt.length < 16 || jwt === DEFAULT_JWT_SECRET || jwt.toLowerCase().includes("change-me")) {
    errors.push("JWT_SECRET must be set to a non-default secret in production");
  }

  const dbUrl = (raw.DATABASE_URL || "").trim();
  if (!dbUrl || dbUrl === DEFAULT_DATABASE_URL) {
    errors.push("DATABASE_URL must be explicitly configured (non-default) in production");
  }

  const rzpKey = (raw.RAZORPAY_KEY_ID || "").trim();
  const rzpSecret = (raw.RAZORPAY_KEY_SECRET || "").trim();
  const rzpWebhook = (raw.RAZORPAY_WEBHOOK_SECRET || "").trim();
  if (!rzpKey || rzpKey.includes("placeholder") || rzpKey.includes("YOUR_")) {
    errors.push("RAZORPAY_KEY_ID must be configured in production");
  }
  if (!rzpSecret || rzpSecret.includes("placeholder") || rzpSecret.includes("YOUR_")) {
    errors.push("RAZORPAY_KEY_SECRET must be configured in production");
  }
  if (!rzpWebhook || rzpWebhook.includes("placeholder") || rzpWebhook.includes("YOUR_")) {
    errors.push("RAZORPAY_WEBHOOK_SECRET must be configured in production");
  }

  return errors;
}

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("❌ Invalid environment variables:", JSON.stringify(parsedEnv.error.format(), null, 2));
  process.exit(1);
}

const prodErrors = validateProductionEnv(process.env);
if (prodErrors.length > 0) {
  console.error("❌ Production environment configuration error:", prodErrors.join("; "));
  process.exit(1);
}

export const env = parsedEnv.data;
