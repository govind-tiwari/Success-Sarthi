import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { after, NextResponse } from 'next/server';
import { CLEARABLE_FIELDS_BY_COLLECTION, computeToppers, formatCoachingId, mergePreservingUnknownFields, normalizeEnrollmentType, normalizeNfcUid } from '@/lib/erpHelpers';
import { canAccessModule, canReadAdminConsole, canWriteCollection, normalizeRole } from '@/lib/auth/permissions';
import {
  getServerSupabaseForUat,
  requireAdmin,
  requireStaffOrAdmin,
  resolveAuthorizedUser,
  verifyFirebaseBearerToken,
} from '@/lib/server/auth';
import {
  invalidatePublicMediaCache,
  normalizeSchoolPhones,
  resolvePublicContentItems,
  sanitizePersistedMediaUrl,
  withResolvedSchoolLogo,
} from '@/lib/server/publicMedia';
import {
  isValidLogoKey,
  validateSchoolLogoUrl,
} from '@/lib/storage/imageUpload';
import { ensureStudentCredentialInSupabase } from '@/lib/server/studentAuth';
import {
  notifyAdmissionSubmitted,
  notifyErpCollectionDeletion,
  notifyErpCollectionMutation,
  notifySettingsUpdated,
  notifyWebsitePublished,
} from '@/lib/server/notificationTriggers';
import { changedSettingsLabels } from '@/lib/notifications/adminChanges';
import {
  DEFAULT_WEBSITE_CONFIG,
  INITIAL_SETTINGS,
} from '@/lib/seedData';
import type {
  AdmissionRecord,
  NoticeRecord,
  ErpCollectionKey,
  PublicContentItem,
  SchoolClass,
  SchoolSettings,
  StudentRecord,
  WebsiteConfig,
  WebsiteSectionConfig,
  WebsiteSectionId,
  WebsiteSnapshotVersion,
} from '@/types/erp';

const PUBLIC_ADMISSION_RATE_WINDOW_MS = 10 * 60 * 1000;
const PUBLIC_ADMISSION_RATE_MAX = 10;
const admissionSubmitHits = new Map<string, number[]>();

function getClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkAdmissionRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const cutoff = now - PUBLIC_ADMISSION_RATE_WINDOW_MS;
  if (admissionSubmitHits.size > 500) {
    for (const [k, ts] of admissionSubmitHits.entries()) {
      const active = ts.filter((t) => t > cutoff);
      if (active.length === 0) admissionSubmitHits.delete(k);
      else admissionSubmitHits.set(k, active);
    }
  }
  const recent = (admissionSubmitHits.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= PUBLIC_ADMISSION_RATE_MAX) {
    const oldest = recent[0] ?? now;
    admissionSubmitHits.set(ip, recent);
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + PUBLIC_ADMISSION_RATE_WINDOW_MS - now) / 1000)),
    };
  }
  recent.push(now);
  admissionSubmitHits.set(ip, recent);
  return { allowed: true };
}

function stripPrivateSettings(settings: SchoolSettings): Record<string, unknown> {
  return {
    schoolId: settings.schoolId,
    schoolName: settings.schoolName,
    schoolTagline: settings.schoolTagline,
    academicSession: settings.academicSession,
    heroBadgeText: settings.heroBadgeText,
    schoolAddress: settings.schoolAddress,
    schoolPhone: normalizeSchoolPhones(settings.schoolPhones, settings.schoolPhone)[0] ?? '',
    schoolPhones: normalizeSchoolPhones(settings.schoolPhones, settings.schoolPhone),
    schoolEmail: settings.schoolEmail,
    schoolLogoUrl: settings.schoolLogoUrl ?? '',
    schoolLogoKey: settings.schoolLogoKey ?? '',
    settingsRevision: settings.settingsRevision ?? '',
    showTopperBanner: settings.showTopperBanner,
    featuredTopperStudentId: settings.featuredTopperStudentId,
    libraryCountDisplay: settings.libraryCountDisplay,
    sectionsEnabled: settings.sectionsEnabled,
    hasCoaching: settings.hasCoaching,
    websiteConfig: settings.websiteConfig,
  };
}

function maskTopperForPublic<T extends { studentId?: string; consentVerified?: boolean } | null>(
  topper: T
): T {
  if (!topper) return topper;
  if (topper.consentVerified) return topper;
  const { studentId: _omitted, ...safe } = topper;
  return safe as T;
}

const PUBLIC_REVALIDATE_COLLECTIONS = new Set<string>([
  'content',
  'classes',
  'notices',
  'students',
  'settings',
]);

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

const ALLOWED_WEBSITE_SECTION_IDS = new Set<WebsiteSectionId>([
  'topper',
  'hero',
  'stats',
  'catalog',
  'gallery',
  'notices',
  'contact',
  'admissions',
  'footer',
]);

const ALLOWED_BACKGROUND_TONES = new Set(['light', 'slate', 'navy', 'warm']);

function sanitizeColorString(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function sanitizeWebsiteSection(raw: unknown, fallbackOrder: number): WebsiteSectionConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? (r.id.trim() as WebsiteSectionId) : null;
  if (!id || !ALLOWED_WEBSITE_SECTION_IDS.has(id)) return null;
  const defaultSection = DEFAULT_WEBSITE_CONFIG.sections.find((s) => s.id === id);
  const tone =
    typeof r.backgroundTone === 'string' && ALLOWED_BACKGROUND_TONES.has(r.backgroundTone)
      ? (r.backgroundTone as WebsiteSectionConfig['backgroundTone'])
      : defaultSection?.backgroundTone;
  return {
    id,
    label: String(r.label ?? defaultSection?.label ?? id).trim().slice(0, 80) || id,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : (defaultSection?.enabled ?? true),
    order:
      typeof r.order === 'number' && Number.isFinite(r.order)
        ? Math.max(1, Math.min(50, Math.floor(r.order)))
        : fallbackOrder,
    heading: typeof r.heading === 'string' ? r.heading.trim().slice(0, 180) : defaultSection?.heading,
    subheading: typeof r.subheading === 'string' ? r.subheading.trim().slice(0, 400) : defaultSection?.subheading,
    badgeText: typeof r.badgeText === 'string' ? r.badgeText.trim().slice(0, 80) : defaultSection?.badgeText,
    primaryCtaLabel:
      typeof r.primaryCtaLabel === 'string' ? r.primaryCtaLabel.trim().slice(0, 60) : defaultSection?.primaryCtaLabel,
    secondaryCtaLabel:
      typeof r.secondaryCtaLabel === 'string'
        ? r.secondaryCtaLabel.trim().slice(0, 60)
        : defaultSection?.secondaryCtaLabel,
    backgroundTone: tone,
    accentColor: sanitizeColorString(r.accentColor) ?? defaultSection?.accentColor,
  };
}

