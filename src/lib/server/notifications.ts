import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  NOTIFICATION_EVENT_MATRIX,
  buildNotificationEventDedupeKey,
  dedupeAndFilterRecipients,
  getActiveStaffProfilesByRoles,
  sanitizePushData,
  type DirectoryUserProfile,
  type NotificationCategory,
  type NotificationEventType,
  type NotificationRecipient,
  type RecipientType,
} from '@/lib/notifications/eventMatrix';
import type { SchoolClass, StaffRecord, StudentRecord } from '@/types/erp';
import { resolveFcmServiceAccount, sendFcmHttpV1Message } from './fcmClient';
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
  channel: 'email_resend' | 'push_fcm' | 'in_app';
  status: 'pending' | 'sent' | 'failed' | 'skipped_unconfigured';
  dedupeKey: string;
  providerMessageId?: string;
  error?: string;
}

export interface NotificationDirectory {
  profiles: DirectoryUserProfile[];
  students: StudentRecord[];
  staff: StaffRecord[];
  classes: SchoolClass[];
}

export async function loadNotificationDirectory(
  supabase: SupabaseClient,
  schoolId: string
): Promise<NotificationDirectory> {
  const [profilesRes, erpRes] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('user_id, email, display_name, role, approval_status')
      .eq('school_id', schoolId),
    supabase
      .from('erp_records')
      .select('collection, id, data')
      .eq('school_id', schoolId)
      .in('collection', ['students', 'staff', 'classes']),
  ]);

  const profiles: DirectoryUserProfile[] = (profilesRes.data ?? []).map((u) => ({
    userId: String(u.user_id),
    email: (u.email as string | null) ?? null,
    displayName: String(u.display_name || u.email || 'User'),
    role: String(u.role || 'visitor'),
    approvalStatus: String(u.approval_status || 'pending_review'),
  }));

  const students: StudentRecord[] = [];
  const staff: StaffRecord[] = [];
  const classes: SchoolClass[] = [];
  for (const row of erpRes.data ?? []) {
    if (row.collection === 'students') students.push(row.data as StudentRecord);
    else if (row.collection === 'staff') staff.push(row.data as StaffRecord);
    else if (row.collection === 'classes') classes.push(row.data as SchoolClass);
  }

  return { profiles, students, staff, classes };
}

export interface DispatchBusinessNotificationInput {
  schoolId: string;
  eventType: NotificationEventType;
  entityId: string;
  bucket?: string;
  title: string;
  body: string;
  recipients: NotificationRecipient[];
  actorId?: string | null;
  actorName?: string | null;
  actionRoute?: string;
  data?: Record<string, unknown>;
}

export interface DispatchBusinessNotificationSummary {
  eventType: NotificationEventType;
  recipientCount: number;
  inAppCreated: number;
  pushSent: number;
  pushFailed: number;
  pushSkippedUnconfigured: number;
  invalidTokensDisabled: number;
}

/**
 * Centralized event-driven notification dispatcher.
 * - Resolves deduplicated recipients (excluding actor unless spec.allowSelf is true)
 * - Writes persistent in-app notification records (cross-device history)
 * - Sends FCM HTTP v1 pushes to every enabled Android & Web token for each recipient
 * - Disables invalid/unregistered tokens automatically
 * - Logs delivery status + next_retry_at into notification_outbox
 * - NEVER throws so a notification failure never reverses a committed business transaction
 */
