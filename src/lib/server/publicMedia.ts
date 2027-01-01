import 'server-only';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { computeToppers } from '@/lib/erpHelpers';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { getAwsS3StorageClient, getR2StorageClient } from '@/lib/server/storageClient';
import { deriveLogoKeyFromUrl, isValidLogoKey, versionedLogoUrl } from '@/lib/storage/imageUpload';
import {
  DEFAULT_WEBSITE_CONFIG,
  INITIAL_SETTINGS,
} from '@/lib/seedData';
import type { NoticeRecord, PublicContentItem, SchoolClass, SchoolSettings, StudentRecord, WebsiteConfig } from '@/types/erp';

export const PUBLIC_MEDIA_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'logo']);

const PRESIGN_EXPIRES_SECONDS = 3600;
const PRESIGN_CACHE_TTL_MS = 50 * 60 * 1000; // 50 min TTL for 60 min signed URLs
const MAX_CACHE_ENTRIES = 500;

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const publicPresignCache = new Map<string, CachedSignedUrl>();

function getR2Client(): { client: ReturnType<typeof getR2StorageClient> extends infer T ? T extends { client: infer C } ? C : never : never; bucket: string } | null {
  const cfg = getR2StorageClient();
  if (!cfg) return null;
  return { client: cfg.client, bucket: cfg.bucket };
}

export function normalizeSchoolPhones(rawPhones?: unknown, legacyPhone?: unknown): string[] {
  const candidates: string[] = [];
  if (Array.isArray(rawPhones)) {
    for (const entry of rawPhones) {
      if (typeof entry === 'string') candidates.push(entry);
    }
  }
  if (candidates.length === 0 && typeof legacyPhone === 'string' && legacyPhone.trim()) {
    candidates.push(legacyPhone);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of candidates) {
    const cleaned = item.trim().slice(0, 60);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 10) break;
  }
  return result;
}

export function isPublicR2Key(rawKey: string | null | undefined): boolean {
  if (typeof rawKey !== 'string') return false;
  const trimmedKey = rawKey.trim();
  if (
    !trimmedKey ||
    trimmedKey.includes('..') ||
    trimmedKey.includes('\\') ||
    trimmedKey.includes('\0') ||
    trimmedKey.startsWith('/')
  ) {
    return false;
  }
  const segments = trimmedKey.split('/');
  if (segments.length < 3) return false;
  const schoolSegment = segments[0]?.trim() || '';
  const folder = segments[1]?.trim() || '';
  const fileSegment = segments[segments.length - 1]?.trim() || '';
  if (!schoolSegment || !folder || !fileSegment) return false;
  return PUBLIC_MEDIA_FOLDERS.has(folder);
}

export function sanitizePersistedMediaUrl(rawUrl: string | null | undefined): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^blob:/i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Resolve the authoritative logo URL for a settings record. The storage
 * key wins over any persisted URL: reads re-sign (or version) from the key
 * so app->web and web->app consumers always see the current logo even
 * when no public base URL is configured or a CDN cached the old URL.
 * An empty logo stays empty (removal propagates; never resurrects).
 */
export async function resolveSchoolLogoUrl(settings: {
  schoolLogoUrl?: string | null;
  schoolLogoKey?: string | null;
  settingsRevision?: string | null;
}): Promise<{ schoolLogoUrl: string; schoolLogoKey: string }> {
  const rawUrl = typeof settings.schoolLogoUrl === 'string' ? settings.schoolLogoUrl.trim() : '';
  const explicitKey = typeof settings.schoolLogoKey === 'string' ? settings.schoolLogoKey.trim() : '';
  const logoKey = isValidLogoKey(explicitKey)
    ? explicitKey
    : deriveLogoKeyFromUrl(rawUrl) ?? '';
  if (logoKey) {
    const signed = await signPublicR2UrlServer(logoKey);
    if (signed) {
      return {
        schoolLogoUrl: versionedLogoUrl(signed, logoKey, settings.settingsRevision || logoKey),
        schoolLogoKey: logoKey,
      };
    }
    // Storage temporarily unavailable: keep a versioned persisted URL if
    // we have one rather than clearing the logo in every header.
    if (rawUrl && !rawUrl.startsWith('blob:')) {
      return { schoolLogoUrl: versionedLogoUrl(rawUrl, logoKey), schoolLogoKey: logoKey };
    }
    return { schoolLogoUrl: '', schoolLogoKey: logoKey };
  }
  if (!rawUrl || rawUrl.startsWith('blob:')) return { schoolLogoUrl: '', schoolLogoKey: '' };
  return { schoolLogoUrl: rawUrl, schoolLogoKey: '' };
}

