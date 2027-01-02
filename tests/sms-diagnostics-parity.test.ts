import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  resolveSmsConfig,
  sendSms,
  smsStatusDiagnostics,
} from '../src/lib/server/sms';
import {
  smsDiagnosticsLabel,
  smsReminderLabel,
  unknownFeeBannerText,
} from '../src/lib/fees/reminderDiagnostics';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const fullEnv = {
  SMS_ENABLED: 'true',
  SMS_PROVIDER: 'httpsms',
  HTTPSMS_API_KEY: 'secret-key-value-must-not-leak',
  HTTPSMS_FROM_NUMBER: '+919999999999',
  HTTPSMS_API_BASE_URL: 'https://api.httpsms.com',
  HTTPSMS_WEBHOOK_SIGNING_KEY: 'signing-key-value-must-not-leak',
  HTTPSMS_WEBHOOK_URL: 'https://school.example/api/sms/httpsms/webhook',
};

test('config matrix: each missing/invalid setting is named exactly', () => {
  assert.deepEqual(resolveSmsConfig({}).missing, [
    'SMS_ENABLED',
    'SMS_PROVIDER',
    'HTTPSMS_API_KEY',
    'HTTPSMS_FROM_NUMBER',
  ]);
  const cases: Array<[Record<string, string>, string[]]> = [
    [{ SMS_ENABLED: 'false' }, ['SMS_ENABLED']],
    [{ SMS_ENABLED: 'yes' }, ['SMS_ENABLED']],
    [{ SMS_PROVIDER: '' }, ['SMS_PROVIDER']],
    [{ SMS_PROVIDER: 'twilio' }, ['SMS_PROVIDER']],
    [{ HTTPSMS_API_KEY: '  ' }, ['HTTPSMS_API_KEY']],
    [{ HTTPSMS_FROM_NUMBER: '' }, ['HTTPSMS_FROM_NUMBER']],
    [{ HTTPSMS_FROM_NUMBER: '+911234567890' }, ['HTTPSMS_FROM_NUMBER']],
    [{ HTTPSMS_API_BASE_URL: 'http://api.httpsms.com' }, ['HTTPSMS_API_BASE_URL']],
    [{ HTTPSMS_API_BASE_URL: 'not a url' }, ['HTTPSMS_API_BASE_URL']],
  ];
  for (const [override, missing] of cases) {
    assert.deepEqual(
      resolveSmsConfig({ ...fullEnv, ...override }).missing,
      missing,
      JSON.stringify(override)
    );
  }
  assert.deepEqual(resolveSmsConfig(fullEnv).missing, []);
  // Case-insensitive literal true only.
  assert.deepEqual(resolveSmsConfig({ ...fullEnv, SMS_ENABLED: 'TRUE' }).missing, []);
});

test('send gate: disabled vs skipped_unconfigured carries missing names', async () => {
  const off = await sendSms(
    { to: '9876543210', content: 'Fee due', idempotencyKey: 'diag-off' },
    { config: resolveSmsConfig({}) }
  );
  assert.equal(off.status, 'disabled');
  assert.deepEqual(off.missing, [
    'SMS_ENABLED',
    'SMS_PROVIDER',
    'HTTPSMS_API_KEY',
    'HTTPSMS_FROM_NUMBER',
  ]);

  const unconfigured = await sendSms(
    { to: '9876543210', content: 'Fee due', idempotencyKey: 'diag-unconf' },
    { config: resolveSmsConfig({ SMS_ENABLED: 'true' }) }
  );
  assert.equal(unconfigured.status, 'skipped_unconfigured');
  assert.deepEqual(unconfigured.missing, [
    'SMS_PROVIDER',
    'HTTPSMS_API_KEY',
    'HTTPSMS_FROM_NUMBER',
  ]);
});

test('status diagnostics: booleans + missing names only, never values', () => {
  const ready = smsStatusDiagnostics(resolveSmsConfig(fullEnv));
  assert.deepEqual(ready, {
    enabled: true,
    providerConfigured: true,
    configured: true,
    missing: [],
    webhookConfigured: true,
    webhookUrlConfigured: true,
    webhookMissing: [],
    fromNumberConfigured: true,
  });
  const body = JSON.stringify(ready);
  for (const secret of [
    'secret-key-value-must-not-leak',
    '+919999999999',
    'signing-key-value-must-not-leak',
    'school.example',
    'api.httpsms.com',
  ]) {
    assert.ok(!body.includes(secret), `diagnostics leaked ${secret}`);
  }

  const off = smsStatusDiagnostics(resolveSmsConfig({}));
  assert.equal(off.enabled, false);
  assert.equal(off.configured, false);
  assert.equal(off.fromNumberConfigured, false);
  assert.equal(off.webhookConfigured, false);
  assert.deepEqual(off.webhookMissing, [
    'SMS_ENABLED',
    'SMS_PROVIDER',
    'HTTPSMS_WEBHOOK_SIGNING_KEY',
    'HTTPSMS_WEBHOOK_URL',
  ]);

  // Webhook gaps do not make sending unconfigured.
  const noWebhook = smsStatusDiagnostics(
    resolveSmsConfig({ ...fullEnv, HTTPSMS_WEBHOOK_SIGNING_KEY: '', HTTPSMS_WEBHOOK_URL: '' })
  );
  assert.equal(noWebhook.configured, true);
  assert.equal(noWebhook.webhookConfigured, false);
  assert.deepEqual(noWebhook.webhookMissing, [
    'HTTPSMS_WEBHOOK_SIGNING_KEY',
    'HTTPSMS_WEBHOOK_URL',
  ]);
});

