import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { isSuperAdminRole } from '@/lib/auth/permissions';
import {
  getAdminNotificationPolicy,
  getServerSupabaseForUat,
  recordAccountAudit,
  resolveAuthorizedUser,
  verifyFirebaseBearerToken,
} from '@/lib/server/auth';
import { enqueueAndSendAdminNotification } from '@/lib/server/notifications';

interface SyncPayload {
  kind: 'profile' | 'activity';
  schoolId?: string;
  user?: {
    id?: string;
    displayName?: string | null;
    isSignIn?: boolean;
  };
  activity?: {
    eventType: string;
    moduleKey?: string;
    action: string;
    entityType: string;
    entityId?: string;
    reason?: string;
  };
}

export async function POST(request: Request) {
  const appEnv = resolveAppEnvironment();
  const body = (await request.json().catch(() => null)) as SyncPayload | null;

  if (!body || (body.kind !== 'profile' && body.kind !== 'activity')) {
    return NextResponse.json({ error: 'Invalid sync payload.' }, { status: 400 });
  }

  const schoolId = String(body.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  // Strict environment isolation: Production uses AWS Amplify Gen 3 PostgreSQL / DATABASE_URL
  // and NEVER touches Supabase. Only fall back to the legacy AppSync gate when no Postgres backend is active.
  if (
    appEnv === 'production' &&
    !process.env.AMPLIFY_BACKEND_URL?.trim() &&
    !process.env.DATABASE_URL?.trim()
  ) {
    const awsEndpoint = process.env.AWS_APPSYNC_ENDPOINT || process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT;
    if (!awsEndpoint) {
      return NextResponse.json(
        { ok: false, syncedTo: [], message: 'AWS Production backend is not configured yet.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: true, syncedTo: ['aws-amplify'], message: 'Queued for AWS Amplify Data mutation.' },
      { status: 202 }
    );
  }

  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) {
    // In local dev without Supabase service role configured, return honest local-only status
    if (appEnv === 'development' && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({
        ok: true,
        syncedTo: ['local'],
        message: 'Supabase server credentials not set in this environment; saved in active local DB.',
      });
    }
    return errorResponse!;
  }

  // Strictly verify identity from Bearer token — NEVER trust client-submitted user_id or role
  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) {
    return NextResponse.json(
      { ok: false, syncedTo: [], error: 'Valid Firebase ID token required for user sync.' },
      { status: 401 }
    );
  }

  const authorized = await resolveAuthorizedUser(supabase, verified, schoolId);
  const defaultSchoolId = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
  if (schoolId !== defaultSchoolId) {
    const { data: schoolRow, error: schoolErr } = await supabase
      .from('school_settings')
      .select('school_id')
      .eq('school_id', schoolId)
      .maybeSingle();
    if (schoolErr) {
      return NextResponse.json({ ok: false, error: schoolErr.message }, { status: 500 });
    }
    if (!schoolRow) {
      return NextResponse.json(
        { ok: false, syncedTo: [], error: `Unknown schoolId "${schoolId}".` },
        { status: 400 }
      );
    }
  }
  const now = new Date().toISOString();

  try {
    if (body.kind === 'profile') {
      const isSignIn = Boolean(body.user?.isSignIn ?? true);
      const displayName = (body.user?.displayName || verified.displayName || verified.email || 'User').slice(0, 120);

      // Check whether profile already existed before upsert
      const existingCheck = await supabase
        .from('user_profiles')
        .select('user_id, role, login_count')
        .eq('school_id', schoolId)
        .eq('user_id', authorized.internalUserId)
        .maybeSingle();

      const isFirstRegistration = !existingCheck.data;

      const rpcRes = await supabase.rpc('upsert_user_profile', {
        p_school_id: schoolId,
        p_user_id: authorized.internalUserId,
        p_email: verified.email ? verified.email.slice(0, 160) : null,
        p_display_name: displayName,
        p_email_verified: verified.emailVerified,
        p_role: authorized.role,
        p_auth_provider: authorized.provider,
        p_is_sign_in: isSignIn,
      });

      if (rpcRes.error) {
        return NextResponse.json(
          { ok: false, syncedTo: [], error: rpcRes.error.message },
          { status: 500 }
        );
      }

      // Mirror verified identity into multi-provider linking table (prevents duplicate accounts)
      await supabase
        .from('user_auth_identities')
        .upsert(
          {
            school_id: schoolId,
            user_id: authorized.internalUserId,
            provider: authorized.provider,
            provider_subject: verified.uid,
            email: verified.email ? verified.email.slice(0, 160) : null,
            email_verified: verified.emailVerified,
            last_used_at: now,
          },
          { onConflict: 'school_id,provider,provider_subject' }
        )
        .then(() => {});

      const rpcRole = String((rpcRes.data as { role?: string } | null)?.role || authorized.role);
      const resolvedRole = isSuperAdminRole(authorized.role) ? 'super_admin' : rpcRole;
      const resolvedApprovalStatus = isSuperAdminRole(resolvedRole)
        ? 'approved'
        : String((rpcRes.data as { approval_status?: string } | null)?.approval_status || authorized.approvalStatus);
      const resolvedProtectedAdmin = isSuperAdminRole(resolvedRole)
        ? true
        : Boolean((rpcRes.data as { is_protected_admin?: boolean } | null)?.is_protected_admin ?? authorized.isProtectedAdmin);

      const profileRecord = {
        id: authorized.internalUserId,
        schoolId,
        email: verified.email,
        displayName,
        emailVerified: verified.emailVerified,
        role: resolvedRole,
        approvalStatus: resolvedApprovalStatus,
        isProtectedAdmin: resolvedProtectedAdmin,
        isSuperAdmin: isSuperAdminRole(resolvedRole),
        authProvider: authorized.provider,
        loginCount: Number((rpcRes.data as { login_count?: number } | null)?.login_count ?? 1),
        lastLoginAt: now,
      };

      const erpRes = await supabase.from('erp_records').upsert(
        {
          school_id: schoolId,
          collection: 'users',
          id: profileRecord.id,
          data: profileRecord,
          updated_at: now,
        },
        { onConflict: 'school_id,collection,id' }
      );

      if (erpRes.error) {
        return NextResponse.json(
          { ok: false, syncedTo: [], error: erpRes.error.message },
          { status: 500 }
        );
      }

      // Record immutable account audit event (never stores tokens or passwords)
      await recordAccountAudit(supabase, {
        schoolId,
        actorUid: authorized.internalUserId,
        actorEmail: verified.email,
        targetUid: authorized.internalUserId,
        targetEmail: verified.email,
        action: isFirstRegistration ? 'user_created' : isSignIn ? 'login_succeeded' : 'identity_linked',
        newValue: {
          role: profileRecord.role,
          approvalStatus: profileRecord.approvalStatus,
          authProvider: authorized.provider,
        },
      });

      // Dispatch admin notification safely (NEVER breaks or rolls back sign-in!)
      let notifications: unknown[] = [];
      const policy = getAdminNotificationPolicy();
      const shouldNotify =
        isSignIn &&
        (isFirstRegistration || authorized.approvalStatus === 'pending_review' || policy === 'every_login') &&
        !authorized.isProtectedAdmin;

      if (shouldNotify) {
        const origin = new URL(request.url).origin;
        notifications = await enqueueAndSendAdminNotification(supabase, {
          schoolId,
          targetUid: authorized.internalUserId,
          eventType: isFirstRegistration ? 'first_authenticated' : 'login_succeeded',
          userName: displayName,
          userEmail: verified.email || 'Unavailable',
          authProvider: authorized.provider,
          role:
            profileRecord.approvalStatus === 'pending_review'
              ? 'Pending role assignment (Owner / Executive / Staff / Teacher / Parent)'
              : profileRecord.role,
          timestampIso: now,
          adminPortalUrl: `${origin}/?module=audit`,
          bucket: isFirstRegistration ? 'first' : now.slice(0, 13),
        }).catch(() => []);
      }

      return NextResponse.json({
        ok: true,
        syncedTo: ['supabase'],
        profile: profileRecord,
        notifications,
      });
    }

    // Activity / click / audit event sync — actor derived strictly from verified token
    if (authorized.approvalStatus !== 'approved') {
      return NextResponse.json(
        { ok: false, syncedTo: [], error: 'Approved account status is required to record activity.' },
        { status: 403 }
      );
    }

    const act = body.activity;
    if (!act?.action) {
      return NextResponse.json({ error: 'Missing activity action.' }, { status: 400 });
    }
    const id = `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const { error: actErr } = await supabase.from('user_activity_logs').insert({
      id,
      school_id: schoolId,
      actor_uid: authorized.internalUserId,
      actor_email: verified.email ? verified.email.slice(0, 160) : null,
      actor_name: (verified.displayName || verified.email || 'User').slice(0, 120),
      actor_role: authorized.role,
      auth_provider: authorized.provider,
      event_type: String(act.eventType || 'action').slice(0, 60),
      module_key: String(act.moduleKey || '').slice(0, 60),
      action: String(act.action).slice(0, 80),
      entity_type: String(act.entityType || 'app').slice(0, 60),
      entity_id: String(act.entityId || '').slice(0, 80),
      reason: String(act.reason || '').slice(0, 300),
    });

    if (actErr) {
      return NextResponse.json(
        { ok: false, syncedTo: [], error: actErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, id, syncedTo: ['supabase'] });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Sync failed' },
      { status: 500 }
    );
  }
}
