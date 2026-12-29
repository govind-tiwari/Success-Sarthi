const REDACTED = '[REDACTED]';

const BENIGN_KEY_PATTERN =
  /^(?:config_key|configKey|primaryKey|foreignKey|primary_key|foreign_key)$/;

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|key|auth|cookie|credential|authorization|private|service.?role|dsn|connection|encrypted_value|prev_encrypted_value|^iv$|^prev_iv$/i;

const MAX_STRING_LENGTH = 2_000;
const MAX_ARRAY_LENGTH = 50;
const MAX_OBJECT_KEYS = 80;
const MAX_DEPTH = 6;

const PEM_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const BEARER_RE = /\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g;
const CF_TOKEN_RE = /\bcfut_[A-Za-z0-9_-]{8,}\b/g;
const SK_TOKEN_RE = /\bsk_(?:live|test|proj)?_?[A-Za-z0-9_-]{8,}\b/g;
const RESEND_TOKEN_RE = /\bre_[A-Za-z0-9_-]{8,}\b/g;
const GOOGLE_API_KEY_RE = /\bAIza[0-9A-Za-z_-]{16,}\b/g;
const JSON_SECRET_FIELD_RE =
  /("(?:password|passwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret|auth[_-]?token)"\s*:\s*")([^"]*)(")/gi;
const KV_SECRET_RE =
  /\b(password|passwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)\s*([=:])\s*([^\s&,;"']+)/gi;

export function redactSensitiveString(input: string): string {
  if (!input) return '';
  let value = String(input);

  value = value.replace(PEM_BLOCK_RE, `[REDACTED_PRIVATE_KEY]`);
  value = value.replace(JSON_SECRET_FIELD_RE, `$1${REDACTED}$3`);
  value = value.replace(BEARER_RE, `$1${REDACTED}`);
  value = value.replace(JWT_RE, `[REDACTED_JWT]`);
  value = value.replace(CF_TOKEN_RE, `[REDACTED_CF_TOKEN]`);
  value = value.replace(SK_TOKEN_RE, `[REDACTED_API_KEY]`);
  value = value.replace(RESEND_TOKEN_RE, `[REDACTED_RESEND_KEY]`);
  value = value.replace(GOOGLE_API_KEY_RE, `[REDACTED_GOOGLE_KEY]`);
  value = value.replace(KV_SECRET_RE, `$1$2${REDACTED}`);

  if (value.length > MAX_STRING_LENGTH) {
    return `${value.slice(0, MAX_STRING_LENGTH)}...[TRUNCATED]`;
  }
  return value;
}

export function redactSensitiveObject(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') return redactSensitiveString(input);
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (typeof input === 'bigint') return input.toString();
  if (typeof input === 'function' || typeof input === 'symbol') return `[${typeof input}]`;

  if (depth >= MAX_DEPTH) {
    return '[MAX_DEPTH_TRUNCATED]';
  }

  if (input instanceof Error) {
    return {
      name: input.name,
      message: redactSensitiveString(input.message),
      stack: input.stack ? redactSensitiveString(input.stack) : undefined,
    };
  }

  if (input instanceof Date) {
    return input.toISOString();
  }

  if (Array.isArray(input)) {
    const slice = input.slice(0, MAX_ARRAY_LENGTH).map((item) => redactSensitiveObject(item, depth + 1));
    if (input.length > MAX_ARRAY_LENGTH) {
      slice.push(`[+${input.length - MAX_ARRAY_LENGTH} MORE ITEMS]`);
    }
    return slice;
  }

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(input as Record<string, unknown>);
    const limited = entries.slice(0, MAX_OBJECT_KEYS);
    for (const [key, val] of limited) {
      if (!BENIGN_KEY_PATTERN.test(key) && SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = val === null || val === undefined || val === '' ? val : REDACTED;
      } else {
        out[key] = redactSensitiveObject(val, depth + 1);
      }
    }
    if (entries.length > MAX_OBJECT_KEYS) {
      out._truncatedKeys = entries.length - MAX_OBJECT_KEYS;
    }
    return out;
  }

  return redactSensitiveString(String(input));
}
