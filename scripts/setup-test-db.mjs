// Creates (or, with --reset, recreates) the local test database and applies all migrations to it.
// Usage: npm run test:db:setup        (create if missing, then migrate)
//        npm run test:db:reset        (drop, create, migrate: a clean slate)
import { spawnSync } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { resolveTestDatabaseUrl } from "./test-db-url.mjs";

const reset = process.argv.includes("--reset");
const testUrl = new URL(resolveTestDatabaseUrl());
const dbName = decodeURIComponent(testUrl.pathname.replace(/^\//, ""));

const adminUrl = new URL(testUrl.toString());
adminUrl.pathname = "/postgres";

const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
try {
  const quoted = '"' + dbName.replace(/"/g, '""') + '"';
  if (reset) {
    await admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [dbName]
    );
    await admin.query(`DROP DATABASE IF EXISTS ${quoted}`);
    console.log(`Dropped ${dbName}`);
  }
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (exists.rowCount === 0) {
    await admin.query(`CREATE DATABASE ${quoted}`);
    console.log(`Created ${dbName}`);
  } else {
    console.log(`${dbName} already exists`);
  }
} finally {
  await admin.end();
}

const tsxCli = path.resolve("node_modules", "tsx", "dist", "cli.mjs");
const result = spawnSync(process.execPath, [tsxCli, "src/db/migrate.ts"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: testUrl.toString() },
});
process.exit(result.status ?? 1);