export async function dispatchBusinessNotification(
  supabase: SupabaseClient,
  input: DispatchBusinessNotificationInput
): Promise<DispatchBusinessNotificationSummary> {
  const spec = NOTIFICATION_EVENT_MATRIX[input.eventType];
  const summary: DispatchBusinessNotificationSummary = {
    eventType: input.eventType,
    recipientCount: 0,
    inAppCreated: 0,
    pushSent: 0,
    pushFailed: 0,
    pushSkippedUnconfigured: 0,
    invalidTokensDisabled: 0,
  };

  try {
    const filteredRecipients = dedupeAndFilterRecipients(
      input.recipients,
      input.actorId,
      Boolean(spec.allowSelf)
    );
    summary.recipientCount = filteredRecipients.length;
    if (filteredRecipients.length === 0) return summary;

    const cleanTitle = input.title.trim().slice(0, 120);
    const cleanBody = input.body.trim().slice(0, 400);
    const actionRoute = (input.actionRoute || spec.defaultActionRoute || 'overview').slice(0, 64);
    const cleanData = sanitizePushData(input.data);
    const nowIso = new Date().toISOString();

    const shouldWriteInApp = spec.deliveryChannel === 'in_app' || spec.deliveryChannel === 'both';
    const shouldSendPush = spec.deliveryChannel === 'push' || spec.deliveryChannel === 'both';

    // Map recipient key -> created in-app notification id
    const notifIdByRecipient = new Map<string, string>();

    if (shouldWriteInApp) {
      const rowsToInsert = filteredRecipients.map((r) => {
        const dedupeKey = buildNotificationEventDedupeKey({
          schoolId: input.schoolId,
          eventType: input.eventType,
          entityId: input.entityId,
          recipientType: r.recipientType,
          recipientId: r.recipientId,
          bucket: input.bucket,
        });
        return {
          school_id: input.schoolId,
          dedupe_key: dedupeKey,
          event_type: input.eventType,
          category: spec.category,
          recipient_type: r.recipientType,
          recipient_id: r.recipientId,
          recipient_role: r.recipientRole,
          actor_id: input.actorId ? String(input.actorId).slice(0, 128) : null,
          actor_name: input.actorName ? String(input.actorName).slice(0, 120) : null,
          title: cleanTitle,
          body: cleanBody,
          priority: spec.priority,
          data: cleanData,
          action_route: actionRoute,
          is_read: false,
          created_at: nowIso,
        };
      });

      const { data: insertedRows } = await supabase
        .from('in_app_notifications')
        .upsert(rowsToInsert, { onConflict: 'dedupe_key', ignoreDuplicates: true })
        .select('id, recipient_type, recipient_id');

      for (const row of insertedRows ?? []) {
        const key = `${row.recipient_type}:${row.recipient_id}`;
        notifIdByRecipient.set(key, String(row.id));
        summary.inAppCreated += 1;
      }

      // If duplicate was skipped by ignoreDuplicates, do NOT spam push again for the same event
      if ((insertedRows?.length ?? 0) === 0) {
        return summary;
      }
    }

    if (!shouldSendPush) return summary;

    // Fetch enabled FCM tokens for all targeted recipients (both staff and students)
    const staffIds = filteredRecipients
      .filter((r) => r.recipientType === 'staff')
      .map((r) => r.recipientId);
    const studentIds = filteredRecipients
      .filter((r) => r.recipientType === 'student')
      .map((r) => r.recipientId);

    const tokenQueries: Promise<{ data: { id: string; owner_type: string; owner_id: string; token: string; platform: string }[] | null; error: unknown }>[] = [];
    if (staffIds.length > 0) {
      tokenQueries.push(
        supabase
          .from('fcm_tokens')
          .select('id, owner_type, owner_id, token, platform')
          .eq('school_id', input.schoolId)
          .eq('owner_type', 'staff')
          .eq('enabled', true)
          .in('owner_id', staffIds) as never
      );
    }
    if (studentIds.length > 0) {
      tokenQueries.push(
        supabase
          .from('fcm_tokens')
          .select('id, owner_type, owner_id, token, platform')
          .eq('school_id', input.schoolId)
          .eq('owner_type', 'student')
          .eq('enabled', true)
          .in('owner_id', studentIds) as never
      );
    }

    const tokenResults = await Promise.all(tokenQueries);
    const allTokens = tokenResults.flatMap((res) => (res.error ? [] : res.data ?? []));

    const hasFcmCreds = (await resolveFcmServiceAccount(supabase)) !== null;
    if (allTokens.length === 0) {
      // Record skipped status honestly only when FCM isn't configured; no tokens just means user hasn't registered a device yet
      if (!hasFcmCreds) {
        summary.pushSkippedUnconfigured += filteredRecipients.length;
      }
      return summary;
    }
    const outboxInserts: Record<string, unknown>[] = [];
    const invalidTokenIds: string[] = [];

    // Limit concurrency modestly to avoid hammering FCM on school-wide broadcasts
    const BATCH_SIZE = 10;
    for (let i = 0; i < allTokens.length; i += BATCH_SIZE) {
      const batch = allTokens.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (tok) => {
          const recipientKey = `${tok.owner_type}:${tok.owner_id}`;
          const relatedNotifId = notifIdByRecipient.get(recipientKey);
          const dedupeKey = `${buildNotificationEventDedupeKey({
            schoolId: input.schoolId,
            eventType: `fcm.${input.eventType}`,
            entityId: input.entityId,
            recipientType: tok.owner_type as RecipientType,
            recipientId: tok.owner_id,
            bucket: input.bucket,
          })}:${tok.id}`;

          if (!hasFcmCreds) {
            summary.pushSkippedUnconfigured += 1;
            outboxInserts.push({
              school_id: input.schoolId,
              dedupe_key: dedupeKey,
              channel: 'push_fcm',
              event_type: input.eventType,
              recipient: `${tok.owner_type}:${tok.owner_id}`,
              subject: cleanTitle,
              payload: {
                token: tok.token,
                platform: tok.platform,
                title: cleanTitle,
                body: cleanBody,
                channelId: spec.androidChannelId,
                priority: spec.priority,
                actionRoute,
                notificationId: relatedNotifId ?? '',
                eventType: input.eventType,
                data: cleanData,
              },
              status: 'skipped_unconfigured',
              attempts: 1,
              last_error: 'FCM_SERVICE_ACCOUNT_JSON is not configured on the server.',
              target_token_id: tok.id,
              related_notification_id: relatedNotifId ?? null,
            });
            return;
          }

          const delivery = await sendFcmHttpV1Message(
            {
              token: tok.token,
              platform: tok.platform,
              title: cleanTitle,
              body: cleanBody,
              channelId: spec.androidChannelId,
              priority: spec.priority,
              actionRoute,
              notificationId: relatedNotifId,
              eventType: input.eventType,
              data: cleanData,
            },
            supabase
          );

          if (delivery.status === 'sent') {
            summary.pushSent += 1;
          } else if (delivery.status === 'skipped_unconfigured') {
            summary.pushSkippedUnconfigured += 1;
          } else {
            summary.pushFailed += 1;
          }

          if (delivery.invalidToken) {
            invalidTokenIds.push(tok.id);
          }

          const nextRetryAt =
            delivery.status === 'failed' && delivery.retryable
              ? new Date(Date.now() + 2 * 60 * 1000).toISOString()
              : null;

          outboxInserts.push({
            school_id: input.schoolId,
            dedupe_key: dedupeKey,
            channel: 'push_fcm',
            event_type: input.eventType,
            recipient: `${tok.owner_type}:${tok.owner_id}`,
            subject: cleanTitle,
            payload: {
              token: tok.token,
              platform: tok.platform,
              title: cleanTitle,
              body: cleanBody,
              channelId: spec.androidChannelId,
              priority: spec.priority,
              actionRoute,
              notificationId: relatedNotifId ?? '',
              eventType: input.eventType,
              data: cleanData,
            },
            status: delivery.status,
            attempts: 1,
            max_attempts: 3,
            next_retry_at: nextRetryAt,
            last_error: delivery.error ?? null,
            provider_message_id: delivery.messageId ?? null,
            sent_at: delivery.status === 'sent' ? new Date().toISOString() : null,
            target_token_id: tok.id,
            related_notification_id: relatedNotifId ?? null,
          });
        })
      );
    }

    if (outboxInserts.length > 0) {
      await supabase
        .from('notification_outbox')
        .upsert(outboxInserts, { onConflict: 'dedupe_key', ignoreDuplicates: true });
    }

    if (invalidTokenIds.length > 0) {
      summary.invalidTokensDisabled = invalidTokenIds.length;
      await supabase
        .from('fcm_tokens')
        .update({ enabled: false, invalidated_at: new Date().toISOString() })
        .eq('school_id', input.schoolId)
        .in('id', invalidTokenIds);
    }

    return summary;
  } catch (err) {
    console.warn('dispatchBusinessNotification non-fatal error:', err instanceof Error ? err.message : err);
    return summary;
  }
}

