import { NextResponse } from 'next/server';
import { getPublicEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireSuperAdmin } from '@/lib/server/auth';
import type { ImpersonationAuditRecord, ImpersonationSessionRecord } from '@/types/erp';

function mapSessionRow(row: Record<string, unknown>): ImpersonationSessionRecord {
  return {
    id: String(row.id),
    superAdminUid: String(row.super_admin_uid),
    superAdminEmail: String(row.super_admin_email || ''),
    targetUserId: String(row.target_user_id),
    targetUserEmail: (row.target_user_email as string | null) ?? null,
    targetUserName: String(row.target_user_name || row.target_user_id),
    targetUserRole: String(row.target_user_role || ''),
    targetUserType: row.target_user_type === 'student' ? 'student' : 'staff',
    schoolId: String(row.school_id || ''),
    reason: String(row.reason || ''),
    status: (row.status as ImpersonationSessionRecord['status']) || 'active',
    startedAt: String(row.started_at || row.created_at || ''),
    expiresAt: String(row.expires_at || ''),
    endedAt: (row.ended_at as string | null) ?? null,
    durationSeconds:
      typeof row.duration_seconds === 'number' ? row.duration_seconds : null,
  };
}

function mapImpersonationAuditRow(row: Record<string, unknown>): ImpersonationAuditRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id || ''),
    superAdminUid: String(row.super_admin_uid || ''),
    superAdminEmail: String(row.super_admin_email || ''),
    targetUserId: String(row.target_user_id || ''),
    targetUserRole: String(row.target_user_role || ''),
    schoolId: String(row.school_id || ''),
    action: String(row.action || ''),
    details: (row.details as Record<string, unknown>) ?? {},
    ipAddress: (row.ip_address as string | null) ?? null,
    createdAt: String(row.created_at || ''),
  };
}

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const nowIso = new Date().toISOString();
  const pingStart = Date.now();

  const [
    schoolsRes,
    profilesRes,
    erpSummaryRes,
    accountAuditRes,
    notifRes,
    impSessionsRes,
    impAuditRes,
  ] = await Promise.all([
    supabase
      .from('school_settings')
      .select('school_id, school_name, db_provider, storage_bucket, updated_at')
      .order('updated_at', { ascending: false }),
    supabase
      .from('user_profiles')
      .select('school_id, user_id, email, display_name, role, approval_status, is_protected_admin, last_login_at')
      .order('last_login_at', { ascending: false })
      .limit(1000),
    supabase
      .from('erp_records')
      .select('school_id, collection, id')
      .in('collection', ['students', 'admissions', 'bills', 'classes', 'staff']),
    supabase
      .from('account_audit_logs')
      .select('id, school_id, actor_uid, actor_email, target_uid, target_email, action, previous_value, new_value, created_at')
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('notification_outbox')
      .select('id, school_id, channel, event_type, recipient, subject, status, attempts, last_error, created_at, sent_at')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('impersonation_sessions')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(50),
    supabase
      .from('impersonation_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  const dbPingMs = Date.now() - pingStart;
  const warnings = [
    schoolsRes.error?.message,
    profilesRes.error?.message,
    erpSummaryRes.error?.message,
    accountAuditRes.error?.message,
    notifRes.error?.message,
    impSessionsRes.error?.message,
    impAuditRes.error?.message,
  ].filter(Boolean);

  const schoolIds = new Set<string>();
  for (const s of schoolsRes.data ?? []) schoolIds.add(String(s.school_id));
  for (const p of profilesRes.data ?? []) schoolIds.add(String(p.school_id));
  for (const r of erpSummaryRes.data ?? []) schoolIds.add(String(r.school_id));

  const usersByRole: Record<string, number> = {};
  const usersByStatus: Record<string, number> = {
    approved: 0,
    pending_review: 0,
    suspended: 0,
  };
  for (const p of profilesRes.data ?? []) {
    const role = String(p.role || 'visitor');
    const status = String(p.approval_status || 'pending_review');
    usersByRole[role] = (usersByRole[role] ?? 0) + 1;
    usersByStatus[status] = (usersByStatus[status] ?? 0) + 1;
  }

  let studentsTotal = 0;
  let admissionsTotal = 0;
  let billsTotal = 0;
  let classesTotal = 0;
  let staffRecordsTotal = 0;
  for (const r of erpSummaryRes.data ?? []) {
    const col = String(r.collection);
    if (col === 'students') studentsTotal += 1;
    else if (col === 'admissions') admissionsTotal += 1;
    else if (col === 'bills') billsTotal += 1;
    else if (col === 'classes') classesTotal += 1;
    else if (col === 'staff') staffRecordsTotal += 1;
  }

  const notificationsSummary = {
    total: (notifRes.data ?? []).length,
    sent: 0,
    pending: 0,
    failed: 0,
    skippedUnconfigured: 0,
    recentErrors: [] as {
      id: string;
      schoolId: string;
      channel: string;
      eventType: string;
      recipient: string;
      lastError: string | null;
      createdAt: string;
    }[],
  };

  for (const n of notifRes.data ?? []) {
    const st = String(n.status || 'pending');
    if (st === 'sent') notificationsSummary.sent += 1;
    else if (st === 'pending') notificationsSummary.pending += 1;
    else if (st === 'failed') {
      notificationsSummary.failed += 1;
      if (notificationsSummary.recentErrors.length < 15) {
        notificationsSummary.recentErrors.push({
          id: String(n.id),
          schoolId: String(n.school_id),
          channel: String(n.channel),
          eventType: String(n.event_type),
          recipient: String(n.recipient),
          lastError: (n.last_error as string | null) ?? null,
          createdAt: String(n.created_at),
        });
      }
    } else if (st === 'skipped_unconfigured') {
      notificationsSummary.skippedUnconfigured += 1;
    }
  }

  const allSessions = (impSessionsRes.data ?? []).map((row) =>
    mapSessionRow(row as Record<string, unknown>)
  );
  const activeImpersonations = allSessions.filter(
    (s) => s.status === 'active' && s.expiresAt > nowIso
  );

  const pub = getPublicEnvironment();
  const r2Configured = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim()
  );

  return NextResponse.json({
    superAdmin: {
      uid: authCheck.user.internalUserId,
      email: authCheck.user.email,
      displayName: authCheck.user.displayName,
    },
    counts: {
      schools: schoolIds.size,
      usersTotal: (profilesRes.data ?? []).length,
      usersByRole,
      usersByStatus,
      studentsTotal,
      admissionsTotal,
      billsTotal,
      classesTotal,
      staffRecordsTotal,
      activeImpersonations: activeImpersonations.length,
    },
    schools: (schoolsRes.data ?? []).map((s) => ({
      schoolId: String(s.school_id),
      schoolName: String(s.school_name),
      dbProvider: String(s.db_provider || 'postgres-rest'),
      storageBucket: String(s.storage_bucket || ''),
      updatedAt: String(s.updated_at || ''),
    })),
    activeImpersonations,
    recentImpersonationSessions: allSessions.slice(0, 20),
    recentImpersonationAudits: (impAuditRes.data ?? []).map((row) =>
      mapImpersonationAuditRow(row as Record<string, unknown>)
    ),
    recentAccountAudits: (accountAuditRes.data ?? []).map((a) => ({
      id: String(a.id),
      schoolId: String(a.school_id),
      actorUid: String(a.actor_uid),
      actorEmail: (a.actor_email as string | null) ?? null,
      targetUid: String(a.target_uid),
      targetEmail: (a.target_email as string | null) ?? null,
      action: String(a.action),
      previousValue: (a.previous_value as Record<string, unknown>) ?? {},
      newValue: (a.new_value as Record<string, unknown>) ?? {},
      createdAt: String(a.created_at),
    })),
    notificationsSummary,
    health: {
      dbOk: !schoolsRes.error && !profilesRes.error,
      dbPingMs,
      appEnv: pub.appEnv,
      backendProvider: pub.backendProvider,
      storageProvider: pub.storageProvider,
      storageConfigured:
        pub.storageProvider === 'cloudflare-r2'
          ? r2Configured
          : Boolean(pub.supabaseUrl),
      resendConfigured: Boolean(
        process.env.RESEND_API_KEY?.trim() && process.env.RESEND_FROM_EMAIL?.trim()
      ),
      fcmConfigured: Boolean(
        process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
          process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
      ),
      whatsappConfigured: Boolean(
        process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() &&
          process.env.WHATSAPP_ACCESS_TOKEN?.trim()
      ),
      razorpayConfigured: Boolean(
        process.env.RAZORPAY_KEY_ID?.trim() &&
          process.env.RAZORPAY_WEBHOOK_SECRET?.trim()
      ),
      cashfreeConfigured: Boolean(process.env.CASHFREE_APP_ID?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
    warnings,
  });
}
