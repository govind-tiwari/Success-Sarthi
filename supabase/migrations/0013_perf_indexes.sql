-- 0013_perf_indexes.sql
-- Add recency index on admission_enquiries for (school_id, created_at DESC) sorting.
CREATE INDEX IF NOT EXISTS idx_admission_enquiries_school_created
  ON public.admission_enquiries (school_id, created_at DESC);
