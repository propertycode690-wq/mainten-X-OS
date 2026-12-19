// Resolves the database used by the automated tests.
// Tests must never touch the development database or any remote database:
// - TEST_DATABASE_URL wins when set;
// - otherwise the name of DATABASE_URL's database gets a "_test" suffix.
// The host must be local (localhost / 127.0.0.1 / ::1).
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function resolveTestDatabaseUrl(cwd = process.cwd()) {
  const envPath = path.resolve(cwd, ".env");
  const fileEnv = fs.existsSync(envPath) ? dotenv.parse(fs.readFileSync(envPath)) : {};
  const explicit = process.env.TEST_DATABASE_URL || fileEnv.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL_FOR_TESTS_BASE || fileEnv.DATABASE_URL || process.env.DATABASE_URL;

  let url;
  if (explicit) {
    url = new URL(explicit);
  } else {
    if (!base) throw new Error("Set TEST_DATABASE_URL (or DATABASE_URL in backend/.env) to run the tests.");
    url = new URL(base);
    const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
    if (!dbName) throw new Error("DATABASE_URL has no database name.");
    url.pathname = "/" + encodeURIComponent(dbName.endsWith("_test") ? dbName : `${dbName}_test`);
  }

  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`Refusing to run tests against non-local database host "${url.hostname}".`);
  }
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!dbName.endsWith("_test")) {
    throw new Error(`Test database name must end with "_test" (got "${dbName}").`);
  }
  return url.toString();
}
