import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import firebaseConfig from '../../../../../firebase-applet-config.json';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { formatStudentId } from '@/lib/erpHelpers';
import {
  INITIAL_ACADEMICS,
  INITIAL_ADMISSIONS,
  INITIAL_ATTENDANCE,
  INITIAL_AUDIT,
  INITIAL_BILLS,
  INITIAL_CLASSES,
  INITIAL_CONTENT,
  INITIAL_HOLIDAYS,
  INITIAL_INVENTORY,
  INITIAL_NOTICES,
  INITIAL_READERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF,
  INITIAL_STUDENTS,
} from '@/lib/seedData';
import type { AdmissionRecord, ErpCollectionKey, PublicContentItem, SchoolSettings } from '@/types/erp';

const ALLOWED_COLLECTIONS = new Set<string>([
  'settings',
  'content',
  'classes',
  'students',
  'staff',
  'admissions',
  'readers',
  'attendance',
  'inventory',
  'bills',
  'notices',
  'academics',
  'holidays',
  'audit_logs',
  'users',
]);

interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(request: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !firebaseConfig?.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    } | null;
    const u = data?.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: u.localId,
      email: u.email ?? null,
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

function getUatSupabaseClient() {
  const appEnv = resolveAppEnvironment();
  if (appEnv === 'production') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Supabase UAT ERP route is strictly disabled in Production.' },
        { status: 403 }
      ),
    };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      errorResponse: NextResponse.json(
        {
          error:
            'Supabase server credentials (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) are not configured on this server.',
        },
        { status: 503 }
      ),
    };
  }

  return {
    supabase: createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

function mapSettingsRow(schoolId: string, data: Record<string, unknown> | null): SchoolSettings {
  if (!data) return { ...INITIAL_SETTINGS, schoolId };
  return {
    schoolId: String(data.school_id ?? schoolId),
    schoolName: String(data.school_name ?? INITIAL_SETTINGS.schoolName),
    dbProvider: (data.db_provider as SchoolSettings['dbProvider']) || 'postgres-rest',
    r2BucketName: String(data.storage_bucket ?? INITIAL_SETTINGS.r2BucketName),
    r2PublicBaseUrl: String(data.storage_public_base_url ?? INITIAL_SETTINGS.r2PublicBaseUrl),
    cutoffTime: String(data.cutoff_time ?? INITIAL_SETTINGS.cutoffTime),
    schoolGstin: String(data.school_gstin ?? INITIAL_SETTINGS.schoolGstin),
    studentIdPrefix: String(data.student_id_prefix ?? INITIAL_SETTINGS.studentIdPrefix),
    studentIdNextSeq: Number(data.student_id_next_seq ?? INITIAL_SETTINGS.studentIdNextSeq),
    studentIdPadding: Number(data.student_id_padding ?? INITIAL_SETTINGS.studentIdPadding),
    studentIdSuffix: String(data.student_id_suffix ?? INITIAL_SETTINGS.studentIdSuffix),
  };
}

export async function GET(request: Request) {
  const { supabase, errorResponse } = getUatSupabaseClient();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const collection = searchParams.get('collection');

  // Public visible content does not require auth
  if (collection === 'content') {
    const { data, error } = await supabase
      .from('school_content')
      .select('id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at')
      .eq('school_id', schoolId)
      .eq('visible', true)
      .order('sort_order', { ascending: true })
      .limit(30);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const items = (data ?? []).map((row) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      section: String(row.section).toLowerCase() as PublicContentItem['section'],
      title: String(row.title ?? ''),
      subtitle: String(row.subtitle ?? ''),
      category: String(row.category ?? ''),
      mediaUrl: String(row.media_url ?? ''),
      r2Key: row.storage_key ? String(row.storage_key) : undefined,
      visible: Boolean(row.visible),
      sortOrder: Number(row.sort_order ?? 0),
      consentVerified: Boolean(row.consent_verified ?? false),
      updatedAt: String(row.updated_at ?? new Date().toISOString()).slice(0, 10),
    }));
    return NextResponse.json({ items });
  }

  // Full ERP snapshot / settings read
  const { data: settingsRow } = await supabase
    .from('school_settings')
    .select('*')
    .eq('school_id', schoolId)
    .maybeSingle();

  const settings = mapSettingsRow(schoolId, settingsRow as Record<string, unknown> | null);

  if (collection === 'settings') {
    return NextResponse.json({ settings });
  }

  const verifiedUser = await verifyFirebaseBearerToken(request);
  const { data: rows, error } = await supabase
    .from('erp_records')
    .select('collection, id, data')
    .eq('school_id', schoolId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const grouped: Record<string, unknown[]> = {};
  for (const r of rows ?? []) {
    const key = String(r.collection);
    // Without a verified Firebase ID token, only expose public campus content
    if (!verifiedUser && key !== 'content') continue;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(r.data);
  }

  const pick = <T>(key: ErpCollectionKey, fallback: T[]): T[] => {
    const list = grouped[key];
    return Array.isArray(list) && list.length > 0 ? (list as T[]) : fallback;
  };

  return NextResponse.json({
    authenticated: Boolean(verifiedUser),
    settings,
    content: pick('content', INITIAL_CONTENT),
    classes: verifiedUser ? pick('classes', INITIAL_CLASSES) : INITIAL_CLASSES,
    students: verifiedUser ? pick('students', INITIAL_STUDENTS) : INITIAL_STUDENTS,
    staff: verifiedUser ? pick('staff', INITIAL_STAFF) : INITIAL_STAFF,
    admissions: verifiedUser ? pick('admissions', INITIAL_ADMISSIONS) : INITIAL_ADMISSIONS,
    readers: verifiedUser ? pick('readers', INITIAL_READERS) : INITIAL_READERS,
    attendance: verifiedUser ? pick('attendance', INITIAL_ATTENDANCE) : INITIAL_ATTENDANCE,
    inventory: verifiedUser ? pick('inventory', INITIAL_INVENTORY) : INITIAL_INVENTORY,
    bills: verifiedUser ? pick('bills', INITIAL_BILLS) : INITIAL_BILLS,
    notices: verifiedUser ? pick('notices', INITIAL_NOTICES) : INITIAL_NOTICES,
    academics: verifiedUser ? pick('academics', INITIAL_ACADEMICS) : INITIAL_ACADEMICS,
    holidays: verifiedUser ? pick('holidays', INITIAL_HOLIDAYS) : INITIAL_HOLIDAYS,
    audit_logs: verifiedUser ? pick('audit_logs', INITIAL_AUDIT) : INITIAL_AUDIT,
    users: verifiedUser ? pick('users', []) : [],
  });
}

