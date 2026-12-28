import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { formatClassLabel, normalizeNfcUid, toIstDateKey } from '@/lib/erpHelpers';
import {
  INITIAL_CLASSES,
  INITIAL_READERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF,
  INITIAL_STUDENTS,
} from '@/lib/seedData';
import type {
  AttendanceEvent,
  CardReaderDevice,
  SchoolClass,
  StaffRecord,
  StudentRecord,
} from '@/types/erp';
import { notifyNfcAttendanceEvent } from './notificationTriggers';

export const DEV_TEST_HCE_AID = 'F0394148148100';
export const DEV_TEST_HCE_TOKEN = 'TEST-CARD-1001';
export const DUPLICATE_TAP_WINDOW_MS = 2 * 60 * 1000;

export type NfcCredentialType = 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID';

export type NfcTapOutcome =
  | 'MARKED'
  | 'ALREADY_MARKED'
  | 'UNKNOWN_CARD'
  | 'INVALID_CARD'
  | 'READER_UNAUTHORIZED'
  | 'CARD_REVOKED'
  | 'UNSUPPORTED_CARD';

export interface NfcTapInput {
  readerId: string;
  credentialType: string;
  credential: string;
  technology?: string;
  sessionId?: string;
  clientEventId?: string;
  timestamp?: string;
  fromOfflineSync?: boolean;
}

export interface NfcTapResponse {
  success: boolean;
  status: NfcTapOutcome;
  message: string;
  student?: {
    id: string;
    loginId?: string;
    name: string;
    className: string;
    personType: 'student' | 'teacher';
  };
  attendance?: {
    id: string;
    status: 'PRESENT' | 'LATE' | 'TAP_OUT' | 'DUPLICATE' | 'REJECTED';
    eventType: AttendanceEvent['eventType'];
    dateKey: string;
    timestampMs: number;
  };
  idempotentReplay?: boolean;
  credentialType: string;
  technology: string;
  clientEventId?: string;
}

export interface NfcStudentProjection {
  id: string;
  loginId?: string;
  name: string;
  className: string;
  section: string;
  cardCode?: string;
  cardUid?: string;
  virtualCardToken?: string;
  cardStatus?: StudentRecord['cardStatus'];
}

export interface NfcStaffProjection {
  id: string;
  name: string;
  department: string;
  cardCode?: string;
  cardUid?: string;
}

interface RevokedCredentialRecord {
  id: string;
  credential: string;
  reason?: string;
  revokedAt?: string;
}

export interface NfcLoadedState {
  readers: CardReaderDevice[];
  students: NfcStudentProjection[];
  staff: NfcStaffProjection[];
  attendance: AttendanceEvent[];
  classes: SchoolClass[];
  revocations: RevokedCredentialRecord[];
  cutoffTime: string;
  schoolName: string;
  sectionsEnabled: boolean;
  dbMs: number;
}

function normalizeCredentialType(raw: string | undefined | null): NfcCredentialType | null {
  const val = (raw || '').trim().toUpperCase();
  if (val === 'HCE_TOKEN' || val === 'NDEF' || val === 'PHYSICAL_ISO_DEP' || val === 'RAW_UID') {
    return val;
  }
  return null;
}

function isLateAgainstCutoff(timestampMs: number, cutoffTime: string): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec((cutoffTime || '08:30').trim());
  if (!match) return false;
  const cutoffMinutes = Number(match[1]) * 60 + Number(match[2]);
  // Use IST (UTC+05:30) as campus local time for Success Sarthi
  const istDate = new Date(timestampMs + 5.5 * 60 * 60 * 1000);
  const currentMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
  return currentMinutes > cutoffMinutes;
}

