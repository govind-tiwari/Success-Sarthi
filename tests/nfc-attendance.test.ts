import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStudentId, normalizeNfcUid, toIstDateKey } from '../src/lib/erpHelpers';

test('normalizeNfcUid normalizes Web NFC colon-separated and Android continuous hex formats identically', () => {
  assert.equal(normalizeNfcUid('04:a2:2b:1c:90:5f:80'), '04A22B1C905F80');
  assert.equal(normalizeNfcUid('04A22B1C905F80'), '04A22B1C905F80');
  assert.equal(normalizeNfcUid('04-a2-2b-1c-90-5f-80'), '04A22B1C905F80');
  assert.equal(normalizeNfcUid('  04 a2 2b 1c  '), '04A22B1C');
  assert.equal(normalizeNfcUid('test-card-1001'), 'TESTCARD1001');
  assert.equal(normalizeNfcUid(''), '');
  assert.equal(normalizeNfcUid(null), '');
  assert.equal(normalizeNfcUid(undefined), '');
});

test('toIstDateKey rolls over strictly at IST midnight (UTC 18:30)', () => {
  // 2026-12-26T18:29:59Z === 2026-12-26 23:59:59 IST
  const beforeIstMidnight = Date.parse('2026-12-26T18:29:59.000Z');
  assert.equal(toIstDateKey(beforeIstMidnight), '2026-12-26');

  // 2026-12-26T18:30:00Z === 2026-12-27 00:00:00 IST
  const atIstMidnight = Date.parse('2026-12-26T18:30:00.000Z');
  assert.equal(toIstDateKey(atIstMidnight), '2026-12-27');

  // 2026-12-26T00:15:00Z === 2026-12-26 05:45:00 IST
  const earlyMorningIst = Date.parse('2026-12-26T00:15:00.000Z');
  assert.equal(toIstDateKey(earlyMorningIst), '2026-12-26');
});

test('formatStudentId builds deterministic padded Student IDs', () => {
  assert.equal(
    formatStudentId({ studentIdPrefix: 'SS-2026-', studentIdPadding: 4, studentIdSuffix: '' }, 7),
    'SS-2026-0007'
  );
  assert.equal(
    formatStudentId({ studentIdPrefix: 'SS-', studentIdPadding: 3, studentIdSuffix: '-A' }, 105),
    'SS-105-A'
  );
});

test('Web NFC and Android UID normalization match against stored student cardUid regardless of separators', () => {
  const storedCardUid = normalizeNfcUid('04:a2:2b:1c:90:5f:80');
  const androidScanUid = normalizeNfcUid('04A22B1C905F80');
  const hyphenatedInput = normalizeNfcUid('04-A2-2B-1C-90-5F-80');
  assert.equal(storedCardUid, androidScanUid);
  assert.equal(storedCardUid, hyphenatedInput);
});
