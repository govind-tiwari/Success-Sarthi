import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveNoticeRecipients } from '@/lib/notifications/eventMatrix';
import type { NoticeRecord } from '@/types/erp';
import { dispatchBusinessNotification, loadNotificationDirectory } from './notifications';

/**
 * Notice channel + schedule dispatch.
 *
 * Channel semantics (previously record-only, server ignored `channel`):
 * - `portal_push`: in-app + FCM push via dispatchBusinessNotification.
 * - `whatsapp`: one notification_outbox row per recipient with a phone
 *   number, dedupe-keyed per notice+recipient. There is no WhatsApp sender
 *   implemented yet, so rows are recorded honestly as
 *   `skipped_unconfigured` (never fake "sent") until a sender + credentials
 *   are configured. Requires migration 0015 (whatsapp outbox channel).
 * - `both`: push + whatsapp outbox.
 *
 * Schedule semantics: `scheduledAt` is a naive "yyyy-MM-dd HH:mm" wall-clock
 * string entered by school staff; it is interpreted in Asia/Kolkata
 * (UTC+05:30, no DST). ISO strings with an explicit offset/Z are honoured
 * as-is. A due scheduled notice is claimed exactly once by transitioning
 * status scheduled -> sent guarded on the stored status still being
 * "scheduled"; only the claim winner dispatches, and push/outbox dedupe
 * keys make a retry safe.
 */

/**
 * Kill switch for scheduled-notice dispatch. Default OFF: only the exact
 * value "true" enables the scheduler/recovery sweep. Immediate publish
 * dispatch is unchanged. Wire a scheduler only after a dry-run backlog
 * review, then set NOTICE_SCHEDULER_ENABLED=true explicitly.
 */
export function isNoticeSchedulerEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return String(env.NOTICE_SCHEDULER_ENABLED || '').trim().toLowerCase() === 'true';
}

export const NOTICE_DISPATCH_LEASE_MS = 5 * 60 * 1000;
export const NOTICE_DISPATCH_MAX_ATTEMPTS = 3;

export interface NoticeChannelPlan {
  push: boolean;
  whatsapp: boolean;
}

export function planNoticeChannels(channel: string | null | undefined): NoticeChannelPlan {
  const clean = String(channel || 'portal_push').trim().toLowerCase();
  if (clean === 'whatsapp') return { push: false, whatsapp: true };
  if (clean === 'both') return { push: true, whatsapp: true };
  return { push: true, whatsapp: false };
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function parseNoticeScheduleMs(scheduledAt: string | null | undefined): number | null {
  const raw = String(scheduledAt || '').trim();
  if (!raw) return null;
  const naive = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (naive) {
    const [, y, mo, d, h, mi, sec] = naive;
    const utcMs = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(sec || 0)
    );
    return utcMs - IST_OFFSET_MS;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNoticeDue(
  notice: Pick<NoticeRecord, 'status' | 'scheduledAt'>,
  nowMs: number
): boolean {
  if (notice.status !== 'scheduled') return false;
  const dueMs = parseNoticeScheduleMs(notice.scheduledAt);
  return dueMs !== null && dueMs <= nowMs;
}

export interface NoticeDispatchSummary {
  noticeId: string;
  channel: string;
  recipientCount: number;
  pushDispatched: boolean;
  whatsappQueued: number;
  whatsappSkippedNoPhone: number;
  /** Honest outcome: false means retryable failure (directory load or
   * WhatsApp outbox write failed). Zero recipients is a success. */
  ok: boolean;
  error?: string;
}

export async function dispatchNotice(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    notice: NoticeRecord;
    actorId?: string | null;
    actorName?: string | null;
  }
): Promise<NoticeDispatchSummary> {
  const { schoolId, notice } = params;
  const plan = planNoticeChannels(notice.channel);
  const summary: NoticeDispatchSummary = {
    noticeId: notice.id,
    channel: notice.channel || 'portal_push',
    recipientCount: 0,
    pushDispatched: false,
    whatsappQueued: 0,
    whatsappSkippedNoPhone: 0,
    ok: true,
  };

  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) {
    summary.ok = false;
    summary.error = 'Notification directory could not be loaded.';
    return summary;
  }

  const recipients = resolveNoticeRecipients({
    audience: notice.audience,
    targetValue: notice.targetValue,
    students: dir.students,
    classes: dir.classes,
    staff: dir.staff,
    profiles: dir.profiles,
  });
  summary.recipientCount = recipients.length;
  if (recipients.length === 0) return summary;

  if (plan.push) {
    await dispatchBusinessNotification(supabase, {
      schoolId,
      eventType: 'notices.published',
      entityId: notice.id,
      title: notice.title,
      body: notice.body,
      recipients,
      actorId: params.actorId ?? null,
      actorName: notice.senderName || params.actorName || 'School Office',
      actionRoute: 'notices',
      data: {
        noticeId: notice.id,
        audience: notice.audience,
        targetValue: notice.targetValue,
        channel: notice.channel,
      },
    });
    summary.pushDispatched = true;
  }

  if (plan.whatsapp) {
    const studentPhone = new Map<string, string>(dir.students.map((s) => [s.id, String(s.guardianPhone || '')]));
    const staffPhoneByName = new Map<string, string>(
      dir.staff.map((s) => [s.name.trim().toLowerCase(), String(s.phone || '')])
    );
    const rows: Record<string, unknown>[] = [];
    for (const recipient of recipients) {
      const phone =
        recipient.recipientType === 'student'
          ? studentPhone.get(recipient.recipientId) || ''
          : staffPhoneByName.get(recipient.displayName.trim().toLowerCase()) || '';
      if (!phone.trim()) {
        summary.whatsappSkippedNoPhone += 1;
        continue;
      }
      rows.push({
        school_id: schoolId,
        dedupe_key: `notice:${notice.id}:whatsapp:${recipient.recipientType}:${recipient.recipientId}`,
        channel: 'whatsapp',
        event_type: 'notices.published',
        recipient: phone.trim(),
        subject: notice.title.slice(0, 120),
        payload: {
          noticeId: notice.id,
          title: notice.title,
          body: notice.body,
          recipientType: recipient.recipientType,
          recipientId: recipient.recipientId,
        },
        status: 'skipped_unconfigured',
        attempts: 1,
        last_error:
          'WhatsApp sender is not configured on this server (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN and sender implementation required).',
      });
    }
    if (rows.length > 0) {
      const { data: inserted, error } = await supabase
        .from('notification_outbox')
        .upsert(rows, { onConflict: 'dedupe_key', ignoreDuplicates: true })
        .select('id');
      if (error) {
        summary.ok = false;
        summary.error = `WhatsApp outbox write failed: ${error.message}`;
      } else {
        // Count only newly inserted rows; deduped retries queue nothing new.
        summary.whatsappQueued = inserted?.length ?? 0;
      }
    }
  }

  return summary;
}