export async function PUT(request: Request) {
  const { supabase, errorResponse } = getUatSupabaseClient();
  if (errorResponse || !supabase) return errorResponse!;

  const verifiedUser = await verifyFirebaseBearerToken(request);
  if (!verifiedUser) {
    return NextResponse.json(
      { error: 'Please sign in with Firebase Google Auth to save changes to Supabase.' },
      { status: 401 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    collection?: string;
    settings?: SchoolSettings;
    records?: ({ id: string } & Record<string, unknown>)[];
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  if (body?.collection === 'settings' && body.settings) {
    const s = body.settings;
    const { error } = await supabase.from('school_settings').upsert({
      school_id: schoolId,
      school_name: String(s.schoolName || 'Success Sarthi').trim().slice(0, 120),
      db_provider: s.dbProvider || 'postgres-rest',
      storage_bucket: String(s.r2BucketName || 'success-sarthi-media').trim().slice(0, 80),
      storage_public_base_url: String(s.r2PublicBaseUrl || '').trim().slice(0, 240),
      cutoff_time: String(s.cutoffTime || '08:30').trim().slice(0, 16),
      school_gstin: String(s.schoolGstin || '').trim().slice(0, 30),
      student_id_prefix: String(s.studentIdPrefix || 'SS-2026-').trim().slice(0, 24),
      student_id_next_seq: Math.max(1, Math.floor(Number(s.studentIdNextSeq) || 1)),
      student_id_padding: Math.min(8, Math.max(1, Math.floor(Number(s.studentIdPadding) || 3))),
      student_id_suffix: String(s.studentIdSuffix || '').trim().slice(0, 16),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (!body?.collection || !ALLOWED_COLLECTIONS.has(body.collection) || !Array.isArray(body.records)) {
    return NextResponse.json({ error: 'Invalid ERP upsert payload.' }, { status: 400 });
  }
  if (!body.records.length) {
    return NextResponse.json({ ok: true, count: 0 });
  }

  const now = new Date().toISOString();
  const payloadRows = body.records.map((rec) => ({
    school_id: schoolId,
    collection: body.collection,
    id: String(rec.id),
    data: rec,
    updated_at: now,
  }));
  const { error } = await supabase
    .from('erp_records')
    .upsert(payloadRows, { onConflict: 'school_id,collection,id' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (body.collection === 'content') {
    const cmsRows = (body.records as unknown as PublicContentItem[]).map((item) => ({
      id: item.id,
      school_id: schoolId,
      section: item.section.toLowerCase(),
      title: item.title,
      subtitle: item.subtitle,
      category: item.category,
      media_url: item.mediaUrl,
      storage_key: item.r2Key ?? null,
      visible: item.visible,
      sort_order: item.sortOrder,
      consent_verified: Boolean(item.consentVerified),
      updated_at: now,
    }));
    await supabase.from('school_content').upsert(cmsRows);
  } else if (body.collection === 'admissions') {
    for (const adm of body.records as unknown as AdmissionRecord[]) {
      await supabase.from('admission_enquiries').upsert({
        id: adm.id,
        school_id: schoolId,
        applicant_name: adm.applicantName,
        target_class: adm.targetClass,
        guardian_name: adm.guardianName,
        phone: adm.phone,
        email: adm.email,
        notes: adm.notes,
        document_key: adm.documentKey ?? null,
        status: adm.status,
      });
    }
  }

  return NextResponse.json({ ok: true, count: body.records.length });
}

export async function POST(request: Request) {
  const { supabase, errorResponse } = getUatSupabaseClient();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    schoolId?: string;
    enquiry?: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>;
    audit?: {
      actorUid?: string;
      actorName?: string;
      actorRole?: string;
      action?: string;
      entityType?: string;
      entityId?: string;
      reason?: string;
    };
    currentSettings?: SchoolSettings;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  // Public admission enquiry submission (mirrors public_insert_admission RLS policy)
  if (body?.action === 'submitAdmission' && body.enquiry) {
    const e = body.enquiry;
    const id = `adm_${Date.now()}`;
    const createdAt = new Date().toISOString().slice(0, 10);
    const { error } = await supabase.from('admission_enquiries').insert({
      id,
      school_id: schoolId,
      applicant_name: String(e.applicantName || '').trim().slice(0, 120),
      target_class: String(e.targetClass || '').trim().slice(0, 40),
      guardian_name: String(e.guardianName || '').trim().slice(0, 120),
      phone: String(e.phone || '').trim().slice(0, 20),
      email: String(e.email || '').trim().slice(0, 160),
      notes: String(e.notes || '').trim().slice(0, 600),
      document_key: e.documentKey ? String(e.documentKey).slice(0, 240) : null,
      status: 'pending',
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await supabase.from('erp_records').upsert(
      {
        school_id: schoolId,
        collection: 'admissions',
        id,
        data: { ...e, id, schoolId, status: 'pending', createdAt },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'school_id,collection,id' }
    );
    return NextResponse.json({ ok: true, id, storedIn: 'Supabase PostgreSQL (UAT)' });
  }

  const verifiedUser = await verifyFirebaseBearerToken(request);
  if (!verifiedUser) {
    return NextResponse.json(
      { error: 'Please sign in with Firebase Google Auth to perform this operation.' },
      { status: 401 }
    );
  }

  if (body?.action === 'appendAudit' && body.audit) {
    const a = body.audit;
    const id = `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();
    const { error } = await supabase.from('audit_logs').insert({
      id,
      school_id: schoolId,
      actor_uid: verifiedUser.uid,
      actor_name: String(a.actorName || verifiedUser.email || 'Admin').slice(0, 120),
      actor_role: String(a.actorRole || 'staff').slice(0, 40),
      action: String(a.action || 'ACTION').slice(0, 80),
      entity_type: String(a.entityType || 'app').slice(0, 60),
      entity_id: String(a.entityId || '').slice(0, 80),
      reason: String(a.reason || '').slice(0, 300),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await supabase.from('erp_records').upsert(
      {
        school_id: schoolId,
        collection: 'audit_logs',
        id,
        data: {
          id,
          actorName: a.actorName || verifiedUser.email || 'Admin',
          actorRole: a.actorRole || 'staff',
          action: a.action || 'ACTION',
          entityType: a.entityType || 'app',
          entityId: a.entityId || '',
          reason: a.reason || '',
          createdAt: now.slice(0, 16).replace('T', ' '),
        },
        updated_at: now,
      },
      { onConflict: 'school_id,collection,id' }
    );
    return NextResponse.json({ ok: true, id });
  }

  if (body?.action === 'allocateStudentId') {
    const rpc = await supabase.rpc('next_student_id', { p_school_id: schoolId });
    if (!rpc.error && typeof rpc.data === 'string' && rpc.data.trim()) {
      const { data: settingsRow } = await supabase
        .from('school_settings')
        .select('student_id_next_seq')
        .eq('school_id', schoolId)
        .maybeSingle();
      return NextResponse.json({
        studentId: rpc.data,
        nextSeq: Number(settingsRow?.student_id_next_seq ?? 1),
      });
    }

    const cfg = body.currentSettings ?? mapSettingsRow(schoolId, null);
    const seq = Math.max(1, Math.floor(Number(cfg.studentIdNextSeq) || 1));
    const studentId = formatStudentId(cfg, seq);
    const nextSeq = seq + 1;
    await supabase.from('school_settings').upsert({
      school_id: schoolId,
      school_name: cfg.schoolName || 'Success Sarthi',
      student_id_prefix: cfg.studentIdPrefix,
      student_id_next_seq: nextSeq,
      student_id_padding: cfg.studentIdPadding,
      student_id_suffix: cfg.studentIdSuffix,
    });
    return NextResponse.json({ studentId, nextSeq });
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}

export async function DELETE(request: Request) {
  const { supabase, errorResponse } = getUatSupabaseClient();
  if (errorResponse || !supabase) return errorResponse!;

  const verifiedUser = await verifyFirebaseBearerToken(request);
  if (!verifiedUser) {
    return NextResponse.json(
      { error: 'Please sign in with Firebase Google Auth to delete records.' },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const collection = searchParams.get('collection');
  const id = searchParams.get('id');
  if (!collection || !ALLOWED_COLLECTIONS.has(collection) || !id) {
    return NextResponse.json({ error: 'Missing or invalid collection/id.' }, { status: 400 });
  }

  const { error } = await supabase
    .from('erp_records')
    .delete()
    .eq('school_id', schoolId)
    .eq('collection', collection)
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (collection === 'content') {
    await supabase.from('school_content').delete().eq('school_id', schoolId).eq('id', id);
  } else if (collection === 'admissions') {
    await supabase.from('admission_enquiries').delete().eq('school_id', schoolId).eq('id', id);
  }

  return NextResponse.json({ ok: true, id });
}
