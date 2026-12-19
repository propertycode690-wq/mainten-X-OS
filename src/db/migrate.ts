import fs from "fs";
import path from "path";
import crypto from "crypto";
import { pool } from "../config/database.js";

async function runMigrations() {
  const migrationsDir = path.resolve(process.cwd(), "drizzle", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    console.log("No migrations directory found at", migrationsDir);
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.__drizzle_migrations (
        id serial PRIMARY KEY,
        hash text NOT NULL UNIQUE,
        filename text NOT NULL,
        created_at bigint NOT NULL
      );
    `);

    const appliedRes = await client.query(`SELECT filename, hash FROM public.__drizzle_migrations`);
    const appliedFiles = new Set(appliedRes.rows.map((r: any) => String(r.filename)));

    const markBaseline = process.argv.includes("--mark-baseline");
    for (const file of files) {
      if (appliedFiles.has(file)) {
        continue;
      }
      const fullPath = path.join(migrationsDir, file);
      const sqlContent = fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, "");
      const hash = crypto.createHash("sha256").update(sqlContent).digest("hex");

      if (markBaseline && file.startsWith("0000_baseline")) {
        await client.query(
          `INSERT INTO public.__drizzle_migrations (hash, filename, created_at) VALUES ($1, $2, $3) ON CONFLICT (hash) DO NOTHING`,
          [hash, file, Date.now()]
        );
        console.log(`Marked ${file} as baseline.`);
        continue;
      }

      console.log(`Applying migration: ${file}...`);
      await client.query("BEGIN");
      try {
        await client.query(sqlContent);
        await client.query(
          `INSERT INTO public.__drizzle_migrations (hash, filename, created_at) VALUES ($1, $2, $3)`,
          [hash, file, Date.now()]
        );
        await client.query("COMMIT");
        console.log(`Applied ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
    console.log("All migrations are up to date.");
  } finally {
    client.release();
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
