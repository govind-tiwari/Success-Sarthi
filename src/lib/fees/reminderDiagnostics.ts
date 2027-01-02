/**
 * Client-safe fee-reminder diagnostics wording, shared by the web billing
 * screen / reminder modal / reminder result. The Android app mirrors these
 * exact strings in FeeModels.kt (smsReminderLabel, smsDiagnosticsLabel,
 * unknownFeeBannerText) so staff see the same diagnosis on both platforms.
 *
 * Nothing here ever carries a secret value: SMS configuration is described
 * only by booleans and the NAMES of missing server settings.
 */

export interface SmsStatusDiagnostics {
  enabled: boolean;
  providerConfigured: boolean;
  configured: boolean;
  /** Names of missing/invalid send settings (never values). */
  missing: string[];
  webhookConfigured: boolean;
  webhookUrlConfigured: boolean;
  /** Names of missing webhook settings (never values). */
  webhookMissing: string[];
  fromNumberConfigured: boolean;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatReminderPeriodLabel(period: string): string {
  if (!PERIOD_RE.test(period)) return period;
  const [year, month] = period.split('-');
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

export function formatPaiseInrShort(paise: number): string {
  const rupees = Math.trunc(paise / 100);
  const remainder = Math.abs(paise % 100);
  const grouped = rupees.toLocaleString('en-IN');
  return remainder === 0
    ? `₹${grouped}`
    : `₹${grouped}.${String(remainder).padStart(2, '0')}`;
}

/** Deduped, sorted, valid YYYY-MM periods only. */
export function normalizeUnknownFeePeriods(
  periods: readonly string[] | null | undefined
): string[] {
  if (!periods) return [];
  return Array.from(new Set(periods.filter((p) => PERIOD_RE.test(p)))).sort();
}

/**
 * Warn-and-send-known banner: unknown historical months are excluded from
 * the outstanding total (never priced at today's fee) and from the reminder,
 * but known months can still be reminded. Returns null when nothing is
 * unknown so callers render no banner.
 */
export function unknownFeeBannerText(
  periods: readonly string[] | null | undefined,
  outstandingPaise?: number | null,
  context: 'billing' | 'reminder' | 'result' = 'billing'
): string | null {
  const unknown = normalizeUnknownFeePeriods(periods);
  if (unknown.length === 0) return null;
  const labels = unknown.map(formatReminderPeriodLabel).join(', ');
  const total =
    typeof outstandingPaise === 'number'
      ? `the ${formatPaiseInrShort(outstandingPaise)} outstanding total`
      : 'the outstanding total';
  const tail =
    context === 'result'
      ? 'This reminder covered known months only. Admin reconciliation is needed to price the unknown month(s).'
      : context === 'reminder'
        ? 'They will not be included in this reminder; known months can still be sent. Admin reconciliation is needed to price them.'
        : 'Admin reconciliation is needed to price them; known months can still be reminded.';
  return `Fee unknown for ${labels}. These month(s) are excluded from ${total} and are not priced at today's fee. ${tail}`;
}

export interface SmsReminderLabelInput {
  status?: string | null;
  missing?: readonly string[] | null;
  error?: string | null;
  recipientCount?: number;
  /** False when staff did not select the SMS channel at all. */
  selected?: boolean;
}

/** One honest SMS outcome label, identical on web and Android. */
export function smsReminderLabel(input: SmsReminderLabelInput): string {
  if (input.selected === false) return 'Not selected';
  const status = (input.status ?? '').trim();
  const missing = (input.missing ?? []).filter(Boolean);
  const count = input.recipientCount ?? 0;
  const numbers = count > 0 ? ` (${count} number(s))` : '';
  switch (status) {
    case 'delivered':
      return `Delivered to ${count} number(s)`;
    case 'sent':
      return `Sent by gateway phone to ${count} number(s) (delivery pending)`;
    case 'queued':
    case 'accepted':
    case 'processing':
    case 'pending':
      return `Queued at SMS gateway${numbers} — not yet delivered`;
    case 'disabled':
      return missing.length > 0
        ? `SMS disabled${numbers}: missing ${missing.join(', ')} on the server`
        : `SMS disabled${numbers}: SMS is off on the server`;
    case 'skipped_unconfigured':
      return missing.length > 0
        ? `SMS skipped_unconfigured${numbers}: missing ${missing.join(', ')} on the server`
        : `SMS skipped_unconfigured${numbers}: SMS is not configured on the server`;
    case 'not_selected':
      return 'Not selected';
    case 'failed':
    case 'expired':
      return input.error
        ? `SMS ${status}${numbers}: ${input.error}`
        : `SMS ${status}${numbers}`;
    case '':
      return 'SMS status unknown (server did not report it)';
    default:
      return input.error ? `SMS ${status}: ${input.error}` : `SMS ${status}`;
  }
}

/**
 * Pre-send modal diagnosis from GET /api/sms/status (booleans + missing
 * names only). Replaces the old static "skipped_unconfigured" note, which
 * was wrong whenever SMS was simply disabled.
 */
export function smsDiagnosticsLabel(
  diagnostics: SmsStatusDiagnostics | null | undefined
): string {
  if (!diagnostics) {
    return 'Checking SMS configuration on the server…';
  }
  if (diagnostics.configured) {
    const webhook = diagnostics.webhookConfigured
      ? ''
      : ` Webhook is not configured (missing ${diagnostics.webhookMissing.join(', ') || 'HTTPSMS_WEBHOOK_SIGNING_KEY'}), so sent/delivered updates may not arrive.`;
    return `SMS ready: configured on the server. Provider acceptance only means queued at the gateway, not delivered.${webhook}`;
  }
  const recorded = diagnostics.enabled ? 'skipped_unconfigured' : 'disabled';
  const missing = diagnostics.missing.length > 0 ? diagnostics.missing.join(', ') : 'SMS settings';
  return `SMS not ready: missing ${missing} on the server. This reminder will be recorded as ${recorded} — never faked as sent. Add the missing setting(s) in the production environment and redeploy.`;
}