function sanitizeWebsiteConfig(raw: unknown): WebsiteConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const rawSections = Array.isArray(r.sections) ? r.sections : [];
  const seen = new Set<WebsiteSectionId>();
  const sections: WebsiteSectionConfig[] = [];

  rawSections.forEach((sec, idx) => {
    const clean = sanitizeWebsiteSection(sec, idx + 1);
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      sections.push(clean);
    }
  });

  // Ensure all 9 canonical sections are present
  for (const def of DEFAULT_WEBSITE_CONFIG.sections) {
    if (!seen.has(def.id)) {
      sections.push({ ...def });
    }
  }
  sections.sort((a, b) => a.order - b.order);

  return {
    version:
      typeof r.version === 'number' && Number.isFinite(r.version)
        ? Math.max(1, Math.floor(r.version))
        : DEFAULT_WEBSITE_CONFIG.version,
    updatedAt:
      typeof r.updatedAt === 'string' && r.updatedAt.trim()
        ? r.updatedAt.trim().slice(0, 40)
        : new Date().toISOString(),
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy.trim().slice(0, 120) : undefined,
    primaryColor: sanitizeColorString(r.primaryColor) ?? DEFAULT_WEBSITE_CONFIG.primaryColor,
    accentColor: sanitizeColorString(r.accentColor) ?? DEFAULT_WEBSITE_CONFIG.accentColor,
    nfcLabel:
      typeof r.nfcLabel === 'string' ? r.nfcLabel.trim().slice(0, 60) : DEFAULT_WEBSITE_CONFIG.nfcLabel,
    nfcTitle:
      typeof r.nfcTitle === 'string' ? r.nfcTitle.trim().slice(0, 60) : DEFAULT_WEBSITE_CONFIG.nfcTitle,
    nfcSubtitle:
      typeof r.nfcSubtitle === 'string'
        ? r.nfcSubtitle.trim().slice(0, 160)
        : DEFAULT_WEBSITE_CONFIG.nfcSubtitle,
    footerText:
      typeof r.footerText === 'string' ? r.footerText.trim().slice(0, 320) : DEFAULT_WEBSITE_CONFIG.footerText,
    inventoryEnabled: r.inventoryEnabled === true,
    sections,
  };
}

function sanitizeWebsiteHistory(raw: unknown): WebsiteSnapshotVersion[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: WebsiteSnapshotVersion[] = [];
  for (const entry of raw.slice(0, 15)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const config = sanitizeWebsiteConfig(item.config);
    if (!config) continue;
    const version =
      typeof item.version === 'number' && Number.isFinite(item.version)
        ? Math.max(1, Math.floor(item.version))
        : config.version;
    cleaned.push({
      version,
      publishedAt:
        typeof item.publishedAt === 'string' && item.publishedAt.trim()
          ? item.publishedAt.trim().slice(0, 40)
          : config.updatedAt,
      publishedBy: String(item.publishedBy || config.updatedBy || 'Admin').trim().slice(0, 120),
      note: typeof item.note === 'string' ? item.note.trim().slice(0, 200) : undefined,
      config,
    });
  }
  return cleaned;
}

async function publishWebsiteSnapshot(params: {
  supabase: NonNullable<ReturnType<typeof getServerSupabaseForUat>['supabase']>;
  schoolId: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  existingBranding: Partial<SchoolSettings>;
  candidateConfig: WebsiteConfig;
  existingHistory: WebsiteSnapshotVersion[];
  nextVersion: number;
  action: 'PUBLISH_WEBSITE' | 'ROLLBACK_WEBSITE';
  reason: string;
  note?: string;
}): Promise<{
  error?: string;
  publishedConfig: WebsiteConfig;
  nextHistory: WebsiteSnapshotVersion[];
}> {
  const now = new Date().toISOString();
  const publishedConfig: WebsiteConfig = {
    ...params.candidateConfig,
    version: params.nextVersion,
    updatedAt: now,
    updatedBy: params.actorName,
  };
  const snapshot: WebsiteSnapshotVersion = {
    version: params.nextVersion,
    publishedAt: now,
    publishedBy: params.actorName,
    note: params.note,
    config: publishedConfig,
  };
  const nextHistory = [snapshot, ...params.existingHistory].slice(0, 15);
  const nextBranding: Record<string, unknown> = {
    ...params.existingBranding,
    websiteConfig: publishedConfig,
    websiteHistory: nextHistory,
  };
  delete nextBranding.websiteDraft;

  const auditId = `aud_${Date.now()}_${crypto.randomInt(100, 1000)}`;
  const [{ error: saveError }, { error: auditTableError }, { error: auditErpError }] = await Promise.all([
    params.supabase.from('erp_records').upsert(
      {
        school_id: params.schoolId,
        collection: 'settings',
        id: 'branding',
        data: nextBranding,
        updated_at: now,
      },
      { onConflict: 'school_id,collection,id' }
    ),
    params.supabase.from('audit_logs').insert({
      id: auditId,
      school_id: params.schoolId,
      actor_uid: params.actorUid,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      action: params.action,
      entity_type: 'website',
      entity_id: `v${params.nextVersion}`,
      reason: params.reason.slice(0, 300),
    }),
    params.supabase.from('erp_records').upsert(
      {
        school_id: params.schoolId,
        collection: 'audit_logs',
        id: auditId,
        data: {
          id: auditId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          action: params.action,
          entityType: 'website',
          entityId: `v${params.nextVersion}`,
          reason: params.reason.slice(0, 300),
          createdAt: now.slice(0, 16).replace('T', ' '),
        },
        updated_at: now,
      },
      { onConflict: 'school_id,collection,id' }
    ),
  ]);

  const combinedError = [saveError?.message, auditTableError?.message, auditErpError?.message]
    .filter(Boolean)
    .join('; ');

  return {
    error: combinedError || undefined,
    publishedConfig,
    nextHistory,
  };
}

function mapSettingsRow(
  schoolId: string,
  data: Record<string, unknown> | null,
  brandingData?: Partial<SchoolSettings> | null,
  brandingUpdatedAt?: string | null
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
    schoolPhone: normalizeSchoolPhones(brandingData?.schoolPhones, brandingData?.schoolPhone ?? base.schoolPhone)[0] ?? '',
    schoolPhones: normalizeSchoolPhones(brandingData?.schoolPhones, brandingData?.schoolPhone ?? base.schoolPhone),
    schoolEmail: brandingData?.schoolEmail ?? base.schoolEmail,
    schoolLogoUrl: brandingData?.schoolLogoUrl ?? '',
    schoolLogoKey: brandingData?.schoolLogoKey ?? '',
    schoolLogoContentType: brandingData?.schoolLogoContentType,
    schoolLogoSize: brandingData?.schoolLogoSize,
    schoolLogoWidth: brandingData?.schoolLogoWidth,
    schoolLogoHeight: brandingData?.schoolLogoHeight,
    settingsRevision: brandingUpdatedAt ?? '',
    showTopperBanner: brandingData?.showTopperBanner ?? true,
    featuredTopperStudentId: brandingData?.featuredTopperStudentId ?? '',
    libraryCountDisplay: brandingData?.libraryCountDisplay ?? '',
    sectionsEnabled: brandingData?.sectionsEnabled !== false && base.sectionsEnabled !== false,
    hasCoaching: Boolean(brandingData?.hasCoaching ?? base.hasCoaching ?? false),
    coachingIdPrefix: String(brandingData?.coachingIdPrefix ?? base.coachingIdPrefix ?? 'SC-2026-'),
    coachingIdNextSeq: Math.max(1, Math.floor(Number(brandingData?.coachingIdNextSeq ?? base.coachingIdNextSeq ?? 1))),
    coachingIdPadding: Math.min(8, Math.max(1, Math.floor(Number(brandingData?.coachingIdPadding ?? base.coachingIdPadding ?? 3)))),
    coachingIdSuffix: String(brandingData?.coachingIdSuffix ?? base.coachingIdSuffix ?? ''),
    websiteConfig: sanitizeWebsiteConfig(brandingData?.websiteConfig) ?? DEFAULT_WEBSITE_CONFIG,
    websiteDraft: brandingData?.websiteDraft ? sanitizeWebsiteConfig(brandingData.websiteDraft) : undefined,
    websiteHistory: sanitizeWebsiteHistory(brandingData?.websiteHistory),
  };
}

function etagForPayload(payload: unknown): string {
  return `"${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')}"`;
}

/**
 * Public/settings payloads must revalidate on every read: the previous
 * s-maxage=30 + stale-while-revalidate=120 let a CDN serve a stale logo
 * for up to ~150s after a save. ETag makes the revalidation cheap (304).
 */