export async function processPendingFcmOutbox(
  supabase: SupabaseClient,
  schoolId: string,
  limit = 25
): Promise<{ processed: number; sent: number; failed: number; disabledTokens: number; skippedUnconfigured: boolean }> {
  if ((await resolveFcmServiceAccount(supabase)) === null) {
    return { processed: 0, sent: 0, failed: 0, disabledTokens: 0, skippedUnconfigured: true };
  }

  const nowIso = new Date().toISOString();
  const { data: rows } = await supabase
    .from('notification_outbox')
    .select('*')
    .eq('school_id', schoolId)
    .eq('channel', 'push_fcm')
    .in('status', ['pending', 'failed'])
    .lt('attempts', 3)
    .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
    .order('created_at', { ascending: true })
    .limit(Math.min(100, Math.max(1, limit)));

  let processed = 0;
  let sent = 0;
  let failed = 0;
  let disabledTokens = 0;

  for (const row of rows ?? []) {
    processed += 1;
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const token = String(payload.token || '').trim();
    if (!token) {
      await supabase
        .from('notification_outbox')
        .update({ status: 'failed', attempts: Number(row.attempts ?? 0) + 1, last_error: 'Missing device token.' })
        .eq('id', row.id);
      failed += 1;
      continue;
    }

    const delivery = await sendFcmHttpV1Message(
      {
        token,
        platform: String(payload.platform || 'android'),
        title: String(payload.title || row.subject || 'Success Sarthi'),
        body: String(payload.body || ''),
        channelId: String(payload.channelId || 'sarthi_notices'),
        priority: payload.priority === 'high' ? 'high' : 'normal',
        actionRoute: String(payload.actionRoute || 'overview'),
        notificationId: payload.notificationId ? String(payload.notificationId) : undefined,
        eventType: String(payload.eventType || row.event_type || ''),
        data: (payload.data as Record<string, unknown>) ?? {},
      },
      supabase
    );

    const attempts = Number(row.attempts ?? 0) + 1;
    const nextRetryAt =
      delivery.status === 'failed' && delivery.retryable && attempts < 3
        ? new Date(Date.now() + attempts * 5 * 60 * 1000).toISOString()
        : null;

    await supabase
      .from('notification_outbox')
      .update({
        status: delivery.status,
        attempts,
        next_retry_at: nextRetryAt,
        last_error: delivery.error ?? null,
        provider_message_id: delivery.messageId ?? null,
        sent_at: delivery.status === 'sent' ? new Date().toISOString() : null,
      })
      .eq('id', row.id);

    if (delivery.status === 'sent') sent += 1;
    else failed += 1;

    if (delivery.invalidToken && row.target_token_id) {
      disabledTokens += 1;
      await supabase
        .from('fcm_tokens')
        .update({ enabled: false, invalidated_at: new Date().toISOString() })
        .eq('id', row.target_token_id);
    }
  }

  return { processed, sent, failed, disabledTokens, skippedUnconfigured: false };
}