export async function withResolvedSchoolLogo<T extends SchoolSettings>(settings: T): Promise<T> {
  const resolved = await resolveSchoolLogoUrl(settings);
  return { ...settings, ...resolved };
}

export function invalidatePublicMediaCache(r2Key?: string): void {
  if (typeof r2Key === 'string' && r2Key.trim()) {
    publicPresignCache.delete(r2Key.trim());
    return;
  }
  publicPresignCache.clear();
}

export async function signPublicR2UrlServer(
  r2Key: string,
  expiresIn: number = PRESIGN_EXPIRES_SECONDS
): Promise<string | null> {
  const trimmedKey = typeof r2Key === 'string' ? r2Key.trim() : '';
  if (!isPublicR2Key(trimmedKey)) return null;

  const publicBase = process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, '');
  if (publicBase) {
    return versionedLogoUrl(`${publicBase}/${trimmedKey}`, trimmedKey);
  }

  const now = Date.now();
  const cached = publicPresignCache.get(trimmedKey);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const r2 = getR2Client() ?? getAwsS3StorageClient();
  if (!r2) return null;

  try {
    const command = new GetObjectCommand({
      Bucket: r2.bucket,
      Key: trimmedKey,
      ResponseCacheControl: 'public, max-age=300, stale-while-revalidate=3600',
    });
    const signedUrl = await getSignedUrl(r2.client, command, { expiresIn });

    if (publicPresignCache.size >= MAX_CACHE_ENTRIES) {
      for (const [k, entry] of publicPresignCache.entries()) {
        if (entry.expiresAt <= now) {
          publicPresignCache.delete(k);
        }
      }
      if (publicPresignCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = publicPresignCache.keys().next().value;
        if (oldestKey) publicPresignCache.delete(oldestKey);
      }
    }

    const ttlMs =
      expiresIn === PRESIGN_EXPIRES_SECONDS
        ? PRESIGN_CACHE_TTL_MS
        : Math.max(60_000, Math.floor(expiresIn * 1000 * 0.83));

    publicPresignCache.set(trimmedKey, {
      url: signedUrl,
      expiresAt: now + ttlMs,
    });
    return signedUrl;
  } catch {
    return null;
  }
}

export async function resolvePublicContentItems<
  T extends { mediaUrl?: string; r2Key?: string; section?: string; sortOrder?: number; id?: string },
