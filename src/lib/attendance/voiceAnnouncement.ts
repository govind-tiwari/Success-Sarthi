export type VoiceAnnouncementKind =
  | 'present'
  | 'late'
  | 'tap_out'
  | 'already_marked'
  | 'absent'
  | 'access_denied';

export interface AttendanceSpeechInput {
  status:
    | 'MARKED'
    | 'ALREADY_MARKED'
    | 'UNKNOWN_CARD'
    | 'INVALID_CARD'
    | 'READER_UNAUTHORIZED'
    | 'CARD_REVOKED'
    | 'UNSUPPORTED_CARD'
    | 'ABSENT'
    | 'SERVER_ERROR'
    | string;
  attendanceStatus?: 'PRESENT' | 'LATE' | 'TAP_OUT' | 'DUPLICATE' | 'REJECTED' | 'ABSENT' | string;
  personName?: string;
  timestampMs?: number;
}

export interface AttendanceSpeechResult {
  kind: VoiceAnnouncementKind;
  text: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the hour (0-23) in campus local time (IST, UTC+05:30).
 */
export function getIstHour(timestampMs: number = Date.now()): number {
  const safeMs = Number.isFinite(timestampMs) ? timestampMs : Date.now();
  return new Date(safeMs + IST_OFFSET_MS).getUTCHours();
}

/**
 * Returns a natural time-of-day greeting for IST campus announcements:
 * - 00:00–11:59 IST -> "Good morning"
 * - 12:00–16:59 IST -> "Good afternoon"
 * - 17:00–23:59 IST -> "Good evening"
 */
export function getTimeOfDayGreeting(timestampMs: number = Date.now()): string {
  const hour = getIstHour(timestampMs);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function cleanPersonName(raw?: string): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s.'-]/gu, '')
    .trim()
    .slice(0, 64);
  return cleaned || 'Student';
}

/**
 * Builds the loud spoken announcement text and tone kind for any attendance scan result.
 */
export function buildAttendanceSpeech(input: AttendanceSpeechInput): AttendanceSpeechResult {
  const upperStatus = String(input.status || '').trim().toUpperCase();
  const upperAtt = String(input.attendanceStatus || '').trim().toUpperCase();
  const greeting = getTimeOfDayGreeting(input.timestampMs);
  const name = cleanPersonName(input.personName);

  if (upperStatus === 'CARD_REVOKED') {
    return { kind: 'access_denied', text: 'Access denied. Card revoked.' };
  }
  if (upperStatus === 'READER_UNAUTHORIZED') {
    return { kind: 'access_denied', text: 'Access denied. Reader not authorized.' };
  }
  if (
    upperStatus === 'UNKNOWN_CARD' ||
    upperStatus === 'INVALID_CARD' ||
    upperStatus === 'UNSUPPORTED_CARD' ||
    upperAtt === 'REJECTED'
  ) {
    return { kind: 'access_denied', text: 'Access denied. Invalid card.' };
  }
  if (upperStatus === 'ALREADY_MARKED' || upperAtt === 'DUPLICATE') {
    return { kind: 'already_marked', text: `${name}, already marked present today.` };
  }
  if (upperStatus === 'ABSENT' || upperAtt === 'ABSENT') {
    return { kind: 'absent', text: `${name}. Absent.` };
  }
  if (upperStatus === 'MARKED') {
    if (upperAtt === 'TAP_OUT') {
      return { kind: 'tap_out', text: `${greeting}, ${name}. Checked out.` };
    }
    if (upperAtt === 'LATE') {
      return { kind: 'late', text: `${greeting}, ${name}. Present, marked late.` };
    }
    return { kind: 'present', text: `${greeting}, ${name}. Present.` };
  }
  return { kind: 'access_denied', text: 'Access denied. Please try again.' };
}

/**
 * Normalizes a rapid keystroke burst from a laptop USB HID keyboard-wedge RFID/NFC reader.
 * Strips control characters, spaces, colons, and rejects values that don't look like card UIDs/codes.
 */
export function normalizeUsbCardRead(raw: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, '')
    .trim()
    .toUpperCase();
  if (cleaned.length < 4 || cleaned.length > 64) return null;
  // Allow hex UIDs (04:A2:88:11), decimal RFID badges (0012345678), or alphanumeric NTAG codes (NTAG-04A2)
  if (!/^[A-Z0-9:_-]+$/.test(cleaned)) return null;
  // Pure hex with separators -> compact UID
  if (/^[0-9A-F:\-\s]{8,}$/.test(cleaned)) {
    const compact = cleaned.replace(/[:\-\s]+/g, '');
    return compact.length >= 4 ? compact : null;
  }
  return cleaned;
}

/**
 * Avoids hijacking normal user typing inside form controls while allowing
 * explicit RFID capture inputs marked with data-rfid-capture="true".
 */
export function shouldIgnoreKeyboardWedgeTarget(params: {
  tagName?: string | null;
  isContentEditable?: boolean;
  rfidCaptureAttr?: string | null;
}): boolean {
  if (params.rfidCaptureAttr === 'true') return false;
  if (params.isContentEditable) return true;
  const tag = String(params.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
