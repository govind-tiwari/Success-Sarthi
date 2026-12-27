import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';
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

interface RevokedCredentialRecord {
  id: string;
  credential: string;
  reason?: string;
  revokedAt?: string;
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

function toIstDateKey(timestampMs: number): string {
  return new Date(timestampMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function loadSchoolErpCollectionsForNfc(supabase: SupabaseClient, schoolId: string) {
  const [{ data: rows, error }, { data: settingsRow }] = await Promise.all([
    supabase
      .from('erp_records')
      .select('collection, id, data')
      .eq('school_id', schoolId)
      .in('collection', ['readers', 'students', 'staff', 'attendance', 'classes', 'nfc_revocations']),
    supabase
      .from('school_settings')
      .select('school_name, cutoff_time')
      .eq('school_id', schoolId)
      .maybeSingle(),
  ]);

  if (error) {
    throw new Error(error.message);
  }

  const grouped: Record<string, unknown[]> = {};
  for (const row of rows ?? []) {
    const key = String(row.collection);
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(row.data);
  }

  const pick = <T>(key: string, fallback: T[]): T[] => {
    const list = grouped[key];
    return Array.isArray(list) && list.length > 0 ? (list as T[]) : fallback;
  };

  return {
    readers: pick<CardReaderDevice>('readers', INITIAL_READERS),
    students: pick<StudentRecord>('students', INITIAL_STUDENTS),
    staff: pick<StaffRecord>('staff', INITIAL_STAFF),
    attendance: (grouped.attendance ?? []) as AttendanceEvent[],
    classes: pick<SchoolClass>('classes', INITIAL_CLASSES),
    revocations: (grouped.nfc_revocations ?? []) as RevokedCredentialRecord[],
    cutoffTime: String(settingsRow?.cutoff_time ?? INITIAL_SETTINGS.cutoffTime),
    schoolName: String(settingsRow?.school_name ?? INITIAL_SETTINGS.schoolName),
  };
}

export function buildAttendanceSessions(classes: SchoolClass[], cutoffTime: string) {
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
      label: `${cls.name}-${cls.section} Classroom`,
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
) {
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
    throw new Error(error.message);
  }

  // Non-blocking audit record for rejected/revoked/unauthorized taps
  if (
    event.eventType === 'rejected_blocked' ||
    event.eventType === 'rejected_unknown'
  ) {
    const auditId = `aud_nfc_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    try {
      await supabase.from('audit_logs').insert({
        id: auditId,
        school_id: schoolId,
        actor_uid: actorUid.slice(0, 128),
        actor_name: actorName.slice(0, 120),
        actor_role: actorRole,
        action: event.eventType.toUpperCase(),
        entity_type: 'nfc_attendance',
        entity_id: event.cardCode.slice(0, 80),
        reason: String(event.reason || 'NFC tap rejected').slice(0, 300),
      });
    } catch {
      // Non-blocking audit trail write
    }
  }
}

export async function processNfcAttendanceTap(params: {
  supabase: SupabaseClient;
  schoolId: string;
  input: NfcTapInput;
  actorUid: string;
  actorName: string;
  actorRole: string;
  preloaded?: Awaited<ReturnType<typeof loadSchoolErpCollectionsForNfc>>;
}): Promise<{ httpStatus: number; body: NfcTapResponse }> {
  const { supabase, schoolId, input, actorUid, actorName, actorRole } = params;
  const appEnv = resolveAppEnvironment();
  const isProd = appEnv === 'production';

  const credentialType = normalizeCredentialType(input.credentialType);
  const technology = String(input.technology || credentialType || 'UNKNOWN').trim().slice(0, 48);
  const credential = String(input.credential || '').trim();
  const normalizedCredential = credential.toUpperCase();
  const readerId = String(input.readerId || '').trim().slice(0, 80);
  const sessionId = String(input.sessionId || `morning-gate-${toIstDateKey(Date.now())}`).trim().slice(0, 80);
  const clientEventId = input.clientEventId ? String(input.clientEventId).trim().slice(0, 100) : undefined;

  const parsedTs = input.timestamp ? Date.parse(input.timestamp) : NaN;
  const nowMs = Number.isFinite(parsedTs) ? parsedTs : Date.now();
  const dateKey = toIstDateKey(nowMs);

  if (!credentialType) {
    return {
      httpStatus: 400,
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

  if (!credential || credential.length < 4 || credential.length > 256) {
    return {
      httpStatus: 400,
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

  const state = params.preloaded ?? (await loadSchoolErpCollectionsForNfc(supabase, schoolId));

  // Idempotency check (for retries and offline sync queue)
  if (clientEventId) {
    const existing = state.attendance.find(
      (e) => e.clientEventId === clientEventId || e.id === `att_${clientEventId}`
    );
    if (existing) {
      const outcomeStatus: NfcTapOutcome =
        existing.eventType === 'duplicate_ignored'
          ? 'ALREADY_MARKED'
          : existing.eventType === 'rejected_blocked'
          ? 'READER_UNAUTHORIZED'
          : existing.eventType === 'rejected_unknown'
          ? 'UNKNOWN_CARD'
          : 'MARKED';
      return {
        httpStatus: 200,
        body: {
          success: outcomeStatus === 'MARKED',
          status: outcomeStatus,
          message: existing.reason || 'Event already processed (idempotent replay).',
          student: existing.personId
            ? {
                id: existing.personId,
                name: existing.personName,
                className: '',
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
    : `att_${nowMs}_${Math.floor(Math.random() * 1000)}`;

  if (!reader || !reader.approved) {
    const blockedEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: normalizedCredential,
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
    return {
      httpStatus: 403,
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
  const isRevokedInList = state.revocations.some(
    (r) => r.credential?.trim().toUpperCase() === normalizedCredential
  );
  if (isRevokedInList) {
    const revokedEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: normalizedCredential,
      readerId: reader.id,
      personId: '',
      personName: 'Revoked Card',
      personType: 'unknown',
      eventType: 'rejected_unknown',
      timestampMs: nowMs,
      dateKey,
      reason: `Credential ${normalizedCredential} has been revoked by Admin.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, revokedEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(revokedEvt);
    return {
      httpStatus: 403,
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

  // Resolve student or staff from existing records (cardCode, hardware cardUid, or virtual HCE token)
  let matchedStudent: StudentRecord | undefined = state.students.find((s) => {
    if (s.cardCode?.trim().toUpperCase() === normalizedCredential) return true;
    if (s.cardUid?.trim().toUpperCase() === normalizedCredential) return true;
    if (s.virtualCardToken?.trim().toUpperCase() === normalizedCredential) return true;
    return false;
  });

  // In non-production UAT/dev only: map the documented HCE PoC credential TEST-CARD-1001
  let usedDevTestMapping = false;
  if (!matchedStudent && !isProd && credentialType === 'HCE_TOKEN' && normalizedCredential === DEV_TEST_HCE_TOKEN) {
    matchedStudent = state.students[0];
    usedDevTestMapping = Boolean(matchedStudent);
  }

  const matchedStaff: StaffRecord | undefined = matchedStudent
    ? undefined
    : state.staff.find(
        (t) =>
          t.cardCode?.trim().toUpperCase() === normalizedCredential ||
          t.cardUid?.trim().toUpperCase() === normalizedCredential
      );

  if (!matchedStudent && !matchedStaff) {
    const unknownEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: normalizedCredential,
      readerId: reader.id,
      personId: '',
      personName: 'Unknown Card',
      personType: 'unknown',
      eventType: 'rejected_unknown',
      timestampMs: nowMs,
      dateKey,
      reason: `Credential (${credentialType}) not linked to any enrolled student or staff record.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'REJECTED',
    };
    await persistAttendanceEvent(supabase, schoolId, unknownEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(unknownEvt);
    return {
      httpStatus: 404,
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
      cardCode: normalizedCredential,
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
    return {
      httpStatus: 403,
      body: {
        success: false,
        status: 'CARD_REVOKED',
        message: revokedEvt.reason || 'This student card has been revoked.',
        student: {
          id: matchedStudent.id,
          name: matchedStudent.name,
          className: `${matchedStudent.className}-${matchedStudent.section}`,
          personType: 'student',
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  const personId = matchedStudent ? matchedStudent.id : matchedStaff!.id;
  const personName = matchedStudent ? matchedStudent.name : matchedStaff!.name;
  const personType: 'student' | 'teacher' = matchedStudent ? 'student' : 'teacher';
  const className = matchedStudent
    ? `${matchedStudent.className}-${matchedStudent.section}`
    : matchedStaff!.department;

  // Duplicate prevention (2-minute cooldown window matching existing web module)
  const recentSame = state.attendance.find(
    (e) =>
      e.personId === personId &&
      e.dateKey === dateKey &&
      (e.eventType === 'tap_in' || e.eventType === 'tap_out') &&
      Math.abs(nowMs - e.timestampMs) < DUPLICATE_TAP_WINDOW_MS
  );

  if (recentSame) {
    const dupEvt: AttendanceEvent = {
      id: eventId,
      schoolId,
      cardCode: matchedStudent?.cardCode || normalizedCredential,
      readerId: reader.id,
      personId,
      personName,
      personType,
      eventType: 'duplicate_ignored',
      timestampMs: nowMs,
      dateKey,
      reason: `Already marked recently (${personName}). Duplicate tap ignored within 2 minutes.`,
      offlineSynced: Boolean(input.fromOfflineSync),
      credentialType,
      technology,
      sessionId,
      clientEventId,
      attendanceStatus: 'DUPLICATE',
    };
    await persistAttendanceEvent(supabase, schoolId, dupEvt, actorUid, actorName, actorRole);
    state.attendance.unshift(dupEvt);
    return {
      httpStatus: 200,
      body: {
        success: false,
        status: 'ALREADY_MARKED',
        message: dupEvt.reason || 'Already marked.',
        student: { id: personId, name: personName, className, personType },
        attendance: {
          id: dupEvt.id,
          status: 'DUPLICATE',
          eventType: dupEvt.eventType,
          dateKey,
          timestampMs: nowMs,
        },
        credentialType,
        technology,
        clientEventId,
      },
    };
  }

  // Server decides tap_in vs tap_out and PRESENT vs LATE using cutoff time
  const hasTapInToday = state.attendance.some(
    (e) => e.personId === personId && e.dateKey === dateKey && e.eventType === 'tap_in'
  );
  const eventType: AttendanceEvent['eventType'] = hasTapInToday ? 'tap_out' : 'tap_in';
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
    cardCode: matchedStudent?.cardCode || normalizedCredential,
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

  await persistAttendanceEvent(supabase, schoolId, newEvent, actorUid, actorName, actorRole);
  state.attendance.unshift(newEvent);

  return {
    httpStatus: 200,
    body: {
      success: true,
      status: 'MARKED',
      message: `${personName} marked ${attendanceStatus === 'TAP_OUT' ? 'Tap-Out' : attendanceStatus}${
        usedDevTestMapping ? ' (dev HCE test card)' : ''
      }.`,
      student: {
        id: personId,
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