export interface NoticeBacklogItem {
  noticeId: string;
  title: string;
  channel: string;
  audience: string;
  scheduledAt: string;
  overdueMs: number;
  kind: 'due' | 'recoverable';
  dispatchAttempts: number;
}

export interface DueNoticeRunSummary {
  scanned: number;
  due: number;
  claimed: number;
  dispatched: NoticeDispatchSummary[];
  /** Scheduler kill-switch state for this run. */
  enabled: boolean;
  dryRun: boolean;
  recoverable: number;
  recovered: number;
  backlog: NoticeBacklogItem[];
  oldestDueScheduledAt: string | null;
}

/** A claimed/failed scheduled notice whose lease expired may be retried.
 * Legacy sent notices without dispatchState are never touched. */
export function isNoticeRecoverable(
  notice: Pick<NoticeRecord, 'status' | 'dispatchState' | 'dispatchAttempts' | 'dispatchLeaseUntil'>,
  nowMs: number
): boolean {
  if (notice.status !== 'sent') return false;
  if (notice.dispatchState !== 'claimed' && notice.dispatchState !== 'failed') return false;
  if ((notice.dispatchAttempts ?? 0) >= NOTICE_DISPATCH_MAX_ATTEMPTS) return false;
  const leaseMs = notice.dispatchLeaseUntil ? Date.parse(notice.dispatchLeaseUntil) : NaN;
  return !Number.isFinite(leaseMs) || leaseMs <= nowMs;
}

interface NoticeRow {
  rowId: string;
  updatedAt: string | null;
  notice: NoticeRecord;
}

/**
 * Claims and dispatches due scheduled notices for one school.
 *
 * Safety (phase 4):
 * - Default-off kill switch: unless NOTICE_SCHEDULER_ENABLED=true (or the
 *   caller passes enabled:true in tests), this is a dry-run backlog report
 *   only. Nothing is claimed or sent.
 * - dryRun:true always reports the backlog without claiming/dispatching.
 * - Claim is a single-statement CAS on status + updated_at, so a concurrent
 *   edit is not clobbered and only one run dispatches.
 * - Claimed notices carry a lease; a crash after claim is recovered by a
 *   later sweep once the lease expires (max attempts bounded). Downstream
 *   push/outbox dedupe keys make redispatch safe.
 */
