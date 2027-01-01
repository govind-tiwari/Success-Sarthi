import { NextResponse } from 'next/server';
import { DEFAULT_WEBSITE_CONFIG, INITIAL_SETTINGS } from '@/lib/seedData';
import { getServerSupabaseForUat, recordAccountAudit, requireSuperAdmin } from '@/lib/server/auth';
import { normalizeSchoolPhones, resolveSchoolLogoUrl } from '@/lib/server/publicMedia';

const SCHOOL_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,60}[a-z0-9]$/;

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const [settingsRes, profilesRes, erpRes, brandingRes] = await Promise.all([
    supabase
      .from('school_settings')
      .select('school_id, school_name, db_provider, storage_bucket, storage_public_base_url, cutoff_time, school_gstin, student_id_prefix, student_id_next_seq, student_id_padding, student_id_suffix, updated_at')
      .order('school_id', { ascending: true }),
    supabase
      .from('user_profiles')
      .select('school_id, role, approval_status'),
    supabase
      .from('erp_records')
      .select('school_id, collection')
      .in('collection', ['students', 'classes', 'staff']),
    supabase
      .from('erp_records')
      .select('school_id, data, updated_at')
      .eq('collection', 'settings')
      .eq('id', 'branding'),
  ]);

  const userCounts = new Map<string, { total: number; active: number; owners: number }>();
  for (const p of profilesRes.data ?? []) {
    const sid = String(p.school_id);
    const entry = userCounts.get(sid) ?? { total: 0, active: 0, owners: 0 };
    entry.total += 1;
    if (p.approval_status === 'approved') entry.active += 1;
    if (p.role === 'owner' || p.role === 'admin') entry.owners += 1;
    userCounts.set(sid, entry);
  }

  const erpCounts = new Map<string, { students: number; classes: number; staff: number }>();
  for (const r of erpRes.data ?? []) {
    const sid = String(r.school_id);
    const entry = erpCounts.get(sid) ?? { students: 0, classes: 0, staff: 0 };
    if (r.collection === 'students') entry.students += 1;
    else if (r.collection === 'classes') entry.classes += 1;
    else if (r.collection === 'staff') entry.staff += 1;
    erpCounts.set(sid, entry);
  }

  const brandingBySchool = new Map<string, Record<string, unknown>>();
  const brandingRevisionBySchool = new Map<string, string>();
  for (const b of brandingRes.data ?? []) {
    brandingBySchool.set(String(b.school_id), (b.data as Record<string, unknown>) ?? {});
    const rev = (b as { updated_at?: string }).updated_at;
    if (rev) brandingRevisionBySchool.set(String(b.school_id), rev);
  }

  const settingsBySchool = new Map<string, Record<string, unknown>>();
  for (const s of settingsRes.data ?? []) {
    settingsBySchool.set(String(s.school_id), s as Record<string, unknown>);
  }

  const allSchoolIds = new Set<string>([
    ...settingsBySchool.keys(),
    ...userCounts.keys(),
    ...erpCounts.keys(),
  ]);

  const schools = await Promise.all(
    Array.from(allSchoolIds)
      .sort()
      .map(async (schoolId) => {
      const s = settingsBySchool.get(schoolId);
      const b = brandingBySchool.get(schoolId);
      const u = userCounts.get(schoolId) ?? { total: 0, active: 0, owners: 0 };
      const e = erpCounts.get(schoolId) ?? { students: 0, classes: 0, staff: 0 };
      return {
        schoolId,
        schoolName: String(s?.school_name || (schoolId === 'success-sarthi' ? INITIAL_SETTINGS.schoolName : schoolId)),
        dbProvider: String(s?.db_provider || 'postgres-rest'),
        r2BucketName: String(s?.storage_bucket || INITIAL_SETTINGS.r2BucketName),
        cutoffTime: String(s?.cutoff_time || INITIAL_SETTINGS.cutoffTime),
        studentIdPrefix: String(s?.student_id_prefix || INITIAL_SETTINGS.studentIdPrefix),
        schoolEmail: typeof b?.schoolEmail === 'string' ? b.schoolEmail : '',
        schoolPhone: normalizeSchoolPhones(b?.schoolPhones, b?.schoolPhone)[0] ?? '',
        schoolPhones: normalizeSchoolPhones(b?.schoolPhones, b?.schoolPhone),
        schoolAddress: typeof b?.schoolAddress === 'string' ? b.schoolAddress : '',
        academicSession: typeof b?.academicSession === 'string' ? b.academicSession : '2026–27',
        usersCount: u.total,
        activeUsersCount: u.active,
        ownersCount: u.owners,
        studentsCount: e.students,
        classesCount: e.classes,
        staffCount: e.staff,
        hasSettingsRow: Boolean(s),
        updatedAt: s?.updated_at ? String(s.updated_at) : null,
        ...(await resolveSchoolLogoUrl({
          schoolLogoUrl: typeof b?.schoolLogoUrl === 'string' ? b.schoolLogoUrl : '',
          schoolLogoKey: typeof b?.schoolLogoKey === 'string' ? b.schoolLogoKey : '',
          settingsRevision: brandingRevisionBySchool.get(schoolId) ?? '',
        })),
        settingsRevision: brandingRevisionBySchool.get(schoolId) ?? '',
      };
      })
  );

  return NextResponse.json({
    schools,
    warnings: [
      settingsRes.error?.message,
      profilesRes.error?.message,
      erpRes.error?.message,
      brandingRes.error?.message,
    ].filter(Boolean),
  });
}

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    schoolName?: string;
    schoolEmail?: string;
    schoolPhone?: string;
    schoolPhones?: string[];
    schoolAddress?: string;
    cutoffTime?: string;
    studentIdPrefix?: string;
    academicSession?: string;
  } | null;

  const schoolId = String(body?.schoolId || '').trim().toLowerCase();
  const schoolName = String(body?.schoolName || '').trim().slice(0, 120);

  if (!SCHOOL_SLUG_RE.test(schoolId)) {
    return NextResponse.json(
      {
        error:
          'schoolId must be 3-62 lowercase characters containing only a-z, 0-9, and hyphens (e.g. green-valley-academy).',
      },
      { status: 400 }
    );
  }
  if (schoolName.length < 2) {
    return NextResponse.json(
      { error: 'schoolName must be at least 2 characters.' },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from('school_settings')
    .select('school_id')
    .eq('school_id', schoolId)
    .maybeSingle();

  if (existing) {
    return NextResponse.json(
      { error: `School tenant "${schoolId}" already exists.` },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const studentIdPrefix =
    String(body?.studentIdPrefix || '').trim().slice(0, 24) ||
    `${schoolId.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'S')}-2026-`;
  const cutoffTime = String(body?.cutoffTime || '08:30').trim().slice(0, 16);

  const brandingPayload = {
    schoolTagline: 'Empowering learners with modern attendance & academics',
    academicSession: String(body?.academicSession || '2026–27').trim().slice(0, 40),
    heroBadgeText: 'Admissions Open',
    schoolAddress: String(body?.schoolAddress || '').trim().slice(0, 200),
    schoolPhone: normalizeSchoolPhones(body?.schoolPhones, body?.schoolPhone)[0] ?? '',
    schoolPhones: normalizeSchoolPhones(body?.schoolPhones, body?.schoolPhone),
    schoolEmail: String(body?.schoolEmail || '').trim().slice(0, 120),
    showTopperBanner: true,
    sectionsEnabled: true,
    hasCoaching: false,
    websiteConfig: {
      ...DEFAULT_WEBSITE_CONFIG,
      updatedAt: now,
      updatedBy: authCheck.user.displayName || authCheck.user.email || 'Super Admin',
    },
  };

  const [{ error: settingsErr }, { error: brandingErr }] = await Promise.all([
    supabase.from('school_settings').insert({
      school_id: schoolId,
      school_name: schoolName,
      db_provider: 'postgres-rest',
      storage_bucket: process.env.R2_BUCKET_NAME || INITIAL_SETTINGS.r2BucketName,
      storage_public_base_url: process.env.R2_PUBLIC_BASE_URL || '',
      cutoff_time: cutoffTime,
      school_gstin: '',
      student_id_prefix: studentIdPrefix,
      student_id_next_seq: 1,
      student_id_padding: 3,
      student_id_suffix: '',
    }),
    supabase.from('erp_records').upsert(
      {
        school_id: schoolId,
        collection: 'settings',
        id: 'branding',
        data: brandingPayload,
        updated_at: now,
      },
      { onConflict: 'school_id,collection,id' }
    ),
  ]);

  if (settingsErr) {
    return NextResponse.json({ error: settingsErr.message }, { status: 500 });
  }
  if (brandingErr) {
    return NextResponse.json({ error: brandingErr.message }, { status: 500 });
  }

  await recordAccountAudit(supabase, {
    schoolId,
    actorUid: authCheck.user.internalUserId,
    actorEmail: authCheck.user.email,
    targetUid: schoolId,
    targetEmail: brandingPayload.schoolEmail || null,
    action: 'admin_action',
    newValue: {
      event: 'school_created',
      schoolId,
      schoolName,
      studentIdPrefix,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      school: {
        schoolId,
        schoolName,
        dbProvider: 'postgres-rest',
        cutoffTime,
        studentIdPrefix,
        schoolEmail: brandingPayload.schoolEmail,
        schoolPhone: brandingPayload.schoolPhone,
        schoolPhones: brandingPayload.schoolPhones,
        schoolAddress: brandingPayload.schoolAddress,
        academicSession: brandingPayload.academicSession,
        usersCount: 0,
        activeUsersCount: 0,
        ownersCount: 0,
        studentsCount: 0,
        classesCount: 0,
        staffCount: 0,
        hasSettingsRow: true,
        updatedAt: now,
      },
    },
    { status: 201 }
  );
}
