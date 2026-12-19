import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { checkDatabaseConnection } from "./config/database.js";

async function start() {
  const app = await buildApp();

  // Check database connection (migrations are run via `npm run db:migrate`, never at server boot)
  await checkDatabaseConnection();

  // New roles get the default permission matrix; roles that already have permissions are left untouched.
  try {
    const { adminService } = await import("./modules/admin/admin.service.js");
    await adminService.ensurePermissionsSeeded();
  } catch (err: any) {
    console.warn("Default permission bootstrap skipped:", err?.message);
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