function formatIstClock(timestampMs: number): string {
  const istDate = new Date(timestampMs + 5.5 * 60 * 60 * 1000);
  const hh = String(istDate.getUTCHours()).padStart(2, '0');
  const mm = String(istDate.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

function matchesCredential(
  rawCandidate: string | undefined | null,
  rawNormalized: string,
  compactUid: string,
  allowCompactMatch: boolean
): boolean {
  if (!rawCandidate) return false;
  const candUpper = rawCandidate.trim().toUpperCase();
  if (!candUpper) return false;
  if (candUpper === rawNormalized) return true;
  if (allowCompactMatch && compactUid.length >= 4 && normalizeNfcUid(candUpper) === compactUid) {
    return true;
  }
  return false;
}

/**
 * Loads only the minimal fields required for NFC attendance processing:
 * - Excludes heavy Base64 student photos, marks, and achievements via JSONB projection
 * - Scopes attendance rows to the target IST dateKey(s) (+ optional clientEventId/recent limit)
 */
export async function loadSchoolErpCollectionsForNfc(
  supabase: SupabaseClient,
  schoolId: string,
  options?: {
    dateKeys?: string[];
    recentLimit?: number;
    includeAttendance?: boolean;
  }
): Promise<NfcLoadedState> {
  const startedAt = Date.now();
  const targetDates =
    options?.dateKeys && options.dateKeys.length > 0
      ? Array.from(new Set(options.dateKeys))
      : [toIstDateKey(Date.now())];

  const attendanceQuery =
    options?.includeAttendance === false
      ? Promise.resolve({ data: [] as { data: AttendanceEvent }[], error: null })
      : options?.recentLimit
      ? supabase
          .from('erp_records')
          .select('data')
          .eq('school_id', schoolId)
          .eq('collection', 'attendance')
          .order('updated_at', { ascending: false })
          .limit(options.recentLimit)
      : supabase
          .from('erp_records')
          .select('data')
          .eq('school_id', schoolId)
          .eq('collection', 'attendance')
          .in('data->>dateKey', targetDates);

  const [readersRes, studentsRes, staffRes, attendanceRes, classesRes, revocationsRes, settingsRes, brandingRes] =
    await Promise.all([
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'readers'),
      supabase
        .from('erp_records')
        .select(
          'id, data_id:data->>id, loginId:data->>loginId, name:data->>name, className:data->>className, section:data->>section, cardCode:data->>cardCode, cardUid:data->>cardUid, virtualCardToken:data->>virtualCardToken, cardStatus:data->>cardStatus'
        )
        .eq('school_id', schoolId)
        .eq('collection', 'students'),
      supabase
        .from('erp_records')
        .select(
          'id, data_id:data->>id, name:data->>name, department:data->>department, cardCode:data->>cardCode, cardUid:data->>cardUid'
        )
        .eq('school_id', schoolId)
        .eq('collection', 'staff'),
      attendanceQuery,
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'classes'),
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'nfc_revocations'),
      supabase
        .from('school_settings')
        .select('school_name, cutoff_time')
        .eq('school_id', schoolId)
        .maybeSingle(),
      supabase
        .from('erp_records')
        .select('data')
        .eq('school_id', schoolId)
        .eq('collection', 'settings')
        .eq('id', 'branding')
        .maybeSingle(),
    ]);

  const firstError =
    readersRes.error ||
    studentsRes.error ||
    staffRes.error ||
    attendanceRes.error ||
    classesRes.error ||
    revocationsRes.error;
  if (firstError) {
    throw new Error(firstError.message);
  }

  const readersRaw = (readersRes.data ?? []).map((r) => r.data as CardReaderDevice);
  const studentsProjected: NfcStudentProjection[] = (studentsRes.data ?? []).map((r) => ({
    id: String((r as Record<string, unknown>).data_id || r.id || ''),
    loginId: r.loginId ? String(r.loginId) : undefined,
    name: String(r.name || ''),
    className: String(r.className || ''),
    section: String(r.section || ''),
    cardCode: r.cardCode ? String(r.cardCode) : undefined,
    cardUid: r.cardUid ? String(r.cardUid) : undefined,
    virtualCardToken: r.virtualCardToken ? String(r.virtualCardToken) : undefined,
    cardStatus: (r.cardStatus as StudentRecord['cardStatus']) || 'active',
  }));
  const staffProjected: NfcStaffProjection[] = (staffRes.data ?? []).map((r) => ({
    id: String((r as Record<string, unknown>).data_id || r.id || ''),
    name: String(r.name || ''),
    department: String(r.department || ''),
    cardCode: r.cardCode ? String(r.cardCode) : undefined,
    cardUid: r.cardUid ? String(r.cardUid) : undefined,
  }));
  const classesRaw = (classesRes.data ?? []).map((r) => r.data as SchoolClass);
  const revocationsRaw = (revocationsRes.data ?? []).map((r) => r.data as RevokedCredentialRecord);
  const attendanceRaw = (attendanceRes.data ?? []).map((r) => r.data as AttendanceEvent);

  return {
    readers: readersRaw.length > 0 ? readersRaw : INITIAL_READERS,
    students:
      studentsProjected.length > 0
        ? studentsProjected
        : INITIAL_STUDENTS.map((s) => ({
            id: s.id,
            loginId: s.loginId,
            name: s.name,
            className: s.className,
            section: s.section,
            cardCode: s.cardCode,
            cardUid: s.cardUid,
            virtualCardToken: s.virtualCardToken,
            cardStatus: s.cardStatus,
          })),
    staff:
      staffProjected.length > 0
        ? staffProjected
        : INITIAL_STAFF.map((t: StaffRecord) => ({
            id: t.id,
            name: t.name,
            department: t.department,
            cardCode: t.cardCode,
            cardUid: t.cardUid,
          })),
    attendance: attendanceRaw,
    classes: classesRaw.length > 0 ? classesRaw : INITIAL_CLASSES,
    revocations: revocationsRaw,
    cutoffTime: String(settingsRes.data?.cutoff_time ?? INITIAL_SETTINGS.cutoffTime),
    schoolName: String(settingsRes.data?.school_name ?? INITIAL_SETTINGS.schoolName),
    sectionsEnabled: (brandingRes.data?.data as { sectionsEnabled?: boolean } | null)?.sectionsEnabled !== false,
    dbMs: Date.now() - startedAt,
  };
}

