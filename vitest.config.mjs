import { defineConfig } from "vitest/config";
import { resolveTestDatabaseUrl } from "./scripts/test-db-url.mjs";

// All tests run against a separate local "<name>_test" database so test and demo
// records never pile up in the development database. Prepare it once with:
//   npm run test:db:setup
export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: resolveTestDatabaseUrl(),
    },
    fileParallelism: false,
  },
});
