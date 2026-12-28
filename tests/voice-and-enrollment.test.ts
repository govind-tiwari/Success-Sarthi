import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttendanceSpeech,
  getIstHour,
  getTimeOfDayGreeting,
  normalizeUsbCardRead,
  shouldIgnoreKeyboardWedgeTarget,
} from '../src/lib/attendance/voiceAnnouncement';
import {
  formatCoachingId,
  formatEnrollmentStudentId,
  formatStudentId,
  normalizeEnrollmentType,
} from '../src/lib/erpHelpers';

function istMs(year: number, month: number, day: number, hour: number, minute = 0): number {
  // Convert IST (UTC+05:30) wall time to Unix epoch milliseconds
  return Date.UTC(year, month - 1, day, hour, minute) - 5.5 * 60 * 60 * 1000;
}

test('getIstHour and getTimeOfDayGreeting obey IST campus boundaries', () => {
  assert.equal(getIstHour(istMs(2026, 12, 28, 0, 0)), 0);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 0, 0)), 'Good morning');

  assert.equal(getIstHour(istMs(2026, 12, 28, 8, 30)), 8);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 8, 30)), 'Good morning');

  assert.equal(getIstHour(istMs(2026, 12, 28, 11, 59)), 11);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 11, 59)), 'Good morning');

  assert.equal(getIstHour(istMs(2026, 12, 28, 12, 0)), 12);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 12, 0)), 'Good afternoon');

  assert.equal(getIstHour(istMs(2026, 12, 28, 16, 59)), 16);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 16, 59)), 'Good afternoon');

  assert.equal(getIstHour(istMs(2026, 12, 28, 17, 0)), 17);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 17, 0)), 'Good evening');

  assert.equal(getIstHour(istMs(2026, 12, 28, 22, 15)), 22);
  assert.equal(getTimeOfDayGreeting(istMs(2026, 12, 28, 22, 15)), 'Good evening');
});

test('buildAttendanceSpeech handles marked, already marked, absent, and denied states', () => {
  const morning = istMs(2026, 12, 28, 8, 15);
  const afternoon = istMs(2026, 12, 28, 14, 0);
  const evening = istMs(2026, 12, 28, 18, 30);

  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'MARKED',
      attendanceStatus: 'PRESENT',
      personName: 'Aarav Sharma',
      timestampMs: morning,
    }),
    { kind: 'present', text: 'Good morning, Aarav Sharma. Present.' }
  );

  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'MARKED',
      attendanceStatus: 'LATE',
      personName: 'Priya Verma',
      timestampMs: afternoon,
    }),
    { kind: 'late', text: 'Good afternoon, Priya Verma. Present, marked late.' }
  );

  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'MARKED',
      attendanceStatus: 'TAP_OUT',
      personName: 'Rohan Mehta',
      timestampMs: evening,
    }),
    { kind: 'tap_out', text: 'Good evening, Rohan Mehta. Checked out.' }
  );

  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'ALREADY_MARKED',
      personName: 'Ananya',
      timestampMs: morning,
    }),
    { kind: 'already_marked', text: 'Ananya, already marked present today.' }
  );

  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'ABSENT',
      personName: 'Kabir',
      timestampMs: morning,
    }),
    { kind: 'absent', text: 'Kabir. Absent.' }
  );

  assert.deepEqual(
    buildAttendanceSpeech({ status: 'UNKNOWN_CARD', timestampMs: morning }),
    { kind: 'access_denied', text: 'Access denied. Invalid card.' }
  );
  assert.deepEqual(
    buildAttendanceSpeech({ status: 'INVALID_CARD', timestampMs: morning }),
    { kind: 'access_denied', text: 'Access denied. Invalid card.' }
  );
  assert.deepEqual(
    buildAttendanceSpeech({ status: 'CARD_REVOKED', timestampMs: morning }),
    { kind: 'access_denied', text: 'Access denied. Card revoked.' }
  );
  assert.deepEqual(
    buildAttendanceSpeech({ status: 'READER_UNAUTHORIZED', timestampMs: morning }),
    { kind: 'access_denied', text: 'Access denied. Reader not authorized.' }
  );
  assert.deepEqual(
    buildAttendanceSpeech({ status: 'SERVER_ERROR', timestampMs: morning }),
    { kind: 'access_denied', text: 'Access denied. Please try again.' }
  );

  // Empty name falls back cleanly to "Student"
  assert.deepEqual(
    buildAttendanceSpeech({
      status: 'MARKED',
      attendanceStatus: 'PRESENT',
      personName: '   ',
      timestampMs: morning,
    }),
    { kind: 'present', text: 'Good morning, Student. Present.' }
  );
});

test('normalizeUsbCardRead handles hex, decimal, alphanumeric UIDs and rejects noise', () => {
  assert.equal(normalizeUsbCardRead('04:a2:88:11\r\n'), '04A28811');
  assert.equal(normalizeUsbCardRead('  04-a2-88-11  '), '04A28811');
  assert.equal(normalizeUsbCardRead('0012345678\n'), '0012345678');
  assert.equal(normalizeUsbCardRead('NTAG-04A2'), 'NTAG-04A2');
  assert.equal(normalizeUsbCardRead(''), null);
  assert.equal(normalizeUsbCardRead('ab'), null);
  assert.equal(normalizeUsbCardRead('hello world!'), null);
  assert.equal(normalizeUsbCardRead('A'.repeat(65)), null);
});

test('shouldIgnoreKeyboardWedgeTarget protects normal form typing while allowing capture inputs', () => {
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'INPUT' }), true);
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'SELECT' }), true);
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(
    shouldIgnoreKeyboardWedgeTarget({ tagName: 'INPUT', rfidCaptureAttr: 'true' }),
    false
  );
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'BODY' }), false);
  assert.equal(shouldIgnoreKeyboardWedgeTarget({ tagName: 'DIV' }), false);
});

test('coaching and school ID formatters and enrollment normalization work consistently', () => {
  const settings = {
    studentIdPrefix: 'SS-2026-',
    studentIdPadding: 4,
    studentIdSuffix: '',
    coachingIdPrefix: 'SC-2026-',
    coachingIdPadding: 3,
    coachingIdSuffix: '-C',
  };

  assert.equal(formatStudentId(settings, 42), 'SS-2026-0042');
  assert.equal(formatCoachingId(settings, 7), 'SC-2026-007-C');
  assert.equal(formatCoachingId({}, 5), 'SC-2026-005');
  assert.equal(formatEnrollmentStudentId(settings, 'school', 12), 'SS-2026-0012');
  assert.equal(formatEnrollmentStudentId(settings, 'coaching', 12), 'SC-2026-012-C');

  assert.equal(normalizeEnrollmentType('coaching'), 'coaching');
  assert.equal(normalizeEnrollmentType(' COACHING '), 'coaching');
  assert.equal(normalizeEnrollmentType('school'), 'school');
  assert.equal(normalizeEnrollmentType(undefined), 'school');
  assert.equal(normalizeEnrollmentType('other'), 'school');
});
