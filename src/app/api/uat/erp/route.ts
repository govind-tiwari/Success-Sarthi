import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { computeToppers, formatCoachingId, normalizeEnrollmentType, normalizeNfcUid } from '@/lib/erpHelpers';
import { canReadAdminConsole, canWriteCollection } from '@/lib/auth/permissions';
import {
  getServerSupabaseForUat,
  requireAdmin,
  requireStaffOrAdmin,
  resolveAuthorizedUser,
  verifyFirebaseBearerToken,
} from '@/lib/server/auth';
import { ensureStudentCredentialInSupabase } from '@/lib/server/studentAuth';
import {
  notifyAdmissionSubmitted,
  notifyErpCollectionMutation,
  notifySettingsUpdated,
} from '@/lib/server/notificationTriggers';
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
import type { AdmissionRecord, ErpCollectionKey, PublicContentItem, SchoolSettings, StudentRecord } from '@/types/erp';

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
]);

function mapSettingsRow(
  schoolId: string,
  data: Record<string, unknown> | null,
  brandingData?: Partial<SchoolSettings> | null
): SchoolSettings {
  const base: SchoolSettings = !data
    ? { ...INITIAL_SETTINGS, schoolId }
    : {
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
  return {
    ...base,
    schoolTagline: brandingData?.schoolTagline ?? base.schoolTagline,
    academicSession: brandingData?.academicSession ?? base.academicSession ?? '2026–27',
    heroBadgeText: brandingData?.heroBadgeText ?? base.heroBadgeText,
    schoolAddress: brandingData?.schoolAddress ?? base.schoolAddress,
    schoolPhone: brandingData?.schoolPhone ?? base.schoolPhone,
    schoolEmail: brandingData?.schoolEmail ?? base.schoolEmail,
    schoolLogoUrl: brandingData?.schoolLogoUrl ?? base.schoolLogoUrl,
    showTopperBanner: brandingData?.showTopperBanner ?? true,
    featuredTopperStudentId: brandingData?.featuredTopperStudentId ?? '',
    libraryCountDisplay: brandingData?.libraryCountDisplay ?? '6,400+',
    sectionsEnabled: brandingData?.sectionsEnabled !== false && base.sectionsEnabled !== false,
    hasCoaching: Boolean(brandingData?.hasCoaching ?? base.hasCoaching ?? false),
    coachingIdPrefix: String(brandingData?.coachingIdPrefix ?? base.coachingIdPrefix ?? 'SC-2026-'),
    coachingIdNextSeq: Math.max(1, Math.floor(Number(brandingData?.coachingIdNextSeq ?? base.coachingIdNextSeq ?? 1))),
    coachingIdPadding: Math.min(8, Math.max(1, Math.floor(Number(brandingData?.coachingIdPadding ?? base.coachingIdPadding ?? 3)))),
    coachingIdSuffix: String(brandingData?.coachingIdSuffix ?? base.coachingIdSuffix ?? ''),
  };
}

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const collection = searchParams.get('collection');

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

  const [{ data: settingsRow }, { data: brandingRow }] = await Promise.all([
    supabase.from('school_settings').select('*').eq('school_id', schoolId).maybeSingle(),
    supabase
      .from('erp_records')
      .select('data')
      .eq('school_id', schoolId)
      .eq('collection', 'settings')
      .eq('id', 'branding')
      .maybeSingle(),
  ]);

  const settings = mapSettingsRow(
    schoolId,
    settingsRow as Record<string, unknown> | null,
    brandingRow?.data as Partial<SchoolSettings> | null
  );

  if (collection === 'settings') {
    return NextResponse.json({ settings });
  }

  if (collection === 'public_overview') {
    const [{ data: contentRows }, { data: studentRows }, { data: classRows }] = await Promise.all([
      supabase
        .from('school_content')
        .select('id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at')
        .eq('school_id', schoolId)
        .eq('visible', true)
        .order('sort_order', { ascending: true })
        .limit(40),
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'students'),
      supabase
        .from('erp_records')
        .select('id')
        .eq('school_id', schoolId)
        .eq('collection', 'classes'),
    ]);
    const items = (contentRows ?? []).map((row) => ({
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
    const rawStudents = ((studentRows ?? []).map((r) => r.data) as StudentRecord[]);
    const toppers = settings.showTopperBanner === false
      ? { overall: null, byClass: [] }
      : computeToppers(rawStudents.length > 0 ? rawStudents : INITIAL_STUDENTS, {
          featuredTopperStudentId: settings.featuredTopperStudentId,
          publicOnly: true,
          sectionsEnabled: settings.sectionsEnabled !== false,
        });
    return NextResponse.json({
      settings,
      items: items.length > 0 ? items : INITIAL_CONTENT.filter((c) => c.visible),
      toppers,
      studentCount: rawStudents.length > 0 ? rawStudents.length : INITIAL_STUDENTS.length,
      classCount: (classRows?.length ?? 0) > 0 ? (classRows?.length ?? 0) : INITIAL_CLASSES.length,
    });
  }

  const verified = await verifyFirebaseBearerToken(request);
  const authorized = verified ? await resolveAuthorizedUser(supabase, verified, schoolId) : null;
  const isApproved =
    Boolean(authorized) &&
    authorized?.approvalStatus !== 'pending_review' &&
    authorized?.approvalStatus !== 'suspended';
  const canSeeAdminConsole = Boolean(
    authorized && canReadAdminConsole(authorized.role, authorized.approvalStatus)
  );

  let recordsQuery = supabase
    .from('erp_records')
    .select('collection, id, data')
    .eq('school_id', schoolId);
  if (!isApproved) {
    recordsQuery = recordsQuery.eq('collection', 'content');
  }
  const { data: rows, error } = await recordsQuery;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const grouped: Record<string, unknown[]> = {};
  for (const r of rows ?? []) {
    const key = String(r.collection);
    if (!isApproved && key !== 'content') continue;
    if (key === 'users' && !canSeeAdminConsole) continue;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(r.data);
  }

  const pick = <T>(key: ErpCollectionKey, fallback: T[]): T[] => {
    const list = grouped[key];
    return Array.isArray(list) && list.length > 0 ? (list as T[]) : fallback;
  };

  return NextResponse.json({
    authenticated: Boolean(authorized),
    role: authorized?.role ?? 'visitor',
    approvalStatus: authorized?.approvalStatus ?? 'pending_review',
    settings,
    content: pick('content', INITIAL_CONTENT),
    classes: isApproved ? pick('classes', INITIAL_CLASSES) : INITIAL_CLASSES,
    students: isApproved ? pick('students', INITIAL_STUDENTS) : INITIAL_STUDENTS,
    staff: isApproved ? pick('staff', INITIAL_STAFF) : INITIAL_STAFF,
    admissions: isApproved ? pick('admissions', INITIAL_ADMISSIONS) : INITIAL_ADMISSIONS,
    readers: isApproved ? pick('readers', INITIAL_READERS) : INITIAL_READERS,
    attendance: isApproved ? pick('attendance', INITIAL_ATTENDANCE) : INITIAL_ATTENDANCE,
    inventory: isApproved ? pick('inventory', INITIAL_INVENTORY) : INITIAL_INVENTORY,
    bills: isApproved ? pick('bills', INITIAL_BILLS) : INITIAL_BILLS,
    notices: isApproved ? pick('notices', INITIAL_NOTICES) : INITIAL_NOTICES,
    academics: isApproved ? pick('academics', INITIAL_ACADEMICS) : INITIAL_ACADEMICS,
    holidays: isApproved ? pick('holidays', INITIAL_HOLIDAYS) : INITIAL_HOLIDAYS,
    audit_logs: canSeeAdminConsole ? pick('audit_logs', INITIAL_AUDIT) : [],
    users: canSeeAdminConsole ? pick('users', []) : [],
  });
}

export async function PUT(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    collection?: string;
    settings?: SchoolSettings;
    records?: ({ id: string } & Record<string, unknown>)[];
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  // User roles & profiles may ONLY be mutated via /api/admin/users
  if (body?.collection === 'users') {
    return NextResponse.json(
      { error: 'User profiles and roles can only be modified through /api/admin/users.' },
      { status: 403 }
    );
  }

  if (body?.collection === 'settings' && body.settings) {
    const tStart = Date.now();
    const authCheck = await requireAdmin(supabase, request, schoolId);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const s = body.settings;
    const rawLogoUrl = String(s.schoolLogoUrl || '').trim();
    if (rawLogoUrl) {
      const isAllowedLogoUrl =
        rawLogoUrl.startsWith('https://') ||
        rawLogoUrl.startsWith('http://') ||
        (rawLogoUrl.startsWith('/') && !rawLogoUrl.startsWith('//')) ||
        /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawLogoUrl);
      if (!isAllowedLogoUrl) {
        return NextResponse.json(
          {
            error:
              'Invalid schoolLogoUrl. Only http(s), relative paths, or base64 png/jpeg/webp images are allowed.',
          },
          { status: 400 }
        );
      }
    }
    const dbStart = Date.now();
    const [{ error }, { error: brandingError }] = await Promise.all([
      supabase.from('school_settings').upsert({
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
      }),
      supabase.from('erp_records').upsert(
        {
          school_id: schoolId,
          collection: 'settings',
          id: 'branding',
          data: {
            schoolTagline: String(s.schoolTagline || '').trim().slice(0, 320),
            academicSession: String(s.academicSession || '2026–27').trim().slice(0, 40),
            heroBadgeText: String(s.heroBadgeText || '').trim().slice(0, 80),
            schoolAddress: String(s.schoolAddress || '').trim().slice(0, 200),
            schoolPhone: String(s.schoolPhone || '').trim().slice(0, 60),
            schoolEmail: String(s.schoolEmail || '').trim().slice(0, 120),
            schoolLogoUrl: rawLogoUrl.slice(0, 40000),
            showTopperBanner: s.showTopperBanner !== false,
            featuredTopperStudentId: String(s.featuredTopperStudentId || '').trim().slice(0, 80),
            libraryCountDisplay: String(s.libraryCountDisplay || '6,400+').trim().slice(0, 32),
            sectionsEnabled: s.sectionsEnabled !== false,
            hasCoaching: Boolean(s.hasCoaching),
            coachingIdPrefix: String(s.coachingIdPrefix || 'SC-2026-').trim().slice(0, 24),
            coachingIdNextSeq: Math.max(1, Math.floor(Number(s.coachingIdNextSeq) || 1)),
            coachingIdPadding: Math.min(8, Math.max(1, Math.floor(Number(s.coachingIdPadding) || 3))),
            coachingIdSuffix: String(s.coachingIdSuffix || '').trim().slice(0, 16),
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school_id,collection,id' }
      ),
    ]);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (brandingError) return NextResponse.json({ error: brandingError.message }, { status: 500 });

    void notifySettingsUpdated(supabase, {
      schoolId,
      schoolName: String(s.schoolName || 'Success Sarthi').trim(),
      cutoffTime: String(s.cutoffTime || '08:30').trim(),
      actorId: authCheck.user?.internalUserId || '',
      actorName: authCheck.user?.displayName || authCheck.user?.email || 'Owner',
    });

    return NextResponse.json(
      { ok: true },
      {
        headers: {
          'Server-Timing': `db;dur=${Date.now() - dbStart}, total;dur=${Date.now() - tStart}`,
        },
      }
    );
  }

  if (!body?.collection || !ALLOWED_COLLECTIONS.has(body.collection) || !Array.isArray(body.records)) {
    return NextResponse.json({ error: 'Invalid ERP upsert payload.' }, { status: 400 });
  }
  if (body.collection === 'audit_logs') {
    return NextResponse.json({ error: 'Audit logs are immutable and cannot be modified by clients.' }, { status: 403 });
  }
  if (body.records.length > 200) {
    return NextResponse.json({ error: 'Cannot upsert more than 200 records in a single request.' }, { status: 400 });
  }

  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
  if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, body.collection as ErpCollectionKey)) {
    return NextResponse.json(
      { error: `Your role (${authCheck.user.role}) is not authorized to modify "${body.collection}".` },
      { status: 403 }
    );
  }

  if (!body.records.length) {
    return NextResponse.json({ ok: true, count: 0 });
  }

  const dbStart = Date.now();
  const now = new Date().toISOString();
  const normalizedRecords =
    body.collection === 'students' || body.collection === 'staff'
      ? body.records.map((rec) => {
          const next = { ...rec };
          if (typeof next.cardUid === 'string') {
            next.cardUid = normalizeNfcUid(next.cardUid) || undefined;
          }
          if (typeof next.cardCode === 'string') {
            next.cardCode = next.cardCode.trim().toUpperCase();
          }
          if (body.collection === 'students') {
            next.enrollmentType = normalizeEnrollmentType(next.enrollmentType as string | undefined);
            if (typeof next.dateOfBirth === 'string') {
              next.dateOfBirth = next.dateOfBirth.trim().slice(0, 20);
            }
            if (typeof next.address === 'string') {
              next.address = next.address.trim().slice(0, 300);
            }
            if (typeof next.rollNo === 'string') {
              next.rollNo = next.rollNo.trim().slice(0, 32);
            }
            if (typeof next.loginId === 'string') {
              next.loginId = next.loginId.trim().slice(0, 64);
            }
          }
          return next;
        })
      : body.records;

  // Enforce case-insensitive uniqueness of Student ID (loginId) across all students
  if (body.collection === 'students') {
    const incomingWithLogin = normalizedRecords.filter(
      (r) => typeof r.loginId === 'string' && r.loginId.trim().length > 0
    );
    if (incomingWithLogin.length > 0) {
      const seenInBatch = new Map<string, string>();
      for (const r of incomingWithLogin) {
        const key = String(r.loginId).trim().toLowerCase();
        const prevBatchId = seenInBatch.get(key);
        if (prevBatchId && prevBatchId !== String(r.id)) {
          return NextResponse.json(
            { error: `Duplicate Student ID "${String(r.loginId).trim()}" in batch.` },
            { status: 409 }
          );
        }
        seenInBatch.set(key, String(r.id));
      }
      const { data: existingStudents } = await supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('collection', 'students');
      for (const row of existingStudents ?? []) {
        const existingId = String(row.id);
        const existingLogin = String((row.data as Record<string, unknown> | null)?.loginId || '').trim();
        if (!existingLogin) continue;
        const existingKey = existingLogin.toLowerCase();
        const incomingId = seenInBatch.get(existingKey);
        if (incomingId && incomingId !== existingId) {
          return NextResponse.json(
            {
              error: `Student ID "${existingLogin}" is already assigned to another student. Please choose a unique ID.`,
            },
            { status: 409 }
          );
        }
      }
    }
  }

  // Snapshot existing rows for accurate create/update/status-change notifications
  const recordIds = normalizedRecords.map((r) => String(r.id)).slice(0, 50);
  const previousById = new Map<string, Record<string, unknown>>();
  if (recordIds.length > 0 && ['students', 'admissions', 'staff', 'classes', 'attendance', 'bills', 'notices', 'academics', 'inventory', 'holidays'].includes(body.collection)) {
    const prevRes = await supabase
      .from('erp_records')
      .select('id, data')
      .eq('school_id', schoolId)
      .eq('collection', body.collection)
      .in('id', recordIds);
    for (const row of prevRes.data ?? []) {
      previousById.set(String(row.id), (row.data as Record<string, unknown>) ?? {});
    }
  }

  const payloadRows = normalizedRecords.map((rec) => ({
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

  if (body.collection === 'students') {
    await Promise.all(
      normalizedRecords.map((stu) => {
        const stuLoginId = String(stu.loginId || stu.id || '').trim();
        return stuLoginId
          ? ensureStudentCredentialInSupabase(supabase, schoolId, String(stu.id), stuLoginId).catch(() => {})
          : Promise.resolve();
      })
    );
  } else if (body.collection === 'content') {
    const cmsRows = (normalizedRecords as unknown as PublicContentItem[]).map((item) => ({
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
    const { error: contentSyncError } = await supabase.from('school_content').upsert(cmsRows);
    if (contentSyncError) {
      return NextResponse.json({ error: contentSyncError.message }, { status: 500 });
    }
  } else if (body.collection === 'admissions') {
    const admissionRows = (normalizedRecords as unknown as AdmissionRecord[]).map((adm) => ({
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
    }));
    const { error: admissionSyncError } = await supabase.from('admission_enquiries').upsert(admissionRows);
    if (admissionSyncError) {
      return NextResponse.json({ error: admissionSyncError.message }, { status: 500 });
    }
  }

  void notifyErpCollectionMutation(supabase, {
    schoolId,
    collection: body.collection,
    records: normalizedRecords,
    previousById,
    actorId: authCheck.user.internalUserId,
    actorName: authCheck.user.displayName || authCheck.user.email || 'Staff',
  });

  return NextResponse.json(
    { ok: true, count: normalizedRecords.length },
    {
      headers: {
        'Server-Timing': `db;dur=${Date.now() - dbStart}`,
      },
    }
  );
}

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    schoolId?: string;
    enquiry?: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>;
    audit?: {
      actorName?: string;
      action?: string;
      entityType?: string;
      entityId?: string;
      reason?: string;
    };
    currentSettings?: SchoolSettings;
    enrollmentType?: 'school' | 'coaching';
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  if (body?.action === 'submitAdmission' && body.enquiry) {
    const e = body.enquiry;
    const applicantName = String(e.applicantName || '').trim().slice(0, 120);
    const phone = String(e.phone || '').trim().slice(0, 20);
    if (!applicantName || !phone) {
      return NextResponse.json(
        { error: 'Applicant name and phone number are required.' },
        { status: 400 }
      );
    }
    const id = `adm_${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString().slice(0, 10);
    const { error } = await supabase.from('admission_enquiries').insert({
      id,
      school_id: schoolId,
      applicant_name: applicantName,
      target_class: String(e.targetClass || '').trim().slice(0, 40),
      guardian_name: String(e.guardianName || '').trim().slice(0, 120),
      phone,
      email: String(e.email || '').trim().slice(0, 160),
      notes: String(e.notes || '').trim().slice(0, 600),
      document_key: e.documentKey ? String(e.documentKey).slice(0, 240) : null,
      status: 'pending',
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const { error: erpError } = await supabase.from('erp_records').upsert(
      {
        school_id: schoolId,
        collection: 'admissions',
        id,
        data: { ...e, applicantName, phone, id, schoolId, status: 'pending', createdAt },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'school_id,collection,id' }
    );
    if (erpError) return NextResponse.json({ error: erpError.message }, { status: 500 });

    void notifyAdmissionSubmitted(supabase, {
      schoolId,
      admissionId: id,
      applicantName: String(e.applicantName || '').trim(),
      targetClass: String(e.targetClass || '').trim(),
      guardianName: String(e.guardianName || '').trim(),
    });

    return NextResponse.json({ ok: true, id, storedIn: 'Supabase PostgreSQL (UAT)' });
  }

  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  if (body?.action === 'appendAudit' && body.audit) {
    const a = body.audit;
    const id = `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();
    const [{ error }] = await Promise.all([
      supabase.from('audit_logs').insert({
        id,
        school_id: schoolId,
        actor_uid: authCheck.user.internalUserId,
        actor_name: String(authCheck.user.displayName || authCheck.user.email || a.actorName || 'Staff').slice(0, 120),
        actor_role: authCheck.user.role,
        action: String(a.action || 'ACTION').slice(0, 80),
        entity_type: String(a.entityType || 'app').slice(0, 60),
        entity_id: String(a.entityId || '').slice(0, 80),
        reason: String(a.reason || '').slice(0, 300),
      }),
      supabase.from('erp_records').upsert(
        {
          school_id: schoolId,
          collection: 'audit_logs',
          id,
          data: {
            id,
            actorName: authCheck.user.displayName || authCheck.user.email || a.actorName || 'Staff',
            actorRole: authCheck.user.role,
            action: a.action || 'ACTION',
            entityType: a.entityType || 'app',
            entityId: a.entityId || '',
            reason: a.reason || '',
            createdAt: now.slice(0, 16).replace('T', ' '),
          },
          updated_at: now,
        },
        { onConflict: 'school_id,collection,id' }
      ),
    ]);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, id });
  }

  if (body?.action === 'allocateStudentId') {
    const enrollmentType = normalizeEnrollmentType(body.enrollmentType);
    if (enrollmentType === 'coaching') {
      const { data: brandingRow } = await supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'settings')
        .eq('id', 'branding')
        .maybeSingle();
      const brandingData = ((brandingRow?.data as Partial<SchoolSettings> | null) ?? {}) as Partial<SchoolSettings>;
      const seq = Math.max(
        1,
        Math.floor(Number(brandingData.coachingIdNextSeq ?? body.currentSettings?.coachingIdNextSeq ?? 1))
      );
      const coachingCfg: SchoolSettings = {
        ...INITIAL_SETTINGS,
        schoolId,
        coachingIdPrefix: String(
          brandingData.coachingIdPrefix ?? body.currentSettings?.coachingIdPrefix ?? 'SC-2026-'
        ),
        coachingIdNextSeq: seq,
        coachingIdPadding: Math.min(
          8,
          Math.max(
            1,
            Math.floor(Number(brandingData.coachingIdPadding ?? body.currentSettings?.coachingIdPadding ?? 3))
          )
        ),
        coachingIdSuffix: String(
          brandingData.coachingIdSuffix ?? body.currentSettings?.coachingIdSuffix ?? ''
        ),
      };
      const studentId = formatCoachingId(coachingCfg, seq);
      const nextSeq = seq + 1;
      const { error: updateErr } = await supabase.from('erp_records').upsert(
        {
          school_id: schoolId,
          collection: 'settings',
          id: 'branding',
          data: {
            ...brandingData,
            hasCoaching: brandingData.hasCoaching ?? true,
            coachingIdPrefix: coachingCfg.coachingIdPrefix,
            coachingIdNextSeq: nextSeq,
            coachingIdPadding: coachingCfg.coachingIdPadding,
            coachingIdSuffix: coachingCfg.coachingIdSuffix,
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school_id,collection,id' }
      );
      if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 });
      return NextResponse.json({ studentId, nextSeq, enrollmentType: 'coaching' });
    }

    const rpc = await supabase.rpc('next_student_id', { p_school_id: schoolId });
    if (rpc.error || typeof rpc.data !== 'string' || !rpc.data.trim()) {
      return NextResponse.json(
        {
          error:
            rpc.error?.message ||
            'Atomic student ID sequence allocator (next_student_id) is unavailable.',
        },
        { status: 503 }
      );
    }
    const { data: settingsRow } = await supabase
      .from('school_settings')
      .select('student_id_next_seq')
      .eq('school_id', schoolId)
      .maybeSingle();
    return NextResponse.json({
      studentId: rpc.data,
      nextSeq: Number(settingsRow?.student_id_next_seq ?? 1),
      enrollmentType: 'school',
    });
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}

export async function DELETE(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const collection = searchParams.get('collection');
  const id = searchParams.get('id');

  if (!collection || !ALLOWED_COLLECTIONS.has(collection) || !id) {
    return NextResponse.json({ error: 'Missing or invalid collection/id.' }, { status: 400 });
  }
  if (collection === 'audit_logs') {
    return NextResponse.json({ error: 'Audit logs are immutable and cannot be deleted.' }, { status: 403 });
  }
  if (collection === 'settings') {
    return NextResponse.json({ error: 'School settings cannot be deleted.' }, { status: 403 });
  }

  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
  if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, collection as ErpCollectionKey)) {
    return NextResponse.json(
      { error: `Your role (${authCheck.user.role}) is not authorized to delete from "${collection}".` },
      { status: 403 }
    );
  }

  const { error } = await supabase
    .from('erp_records')
    .delete()
    .eq('school_id', schoolId)
    .eq('collection', collection)
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (collection === 'content') {
    const { error: syncError } = await supabase.from('school_content').delete().eq('school_id', schoolId).eq('id', id);
    if (syncError) return NextResponse.json({ error: syncError.message }, { status: 500 });
  } else if (collection === 'admissions') {
    const { error: syncError } = await supabase.from('admission_enquiries').delete().eq('school_id', schoolId).eq('id', id);
    if (syncError) return NextResponse.json({ error: syncError.message }, { status: 500 });
  } else if (collection === 'students') {
    const { error: syncError } = await supabase.from('student_credentials').delete().eq('school_id', schoolId).eq('student_id', id);
    if (syncError) return NextResponse.json({ error: syncError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, id });
}
