-- Generated from supabase/migrations/0014_sms_outbox_channel.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0014
-- Allow 'sms' channel in public.notification_outbox so unconfigured SMS
-- reminders are recorded honestly with status = 'skipped_unconfigured'.
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- =============================================================================

do $$
begin
  if to_regclass('public.notification_outbox') is not null then
    alter table public.notification_outbox
      drop constraint if exists notification_outbox_channel_check;

    alter table public.notification_outbox
      add constraint notification_outbox_channel_check
      check (channel in ('email_resend', 'push_fcm', 'sms'));
  end if;
end $$;
