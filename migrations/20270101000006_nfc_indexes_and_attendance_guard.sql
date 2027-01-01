-- Generated from supabase/migrations/0006_nfc_indexes_and_attendance_guard.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- Migration 0006: NFC & ERP query indexes + daily tap_in uniqueness guard
-- Safe to run multiple times (IF NOT EXISTS).
-- NOTE: Before running in an environment that already has historical duplicate
--       tap_in rows on the same (school_id, personId, dateKey), check with:
--         SELECT school_id, data->>'personId' AS person_id, data->>'dateKey' AS date_key, COUNT(*)
--         FROM public.erp_records
--         WHERE collection = 'attendance' AND data->>'eventType' = 'tap_in'
--           AND coalesce(data->>'personId', '') <> ''
--         GROUP BY 1, 2, 3 HAVING COUNT(*) > 1;
--       Remove/reconcile any pre-existing duplicates before applying the unique index.

-- 1. General collection lookup & ordering index (used by readers/me recent logs, ERP lists)
CREATE INDEX IF NOT EXISTS idx_erp_records_school_collection_updated
  ON public.erp_records (school_id, collection, updated_at DESC);

-- 2. Attendance expression indexes (used by NFC tap daily lookup & idempotent retries)
CREATE INDEX IF NOT EXISTS idx_erp_attendance_school_date
  ON public.erp_records (school_id, (data->>'dateKey'))
  WHERE collection = 'attendance';

CREATE INDEX IF NOT EXISTS idx_erp_attendance_school_person_date
  ON public.erp_records (school_id, (data->>'personId'), (data->>'dateKey'))
  WHERE collection = 'attendance' AND coalesce(data->>'personId', '') <> '';

CREATE INDEX IF NOT EXISTS idx_erp_attendance_school_client_event
  ON public.erp_records (school_id, (data->>'clientEventId'))
  WHERE collection = 'attendance' AND coalesce(data->>'clientEventId', '') <> '';

-- 3. NFC card lookup expression indexes for students and staff
CREATE INDEX IF NOT EXISTS idx_erp_students_card_uid
  ON public.erp_records (school_id, (upper(regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g'))))
  WHERE collection = 'students' AND coalesce(data->>'cardUid', '') <> '';

CREATE INDEX IF NOT EXISTS idx_erp_students_card_code
  ON public.erp_records (school_id, (upper(btrim(coalesce(data->>'cardCode', '')))))
  WHERE collection = 'students' AND coalesce(data->>'cardCode', '') <> '';

CREATE INDEX IF NOT EXISTS idx_erp_staff_card_uid
  ON public.erp_records (school_id, (upper(regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g'))))
  WHERE collection = 'staff' AND coalesce(data->>'cardUid', '') <> '';

CREATE INDEX IF NOT EXISTS idx_erp_staff_card_code
  ON public.erp_records (school_id, (upper(btrim(coalesce(data->>'cardCode', '')))))
  WHERE collection = 'staff' AND coalesce(data->>'cardCode', '') <> '';

-- 4. Database-level concurrency guard: at most one tap_in per person per school per IST date
CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_attendance_tap_in_daily
  ON public.erp_records (school_id, (data->>'personId'), (data->>'dateKey'))
  WHERE collection = 'attendance'
    AND data->>'eventType' = 'tap_in'
    AND coalesce(data->>'personId', '') <> ''
    AND coalesce(data->>'dateKey', '') <> '';
