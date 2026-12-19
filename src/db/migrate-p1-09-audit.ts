import { pool } from "../config/database.js";

export async function migrateP109AuditImmutability() {
  const client = await pool.connect();
  try {
    // 1. Immutable audit_logs DB trigger (blocks UPDATE and DELETE)
    await client.query(`
      CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs records are immutable and cannot be updated or deleted';
      END;
      $$;
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
      CREATE TRIGGER trg_audit_logs_immutable
      BEFORE UPDATE OR DELETE ON public.audit_logs
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_audit_logs_mutation();
    `);

    // 2. Enforce ON DELETE RESTRICT on foreign keys referencing tenants/users from audit_logs & digital_signatures
    await client.query(`
      DO $$
      DECLARE
        r RECORD;
      BEGIN
        FOR r IN
          SELECT tc.table_name, tc.constraint_name, kcu.column_name,
                 ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage kcu
            ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
          JOIN information_schema.constraint_column_usage ccu
            ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
          WHERE tc.constraint_type = 'FOREIGN KEY'
            AND tc.table_schema = 'public'
            AND tc.table_name IN ('audit_logs', 'digital_signatures')
            AND kcu.column_name IN ('tenant_id', 'user_id')
        LOOP
          EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.table_name, r.constraint_name);
          EXECUTE format(
            'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(%I) ON DELETE RESTRICT',
            r.table_name, r.constraint_name, r.column_name, r.foreign_table_name, r.foreign_column_name
          );
        END LOOP;
      END $$;
    `);
  } finally {
    client.release();
  }
}

if (process.argv[1]?.endsWith("migrate-p1-09-audit.ts")) {
  migrateP109AuditImmutability()
    .then(() => {
      console.log("✅ P1-09 audit_logs immutability trigger and ON DELETE RESTRICT FKs applied.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("❌ P1-09 migration failed:", err);
      process.exit(1);
    });
}