test('status route is staff-auth, no-store, and returns diagnostics only', () => {
  const route = read('src/app/api/sms/status/route.ts');
  assert.match(route, /requireFeeStaff\(supabase, req, schoolId\)/);
  assert.match(route, /smsStatusDiagnostics\(\)/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.match(route, /force-dynamic/);
  assert.doesNotMatch(route, /apiKey|fromNumber[^C]|webhookSigningKey|webhookUrl[^C]/);
});

test('remind response carries sms.missing names and unknownFeePeriods', () => {
  const route = read('src/app/api/fees/admin/remind/route.ts');
  assert.match(route, /missing: string\[\]/);
  assert.match(route, /selected: boolean/);
  assert.match(route, /unknownFeePeriods: unknownRequested/);
  // Warn-and-send-known: unknown months only block when nothing is owed.
  assert.match(route, /unknownRequested\.length > 0 && outstandingPaise <= 0/);
});

test('web modal/result use exact missing names, not the static note', () => {
  const web = read('src/components/erp/FeeManagementSubTabs.tsx');
  assert.match(web, /\/api\/sms\/status\?schoolId=/);
  assert.match(web, /smsDiagnosticsLabel\(smsDiagnostics\)/);
  assert.match(web, /smsReminderLabel\(\{/);
  assert.match(web, /unknownFeeBannerText\(unknownFeePeriods/);
  assert.doesNotMatch(web, /honestly recorded as/);
});

test('sms labels name the exact missing settings', () => {
  assert.equal(
    smsReminderLabel({
      status: 'disabled',
      missing: ['SMS_ENABLED', 'HTTPSMS_API_KEY'],
      recipientCount: 1,
    }),
    'SMS disabled (1 number(s)): missing SMS_ENABLED, HTTPSMS_API_KEY on the server'
  );
  assert.equal(
    smsReminderLabel({ status: 'skipped_unconfigured', missing: ['HTTPSMS_FROM_NUMBER'] }),
    'SMS skipped_unconfigured: missing HTTPSMS_FROM_NUMBER on the server'
  );
  assert.equal(smsReminderLabel({ status: 'disabled', selected: false }), 'Not selected');
  assert.match(
    smsDiagnosticsLabel({
      enabled: false,
      providerConfigured: false,
      configured: false,
      missing: ['SMS_ENABLED'],
      webhookConfigured: false,
      webhookUrlConfigured: false,
      webhookMissing: ['HTTPSMS_WEBHOOK_SIGNING_KEY'],
      fromNumberConfigured: false,
    }),
    /missing SMS_ENABLED.*recorded as disabled/
  );
  assert.match(
    smsDiagnosticsLabel({
      enabled: true,
      providerConfigured: true,
      configured: true,
      missing: [],
      webhookConfigured: false,
      webhookUrlConfigured: false,
      webhookMissing: ['HTTPSMS_WEBHOOK_SIGNING_KEY'],
      fromNumberConfigured: true,
    }),
    /SMS ready.*Webhook is not configured \(missing HTTPSMS_WEBHOOK_SIGNING_KEY\)/
  );
});

test('unknown-fee banner: warn-and-send-known wording, null when none', () => {
  assert.equal(unknownFeeBannerText([], 80000, 'billing'), null);
  assert.equal(unknownFeeBannerText(null, 80000, 'reminder'), null);
  assert.equal(
    unknownFeeBannerText(['2026-12', '2026-10', '2026-11', '2026-10', 'junk'], 80000, 'reminder'),
    "Fee unknown for Oct 2026, Nov 2026, Dec 2026. These month(s) are excluded from the ₹800 outstanding total and are not priced at today's fee. They will not be included in this reminder; known months can still be sent. Admin reconciliation is needed to price them."
  );
  assert.match(
    unknownFeeBannerText(['2026-10'], 80000, 'result') ?? '',
    /covered known months only/
  );
});

test('Android nested sms DTO + label/banner parity', () => {
  const models = read(
    'android/app/src/main/java/com/successsarthi/app/data/model/FeeModels.kt'
  );
  assert.match(models, /data class FeeReminderSmsDto\(/);
  assert.match(models, /val sms: FeeReminderSmsDto\? = null/);
  assert.match(models, /val smsStatus: String\? get\(\) = sms\?\.status/);
  assert.match(models, /val unknownFeePeriods: List<String> = emptyList\(\)/);
  assert.match(models, /data class SmsStatusDto\(/);
  assert.match(models, /fun smsReminderLabel\(/);
  assert.match(models, /fun smsDiagnosticsLabel\(/);
  assert.match(models, /fun unknownFeeBannerText\(/);
  // Old never-populated top-level fields are gone from the DTO constructor.
  assert.doesNotMatch(models, /val smsStatus: String\? = null/);
  assert.doesNotMatch(models, /val smsReason: String\? = null/);

  const billing = read(
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffBillingExtensions.kt'
  );
  assert.match(billing, /unknownFeeBannerText\(/);
  assert.match(billing, /smsDiagnosticsLabel\(smsStatus\)/);
  assert.match(billing, /smsReminderLabel\(/);
  assert.doesNotMatch(billing, /shows skipped_unconfigured if SMS credentials/);

  const repo = read(
    'android/app/src/main/java/com/successsarthi/app/data/repository/UatApiRepository.kt'
  );
  assert.match(repo, /\/api\/sms\/status\?schoolId=/);
});