>(items: T[]): Promise<T[]> {
  if (!Array.isArray(items) || items.length === 0) return [];

  const sorted = [...items].sort((a, b) => {
    const orderDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  const hasPublicBase = Boolean(process.env.R2_PUBLIC_BASE_URL?.trim());

  return Promise.all(
    sorted.map(async (item) => {
      const cleanUrl = sanitizePersistedMediaUrl(item.mediaUrl);
      const r2Key = typeof item.r2Key === 'string' ? item.r2Key.trim() : '';

      if (r2Key && isPublicR2Key(r2Key) && (!cleanUrl || !hasPublicBase)) {
        const resolvedUrl = await signPublicR2UrlServer(r2Key);
        if (resolvedUrl) {
          return { ...item, mediaUrl: resolvedUrl };
        }
      }

      if (cleanUrl !== item.mediaUrl) {
        return { ...item, mediaUrl: cleanUrl };
      }
      return item;
    })
  );
}

function stripPrivateSettingsForPublic(settings: SchoolSettings): Record<string, unknown> {
  return {
    schoolId: settings.schoolId,
    schoolName: settings.schoolName,
    schoolTagline: settings.schoolTagline,
    academicSession: settings.academicSession,
    heroBadgeText: settings.heroBadgeText,
    schoolAddress: settings.schoolAddress,
    schoolPhone: settings.schoolPhone,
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

export interface ServerPublicOverview {
  settings: Record<string, unknown>;
  items: PublicContentItem[];
  gallery: PublicContentItem[];
  classes: { id: string; name: string; section: string; monthlyFee?: number }[];
  notices?: NoticeRecord[];
  toppers: ReturnType<typeof computeToppers>;
  studentCount: number;
  classCount: number;
}

export async function loadServerPublicOverview(
  schoolId: string = process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
): Promise<ServerPublicOverview | null> {
  try {
    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return null;

    const safeSchoolId = String(schoolId || 'success-sarthi').slice(0, 64);

    const [
      { data: settingsRow },
      { data: brandingRow },
      { data: contentRows },
      { data: studentRows },
      { data: classRows },
      { data: noticeRows },
    ] = await Promise.all([
      supabase.from('school_settings').select('*').eq('school_id', safeSchoolId).maybeSingle(),
      supabase
        .from('erp_records')
        .select('data, updated_at')
        .eq('school_id', safeSchoolId)
        .eq('collection', 'settings')
        .eq('id', 'branding')
        .maybeSingle(),
      supabase
        .from('school_content')
        .select(
          'id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at'
        )
        .eq('school_id', safeSchoolId)
        .eq('visible', true)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
        .limit(40),
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', safeSchoolId)
        .eq('collection', 'students'),
      supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', safeSchoolId)
        .eq('collection', 'classes'),
      supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', safeSchoolId)
        .eq('collection', 'notices')
        .order('updated_at', { ascending: false })
        .limit(30),
    ]);

    const sData = settingsRow as Record<string, unknown> | null;
    const bData = (brandingRow?.data as Partial<SchoolSettings> | null) ?? null;

    const settings: SchoolSettings = {
      schoolId: String(sData?.school_id ?? safeSchoolId),
      schoolName: String(sData?.school_name ?? INITIAL_SETTINGS.schoolName),
      dbProvider: (sData?.db_provider as SchoolSettings['dbProvider']) || 'postgres-rest',
      r2BucketName: String(sData?.storage_bucket ?? INITIAL_SETTINGS.r2BucketName),
      r2PublicBaseUrl: String(sData?.storage_public_base_url ?? INITIAL_SETTINGS.r2PublicBaseUrl),
      cutoffTime: String(sData?.cutoff_time ?? INITIAL_SETTINGS.cutoffTime),
      schoolGstin: String(sData?.school_gstin ?? INITIAL_SETTINGS.schoolGstin),
      studentIdPrefix: String(sData?.student_id_prefix ?? INITIAL_SETTINGS.studentIdPrefix),
      studentIdNextSeq: Number(sData?.student_id_next_seq ?? INITIAL_SETTINGS.studentIdNextSeq),
      studentIdPadding: Number(sData?.student_id_padding ?? INITIAL_SETTINGS.studentIdPadding),
      studentIdSuffix: String(sData?.student_id_suffix ?? INITIAL_SETTINGS.studentIdSuffix),
      schoolTagline: bData?.schoolTagline ?? INITIAL_SETTINGS.schoolTagline,
      academicSession: bData?.academicSession ?? INITIAL_SETTINGS.academicSession ?? '2026–27',
      heroBadgeText: bData?.heroBadgeText ?? INITIAL_SETTINGS.heroBadgeText,
      schoolAddress: bData?.schoolAddress ?? '',
      schoolPhone: normalizeSchoolPhones(bData?.schoolPhones, bData?.schoolPhone)[0] ?? '',
      schoolPhones: normalizeSchoolPhones(bData?.schoolPhones, bData?.schoolPhone),
      schoolEmail: bData?.schoolEmail ?? '',
      schoolLogoUrl: bData?.schoolLogoUrl ?? '',
      schoolLogoKey: bData?.schoolLogoKey ?? '',
      schoolLogoContentType: bData?.schoolLogoContentType,
      schoolLogoSize: bData?.schoolLogoSize,
      schoolLogoWidth: bData?.schoolLogoWidth,
      schoolLogoHeight: bData?.schoolLogoHeight,
      settingsRevision: (brandingRow as { updated_at?: string } | null)?.updated_at ?? '',
      showTopperBanner: bData?.showTopperBanner ?? true,
      featuredTopperStudentId: bData?.featuredTopperStudentId ?? '',
      libraryCountDisplay: bData?.libraryCountDisplay ?? '',
      sectionsEnabled: bData?.sectionsEnabled !== false,
      hasCoaching: Boolean(bData?.hasCoaching ?? false),
      websiteConfig: (bData?.websiteConfig as WebsiteConfig | undefined) ?? DEFAULT_WEBSITE_CONFIG,
    };

    const rawItems: PublicContentItem[] = (contentRows ?? []).map((row) => ({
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

    const resolvedSettings = await withResolvedSchoolLogo(settings);
    const publicItems = await resolvePublicContentItems(rawItems);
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
        schoolId: safeSchoolId,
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

    const rawStudents = (studentRows ?? []).map((r) => r.data) as StudentRecord[];
    const rawToppers =
      settings.showTopperBanner === false
        ? { overall: null, byClass: [] }
        : computeToppers(rawStudents, {
            featuredTopperStudentId: settings.featuredTopperStudentId,
            publicOnly: true,
            sectionsEnabled: settings.sectionsEnabled !== false,
          });

    return {
      settings: stripPrivateSettingsForPublic(resolvedSettings),
      items: publicItems,
      gallery,
      classes: publicClasses,
      notices: publicNotices,
      toppers: {
        overall: maskTopperForPublic(rawToppers.overall),
        byClass: rawToppers.byClass.map((t) => maskTopperForPublic(t)),
      },
      studentCount: rawStudents.length,
      classCount: rawClasses.length,
    };
  } catch {
    return null;
  }
}