export async function processDueScheduledNotices(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    nowMs?: number;
    limit?: number;
    dryRun?: boolean;
    enabled?: boolean;
  }
): Promise<DueNoticeRunSummary> {
  const nowMs = params.nowMs ?? Date.now();
  const limit = Math.min(100, Math.max(1, params.limit ?? 25));
  const enabled = params.enabled ?? isNoticeSchedulerEnabled();
  const dryRun = params.dryRun === true || !enabled;
  const summary: DueNoticeRunSummary = {
    scanned: 0,
    due: 0,
    claimed: 0,
    dispatched: [],
    enabled,
    dryRun,
    recoverable: 0,
    recovered: 0,
    backlog: [],
    oldestDueScheduledAt: null,
  };

  const { data: rows, error } = await supabase
    .from('erp_records')
    .select('id, data, updated_at')
    .eq('school_id', params.schoolId)
    .eq('collection', 'notices');
  if (error || !rows) return summary;

  const notices: NoticeRow[] = rows.map((row) => ({
    rowId: String(row.id),
    updatedAt: (row as Record<string, unknown>).updated_at
      ? String((row as Record<string, unknown>).updated_at)
      : null,
    notice: { ...((row.data as Record<string, unknown>) ?? {}), id: String(row.id) } as unknown as NoticeRecord,
  }));
  summary.scanned = notices.length;

  const dueRows = notices.filter(({ notice }) => isNoticeDue(notice, nowMs));
  const recoverableRows = notices.filter(({ notice }) => isNoticeRecoverable(notice, nowMs));
  summary.due = dueRows.length;
  summary.recoverable = recoverableRows.length;

  const backlogAll: (NoticeBacklogItem & { row: NoticeRow })[] = [
    ...dueRows.map((row) => ({
      row,
      noticeId: row.notice.id,
      title: String(row.notice.title || '').slice(0, 120),
      channel: row.notice.channel || 'portal_push',
      audience: String(row.notice.audience || ''),
      scheduledAt: String(row.notice.scheduledAt || ''),
      overdueMs: Math.max(0, nowMs - (parseNoticeScheduleMs(row.notice.scheduledAt) ?? nowMs)),
      kind: 'due' as const,
      dispatchAttempts: row.notice.dispatchAttempts ?? 0,
    })),
    ...recoverableRows.map((row) => ({
      row,
      noticeId: row.notice.id,
      title: String(row.notice.title || '').slice(0, 120),
      channel: row.notice.channel || 'portal_push',
      audience: String(row.notice.audience || ''),
      scheduledAt: String(row.notice.scheduledAt || ''),
      overdueMs: Math.max(0, nowMs - (parseNoticeScheduleMs(row.notice.scheduledAt) ?? nowMs)),
      kind: 'recoverable' as const,
      dispatchAttempts: row.notice.dispatchAttempts ?? 0,
    })),
  ].sort((a, b) => b.overdueMs - a.overdueMs);

  summary.backlog = backlogAll.slice(0, limit).map(({ row: _row, ...item }) => item);
  summary.oldestDueScheduledAt = backlogAll[0]?.scheduledAt || null;

  if (dryRun) return summary;

  for (const item of backlogAll.slice(0, limit)) {
    const { rowId, updatedAt, notice } = item.row;
    const leaseUntil = new Date(nowMs + NOTICE_DISPATCH_LEASE_MS).toISOString();
    const attempts = (notice.dispatchAttempts ?? 0) + 1;
    const claimedNotice: NoticeRecord = {
      ...notice,
      status: 'sent',
      dispatchState: 'claimed',
      dispatchAttempts: attempts,
      dispatchLeaseUntil: leaseUntil,
      dispatchError: undefined,
    };
    let claimQuery = supabase
      .from('erp_records')
      .update({ data: claimedNotice, updated_at: new Date(nowMs).toISOString() })
      .eq('school_id', params.schoolId)
      .eq('collection', 'notices')
      .eq('id', rowId)
      .eq('data->>status', item.kind === 'due' ? 'scheduled' : 'sent');
    if (item.kind === 'recoverable') {
      // CAS on the previous lease so two recovery sweeps cannot both win.
      claimQuery = notice.dispatchLeaseUntil
        ? claimQuery.eq('data->>dispatchLeaseUntil', notice.dispatchLeaseUntil)
        : claimQuery;
    }
    if (updatedAt) claimQuery = claimQuery.eq('updated_at', updatedAt);
    const { data: claimedRows, error: claimError } = await claimQuery.select('id');
    if (claimError || !claimedRows || claimedRows.length === 0) {
      continue;
    }
    summary.claimed += 1;
    if (item.kind === 'recoverable') summary.recovered += 1;

    const dispatched = await dispatchNotice(supabase, {
      schoolId: params.schoolId,
      notice: claimedNotice,
      actorName: notice.senderName || 'School Office',
    }).catch((err: unknown) => ({
      noticeId: notice.id,
      channel: notice.channel || 'portal_push',
      recipientCount: 0,
      pushDispatched: false,
      whatsappQueued: 0,
      whatsappSkippedNoPhone: 0,
      ok: false,
      error: err instanceof Error ? err.message : 'Dispatch failed.',
    }));
    summary.dispatched.push(dispatched);

    const finalNotice: NoticeRecord = {
      ...claimedNotice,
      dispatchState: dispatched.ok ? 'done' : 'failed',
      dispatchLeaseUntil: dispatched.ok ? undefined : leaseUntil,
      dispatchError: dispatched.ok ? undefined : dispatched.error || 'Dispatch failed.',
    };
    await supabase
      .from('erp_records')
      .update({ data: finalNotice, updated_at: new Date().toISOString() })
      .eq('school_id', params.schoolId)
      .eq('collection', 'notices')
      .eq('id', rowId)
      .eq('data->>dispatchLeaseUntil', leaseUntil)
      .select('id');
  }

  return summary;
}
