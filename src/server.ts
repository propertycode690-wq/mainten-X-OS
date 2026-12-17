import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { checkDatabaseConnection } from "./config/database.js";
import { runCoreAuthMigration } from "./db/migrate-core-auth.js";
import { migrateIntegrations } from "./migrate-integrations.js";
import { runQualitySanitationMigration } from "./db/migrate-quality-sanitation.js";
import { runQualityChecksMigration } from "./db/migrate-quality-checks.js";
import { runQualityEventsMigration } from "./db/migrate-quality-events.js";
import { runBatchQualityMigration } from "./db/migrate-batch-quality.js";
import { runQaReleaseMigration } from "./db/migrate-qa-release.js";
import { runQaDispositionMigration } from "./db/migrate-qa-disposition.js";
import { runQaGovernanceMigration } from "./db/migrate-qa-governance.js";
import { runMaintenanceMigration } from "./db/migrate-maintenance.js";
import { runProductionOrdersMigration } from "./db/migrate-production-orders.js";
import { runTask34Migration } from "./db/migrate-task34-ccp-evaluation.js";
import { runDeliveryAuditMigration } from "./db/migrate-delivery-audit.js";

async function start() {
  const app = await buildApp();

  // Check database connection
  await checkDatabaseConnection();

  // Run startup schema verifications quietly (keep warnings/errors visible)
  const { runMasterDataMigration } = await import("./db/migrate-master-execution.js");
  const { runPlanningMigration } = await import("./db/migrate-warehouse-planning.js");
  const startupMigrations: Array<[string, () => Promise<unknown>]> = [
    ["Core Auth", runCoreAuthMigration],
    ["Master Data", runMasterDataMigration],
    ["Planning", runPlanningMigration],
    ["Production Orders", runProductionOrdersMigration],
    ["Maintenance", runMaintenanceMigration],
    ["Integrations", migrateIntegrations],
    ["Quality & Sanitation", runQualitySanitationMigration],
    ["Quality Checks", runQualityChecksMigration],
    ["Task 34", runTask34Migration],
    ["Quality Events", runQualityEventsMigration],
    ["Batch Quality", runBatchQualityMigration],
    ["QA Release", runQaReleaseMigration],
    ["QA Disposition", runQaDispositionMigration],
    ["QA Governance", runQaGovernanceMigration],
    ["Delivery Audit Alignment", runDeliveryAuditMigration],
  ];

  const originalConsoleLog = console.log;
  let migrationWarnings = 0;
  console.log = () => {};
  try {
    for (const [label, migrateFn] of startupMigrations) {
      try {
        await migrateFn();
      } catch (err: any) {
        migrationWarnings += 1;
        console.warn(`⚠️ ${label} auto-migration check warning:`, err.message);
      }
    }
  } finally {
    console.log = originalConsoleLog;
  }
  console.log(
    migrationWarnings === 0
      ? "✅ Database connected & schema verified."
      : `⚠️ Database connected with ${migrationWarnings} schema warning(s).`
  );

  // Ensure Warehouse, Procurement, Lot Traceability & Inventory DB tables are verified
  try {
    const { runWarehouseMigration } = await import("./db/migrate-warehouse-planning.js");
    await runWarehouseMigration();
  } catch (err: any) {
    console.warn("⚠️ Warehouse auto-migration check warning:", err.message);
  }

  // Ensure Production Execution, CI, Plant Manager & Remaining Module DB tables are verified
  try {
    const { runExecutionAndModulesMigration } = await import("./db/migrate-master-execution.js");
    await runExecutionAndModulesMigration();
  } catch (err: any) {
    console.warn("⚠️ Execution & Modules auto-migration check warning:", err.message);
  }

  try {
    let address: string;
    try {
      address = await app.listen({
        port: env.PORT,
        host: env.HOST,
      });
    } catch (listenErr: any) {
      if (listenErr?.code === "EADDRNOTAVAIL" && env.HOST !== "0.0.0.0") {
        console.warn(
          `⚠️ Host "${env.HOST}" is unavailable on this container (${listenErr.message}); falling back to 0.0.0.0:${env.PORT}.`
        );
        address = await app.listen({
          port: env.PORT,
          host: "0.0.0.0",
        });
      } else {
        throw listenErr;
      }
    }

    console.log(`
  🚀 ==========================================================
  🏭 MAINTENX OS — MANUFACTURING OPERATIONS BACKEND ACTIVE
  📡 Server listening on: ${address}
  📚 OpenAPI Swagger Docs: http://localhost:${env.PORT}/docs
  ❤️ Health Check:        http://localhost:${env.PORT}/health
  ==========================================================
    `);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  // Graceful Shutdown
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
  for (const signal of signals) {
    process.on(signal, async () => {
      console.log(`\n🛑 Received ${signal}, closing server gracefully...`);
      await app.close();
      process.exit(0);
    });
  }
}
// Start fastify production mes server
start();