export function buildAttendanceSessions(classes: SchoolClass[], cutoffTime: string, sectionsEnabled = true) {
  const today = toIstDateKey(Date.now());
  return [
    {
      id: `morning-gate-${today}`,
      label: `Morning Gate Arrival (Cut-off ${cutoffTime})`,
      dateKey: today,
      kind: 'gate',
    },
    {
      id: `dismissal-${today}`,
      label: 'Afternoon Dismissal / Tap-Out',
      dateKey: today,
      kind: 'dismissal',
    },
    ...classes.map((cls) => ({
      id: `cls-${cls.id}-${today}`,
      label: `${formatClassLabel(cls.name, cls.section, sectionsEnabled)} Classroom`,
      dateKey: today,
      kind: 'class',
    })),
  ];
}

async function persistAttendanceEvent(
  supabase: SupabaseClient,
  schoolId: string,
  event: AttendanceEvent,
  actorUid: string,
  actorName: string,
  actorRole: string
): Promise<{ conflictDuplicate: boolean }> {
  const nowIso = new Date().toISOString();
  const { error } = await supabase.from('erp_records').upsert(
    {
      school_id: schoolId,
      collection: 'attendance',
      id: event.id,
      data: event,
      updated_at: nowIso,
    },
    { onConflict: 'school_id,collection,id' }
  );
  if (error) {
    // 23505 = unique violation from uq_erp_attendance_tap_in_daily (concurrent tap guard)
    if (error.code === '23505' || /duplicate key/i.test(error.message || '')) {
      return { conflictDuplicate: true };
    }
    throw new Error(error.message);
  }

  // Non-blocking audit record for rejected/revoked/unauthorized taps
  if (event.eventType === 'rejected_blocked' || event.eventType === 'rejected_unknown') {
    const auditId = `aud_nfc_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    void supabase
      .from('audit_logs')
      .insert({
        id: auditId,
        school_id: schoolId,
        actor_uid: actorUid.slice(0, 128),
        actor_name: actorName.slice(0, 120),
        actor_role: actorRole,
        action: event.eventType.toUpperCase(),
        entity_type: 'nfc_attendance',
        entity_id: event.cardCode.slice(0, 80),
        reason: String(event.reason || 'NFC tap rejected').slice(0, 300),
      })
      .then(
        () => undefined,
        () => undefined
      );
  }

  return { conflictDuplicate: false };
}

async function findExistingEventByClientId(
  supabase: SupabaseClient,
  schoolId: string,
  clientEventId: string
): Promise<AttendanceEvent | null> {
  const sanitizedId = `att_${clientEventId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`;
  const safeFilterValue = clientEventId.replace(/[^a-zA-Z0-9_.:-]/g, '');
  const orClause = safeFilterValue
    ? `id.eq.${sanitizedId},data->>clientEventId.eq.${safeFilterValue}`
    : `id.eq.${sanitizedId}`;
  const { data, error } = await supabase
    .from('erp_records')
    .select('data')
    .eq('school_id', schoolId)
    .eq('collection', 'attendance')
    .or(orClause)
    .limit(1)
    .maybeSingle();
  if (error || !data?.data) return null;
  return data.data as AttendanceEvent;
}

async function findExistingTapIn(
  supabase: SupabaseClient,
  schoolId: string,
  personId: string,
  dateKey: string
): Promise<AttendanceEvent | null> {
  const { data, error } = await supabase
    .from('erp_records')
    .select('data')
    .eq('school_id', schoolId)
    .eq('collection', 'attendance')
    .eq('data->>personId', personId)
    .eq('data->>dateKey', dateKey)
    .eq('data->>eventType', 'tap_in')
    .limit(1)
    .maybeSingle();
  if (error || !data?.data) return null;
  return data.data as AttendanceEvent;
}

export async function processNfcAttendanceTap(params: {
  supabase: SupabaseClient;
  schoolId: string;
  input: NfcTapInput;
  actorUid: string;
  actorName: string;
  actorRole: string;
  preloaded?: NfcLoadedState;
}): Promise<{ httpStatus: number; body: NfcTapResponse; dbMs: number }> {
  const { supabase, schoolId, input, actorUid, actorName, actorRole } = params;
  const dbStart = Date.now();
  const appEnv = resolveAppEnvironment();
  const isProd = appEnv === 'production';

  const credentialType = normalizeCredentialType(input.credentialType);
  const technology = String(input.technology || credentialType || 'UNKNOWN').trim().slice(0, 48);
  const rawCredential = String(input.credential || '').trim();
  const normalizedCredential = rawCredential.toUpperCase();
  const compactUid = normalizeNfcUid(rawCredential);
  // Canonical stored value: strip separators for hardware RAW_UID, preserve token format otherwise
  const storedCredential =
    credentialType === 'RAW_UID' && compactUid.length >= 4 ? compactUid : normalizedCredential;
  const readerId = String(input.readerId || '').trim().slice(0, 80);
  const sessionId = String(input.sessionId || `morning-gate-${toIstDateKey(Date.now())}`).trim().slice(0, 80);
  const clientEventId = input.clientEventId ? String(input.clientEventId).trim().slice(0, 100) : undefined;

  const serverNowMs = Date.now();
  const parsedTs = input.fromOfflineSync && input.timestamp ? Date.parse(input.timestamp) : NaN;
  const OFFLINE_MAX_PAST_MS = 14 * 24 * 60 * 60 * 1000;
  const OFFLINE_MAX_FUTURE_MS = 5 * 60 * 1000;
  const isValidOfflineTs =
    Number.isFinite(parsedTs) &&
    parsedTs >= serverNowMs - OFFLINE_MAX_PAST_MS &&
    parsedTs <= serverNowMs + OFFLINE_MAX_FUTURE_MS;
  const nowMs = isValidOfflineTs ? parsedTs : serverNowMs;
  const dateKey = toIstDateKey(nowMs);

  if (!credentialType) {
    return {
      httpStatus: 400,
      dbMs: 0,
      body: {
        success: false,
        status: 'UNSUPPORTED_CARD',
        message: `Unsupported credential type "${input.credentialType}".`,
        credentialType: String(input.credentialType || 'UNKNOWN'),
        technology,
        clientEventId,
      },
    };
  }

  if (!rawCredential || compactUid.length < 4 || rawCredential.length > 256) {
    return {
      httpStatus: 400,
      dbMs: 0,
      body: {
        success: false,
        status: 'INVALID_CARD',
        message: 'Card credential payload is empty or invalid.',
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  if (isProd && credentialType === 'RAW_UID') {
    return {
      httpStatus: 400,
      dbMs: 0,
      body: {
        success: false,
        status: 'INVALID_CARD',
        message: 'Raw card UID is not accepted in Production. Use a provisioned NDEF or ISO-DEP credential.',
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  if (isProd && normalizedCredential === DEV_TEST_HCE_TOKEN) {
    return {
      httpStatus: 403,
      dbMs: 0,
      body: {
        success: false,
        status: 'INVALID_CARD',
        message: 'Development test credential is strictly disabled in Production.',
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  const state =
    params.preloaded ??
    (await loadSchoolErpCollectionsForNfc(supabase, schoolId, { dateKeys: [dateKey] }));

  // Idempotency check (for retries and offline sync queue, including previous-day offline taps)
  if (clientEventId) {
    const sanitizedEventId = `att_${clientEventId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`;
    const existing =
      state.attendance.find((e) => e.clientEventId === clientEventId || e.id === sanitizedEventId) ??
      (await findExistingEventByClientId(supabase, schoolId, clientEventId));
    if (existing) {
      const outcomeStatus: NfcTapOutcome =
        existing.eventType === 'duplicate_ignored'
          ? 'ALREADY_MARKED'
          : existing.eventType === 'rejected_blocked'
          ? 'READER_UNAUTHORIZED'
          : existing.eventType === 'rejected_unknown'
          ? 'UNKNOWN_CARD'
          : 'MARKED';
      const studentMatch = existing.personId
        ? state.students.find((s) => s.id === existing.personId)
        : undefined;
      return {
        httpStatus: 200,
        dbMs: Date.now() - dbStart,
        body: {
          success: outcomeStatus === 'MARKED',
          status: outcomeStatus,
          message: existing.reason || 'Event already processed (idempotent replay).',
          student: existing.personId
            ? {
                id: existing.personId,
                loginId: studentMatch?.loginId || existing.personId,
                name: existing.personName,
                className: studentMatch
                  ? formatClassLabel(studentMatch.className, studentMatch.section, state.sectionsEnabled)
                  : '',
                personType: existing.personType === 'teacher' ? 'teacher' : 'student',
              }
            : undefined,
          attendance: {
            id: existing.id,
            status: existing.attendanceStatus || (existing.eventType === 'tap_out' ? 'TAP_OUT' : 'PRESENT'),
            eventType: existing.eventType,
            dateKey: existing.dateKey,
            timestampMs: existing.timestampMs,
          },
          idempotentReplay: true,
          credentialType: existing.credentialType || credentialType,
          technology: existing.technology || technology,
          clientEventId,
        },
      };
    }
  }

  // Reader authorization check (match by id or deviceCode)
  const reader = state.readers.find(
    (r) => r.id === readerId || r.deviceCode.toUpperCase() === readerId.toUpperCase()
  );

  const eventId = clientEventId
    ? `att_${clientEventId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`
    : `att_${nowMs}_${Math.floor(Math.random() * 10000)}`;

  if (!reader || !reader.approved) {
    const blockedEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: storedCredential,
      readerId: readerId || 'unregistered',
      personId: '',
      personName: 'Unregistered Device',
      personType: 'unknown',
      eventType: 'rejected_blocked',
      timestampMs: nowMs,
      dateKey,
      reason: `Reader "${reader?.name || readerId || 'unknown'}" is not approved by Admin.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, blockedEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(blockedEvt);
    void notifyNfcAttendanceEvent(supabase, {
      schoolId,
      event: blockedEvt,
      actorId: actorUid,
      actorName,
    });
    return {
      httpStatus: 403,
      dbMs: Date.now() - dbStart,
      body: {
        success: false,
        status: 'READER_UNAUTHORIZED',
        message: blockedEvt.reason || 'Reader device is not authorized.',
        attendance: {
          id: blockedEvt.id,
          status: 'REJECTED',
          eventType: blockedEvt.eventType,
          dateKey,
          timestampMs: nowMs,
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  // Revocation check against dedicated revocation list in erp_records
  const isRevokedInList = state.revocations.some((r) =>
    matchesCredential(r.credential, normalizedCredential, compactUid, true)
  );
  if (isRevokedInList) {
    const revokedEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: storedCredential,
      readerId: reader.id,
      personId: '',
      personName: 'Revoked Card',
      personType: 'unknown',
      eventType: 'rejected_unknown',
      timestampMs: nowMs,
      dateKey,
      reason: `Credential ${storedCredential} has been revoked by Admin.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, revokedEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(revokedEvt);
    void notifyNfcAttendanceEvent(supabase, {
      schoolId,
      event: revokedEvt,
      actorId: actorUid,
      actorName,
    });
    return {
      httpStatus: 403,
      dbMs: Date.now() - dbStart,
      body: {
        success: false,
        status: 'CARD_REVOKED',
        message: revokedEvt.reason || 'This NFC credential has been revoked.',
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  // Resolve student or staff using consistent normalization across cardUid, cardCode, and HCE token
  const allowCompactCardCode = credentialType === 'RAW_UID';
  let matchedStudent: NfcStudentProjection | undefined = state.students.find((s) => {
    if (matchesCredential(s.cardUid, normalizedCredential, compactUid, true)) return true;
    if (matchesCredential(s.cardCode, normalizedCredential, compactUid, allowCompactCardCode)) return true;
    if (matchesCredential(s.virtualCardToken, normalizedCredential, compactUid, false)) return true;
    return false;
  });

  // In non-production UAT/dev only: map the documented HCE PoC credential TEST-CARD-1001
  let usedDevTestMapping = false;
  if (!matchedStudent && !isProd && credentialType === 'HCE_TOKEN' && normalizedCredential === DEV_TEST_HCE_TOKEN) {
    matchedStudent = state.students[0];
    usedDevTestMapping = Boolean(matchedStudent);
  }

  const matchedStaff: NfcStaffProjection | undefined = matchedStudent
    ? undefined
    : state.staff.find(
        (t) =>
          matchesCredential(t.cardUid, normalizedCredential, compactUid, true) ||
          matchesCredential(t.cardCode, normalizedCredential, compactUid, allowCompactCardCode)
      );

  if (!matchedStudent && !matchedStaff) {
    const unknownEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: storedCredential,
      readerId: reader.id,
      personId: '',
      personName: 'Unknown Card',
      personType: 'unknown',
      eventType: 'rejected_unknown',
      timestampMs: nowMs,
      dateKey,
      reason: `Card (${storedCredential}) is not linked to any enrolled student or staff record.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, unknownEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(unknownEvt);
    void notifyNfcAttendanceEvent(supabase, {
      schoolId,
      event: unknownEvt,
      actorId: actorUid,
      actorName,
    });
    return {
      httpStatus: 404,
      dbMs: Date.now() - dbStart,
      body: {
        success: false,
        status: 'UNKNOWN_CARD',
        message: unknownEvt.reason || 'Card is not registered in Success Sarthi.',
        attendance: {
          id: unknownEvt.id,
          status: 'REJECTED',
          eventType: unknownEvt.eventType,
          dateKey,
          timestampMs: nowMs,
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  if (matchedStudent?.cardStatus === 'revoked') {
    const revokedEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: storedCredential,
      readerId: reader.id,
      personId: matchedStudent.id,
      personName: matchedStudent.name,
      personType: 'student',
      eventType: 'rejected_unknown',
      timestampMs: nowMs,
      dateKey,
      reason: `Card revoked for ${matchedStudent.name}. Contact school admin for reissue.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, revokedEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(revokedEvt);
    void notifyNfcAttendanceEvent(supabase, {
      schoolId,
      event: revokedEvt,
      student: {
        id: matchedStudent.id,
        loginId: matchedStudent.loginId,
        name: matchedStudent.name,
        className: matchedStudent.className,
        section: matchedStudent.section,
      },
      actorId: actorUid,
      actorName,
    });
    return {
      httpStatus: 403,
      dbMs: Date.now() - dbStart,
      body: {
        success: false,
        status: 'CARD_REVOKED',
        message: revokedEvt.reason || 'This student card has been revoked.',
        student: {
          id: matchedStudent.id,
          loginId: matchedStudent.loginId || matchedStudent.id,
          name: matchedStudent.name,
          className: formatClassLabel(matchedStudent.className, matchedStudent.section, state.sectionsEnabled),
          personType: 'student',
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  const personId = matchedStudent ? matchedStudent.id : matchedStaff!.id;
  const personLoginId = matchedStudent ? matchedStudent.loginId || matchedStudent.id : matchedStaff!.id;
  const personName = matchedStudent ? matchedStudent.name : matchedStaff!.name;
  const personType: 'student' | 'teacher' = matchedStudent ? 'student' : 'teacher';
  const className = matchedStudent
    ? formatClassLabel(matchedStudent.className, matchedStudent.section, state.sectionsEnabled)
    : matchedStaff!.department;

  const buildAlreadyMarkedResponse = (existing: AttendanceEvent) => {
    const existingStatus = existing.attendanceStatus || (existing.eventType === 'tap_out' ? 'TAP_OUT' : 'PRESENT');
    const existingClock = formatIstClock(existing.timestampMs);
    return {
      httpStatus: 200,
      dbMs: Date.now() - dbStart,
      body: {
        success: false,
        status: 'ALREADY_MARKED' as NfcTapOutcome,
        message: `ALREADY PRESENT TODAY — ${personName} (${personLoginId}) was already marked ${existingStatus} at ${existingClock}. No duplicate record created.`,
        student: {
          id: personId,
          loginId: personLoginId,
          name: personName,
          className,
          personType,
        },
        attendance: {
          id: existing.id,
          status: existingStatus,
          eventType: existing.eventType,
          dateKey: existing.dateKey,
          timestampMs: existing.timestampMs,
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  };

  // Duplicate prevention (2-minute cooldown window): return existing record WITHOUT creating a duplicate row
  const recentSame = state.attendance.find(
    (e) =>
      e.personId === personId &&
      e.dateKey === dateKey &&
      (e.eventType === 'tap_in' || e.eventType === 'tap_out') &&
      Math.abs(nowMs - e.timestampMs) < DUPLICATE_TAP_WINDOW_MS
  );

  if (recentSame) {
    return buildAlreadyMarkedResponse(recentSame);
  }

  // Server decides tap_in vs tap_out and PRESENT vs LATE using IST cutoff time
  const existingTapInToday = state.attendance.find(
    (e) => e.personId === personId && e.dateKey === dateKey && e.eventType === 'tap_in'
  );
  const eventType: AttendanceEvent['eventType'] = existingTapInToday ? 'tap_out' : 'tap_in';
  const attendanceStatus: 'PRESENT' | 'LATE' | 'TAP_OUT' =
    eventType === 'tap_out'
      ? 'TAP_OUT'
      : isLateAgainstCutoff(nowMs, state.cutoffTime)
      ? 'LATE'
      : 'PRESENT';

  const reasonParts = [
    usedDevTestMapping ? 'DEV HCE TEST credential mapped' : `${credentialType} via ${reader.name}`,
    sessionId ? `Session: ${sessionId}` : '',
    attendanceStatus === 'LATE' ? `Past cutoff ${state.cutoffTime}` : '',
    input.fromOfflineSync ? 'Synced from offline queue' : '',
  ].filter(Boolean);

  const newEvent: AttendanceEvent = {
    id: eventId,
    schoolId,
    cardCode: matchedStudent?.cardCode || storedCredential,
    readerId: reader.id,
    personId,
    personName,
    personType,
    eventType,
    timestampMs: nowMs,
    dateKey,
    reason: reasonParts.join(' · '),
    offlineSynced: Boolean(input.fromOfflineSync),
    parentAlertSent: personType === 'student',
    credentialType,
    technology,
    sessionId,
    clientEventId,
    attendanceStatus,
  };

  const { conflictDuplicate } = await persistAttendanceEvent(
    supabase,
    schoolId,
    newEvent,
    actorUid,
    actorName,
    actorRole
  );

  // Concurrent request lost the unique tap_in race: return the winning DB record as ALREADY_MARKED
  if (conflictDuplicate) {
    const winningRow = await findExistingTapIn(supabase, schoolId, personId, dateKey);
    if (winningRow) {
      state.attendance.unshift(winningRow);
      return buildAlreadyMarkedResponse(winningRow);
    }
    return buildAlreadyMarkedResponse(newEvent);
  }

  state.attendance.unshift(newEvent);

  // Dispatch attendance notification non-blockingly so NFC scan latency stays sub-second
  void notifyNfcAttendanceEvent(supabase, {
    schoolId,
    event: newEvent,
    student: matchedStudent
      ? {
          id: matchedStudent.id,
          loginId: matchedStudent.loginId,
          name: matchedStudent.name,
          className: matchedStudent.className,
          section: matchedStudent.section,
        }
      : undefined,
    actorId: actorUid,
    actorName,
  });

  return {
    httpStatus: 200,
    dbMs: Date.now() - dbStart,
    body: {
      success: true,
      status: 'MARKED',
      message: `${personName} (${personLoginId}) marked ${attendanceStatus === 'TAP_OUT' ? 'Tap-Out' : attendanceStatus}${
        usedDevTestMapping ? ' (dev HCE test card)' : ''
      }.`,
      student: {
        id: personId,
        loginId: personLoginId,
        name: personName,
        className,
        personType,
      },
      attendance: {
        id: newEvent.id,
        status: attendanceStatus,
        eventType,
        dateKey,
        timestampMs: nowMs,
      },
      credentialType,
      technology,
      clientEventId,
    },
  };
}
