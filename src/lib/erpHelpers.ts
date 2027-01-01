import type { PublicTopper, SchoolSettings, StudentRecord } from '../types/erp';

/**
 * Collision-resistant client record ID. Millisecond-only IDs collide when two
 * admins (or a fast double submit) create records in the same millisecond;
 * a UUID suffix makes that practically impossible while keeping the readable
 * collection prefix existing data uses.
 */
export function newRecordId(prefix: string): string {
  const clean = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'rec';
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${clean}-${uuid}`;
}

/**
 * Shallow-merge a stored ERP record under an incoming update so fields the
 * sending client does not know about (newer web fields edited from an older
 * APK, or vice versa) survive the whole-record upsert. Incoming keys always
 * win, including explicit nulls, so a client can still clear a field it knows.
 */
export function mergePreservingUnknownFields<T extends Record<string, unknown>>(
  previous: Record<string, unknown> | null | undefined,
  incoming: T,
  clearableFields: readonly string[] = []
): T {
  if (!previous || typeof previous !== 'object') return incoming;
  const merged: Record<string, unknown> = { ...previous, ...incoming };
  // Clients that omit nulls (Android explicitNulls=false, web undefined)
  // clear a known nullable field by leaving it out; honour that instead of
  // resurrecting the old value. Truly unknown fields are still preserved.
  for (const field of clearableFields) {
    if (!(field in incoming)) delete merged[field];
  }
  return merged as T;
}

/** Known nullable fields a client may clear by omission, per ERP collection. */
export const CLEARABLE_FIELDS_BY_COLLECTION: Record<string, readonly string[]> = {
  students: ['email', 'cardUid', 'photoUrl', 'photoR2Key', 'dateOfBirth', 'address', 'rollNo', 'virtualCardToken'],
  staff: ['email', 'cardUid', 'photoUrl', 'photoR2Key'],
  admissions: ['documentKey', 'documentName'],
  classes: ['capacity', 'classTeacherId', 'coTeachers'],
  content: ['r2Key'],
  notices: ['senderName', 'senderRole'],
  bills: ['reason', 'gatewayEventId'],
  inventory: ['issuedTo', 'classTag'],
  academics: ['description', 'dueDate', 'publishedAt'],
};

export const DEFAULT_SUBJECTS: readonly string[] = [
  'Mathematics',
  'Science',
  'English',
  'Hindi',
  'Social Studies',
  'Computer Science',
  'Physics',
  'Chemistry',
  'Biology',
  'Sanskrit',
  'General Knowledge',
  'Physical Education',
  'Art & Craft',
];

export const DEFAULT_EXAMS: readonly string[] = [
  'Unit Test 1',
  'Unit Test 2',
  'Mid-Term / Half-Yearly',
  'Pre-Board',
  'Final / Annual Exam',
];

/**
 * Formats a student login ID according to Admin-configured sequence rules.
 * Example: prefix="SS-2026-", nextSeq=105, padding=4, suffix="" => "SS-2026-0105"
 */
export function formatStudentId(
  settings: Pick<SchoolSettings, 'studentIdPrefix' | 'studentIdPadding' | 'studentIdSuffix'>,
  sequenceNumber: number
): string {
  const safeSeq = Math.max(0, Math.floor(Number.isFinite(sequenceNumber) ? sequenceNumber : 1));
  const padding = Math.max(0, Math.min(10, Math.floor(Number(settings.studentIdPadding ?? 0))));
  const numberPart = padding > 0 ? String(safeSeq).padStart(padding, '0') : String(safeSeq);
  return `${settings.studentIdPrefix ?? ''}${numberPart}${settings.studentIdSuffix ?? ''}`;
}

/**
 * Formats a coaching student ID using the separate coaching sequence rules.
 * Example: coachingIdPrefix="SC-2026-", nextSeq=1, padding=3, suffix="" => "SC-2026-001"
 */
export function formatCoachingId(
  settings: Pick<SchoolSettings, 'coachingIdPrefix' | 'coachingIdPadding' | 'coachingIdSuffix'>,
  sequenceNumber: number
): string {
  return formatStudentId(
    {
      studentIdPrefix: settings.coachingIdPrefix ?? 'SC-2026-',
      studentIdPadding: settings.coachingIdPadding ?? 3,
      studentIdSuffix: settings.coachingIdSuffix ?? '',
    },
    sequenceNumber
  );
}

export function formatEnrollmentStudentId(
  settings: Pick<
    SchoolSettings,
    | 'studentIdPrefix'
    | 'studentIdPadding'
    | 'studentIdSuffix'
    | 'coachingIdPrefix'
    | 'coachingIdPadding'
    | 'coachingIdSuffix'
  >,
  enrollmentType: 'school' | 'coaching',
  sequenceNumber: number
): string {
  return enrollmentType === 'coaching'
    ? formatCoachingId(settings, sequenceNumber)
    : formatStudentId(settings, sequenceNumber);
}

export function normalizeEnrollmentType(raw?: string | null): 'school' | 'coaching' {
  return String(raw || '').trim().toLowerCase() === 'coaching' ? 'coaching' : 'school';
}

/**
 * Returns whether the current school uses Sections (e.g., A, B, C) inside classes.
 * Defaults to true for backward compatibility unless explicitly disabled for the school.
 */
export function areSectionsEnabled(settings?: Pick<SchoolSettings, 'sectionsEnabled'> | null): boolean {
  return settings?.sectionsEnabled !== false;
}

/**
 * Formats a class display label respecting the school's sectionsEnabled setting.
 * When disabled or section is empty, omits the section and trailing dash completely (e.g. "Grade 5").
 */
export function formatClassLabel(
  className?: string | null,
  section?: string | null,
  sectionsEnabled = true
): string {
  const cleanClass = String(className || '').trim();
  const cleanSection = String(section || '').trim();
  if (!cleanClass) return sectionsEnabled && cleanSection ? cleanSection : '';
  if (!sectionsEnabled || !cleanSection) return cleanClass;
  return `${cleanClass}-${cleanSection}`;
}

/**
 * Builds a normalized lowercase key for comparing classes with or without sections.
 */
export function formatClassKey(
  className?: string | null,
  section?: string | null,
  sectionsEnabled = true
): string {
  return formatClassLabel(className, section, sectionsEnabled).toLowerCase();
}

/**
 * Safely splits a class tag like "Grade 5-A" or "Grade 5" into { className, section }.
 * When sectionsEnabled is false, preserves the entire string as className and sets section="".
 */
export function splitClassTag(
  tag?: string | null,
  sectionsEnabled = true
): { className: string; section: string } {
  const raw = String(tag || '').trim();
  if (!raw) return { className: '', section: '' };
  if (!sectionsEnabled) {
    const idx = raw.lastIndexOf('-');
    // Only strip a trailing single-token section suffix when converting legacy tags like "Grade 5-A"
    if (idx > 0 && raw.length - idx - 1 <= 2 && /^[a-z0-9]{1,2}$/i.test(raw.slice(idx + 1).trim())) {
      return { className: raw.slice(0, idx).trim(), section: '' };
    }
    return { className: raw, section: '' };
  }
  const idx = raw.lastIndexOf('-');
  if (idx <= 0) return { className: raw, section: '' };
  return {
    className: raw.slice(0, idx).trim(),
    section: raw.slice(idx + 1).trim(),
  };
}

export function calculateGrade(score: number, maxScore: number): string {
  if (!maxScore || maxScore <= 0) return '-';
  const pct = (score / maxScore) * 100;
  if (pct >= 91) return 'A1';
  if (pct >= 81) return 'A2';
  if (pct >= 71) return 'B1';
  if (pct >= 61) return 'B2';
  if (pct >= 51) return 'C1';
  if (pct >= 41) return 'C2';
  if (pct >= 33) return 'D';
  return 'E';
}

export function computeStudentPercentage(student: StudentRecord): {
  totalScore: number;
  totalMax: number;
  percentage: number;
  grade: string;
} | null {
  const validMarks = (student.marks || []).filter((m) => (m.maxScore || 0) > 0 && Number.isFinite(m.score));
  if (validMarks.length === 0) return null;
  const totalScore = validMarks.reduce((sum, m) => sum + m.score, 0);
  const totalMax = validMarks.reduce((sum, m) => sum + m.maxScore, 0);
  if (totalMax <= 0 || totalScore <= 0) return null;
  const percentage = Math.round((totalScore / totalMax) * 1000) / 10;
  return { totalScore, totalMax, percentage, grade: calculateGrade(totalScore, totalMax) };
}

/**
 * Computes overall school topper and per-class toppers.
 * When publicOnly=true, respects DPDP parentalConsent (masks name/photo if consent not granted).
 */
export function computeToppers(
  students: StudentRecord[],
  options?: { featuredTopperStudentId?: string; publicOnly?: boolean; sectionsEnabled?: boolean }
): { overall: PublicTopper | null; byClass: PublicTopper[] } {
  const sectionsEnabled = options?.sectionsEnabled !== false;
  const scored = students
    .filter((s) => s.status !== 'transferred')
    .map((student) => {
      const summary = computeStudentPercentage(student);
      if (!summary) return null;
      return { student, summary };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.summary.percentage - a.summary.percentage);

  if (scored.length === 0) return { overall: null, byClass: [] };

  const toPublic = (
    entry: { student: StudentRecord; summary: { totalScore: number; totalMax: number; percentage: number; grade: string } },
    scope: 'overall' | 'class'
  ): PublicTopper => {
    const s = entry.student;
    const consented = Boolean(s.parentalConsent);
    const publicSafe = options?.publicOnly ? consented : true;
    const classLabel = formatClassLabel(s.className, s.section, sectionsEnabled);
    return {
      studentId: s.id,
      name: publicSafe ? s.name : `${classLabel} Topper`,
      className: s.className,
      section: sectionsEnabled ? s.section : '',
      percentage: entry.summary.percentage,
      grade: entry.summary.grade,
      totalScore: entry.summary.totalScore,
      totalMax: entry.summary.totalMax,
      photoUrl: publicSafe ? s.photoUrl : undefined,
      achievement: publicSafe ? s.achievements?.[0] : undefined,
      consentVerified: consented,
      scope,
    };
  };

  const featured = options?.featuredTopperStudentId
    ? scored.find((e) => e.student.id === options.featuredTopperStudentId || e.student.loginId === options.featuredTopperStudentId)
    : undefined;
  const preferredPublic = options?.publicOnly ? scored.find((e) => e.student.parentalConsent) : undefined;
  const overallEntry = featured || preferredPublic || scored[0];

  const byClassMap = new Map<string, typeof scored[number]>();
  for (const entry of scored) {
    const key = formatClassKey(entry.student.className, entry.student.section, sectionsEnabled);
    const existing = byClassMap.get(key);
    if (!existing) {
      byClassMap.set(key, entry);
    } else if (options?.publicOnly && !existing.student.parentalConsent && entry.student.parentalConsent) {
      // Prefer consented topper when showing publicly
      byClassMap.set(key, entry);
    }
  }

  return {
    overall: toPublic(overallEntry, 'overall'),
    byClass: Array.from(byClassMap.values())
      .sort((a, b) =>
        formatClassLabel(a.student.className, a.student.section, sectionsEnabled).localeCompare(
          formatClassLabel(b.student.className, b.student.section, sectionsEnabled)
        )
      )
      .map((entry) => toPublic(entry, 'class')),
  };
}

/**
 * Compresses an uploaded image into a passport-size (3:4, 240x320) JPEG data URI
 * so photos persist reliably in Supabase JSONB even when R2 isn't configured yet.
 */
export async function compressPassportPhotoToDataUrl(file: File, width = 240, height = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable.'));
        // Center-crop to 3:4 passport aspect ratio
        const targetRatio = width / height;
        const srcRatio = img.width / img.height;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (srcRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function sanitizeIdToken(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48);
}

export function downloadJsonFile(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Normalizes hardware NFC UIDs consistently across Web NFC (colon-separated lowercase)
 * and Android NfcAdapter (continuous uppercase hex). Strips ':', '-', and whitespace.
 */
export function normalizeNfcUid(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/[:\-\s]+/g, '').toUpperCase();
}

/**
 * Converts a Unix millisecond timestamp to an IST (UTC+05:30) YYYY-MM-DD attendance date key.
 * Matches backend and Android campus local timezone rules.
 */
export function toIstDateKey(timestampMs: number = Date.now()): string {
  const safeMs = Number.isFinite(timestampMs) ? timestampMs : Date.now();
  return new Date(safeMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

