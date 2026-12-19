-- Previously applied only by src/db/migrate-p1-schedule-versions-payload.ts; kept here so a fresh database gets it too.
ALTER TABLE public.pm_schedule_versions ADD COLUMN IF NOT EXISTS payload jsonb;