export async function listInAppNotifications(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    recipientType: RecipientType;
    recipientId: string;
    limit?: number;
    offset?: number;
    category?: NotificationCategory | string | null;
    unreadOnly?: boolean;
  }
) {
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const offset = Math.max(0, params.offset ?? 0);

  let query = supabase
    .from('in_app_notifications')
    .select('id, event_type, category, title, body, priority, data, action_route, actor_name, is_read, read_at, created_at', {
      count: 'exact',
    })
    .eq('school_id', params.schoolId)
    .eq('recipient_type', params.recipientType)
    .eq('recipient_id', params.recipientId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (params.category && params.category !== 'all') {
    query = query.eq('category', params.category);
  }
  if (params.unreadOnly) {
    query = query.eq('is_read', false);
  }

  const [listRes, unreadRes] = await Promise.all([
    query,
    supabase
      .from('in_app_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', params.schoolId)
      .eq('recipient_type', params.recipientType)
      .eq('recipient_id', params.recipientId)
      .eq('is_read', false),
  ]);

  if (listRes.error) {
    // Graceful fallback if migration 0007 has not been applied yet
    return {
      items: [],
      total: 0,
      unreadCount: 0,
      hasMore: false,
      warning: listRes.error.message,
    };
  }

  const items = (listRes.data ?? []).map((row) => ({
    id: String(row.id),
    eventType: String(row.event_type),
    category: String(row.category),
    title: String(row.title),
    body: String(row.body),
    priority: String(row.priority || 'normal'),
    data: (row.data as Record<string, string>) ?? {},
    actionRoute: String(row.action_route || 'overview'),
    actorName: row.actor_name ? String(row.actor_name) : null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? String(row.read_at) : null,
    createdAt: String(row.created_at),
  }));

  const total = listRes.count ?? items.length;
  return {
    items,
    total,
    unreadCount: unreadRes.count ?? 0,
    hasMore: offset + items.length < total,
  };
}

export async function markInAppNotificationRead(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    recipientType: RecipientType;
    recipientId: string;
    notificationId: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase
    .from('in_app_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('school_id', params.schoolId)
    .eq('id', params.notificationId)
    .eq('recipient_type', params.recipientType)
    .eq('recipient_id', params.recipientId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function markAllInAppNotificationsRead(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    recipientType: RecipientType;
    recipientId: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase
    .from('in_app_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('school_id', params.schoolId)
    .eq('recipient_type', params.recipientType)
    .eq('recipient_id', params.recipientId)
    .eq('is_read', false);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export function getActiveAdminEmails(
  dir: Pick<NotificationDirectory, 'profiles'> | null | undefined,
  primaryAdminEmail: string | null | undefined = getAuthorizedAdminEmail()
): string[] {
  const emailSet = new Set<string>();
  const addIfValid = (raw: string | null | undefined) => {
    if (!raw) return;
    const clean = raw.trim().toLowerCase();
    if (clean && clean.includes('@') && !clean.includes(' ')) {
      emailSet.add(clean);
    }
  };
  addIfValid(primaryAdminEmail);
  if (dir) {
    for (const p of dir.profiles) {
      const role = String(p.role || '').trim().toLowerCase();
      const status = String(p.approvalStatus || '').trim().toLowerCase();
      if (
        status === 'approved' &&
        (role === 'owner' || role === 'admin' || role === 'super_admin')
      ) {
        addIfValid(p.email);
      }
    }
  }
  return Array.from(emailSet);
}

export async function enqueueAndSendAdminNotification(
  supabase: SupabaseClient,
  payload: AdminUserEventEmailPayload & { targetUid: string; bucket?: string }
): Promise<NotificationDeliveryResult[]> {
  const results: NotificationDeliveryResult[] = [];
  const directory = await loadNotificationDirectory(supabase, payload.schoolId).catch(() => null);
  const adminEmails = getActiveAdminEmails(directory, getAuthorizedAdminEmail());
  const rendered = renderAdminUserEventEmail(payload);

  // 1. Resend Email outbox (deduplicated per recipient, fanned out to all active admins)
  const baseEmailDedupeKey = buildNotificationDedupeKey({
    schoolId: payload.schoolId,
    channel: 'email_resend',
    eventType: payload.eventType,
    targetUid: payload.targetUid,
    bucket: payload.bucket,
  });

  await Promise.allSettled(
    adminEmails.map(async (recipient) => {
      const emailDedupeKey =
        adminEmails.length === 1 ? baseEmailDedupeKey : `${baseEmailDedupeKey}:${recipient}`;
      const existingEmail = await supabase
        .from('notification_outbox')
        .select('id, status')
        .eq('dedupe_key', emailDedupeKey)
        .maybeSingle();

      if (existingEmail.data) return;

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
    })
  );

  // 2. Persistent In-App + FCM Push to Owner & Executive accounts (via centralized dispatcher)
  if (directory) {
    const adminStaff = getActiveStaffProfilesByRoles(directory.profiles, ['owner', 'executive']);
    const eventType: NotificationEventType =
      payload.eventType === 'first_authenticated' || payload.eventType === 'user_created'
        ? 'auth.user_first_login'
        : payload.eventType === 'role_changed'
          ? 'auth.role_changed'
          : 'auth.user_login';
    const title =
      eventType === 'auth.user_first_login'
        ? 'New User Awaiting Role'
        : eventType === 'auth.role_changed'
          ? 'User Role Updated'
          : 'User Sign-In Activity';
    const body = `${payload.userName || payload.userEmail} (${payload.userEmail}) — ${payload.role}.`;

    const summary = await dispatchBusinessNotification(supabase, {
      schoolId: payload.schoolId,
      eventType,
      entityId: payload.targetUid,
      bucket: payload.bucket,
      title,
      body,
      recipients: adminStaff,
      actorId: payload.targetUid,
      actorName: payload.userName || payload.userEmail,
      actionRoute: 'audit',
      data: {
        targetUserId: payload.targetUid,
        role: payload.role,
      },
    });

    results.push({
      channel: 'push_fcm',
      status:
        summary.pushSent > 0
          ? 'sent'
          : summary.pushSkippedUnconfigured > 0
            ? 'skipped_unconfigured'
            : summary.pushFailed > 0
              ? 'failed'
              : 'pending',
      dedupeKey: buildNotificationDedupeKey({
        schoolId: payload.schoolId,
        channel: 'push_fcm',
        eventType: payload.eventType,
        targetUid: payload.targetUid,
        bucket: payload.bucket,
      }),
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

  if (row.channel === 'push_fcm') {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const token = String(payload.token || '').trim();
    if (!token) {
      return { ok: false, status: 'failed', error: 'No FCM device token stored for this outbox item.' };
    }
    const delivery = await sendFcmHttpV1Message(
      {
        token,
        platform: String(payload.platform || 'android'),
        title: String(payload.title || row.subject || 'Success Sarthi'),
        body: String(payload.body || ''),
        channelId: String(payload.channelId || 'sarthi_notices'),
        priority: payload.priority === 'high' ? 'high' : 'normal',
        actionRoute: String(payload.actionRoute || 'overview'),
        notificationId: payload.notificationId ? String(payload.notificationId) : undefined,
        eventType: String(payload.eventType || row.event_type || ''),
        data: (payload.data as Record<string, unknown>) ?? {},
      },
      supabase
    );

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

    if (delivery.invalidToken && row.target_token_id) {
      await supabase
        .from('fcm_tokens')
        .update({ enabled: false, invalidated_at: new Date().toISOString() })
        .eq('id', row.target_token_id);
    }

    return { ok: delivery.status === 'sent', status: delivery.status, error: delivery.error };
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