function revalidatingJson(request: Request, payload: unknown, extraHeaders: Record<string, string> = {}) {
  const etag = etagForPayload(payload);
  const headers = {
    ETag: etag,
    'Cache-Control': 'public, no-cache, must-revalidate',
    ...extraHeaders,
  };
  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, { status: 304, headers });
  }
  return NextResponse.json(payload, { headers });
}

export async function GET(request: Request) {
  const tStart = Date.now();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const collection = searchParams.get('collection');

  if (collection === 'version') {
    // Cheap version probe for short polling (see src/lib/sync/realtime.ts).
    // Reveals only update timestamps/counts, never record contents, so it
    // is safe for public/student/staff alike. Any table that does not
    // exist yet in an environment simply contributes an empty component.
    const probe = async (table: string) => {
      try {
        const [{ data: latest }, { count }] = await Promise.all([
          supabase
            .from(table)
            .select('updated_at')
            .eq('school_id', schoolId)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from(table)
            .select('school_id', { count: 'exact', head: true })
            .eq('school_id', schoolId),
        ]);
        return {
          updatedAt: (latest as { updated_at?: string } | null)?.updated_at ?? null,
          count: count ?? 0,
        };
      } catch {
        return { updatedAt: null, count: 0 };
      }
    };
    const [erp, content, settingsProbe, fees, submissions] = await Promise.all([
      probe('erp_records'),
      probe('school_content'),
      probe('school_settings'),
      probe('fee_invoices'),
      probe('fee_payment_submissions'),
    ]);
    const components = { erp, content, settings: settingsProbe, fees, submissions };
    const version = crypto
      .createHash('sha256')
      .update(JSON.stringify({ schoolId, ...components }))
      .digest('hex');
    return NextResponse.json(
      {
        version,
        erpUpdatedAt: erp.updatedAt,
        contentUpdatedAt: content.updatedAt,
        settingsUpdatedAt: settingsProbe.updatedAt,
        feesUpdatedAt:
          [fees.updatedAt, submissions.updatedAt].filter(Boolean).sort().pop() ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (collection === 'content') {
    const { data, error } = await supabase
      .from('school_content')
      .select('id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at')
      .eq('school_id', schoolId)
      .eq('visible', true)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
      .limit(30);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rawItems = (data ?? []).map((row) => ({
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
    const items = await resolvePublicContentItems(rawItems);
    return revalidatingJson(request, { items });
  }

  if (collection === 'settings' || collection === 'public_overview') {
    if (collection === 'settings') {
      const [{ data: settingsRow }, { data: brandingRow }] = await Promise.all([
        supabase.from('school_settings').select('*').eq('school_id', schoolId).maybeSingle(),
        supabase
          .from('erp_records')
          .select('data, updated_at')
          .eq('school_id', schoolId)
          .eq('collection', 'settings')
          .eq('id', 'branding')
          .maybeSingle(),
      ]);

      const settings = await withResolvedSchoolLogo(
        mapSettingsRow(
          schoolId,
          settingsRow as Record<string, unknown> | null,
          brandingRow?.data as Partial<SchoolSettings> | null,
          (brandingRow as { updated_at?: string } | null)?.updated_at ?? null
        )
      );

      const verified = await verifyFirebaseBearerToken(request);
      const authorized = verified ? await resolveAuthorizedUser(supabase, verified, schoolId) : null;
      const isApprovedStaff =
        Boolean(authorized) &&
        authorized?.approvalStatus === 'approved' &&
        normalizeRole(authorized?.role) !== null &&
        normalizeRole(authorized?.role) !== 'parent';
      if (isApprovedStaff) {
        return NextResponse.json(
          { settings },
          { headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
      return revalidatingJson(request, { settings: stripPrivateSettings(settings) });
    }

    const [
      { data: settingsRow },
      { data: brandingRow },
      { data: contentRows },
      { data: studentRows },
      { data: classRows },
      { data: noticeRows },
    ] = await Promise.all([
      supabase.from('school_settings').select('*').eq('school_id', schoolId).maybeSingle(),
      supabase
        .from('erp_records')
        .select('data, updated_at')
        .eq('school_id', schoolId)
        .eq('collection', 'settings')
        .eq('id', 'branding')
        .maybeSingle(),
      supabase
        .from('school_content')
        .select('id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at')
        .eq('school_id', schoolId)
        .eq('visible', true)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
        .limit(40),
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'students'),
      supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('collection', 'classes'),
      supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('collection', 'notices')
        .order('updated_at', { ascending: false })
        .limit(30),
    ]);

    const settings = await withResolvedSchoolLogo(
      mapSettingsRow(
        schoolId,
        settingsRow as Record<string, unknown> | null,
        brandingRow?.data as Partial<SchoolSettings> | null,
        (brandingRow as { updated_at?: string } | null)?.updated_at ?? null
      )
    );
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
    const publicItems = await resolvePublicContentItems(items);
    const gallery = publicItems.filter((c) => c.section === 'gallery' && c.consentVerified !== false);
    const rawClasses = (classRows ?? [])
      .map((r) => ({ id: String(r.id), ...(r.data as Partial<SchoolClass> | null) }))
      .filter((c) => Boolean(c.name));
    const publicClasses = rawClasses.map((c, idx) => ({
      id: String(c.id || `cls-${idx + 1}`),
      name: String(c.name || ''),
      section: String(c.section || ''),
      monthlyFee: typeof c.monthlyFee === 'number' ? c.monthlyFee : 0,
    }));
    const publicNotices: NoticeRecord[] = (noticeRows ?? [])
      .map((r) => {
        const d = (r.data as Record<string, unknown> | null) ?? {};
        return { ...d, id: String(r.id) } as Record<string, unknown>;
      })
      .filter((n) => String(n.status || 'sent') === 'sent' && (String(n.audience || 'everyone') === 'everyone' || String(n.audience) === 'all'))
      .map((n) => ({
        id: String(n.id),
        schoolId,
        title: String(n.title || ''),
        body: String(n.body || ''),
        audience: 'everyone' as const,
        targetValue: String(n.targetValue || 'Everyone'),
        channel: (n.channel === 'whatsapp' || n.channel === 'both' ? n.channel : 'portal_push') as NoticeRecord['channel'],
        templateName: String(n.templateName || 'general_notice'),
        scheduledAt: String(n.scheduledAt || ''),
        status: 'sent' as const,
        recipientCount: Number(n.recipientCount ?? 0),
        optInCount: Number(n.optInCount ?? 0),
        senderName: String(n.senderName || settings.schoolName || 'School Office'),
        senderRole: n.senderRole ? String(n.senderRole) : undefined,
      }))
      .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))
      .slice(0, 12);
    const rawStudents = ((studentRows ?? []).map((r) => r.data) as StudentRecord[]);
    const rawToppers = settings.showTopperBanner === false
      ? { overall: null, byClass: [] }
      : computeToppers(rawStudents, {
          featuredTopperStudentId: settings.featuredTopperStudentId,
          publicOnly: true,
          sectionsEnabled: settings.sectionsEnabled !== false,
        });
    const toppers = {
      overall: maskTopperForPublic(rawToppers.overall),
      byClass: rawToppers.byClass.map((t) => maskTopperForPublic(t)),
    };
    const publicSettings = stripPrivateSettings(settings);
    return revalidatingJson(
      request,
      {
        settings: publicSettings,
        items: publicItems,
        gallery,
        classes: publicClasses,
        notices: publicNotices,
        toppers,
        studentCount: rawStudents.length,
        classCount: rawClasses.length,
      },
      { 'Server-Timing': `total;dur=${Date.now() - tStart}` }
    );
  }

  // Run settings fetches in parallel with auth verification for authenticated ERP loads
  const [authCheck, { data: settingsRow }, { data: brandingRow }] = await Promise.all([
    requireStaffOrAdmin(supabase, request, schoolId),
    supabase.from('school_settings').select('*').eq('school_id', schoolId).maybeSingle(),
    supabase
      .from('erp_records')
      .select('data, updated_at')
      .eq('school_id', schoolId)
      .eq('collection', 'settings')
      .eq('id', 'branding')
      .maybeSingle(),
  ]);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
  const settings = await withResolvedSchoolLogo(
    mapSettingsRow(
      schoolId,
      settingsRow as Record<string, unknown> | null,
      brandingRow?.data as Partial<SchoolSettings> | null,
      (brandingRow as { updated_at?: string } | null)?.updated_at ?? null
    )
  );
  const authorized = authCheck.user;
  const userRole = authorized.role;
  const userStatus = authorized.approvalStatus;
  const canSeeAdminConsole = canReadAdminConsole(userRole, userStatus);
  const canAccessPeople = canAccessModule(userRole, userStatus, 'people');
  const canAccessAttendance = canAccessModule(userRole, userStatus, 'attendance');
  const canAccessAcademics = canAccessModule(userRole, userStatus, 'academics');
  const canAccessBilling = canAccessModule(userRole, userStatus, 'billing');
  const canAccessOperations = canAccessModule(userRole, userStatus, 'operations');
  const canAccessNotices = canAccessModule(userRole, userStatus, 'notices');

  const allowedCollections = new Set<string>(['content', 'holidays']);
  if (canAccessPeople || canAccessAttendance || canAccessAcademics) {
    allowedCollections.add('classes');
    allowedCollections.add('students');
  }
  if (canAccessPeople || canAccessAttendance) {
    allowedCollections.add('staff');
  }
  if (canAccessPeople) {
    allowedCollections.add('admissions');
    allowedCollections.add('readers');
  }
  if (canAccessAttendance) allowedCollections.add('attendance');
  if (canAccessOperations) allowedCollections.add('inventory');
  if (canAccessBilling) allowedCollections.add('bills');
  if (canAccessNotices) allowedCollections.add('notices');
  if (canAccessAcademics) allowedCollections.add('academics');
  if (canSeeAdminConsole) {
    allowedCollections.add('audit_logs');
    allowedCollections.add('users');
  }

  const { data: rows, error } = await supabase
    .from('erp_records')
    .select('collection, id, data, updated_at')
    .eq('school_id', schoolId)
    .in('collection', Array.from(allowedCollections));

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const grouped: Record<string, unknown[]> = {};
  for (const r of rows ?? []) {
    const key = String(r.collection);
    if (!allowedCollections.has(key)) continue;
    if (!grouped[key]) grouped[key] = [];
    const payload =
      r.data && typeof r.data === 'object' && !Array.isArray(r.data)
        ? (r.data as Record<string, unknown>)
        : {};
    // Always expose the authoritative erp_records primary key `id` so DELETE/PUT match the real row.
    grouped[key].push({
      ...payload,
      id: String(r.id),
      _revision: (r as Record<string, unknown>).updated_at ?? null,
    });
  }

  const pickAllowed = <T>(key: ErpCollectionKey): T[] => {
    if (!allowedCollections.has(key)) return [];
    const list = grouped[key];
    return Array.isArray(list) ? (list as T[]) : [];
  };

  // Bound the high-volume collections in the snapshot payload. Clients keep
  // working unchanged; snapshotMeta.truncated tells them older rows exist
  // server-side. Sorting is by the record's own date fields, newest first.
  const SNAPSHOT_CAPS: Record<string, { cap: number; dateKeys: string[] }> = {
    attendance: { cap: 2000, dateKeys: ['timestampMs', 'dateKey'] },
    audit_logs: { cap: 500, dateKeys: ['createdAt', 'timestamp', 'dateKey'] },
    bills: { cap: 1000, dateKeys: ['dateKey', 'createdAt'] },
  };
  const truncated: Record<string, { total: number; returned: number }> = {};
  for (const [collection, { cap, dateKeys }] of Object.entries(SNAPSHOT_CAPS)) {
    const list = grouped[collection];
    if (!Array.isArray(list) || list.length <= cap) continue;
    const sorted = [...list].sort((a, b) => {
      for (const key of dateKeys) {
        const av = (a as Record<string, unknown>)[key];
        const bv = (b as Record<string, unknown>)[key];
        const cmp = String(bv ?? '').localeCompare(String(av ?? ''), undefined, { numeric: true });
        if (cmp !== 0) return cmp;
      }
      return 0;
    });
    grouped[collection] = sorted.slice(0, cap);
    truncated[collection] = { total: list.length, returned: cap };
  }

  // Conditional fetch: ETag over row identity + updated_at + settings, so a
  // polling client with no changes gets a cheap 304 instead of the snapshot.
  const etagSource = JSON.stringify({
    schoolId,
    role: authorized.role,
    rows: (rows ?? []).map((r) => [r.collection, r.id, (r as Record<string, unknown>).updated_at ?? '']),
    // Key/revision, not the resolved (possibly signed) logo URL, so ETag
    // only changes when the logo/settings actually change.
    settings: {
      ...settings,
      schoolLogoUrl: settings.schoolLogoKey || settings.schoolLogoUrl || '',
    },
    brandingUpdatedAt: (brandingRow as { updated_at?: string } | null)?.updated_at ?? null,
    settingsUpdatedAt:
      (settingsRow as Record<string, unknown> | null)?.updated_at ?? null,
  });
  const etag = `"${crypto.createHash('sha256').update(etagSource).digest('hex')}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag, 'Cache-Control': 'private, no-cache' },
    });
  }

  const resolvedContent = await resolvePublicContentItems(
    pickAllowed<PublicContentItem>('content')
  );

  return NextResponse.json(
    {
      authenticated: true,
      role: authorized.role,
      approvalStatus: authorized.approvalStatus,
      settings: canSeeAdminConsole || normalizeRole(userRole) !== 'parent' ? settings : stripPrivateSettings(settings),
      content: resolvedContent,
      classes: pickAllowed('classes'),
      students: pickAllowed('students'),
      staff: pickAllowed('staff'),
      admissions: pickAllowed('admissions'),
      readers: pickAllowed('readers'),
      attendance: pickAllowed('attendance'),
      inventory: pickAllowed('inventory'),
      bills: pickAllowed('bills'),
      notices: pickAllowed('notices'),
      academics: pickAllowed('academics'),
      holidays: pickAllowed('holidays'),
      audit_logs: canSeeAdminConsole ? pickAllowed('audit_logs') : [],
      users: canSeeAdminConsole ? pickAllowed('users') : [],
      snapshotMeta: { truncated },
    },
    {
      headers: {
        ETag: etag,
        'Cache-Control': 'private, no-cache',
        'Server-Timing': `total;dur=${Date.now() - tStart}`,
      },
    }
  );
}

export async function PUT(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    collection?: string;
    settings?: SchoolSettings;
    records?: ({ id: string } & Record<string, unknown>)[];
    baseRevisions?: Record<string, string>;
    idempotencyKey?: string;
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
    const rawCutoffTime = String(s.cutoffTime || '08:30').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rawCutoffTime)) {
      return NextResponse.json(
        { error: 'Invalid cutoffTime. Expected 24-hour HH:MM format (e.g. 08:30).' },
        { status: 400 }
      );
    }
    const rawR2PublicBaseUrl = String(s.r2PublicBaseUrl || '').trim();
    if (rawR2PublicBaseUrl && !rawR2PublicBaseUrl.startsWith('https://')) {
      return NextResponse.json(
        { error: 'Invalid r2PublicBaseUrl. Must start with https:// when provided.' },
        { status: 400 }
      );
    }
    const rawLogoUrl = String(s.schoolLogoUrl || '').trim();
    const logoValidation = validateSchoolLogoUrl(rawLogoUrl);
    if (logoValidation.ok === false) {
      // Includes oversize inline logos: rejected, never truncated.
      return NextResponse.json({ error: logoValidation.error }, { status: 400 });
    }
    const rawLogoKey = String(s.schoolLogoKey || '').trim();
    if (rawLogoKey && !isValidLogoKey(rawLogoKey, schoolId)) {
      return NextResponse.json(
        { error: 'Invalid schoolLogoKey. Expected "<schoolId>/logo/<file>".' },
        { status: 400 }
      );
    }
    // Key is authoritative; URL may legitimately be empty when storage has
    // no public base URL. Only an explicit empty key + empty URL removes.
    const nextLogoKey =
      logoValidation.kind === 'inline'
        ? ''
        : rawLogoKey || logoValidation.logoKey || '';
    const nextLogoUrl = logoValidation.kind === 'inline' ? rawLogoUrl : rawLogoUrl;
    const dbStart = Date.now();
    const [{ data: existingBrandingRow }, { data: existingSettingsRow }] = await Promise.all([
      supabase
        .from('erp_records')
        .select('data, updated_at')
        .eq('school_id', schoolId)
        .eq('collection', 'settings')
        .eq('id', 'branding')
        .maybeSingle(),
      supabase
        .from('school_settings')
        .select(
          'school_name, cutoff_time, school_gstin, student_id_prefix, student_id_next_seq, student_id_padding, student_id_suffix, storage_bucket, storage_public_base_url'
        )
        .eq('school_id', schoolId)
        .maybeSingle(),
    ]);
    const existingBranding = (existingBrandingRow?.data as Partial<SchoolSettings> | null) ?? {};
    const existingRevision =
      (existingBrandingRow as { updated_at?: string } | null)?.updated_at ?? null;
    // Settings compare-and-swap: a client that based its edit on a known
    // revision must not silently overwrite a newer save from web/app.
    // Clients sending no revision keep legacy last-writer-wins.
    if (
      typeof s.settingsRevision === 'string' &&
      s.settingsRevision &&
      existingRevision &&
      s.settingsRevision !== existingRevision
    ) {
      const authoritative = await withResolvedSchoolLogo(
        mapSettingsRow(
          schoolId,
          existingSettingsRow as Record<string, unknown> | null,
          existingBranding,
          existingRevision
        )
      );
      return NextResponse.json(
        {
          error:
            'Settings were updated elsewhere first. Refresh to see the latest version, then re-apply your change.',
          settings: authoritative,
          settingsRevision: existingRevision,
        },
        { status: 409 }
      );
    }

    const nextWebsiteConfig =
      s.websiteConfig !== undefined
        ? sanitizeWebsiteConfig(s.websiteConfig)
        : sanitizeWebsiteConfig(existingBranding.websiteConfig) ?? DEFAULT_WEBSITE_CONFIG;
    const nextWebsiteDraft =
      'websiteDraft' in s
        ? s.websiteDraft
          ? sanitizeWebsiteConfig(s.websiteDraft)
          : undefined
        : existingBranding.websiteDraft
          ? sanitizeWebsiteConfig(existingBranding.websiteDraft)
          : undefined;
    const nextWebsiteHistory =
      s.websiteHistory !== undefined
        ? sanitizeWebsiteHistory(s.websiteHistory)
        : sanitizeWebsiteHistory(existingBranding.websiteHistory);

    const brandingPayload: Record<string, unknown> = {
      schoolTagline: String(s.schoolTagline || '').trim().slice(0, 320),
      academicSession: String(s.academicSession || '2026–27').trim().slice(0, 40),
      heroBadgeText: String(s.heroBadgeText || '').trim().slice(0, 80),
      schoolAddress: String(s.schoolAddress || '').trim().slice(0, 200),
      schoolPhone: normalizeSchoolPhones(s.schoolPhones, s.schoolPhone)[0] ?? '',
      schoolPhones: normalizeSchoolPhones(s.schoolPhones, s.schoolPhone),
      schoolEmail: String(s.schoolEmail || '').trim().slice(0, 120),
      schoolLogoUrl: nextLogoUrl,
      schoolLogoKey: nextLogoKey,
      ...(nextLogoKey || logoValidation.kind === 'inline'
        ? {
            schoolLogoContentType: String(s.schoolLogoContentType || '').slice(0, 80) || undefined,
            schoolLogoSize:
              typeof s.schoolLogoSize === 'number' && s.schoolLogoSize > 0
                ? Math.floor(s.schoolLogoSize)
                : undefined,
            schoolLogoWidth:
              typeof s.schoolLogoWidth === 'number' && s.schoolLogoWidth > 0
                ? Math.floor(s.schoolLogoWidth)
                : undefined,
            schoolLogoHeight:
              typeof s.schoolLogoHeight === 'number' && s.schoolLogoHeight > 0
                ? Math.floor(s.schoolLogoHeight)
                : undefined,
          }
        : {}),
      showTopperBanner: s.showTopperBanner !== false,
      featuredTopperStudentId: String(s.featuredTopperStudentId || '').trim().slice(0, 80),
      libraryCountDisplay: String(s.libraryCountDisplay || '').trim().slice(0, 32),
      sectionsEnabled: s.sectionsEnabled !== false,
      hasCoaching: Boolean(s.hasCoaching),
      coachingIdPrefix: String(s.coachingIdPrefix || 'SC-2026-').trim().slice(0, 24),
      coachingIdNextSeq: Math.max(1, Math.floor(Number(s.coachingIdNextSeq) || 1)),
      coachingIdPadding: Math.min(8, Math.max(1, Math.floor(Number(s.coachingIdPadding) || 3))),
      coachingIdSuffix: String(s.coachingIdSuffix || '').trim().slice(0, 16),
      websiteConfig: nextWebsiteConfig,
    };
    if (nextWebsiteDraft) {
      brandingPayload.websiteDraft = nextWebsiteDraft;
    }
    if (nextWebsiteHistory) {
      brandingPayload.websiteHistory = nextWebsiteHistory;
    }

    const settingsChangedLabels = [
      ...changedSettingsLabels(
        (existingSettingsRow as Record<string, unknown> | null) ?? {},
        {
          school_name: String(s.schoolName || 'Success Sarthi').trim().slice(0, 120),
          cutoff_time: rawCutoffTime,
          school_gstin: String(s.schoolGstin || '').trim().slice(0, 30),
          student_id_prefix: String(s.studentIdPrefix || 'SS-2026-').trim().slice(0, 24),
          student_id_next_seq: Math.max(1, Math.floor(Number(s.studentIdNextSeq) || 1)),
          student_id_padding: Math.min(8, Math.max(1, Math.floor(Number(s.studentIdPadding) || 3))),
          student_id_suffix: String(s.studentIdSuffix || '').trim().slice(0, 16),
          storage_bucket: String(s.r2BucketName || 'success-sarthi-media').trim().slice(0, 80),
          storage_public_base_url: rawR2PublicBaseUrl.slice(0, 240),
        },
        {
          school_name: 'school name',
          cutoff_time: 'attendance cutoff',
          school_gstin: 'GSTIN',
          student_id_prefix: 'student ID format',
          student_id_next_seq: 'student ID sequence',
          student_id_padding: 'student ID format',
          student_id_suffix: 'student ID format',
          storage_bucket: 'storage',
          storage_public_base_url: 'storage',
        }
      ),
      ...changedSettingsLabels(
        existingBranding as unknown as Record<string, unknown>,
        brandingPayload,
        {
          schoolTagline: 'tagline',
          academicSession: 'academic session',
          heroBadgeText: 'hero badge',
          schoolAddress: 'address',
          schoolPhone: 'phone',
          schoolPhones: 'phone',
          schoolEmail: 'email',
          schoolLogoUrl: 'logo',
          schoolLogoKey: 'logo',
          showTopperBanner: 'topper banner',
          featuredTopperStudentId: 'featured topper',
          libraryCountDisplay: 'library count',
          sectionsEnabled: 'website sections',
          hasCoaching: 'coaching',
          coachingIdPrefix: 'coaching ID format',
          coachingIdNextSeq: 'coaching ID sequence',
          coachingIdPadding: 'coaching ID format',
          coachingIdSuffix: 'coaching ID format',
          websiteConfig: 'website configuration',
        }
      ),
    ];

    const savedRevision = new Date().toISOString();
    const [{ error }, { error: brandingError }] = await Promise.all([
      supabase.from('school_settings').upsert({
        school_id: schoolId,
        school_name: String(s.schoolName || 'Success Sarthi').trim().slice(0, 120),
        db_provider: s.dbProvider || 'postgres-rest',
        storage_bucket: String(s.r2BucketName || 'success-sarthi-media').trim().slice(0, 80),
        storage_public_base_url: rawR2PublicBaseUrl.slice(0, 240),
        cutoff_time: rawCutoffTime,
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
          data: brandingPayload,
          updated_at: savedRevision,
        },
        { onConflict: 'school_id,collection,id' }
      ),
    ]);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (brandingError) return NextResponse.json({ error: brandingError.message }, { status: 500 });

    invalidatePublicMediaCache();
    revalidatePath('/');

    after(async () => {
      await notifySettingsUpdated(supabase, {
        schoolId,
        schoolName: String(s.schoolName || 'Success Sarthi').trim(),
        cutoffTime: String(s.cutoffTime || '08:30').trim(),
        actorId: authCheck.user?.internalUserId || '',
        actorName: authCheck.user?.displayName || authCheck.user?.email || 'Owner',
        changedLabels: [...new Set(settingsChangedLabels)],
      }).catch(() => {});
    });

    const authoritativeSettings = await withResolvedSchoolLogo({
      ...s,
      schoolId,
      schoolLogoUrl: nextLogoUrl,
      schoolLogoKey: nextLogoKey,
      settingsRevision: savedRevision,
    } as SchoolSettings);
    return NextResponse.json(
      { ok: true, settings: authoritativeSettings, settingsRevision: savedRevision },
      {
        headers: {
          'Cache-Control': 'private, no-store',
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

  for (const rec of body.records) {
    if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || rec.id.trim().length === 0) {
      return NextResponse.json(
        { error: 'Every record must be an object with a non-empty string id.' },
        { status: 400 }
      );
    }
  }

  const dbStart = Date.now();
  const now = new Date().toISOString();
  const callerNormRole = normalizeRole(authCheck.user.role);
  let normalizedRecords: ({ id: string } & Record<string, unknown>)[] =
    body.collection === 'students' || body.collection === 'staff'
      ? body.records.map((rec) => {
          const next: { id: string } & Record<string, unknown> = { ...rec, id: String(rec.id).trim() };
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
      : body.records.map((rec) => {
          const next: { id: string } & Record<string, unknown> = { ...rec, id: String(rec.id).trim() };
          if (body.collection === 'notices' && callerNormRole === 'teacher') {
            next.senderName = authCheck.user!.displayName || authCheck.user!.email || 'Teacher';
            next.senderRole = authCheck.user!.role;
          } else if (body.collection === 'content') {
            next.mediaUrl = sanitizePersistedMediaUrl(typeof next.mediaUrl === 'string' ? next.mediaUrl : '');
          }
          return next;
        });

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

  // Enforce cardUid and cardCode uniqueness across both students and staff in this school
  if (body.collection === 'students' || body.collection === 'staff') {
    const incomingUids = new Map<string, string>();
    const incomingCodes = new Map<string, string>();
    for (const r of normalizedRecords) {
      const recId = String(r.id);
      const uid = typeof r.cardUid === 'string' ? normalizeNfcUid(r.cardUid) : '';
      const code = typeof r.cardCode === 'string' ? r.cardCode.trim().toUpperCase() : '';
      if (uid) {
        const prev = incomingUids.get(uid);
        if (prev && prev !== `${body.collection}:${recId}`) {
          return NextResponse.json(
            { error: `Duplicate NFC card UID "${uid}" in batch.` },
            { status: 409 }
          );
        }
        incomingUids.set(uid, `${body.collection}:${recId}`);
      }
      if (code) {
        const prev = incomingCodes.get(code);
        if (prev && prev !== `${body.collection}:${recId}`) {
          return NextResponse.json(
            { error: `Duplicate card code "${code}" in batch.` },
            { status: 409 }
          );
        }
        incomingCodes.set(code, `${body.collection}:${recId}`);
      }
    }

    if (incomingUids.size > 0 || incomingCodes.size > 0) {
      const { data: allPeople } = await supabase
        .from('erp_records')
        .select('collection, id, data')
        .eq('school_id', schoolId)
        .in('collection', ['students', 'staff']);
      for (const row of allPeople ?? []) {
        const rowKey = `${String(row.collection)}:${String(row.id)}`;
        const rowData = (row.data as Record<string, unknown> | null) ?? {};
        const existingUid = typeof rowData.cardUid === 'string' ? normalizeNfcUid(rowData.cardUid) : '';
        const existingCode = typeof rowData.cardCode === 'string' ? rowData.cardCode.trim().toUpperCase() : '';
        if (existingUid) {
          const match = incomingUids.get(existingUid);
          if (match && match !== rowKey) {
            return NextResponse.json(
              { error: `NFC card UID "${existingUid}" is already assigned to another ${row.collection} record.` },
              { status: 409 }
            );
          }
        }
        if (existingCode) {
          const match = incomingCodes.get(existingCode);
          if (match && match !== rowKey) {
            return NextResponse.json(
              { error: `Card code "${existingCode}" is already assigned to another ${row.collection} record.` },
              { status: 409 }
            );
          }
        }
      }
    }
  }

  // Snapshot existing rows for accurate create/update/status-change notifications and field preservation
  const recordIds = normalizedRecords.map((r) => String(r.id)).slice(0, 200);
  const previousById = new Map<string, Record<string, unknown>>();
  if (recordIds.length > 0) {
    const prevRes = await supabase
      .from('erp_records')
      .select('id, data, updated_at')
      .eq('school_id', schoolId)
      .eq('collection', body.collection)
      .in('id', recordIds);
    if (prevRes.error) {
      // Fail rather than silently stripping unknown fields on a DB hiccup.
      return NextResponse.json(
        { error: `Could not load existing records for safe update: ${prevRes.error.message}` },
        { status: 500 }
      );
    }
    for (const row of prevRes.data ?? []) {
      previousById.set(String(row.id), (row.data as Record<string, unknown>) ?? {});
    }
    // Optional compare-and-swap: when the client sends the revision it based
    // its edit on, a newer server row means another admin saved first.
    // Reject with 409 + the server copy instead of silently overwriting.
    // Clients that send no baseRevisions keep the legacy last-writer-wins.
    if (body.baseRevisions && typeof body.baseRevisions === 'object') {
      const conflicts: { id: string; serverRevision: unknown; serverRecord: Record<string, unknown> }[] = [];
      for (const row of prevRes.data ?? []) {
        const base = body.baseRevisions[String(row.id)];
        const serverRevision = (row as Record<string, unknown>).updated_at ?? null;
        if (typeof base === 'string' && base && serverRevision && String(serverRevision) !== base) {
          conflicts.push({
            id: String(row.id),
            serverRevision,
            serverRecord: (row.data as Record<string, unknown>) ?? {},
          });
        }
      }
      if (conflicts.length > 0) {
        return NextResponse.json(
          {
            error: 'Another admin updated this record first. Refresh to see the latest version, then re-apply your change.',
            conflicts,
          },
          { status: 409 }
        );
      }
    }
  }

  // For staff/executive modifying students, preserve protected fields from DB row so /api/erp/marks/submit cannot be bypassed
  if (body.collection === 'students' && (callerNormRole === 'staff' || callerNormRole === 'executive')) {
    normalizedRecords = normalizedRecords.map((rec) => {
      const prev = previousById.get(String(rec.id));
      const next = { ...rec };
      if (prev) {
        if ('marks' in prev) next.marks = prev.marks;
        else delete next.marks;
        if ('cardStatus' in prev) next.cardStatus = prev.cardStatus;
        else delete next.cardStatus;
        if ('virtualCardToken' in prev) next.virtualCardToken = prev.virtualCardToken;
        else delete next.virtualCardToken;
        if ('parentalConsent' in prev) next.parentalConsent = prev.parentalConsent;
        else delete next.parentalConsent;
      } else {
        delete next.marks;
        delete next.virtualCardToken;
        next.parentalConsent = false;
        if (next.cardStatus === 'revoked') next.cardStatus = 'active';
      }
      return next;
    });
  }

  // Preserve fields the sending client does not know about (e.g. a newer web
  // field edited from an older APK) instead of stripping them on upsert.
  // Incoming keys win, including explicit nulls, so known fields can be cleared.
  normalizedRecords = normalizedRecords.map((rec) => {
    const { _revision, ...cleanRec } = rec as Record<string, unknown> & { id: string };
    void _revision;
    return mergePreservingUnknownFields(
      previousById.get(String(rec.id)),
      cleanRec as { id: string } & Record<string, unknown>,
      CLEARABLE_FIELDS_BY_COLLECTION[body.collection] ?? []
    );
  });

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
      media_url: sanitizePersistedMediaUrl(item.mediaUrl),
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
    invalidatePublicMediaCache();
    revalidatePath('/');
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

  if (PUBLIC_REVALIDATE_COLLECTIONS.has(body.collection)) {
    revalidatePath('/');
  }

  const collectionName = body.collection;
  const actorId = authCheck.user.internalUserId;
  const actorName = authCheck.user.displayName || authCheck.user.email || 'Staff';
  after(async () => {
    await notifyErpCollectionMutation(supabase, {
      schoolId,
      collection: collectionName,
      records: normalizedRecords,
      previousById,
      actorId,
      actorName,
      mutationAt: now,
    }).catch(() => {});
  });

  return NextResponse.json(
    {
      ok: true,
      count: normalizedRecords.length,
      revisions: Object.fromEntries(normalizedRecords.map((rec) => [String(rec.id), now])),
    },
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
    config?: WebsiteConfig;
    note?: string;
    version?: number;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  if (body?.action === 'submitAdmission' && body.enquiry) {
    const rateCheck = checkAdmissionRateLimit(getClientIp(request));
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many admission requests from this IP. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfterSec ?? 60) },
        }
      );
    }

    const e = body.enquiry;
    const applicantName = String(e.applicantName || '').trim().slice(0, 120);
    const phone = String(e.phone || '').trim().slice(0, 20);
    const targetClass = String(e.targetClass || '').trim().slice(0, 40);
    const guardianName = String(e.guardianName || '').trim().slice(0, 120);
    const email = String(e.email || '').trim().slice(0, 160);
    const notes = String(e.notes || '').trim().slice(0, 600);
    if (!applicantName || !phone) {
      return NextResponse.json(
        { error: 'Applicant name and phone number are required.' },
        { status: 400 }
      );
    }

    let documentKey: string | null = null;
    if (e.documentKey !== undefined && e.documentKey !== null && String(e.documentKey).trim() !== '') {
      const candidateKey = String(e.documentKey).trim();
      if (
        candidateKey.length > 240 ||
        candidateKey.includes('..') ||
        candidateKey.includes('\\') ||
        candidateKey.includes('\0') ||
        !candidateKey.startsWith(`${schoolId}/admissions/`)
      ) {
        return NextResponse.json(
          { error: 'Invalid admission documentKey.' },
          { status: 400 }
        );
      }
      documentKey = candidateKey;
    }

    // Deterministic dedupe id: resubmitting the same enquiry (double tap,
    // retry, refresh) maps to the same record instead of a duplicate.
    const dedupeSource = [
      schoolId,
      phone.replace(/\D/g, ''),
      applicantName.toLowerCase(),
      targetClass.toLowerCase(),
      documentKey ?? '',
      new Date().toISOString().slice(0, 10),
    ].join('|');
    const id = `adm_${crypto.createHash('sha256').update(dedupeSource).digest('hex').slice(0, 32)}`;
    const createdAt = new Date().toISOString().slice(0, 10);
    const allowlistedAdmission = {
      id,
      schoolId,
      applicantName,
      targetClass,
      guardianName,
      phone,
      email,
      notes,
      ...(documentKey ? { documentKey } : {}),
      status: 'pending' as const,
      createdAt,
    };

    const [{ error }, { error: erpError }] = await Promise.all([
      supabase.from('admission_enquiries').insert({
        id,
        school_id: schoolId,
        applicant_name: applicantName,
        target_class: targetClass,
        guardian_name: guardianName,
        phone,
        email,
        notes,
        document_key: documentKey,
        status: 'pending',
      }),
      supabase.from('erp_records').upsert(
        {
          school_id: schoolId,
          collection: 'admissions',
          id,
          data: allowlistedAdmission,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school_id,collection,id' }
      ),
    ]);
    if (error && (error as { code?: string }).code === '23505') {
      return NextResponse.json({ ok: true, id, duplicate: true, storedIn: 'School Admissions Desk' });
    }
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (erpError) return NextResponse.json({ error: erpError.message }, { status: 500 });

    const documentName = e.documentName ? String(e.documentName).trim().slice(0, 140) : undefined;
    after(async () => {
      await notifyAdmissionSubmitted(supabase, {
        schoolId,
        admissionId: id,
        applicantName,
        targetClass,
        guardianName,
        phone,
        email,
        notes,
        documentName,
      }).catch(() => {});
    });

    return NextResponse.json({ ok: true, id, storedIn: 'School Admissions Desk' });
  }

  if (body?.action === 'publishWebsite' || body?.action === 'rollbackWebsite') {
    const adminCheck = await requireAdmin(supabase, request, schoolId);
    if (adminCheck.errorResponse || !adminCheck.user) return adminCheck.errorResponse!;

    const { data: brandingRow } = await supabase
      .from('erp_records')
      .select('data')
      .eq('school_id', schoolId)
      .eq('collection', 'settings')
      .eq('id', 'branding')
      .maybeSingle();
    const existingBranding = (brandingRow?.data as Partial<SchoolSettings> | null) ?? {};
    const existingConfig = sanitizeWebsiteConfig(existingBranding.websiteConfig) ?? DEFAULT_WEBSITE_CONFIG;
    const existingHistory = sanitizeWebsiteHistory(existingBranding.websiteHistory) ?? [];
    const maxHistoryVersion = existingHistory.reduce((max, h) => Math.max(max, h.version), 0);
    const nextVersion = Math.max(existingConfig.version, maxHistoryVersion, 0) + 1;
    const actorName = String(adminCheck.user.displayName || adminCheck.user.email || 'Owner').slice(0, 120);

    if (body.action === 'publishWebsite') {
      const candidateConfig = sanitizeWebsiteConfig(body.config ?? existingBranding.websiteDraft ?? existingConfig);
      if (!candidateConfig) {
        return NextResponse.json(
          { error: 'Valid website configuration or draft is required to publish.' },
          { status: 400 }
        );
      }
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : undefined;
      const reason = note ? `Published website v${nextVersion}: ${note}` : `Published website v${nextVersion}`;
      const result = await publishWebsiteSnapshot({
        supabase,
        schoolId,
        actorUid: adminCheck.user.internalUserId,
        actorName,
        actorRole: adminCheck.user.role,
        existingBranding,
        candidateConfig,
        existingHistory,
        nextVersion,
        action: 'PUBLISH_WEBSITE',
        reason,
        note,
      });
      if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
      invalidatePublicMediaCache();
      revalidatePath('/');
      after(async () => {
        await notifyWebsitePublished(supabase, {
          schoolId,
          version: nextVersion,
          actorId: adminCheck.user.internalUserId,
          actorName,
        }).catch(() => {});
      });
      return NextResponse.json({
        ok: true,
        version: nextVersion,
        websiteConfig: result.publishedConfig,
        websiteHistory: result.nextHistory,
        settingsRevision: result.publishedConfig.updatedAt,
      });
    }

    const targetVersion =
      typeof body.version === 'number' && Number.isFinite(body.version) ? Math.floor(body.version) : NaN;
    if (!Number.isFinite(targetVersion) || targetVersion < 1) {
      return NextResponse.json({ error: 'A valid target website version number is required.' }, { status: 400 });
    }
    const targetSnapshot = existingHistory.find((entry) => entry.version === targetVersion);
    if (!targetSnapshot) {
      return NextResponse.json(
        { error: `Website snapshot version v${targetVersion} was not found in history.` },
        { status: 404 }
      );
    }
    const result = await publishWebsiteSnapshot({
      supabase,
      schoolId,
      actorUid: adminCheck.user.internalUserId,
      actorName,
      actorRole: adminCheck.user.role,
      existingBranding,
      candidateConfig: targetSnapshot.config,
      existingHistory,
      nextVersion,
      action: 'ROLLBACK_WEBSITE',
      reason: `Rolled back website configuration to v${targetVersion} (published as v${nextVersion})`,
      note: `Rollback to v${targetVersion}`,
    });
    if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
    invalidatePublicMediaCache();
    revalidatePath('/');
    after(async () => {
      await notifyWebsitePublished(supabase, {
        schoolId,
        version: nextVersion,
        rolledBack: true,
        actorId: adminCheck.user.internalUserId,
        actorName,
      }).catch(() => {});
    });
    return NextResponse.json({
      ok: true,
      version: nextVersion,
      restoredFromVersion: targetVersion,
      websiteConfig: result.publishedConfig,
      websiteHistory: result.nextHistory,
      settingsRevision: result.publishedConfig.updatedAt,
    });
  }

  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  if (body?.action === 'appendAudit' && body.audit) {
    const a = body.audit;
    const id = `aud_${Date.now()}_${crypto.randomInt(100, 1000)}`;
    const now = new Date().toISOString();
    const [{ error }, { error: erpAuditError }] = await Promise.all([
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
    if (error || erpAuditError) {
      return NextResponse.json(
        { error: [error?.message, erpAuditError?.message].filter(Boolean).join('; ') },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, id });
  }

  if (body?.action === 'allocateStudentId') {
    const enrollmentType = normalizeEnrollmentType(body.enrollmentType);
    if (enrollmentType === 'coaching') {
      const rpc = await supabase.rpc('next_coaching_id', { p_school_id: schoolId });
      if (!rpc.error && typeof rpc.data === 'string' && rpc.data.trim()) {
        const { data: brandingAfter } = await supabase
          .from('erp_records')
          .select('data')
          .eq('school_id', schoolId)
          .eq('collection', 'settings')
          .eq('id', 'branding')
          .maybeSingle();
        const nextSeq = Number(
          (brandingAfter?.data as Partial<SchoolSettings> | null)?.coachingIdNextSeq ?? 1
        );
        return NextResponse.json({ studentId: rpc.data, nextSeq, enrollmentType: 'coaching' });
      }
      if (rpc.error && rpc.error.code !== '42883' && rpc.error.code !== 'PGRST202') {
        return NextResponse.json({ error: rpc.error.message }, { status: 503 });
      }
      console.warn('[allocateStudentId] next_coaching_id RPC not found; falling back to branding record update.');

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

  let { data: deletedRows, error } = await supabase
    .from('erp_records')
    .delete()
    .eq('school_id', schoolId)
    .eq('collection', collection)
    .eq('id', id)
    .select('id, data');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!deletedRows || deletedRows.length === 0) {
    // Fallback for legacy rows whose JSONB data.id differs from erp_records.id
    const { data: legacyRows, error: legacyErr } = await supabase
      .from('erp_records')
      .delete()
      .eq('school_id', schoolId)
      .eq('collection', collection)
      .eq('data->>id', id)
      .select('id, data');
    if (legacyErr) return NextResponse.json({ error: legacyErr.message }, { status: 500 });
    deletedRows = legacyRows;
  }
  if ((!deletedRows || deletedRows.length === 0) && collection === 'inventory') {
    // Extra fallback for legacy inventory rows keyed by SKU instead of id
    const { data: skuRows, error: skuErr } = await supabase
      .from('erp_records')
      .delete()
      .eq('school_id', schoolId)
      .eq('collection', collection)
      .eq('data->>sku', id)
      .select('id, data');
    if (skuErr) return NextResponse.json({ error: skuErr.message }, { status: 500 });
    deletedRows = skuRows;
  }
  if (!deletedRows || deletedRows.length === 0) {
    return NextResponse.json(
      { error: `Record not found or already deleted (${collection}:${id}).` },
      { status: 404 }
    );
  }

  if (collection === 'content') {
    const { error: syncError } = await supabase.from('school_content').delete().eq('school_id', schoolId).eq('id', id);
    if (syncError) return NextResponse.json({ error: syncError.message }, { status: 500 });
    invalidatePublicMediaCache();
  } else if (collection === 'admissions') {
    const { error: syncError } = await supabase.from('admission_enquiries').delete().eq('school_id', schoolId).eq('id', id);
    if (syncError) return NextResponse.json({ error: syncError.message }, { status: 500 });
  } else if (collection === 'students') {
    const nowIso = new Date().toISOString();
    const [credDel, fcmUpd, notifDel] = await Promise.all([
      supabase.from('student_credentials').delete().eq('school_id', schoolId).eq('student_id', id),
      supabase
        .from('fcm_tokens')
        .update({ enabled: false, invalidated_at: nowIso })
        .eq('school_id', schoolId)
        .eq('owner_type', 'student')
        .eq('owner_id', id),
      supabase
        .from('in_app_notifications')
        .delete()
        .eq('school_id', schoolId)
        .eq('recipient_type', 'student')
        .eq('recipient_id', id),
    ]);
    if (credDel.error) return NextResponse.json({ error: credDel.error.message }, { status: 500 });
    if (fcmUpd.error) return NextResponse.json({ error: fcmUpd.error.message }, { status: 500 });
    if (notifDel.error) return NextResponse.json({ error: notifDel.error.message }, { status: 500 });
  }

  if (PUBLIC_REVALIDATE_COLLECTIONS.has(collection)) {
    revalidatePath('/');
  }

  const deletedRecord =
    ((deletedRows[0] as { data?: Record<string, unknown> } | undefined)?.data as
      | Record<string, unknown>
      | undefined) ?? { id };
  const deleteActorId = authCheck.user.internalUserId;
  const deleteActorName = authCheck.user.displayName || authCheck.user.email || 'Staff';
  after(async () => {
    await notifyErpCollectionDeletion(supabase, {
      schoolId,
      collection,
      record: { ...deletedRecord, id: String(deletedRecord.id || id) },
      actorId: deleteActorId,
      actorName: deleteActorName,
    }).catch(() => {});
  });

  return NextResponse.json({ ok: true, id });
}
