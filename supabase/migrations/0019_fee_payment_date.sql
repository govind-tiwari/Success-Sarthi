-- Additive: preserve the payer-selected payment date separately from submitted_at.
-- Safe to run after 0018. Existing rows remain null; no historical date is invented.
alter table public.fee_payment_submissions
  add column if not exists payment_date date;

comment on column public.fee_payment_submissions.payment_date is
  'Payer-selected payment date (Asia/Kolkata calendar date), separate from submitted_at.';
