import { pool } from "../config/database.js";

export async function migrateP108Credentials() {
  const client = await pool.connect();
  try {
    await client.query(`
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS pin_failed_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS pin_locked_until timestamp;
    `);

    await client.query(`
      ALTER TABLE public.user_invitations
        ADD COLUMN IF NOT EXISTS token_hash varchar(128),
        ADD COLUMN IF NOT EXISTS expires_at timestamp;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.credential_reset_tokens (
        id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
        tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        purpose varchar(40) NOT NULL,
        token_hash varchar(128) NOT NULL UNIQUE,
        expires_at timestamp NOT NULL,
        used_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      );
    `);

    await client.query(`
      UPDATE public.qa_profiles
         SET signature_pin = NULL
       WHERE signature_pin IS NOT NULL;
    `);
  } finally {
    client.release();
  }
}

if (process.argv[1]?.endsWith("migrate-p1-08-credentials.ts")) {
  migrateP108Credentials()
    .then(() => {
      console.log("✅ P1-08 credentials & signature lockout migration applied.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("❌ P1-08 migration failed:", err);
      process.exit(1);
    });
}
