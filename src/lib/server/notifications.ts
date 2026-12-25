import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildNotificationDedupeKey,
  dispatchResendEmail,
  getAuthorizedAdminEmail,
  renderAdminUserEventEmail,
  type AdminUserEventEmailPayload,
} from './policy';

export {
  buildNotificationDedupeKey,
  dispatchResendEmail,
  renderAdminUserEventEmail,
  type AdminUserEventEmailPayload,
};

export interface NotificationDeliveryResult {
  channel: 'email_resend' | 'push_fcm';
  status: 'pending' | 'sent' | 'failed' | 'skipped_unconfigured';
  dedupeKey: string;
  providerMessageId?: string;
  error?: string;
}

export async function enqueueAndSendAdminNotification(
  supabase: SupabaseClient,
  payload: AdminUserEventEmailPayload & { targetUid: string; bucket?: string }
): Promise<NotificationDeliveryResult[]> {
  const results: NotificationDeliveryResult[] = [];
  const recipient = getAuthorizedAdminEmail();
  const rendered = renderAdminUserEventEmail(payload);

  // 1. Resend Email outbox (deduplicated)
  const emailDedupeKey = buildNotificationDedupeKey({
    schoolId: payload.schoolId,
    channel: 'email_resend',
    eventType: payload.eventType,
    targetUid: payload.targetUid,
    bucket: payload.bucket,
  });

  const existingEmail = await supabase
    .from('notification_outbox')
    .select('id, status')
    .eq('dedupe_key', emailDedupeKey)
    .maybeSingle();

  if (!existingEmail.data) {
    const delivery = await dispatchResendEmail({
      to: recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    await supabase
      .from('notification_outbox')
      .insert({
        school_id: payload.schoolId,
        dedupe_key: emailDedupeKey,
        channel: 'email_resend',
        event_type: payload.eventType,
        recipient,
        subject: rendered.subject,
        payload,
        status: delivery.status,
        attempts: 1,
        last_error: delivery.error ?? null,
        provider_message_id: delivery.messageId ?? null,
        sent_at: delivery.status === 'sent' ? new Date().toISOString() : null,
      })
      .then(() => {});

    results.push({
      channel: 'email_resend',
      status: delivery.status,
      dedupeKey: emailDedupeKey,
      providerMessageId: delivery.messageId,
      error: delivery.error,
    });
  }

  // 2. FCM Push outbox record (recorded honestly as skipped_unconfigured until FCM server key/service account is supplied)
  const fcmDedupeKey = buildNotificationDedupeKey({
    schoolId: payload.schoolId,
    channel: 'push_fcm',
    eventType: payload.eventType,
    targetUid: payload.targetUid,
    bucket: payload.bucket,
  });
  const existingFcm = await supabase
    .from('notification_outbox')
    .select('id')
    .eq('dedupe_key', fcmDedupeKey)
    .maybeSingle();

  if (!existingFcm.data) {
    const hasFcmServerCreds = Boolean(process.env.FCM_SERVICE_ACCOUNT_JSON?.trim());
    const fcmStatus = hasFcmServerCreds ? 'pending' : 'skipped_unconfigured';
    const fcmError = hasFcmServerCreds
      ? 'Queued for FCM HTTP v1 dispatch worker.'
      : 'FCM_SERVICE_ACCOUNT_JSON is not configured (Starter tier has no server Admin SDK IAM access).';

    await supabase
      .from('notification_outbox')
      .insert({
        school_id: payload.schoolId,
        dedupe_key: fcmDedupeKey,
        channel: 'push_fcm',
        event_type: payload.eventType,
        recipient,
        subject: rendered.subject,
        payload,
        status: fcmStatus,
        attempts: hasFcmServerCreds ? 0 : 1,
        last_error: fcmError,
      })
      .then(() => {});

    results.push({
      channel: 'push_fcm',
      status: fcmStatus,
      dedupeKey: fcmDedupeKey,
      error: fcmError,
    });
  }

  return results;
}

export async function retryNotificationById(
  supabase: SupabaseClient,
  notificationId: string,
  schoolId: string
): Promise<{ ok: boolean; status: string; error?: string }> {
  const { data: row, error } = await supabase
    .from('notification_outbox')
    .select('*')
    .eq('id', notificationId)
    .eq('school_id', schoolId)
    .maybeSingle();

  if (error || !row) {
    return { ok: false, status: 'not_found', error: 'Notification record not found.' };
  }
  if (row.status === 'sent') {
    return { ok: true, status: 'sent' };
  }
  if (row.channel !== 'email_resend') {
    return {
      ok: false,
      status: String(row.status),
      error: 'FCM push retry requires FCM_SERVICE_ACCOUNT_JSON configured on a server worker.',
    };
  }

  const rendered = renderAdminUserEventEmail(row.payload as AdminUserEventEmailPayload);
  const delivery = await dispatchResendEmail({
    to: String(row.recipient),
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  await supabase
    .from('notification_outbox')
    .update({
      status: delivery.status,
      attempts: Number(row.attempts ?? 0) + 1,
      last_error: delivery.error ?? null,
      provider_message_id: delivery.messageId ?? null,
      sent_at: delivery.status === 'sent' ? new Date().toISOString() : null,
    })
    .eq('id', notificationId)
    .eq('school_id', schoolId);

  return {
    ok: delivery.status === 'sent',
    status: delivery.status,
    error: delivery.error,
  };
}
