-- Generated from supabase/migrations/0015_whatsapp_outbox_channel.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0015
-- Allow 'whatsapp' channel in public.notification_outbox so notice WhatsApp
-- deliveries are recorded honestly (skipped_unconfigured until a sender and
-- credentials are configured).
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- Rollback: re-add the 0014 constraint (email_resend, push_fcm, sms) after
-- deleting or reclassifying any whatsapp rows.
-- =============================================================================

do $$
begin
  if to_regclass('public.notification_outbox') is not null then
    alter table public.notification_outbox
      drop constraint if exists notification_outbox_channel_check;

    alter table public.notification_outbox
      add constraint notification_outbox_channel_check
      check (channel in ('email_resend', 'push_fcm', 'sms', 'whatsapp'));
  end if;
end $$;
