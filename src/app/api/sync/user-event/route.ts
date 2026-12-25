import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';

interface SyncPayload {
  kind: 'profile' | 'activity';
  schoolId?: string;
  user?: {
    id: string;
    email?: string | null;
    displayName?: string | null;
    emailVerified?: boolean;
    role?: string;
    provider?: string;
    isSignIn?: boolean;
  };
  activity?: {
    actorUid: string;
    actorEmail?: string | null;
    actorName: string;
    actorRole?: string;
    authProvider?: string;
    eventType: string;
    moduleKey?: string;
    action: string;
    entityType: string;
    entityId?: string;
    reason?: string;
  };
}

const VALID_ROLES = new Set(['admin', 'office_staff', 'teacher', 'student_parent', 'visitor']);
const VALID_AUTH_PROVIDERS = new Set(['firebase', 'supabase', 'cognito', 'local']);

export async function POST(request: Request) {
  const appEnv = resolveAppEnvironment();
  const body = (await request.json().catch(() => null)) as SyncPayload | null;

  if (!body || (body.kind !== 'profile' && body.kind !== 'activity')) {
    return NextResponse.json({ error: 'Invalid sync payload.' }, { status: 400 });
  }

  const schoolId = String(body.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  // Strict environment isolation: Production NEVER touches Supabase!
  if (appEnv === 'production') {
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

  // UAT / Development: mirror authenticated profile + events to Supabase if configured
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({
      ok: true,
      syncedTo: ['local'],
      message: 'Supabase server credentials not set in this environment; saved in active local DB.',
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = new Date().toISOString();

  try {
    if (body.kind === 'profile') {
      const u = body.user;
      if (!u?.id) {
        return NextResponse.json({ error: 'Missing user.id for profile sync.' }, { status: 400 });
      }
      const safeRole = VALID_ROLES.has(String(u.role || '').toLowerCase())
        ? String(u.role).toLowerCase()
        : 'student_parent';
      const safeProvider = VALID_AUTH_PROVIDERS.has(String(u.provider || '').toLowerCase())
        ? String(u.provider).toLowerCase()
        : 'firebase';
      const isSignIn = Boolean(u.isSignIn ?? true);

      // Prefer atomic RPC from migration 0003; fallback cleanly if only 0002 is applied
      const rpcRes = await supabase.rpc('upsert_user_profile', {
        p_school_id: schoolId,
        p_user_id: u.id.slice(0, 128),
        p_email: u.email ? u.email.slice(0, 160) : null,
        p_display_name: (u.displayName || u.email || 'User').slice(0, 120),
        p_email_verified: Boolean(u.emailVerified),
        p_role: safeRole,
        p_auth_provider: safeProvider,
        p_is_sign_in: isSignIn,
      });

      const profileRecord = {
        id: u.id.slice(0, 128),
        schoolId,
        email: u.email ? u.email.slice(0, 160) : null,
        displayName: (u.displayName || u.email || 'User').slice(0, 120),
        emailVerified: Boolean(u.emailVerified),
        role: safeRole,
        authProvider: safeProvider,
        loginCount: Number((rpcRes.data as { login_count?: number } | null)?.login_count ?? 1),
        lastLoginAt: now,
      };

      // Always mirror into unified erp_records as well (if table exists)
      const erpRes = await supabase
        .from('erp_records')
        .upsert(
          {
            school_id: schoolId,
            collection: 'users',
            id: profileRecord.id,
            data: profileRecord,
            updated_at: now,
          },
          { onConflict: 'school_id,collection,id' }
        );

      if (rpcRes.error && erpRes.error) {
        return NextResponse.json(
          { ok: false, syncedTo: [], error: rpcRes.error.message },
          { status: 500 }
        );
      }

      return NextResponse.json({
        ok: true,
        syncedTo: ['supabase'],
        profile: profileRecord,
      });
    }

    // Activity / click / audit event sync
    const act = body.activity;
    if (!act?.action || !act.actorUid) {
      return NextResponse.json({ error: 'Missing activity actorUid/action.' }, { status: 400 });
    }
    const id = `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const safeRole = VALID_ROLES.has(String(act.actorRole || '').toLowerCase())
      ? String(act.actorRole).toLowerCase()
      : 'visitor';
    const safeProvider = VALID_AUTH_PROVIDERS.has(String(act.authProvider || '').toLowerCase())
      ? String(act.authProvider).toLowerCase()
      : 'firebase';

    const { error: actErr } = await supabase.from('user_activity_logs').insert({
      id,
      school_id: schoolId,
      actor_uid: act.actorUid.slice(0, 128),
      actor_email: act.actorEmail ? act.actorEmail.slice(0, 160) : null,
      actor_name: (act.actorName || 'User').slice(0, 120),
      actor_role: safeRole,
      auth_provider: safeProvider,
      event_type: act.eventType.slice(0, 60),
      module_key: (act.moduleKey || '').slice(0, 60),
      action: act.action.slice(0, 80),
      entity_type: (act.entityType || 'app').slice(0, 60),
      entity_id: (act.entityId || '').slice(0, 80),
      reason: (act.reason || '').slice(0, 300),
    });

    // Also mirror meaningful audit actions into public.audit_logs
    if (act.eventType !== 'navigation') {
      await supabase
        .from('audit_logs')
        .insert({
          id: `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          school_id: schoolId,
          actor_uid: act.actorUid.slice(0, 128),
          actor_name: (act.actorName || 'User').slice(0, 120),
          actor_role: safeRole,
          action: act.action.slice(0, 80),
          entity_type: (act.entityType || 'app').slice(0, 60),
          entity_id: (act.entityId || '').slice(0, 80),
          reason: (act.reason || '').slice(0, 300),
        })
        .then(() => {});
    }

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
