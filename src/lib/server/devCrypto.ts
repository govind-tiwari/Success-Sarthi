import 'server-only';
import crypto from 'node:crypto';

export const DEVELOPER_STEPUP_HEADER = 'x-dev-stepup-token';
export const MAX_STEPUP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_STEPUP_TTL_MS = 10 * 60 * 1000;

export interface ConfigMasterKeyInfo {
  key: Buffer;
  source: 'dedicated' | 'derived_fallback' | 'ephemeral';
  isPersistent: boolean;
}

export interface EncryptedSecretPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface StepUpTokenVerification {
  valid: boolean;
  method?: 'totp' | 'recent_auth';
  exp?: number;
}

let cachedEphemeralKey: Buffer | null = null;

export function getConfigMasterKeyInfo(): ConfigMasterKeyInfo {
  const dedicated = process.env.DEVELOPER_CONFIG_MASTER_KEY?.trim();
  if (dedicated) {
    const key = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(dedicated, 'utf8'), Buffer.from('success-sarthi', 'utf8'), 'dev-config-v1', 32)
    );
    return { key, source: 'dedicated', isPersistent: true };
  }

  const fallback =
    process.env.IMPERSONATION_SESSION_SECRET?.trim() ||
    process.env.STUDENT_SESSION_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    '';

  if (fallback) {
    const key = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(fallback, 'utf8'), Buffer.from('success-sarthi', 'utf8'), 'dev-config-v1', 32)
    );
    return { key, source: 'derived_fallback', isPersistent: true };
  }

  if (!cachedEphemeralKey) {
    cachedEphemeralKey = crypto.randomBytes(32);
  }
  return { key: cachedEphemeralKey, source: 'ephemeral', isPersistent: false };
}

function getStepUpSigningKey(): Buffer {
  const { key } = getConfigMasterKeyInfo();
  return crypto.createHash('sha256').update(key).update(':dev-stepup-v1').digest();
}

export function encryptSecret(plaintext: string): EncryptedSecretPayload {
  const { key } = getConfigMasterKeyInfo();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecret(payload: EncryptedSecretPayload): string {
  const { key } = getConfigMasterKeyInfo();
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskSecret(value: string): string {
  const trimmed = typeof value === 'string' ? value : '';
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 2)}••••••${trimmed.slice(-4)}`;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(input: string): Buffer | null {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (!cleaned) return null;

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return bytes.length > 0 ? Buffer.from(bytes) : null;
}

function generateTotpAtCounter(key: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

/**
 * RFC 6238 HMAC-SHA1 6-digit TOTP verifier using constant-time comparison.
 */
export function verifyTotpCode(secretBase32: string, code: string, windowSteps = 1): boolean {
  const key = decodeBase32(secretBase32 || '');
  const normalizedCode = String(code || '').replace(/\s+/g, '');
  if (!key || !/^\d{6}$/.test(normalizedCode)) return false;

  const step = Math.floor(Date.now() / 1000 / 30);
  const boundedWindow = Math.max(0, Math.min(Math.floor(windowSteps), 3));
  const providedBuf = Buffer.from(normalizedCode, 'utf8');

  let matched = false;
  for (let delta = -boundedWindow; delta <= boundedWindow; delta++) {
    const candidate = generateTotpAtCounter(key, step + delta);
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (candidateBuf.length === providedBuf.length && crypto.timingSafeEqual(candidateBuf, providedBuf)) {
      matched = true;
    }
  }
  return matched;
}

export function isDeveloperMfaConfigured(): boolean {
  const secret = process.env.DEVELOPER_MFA_TOTP_SECRET?.trim();
  return Boolean(secret && decodeBase32(secret));
}

interface StepUpPayload {
  uid: string;
  email: string;
  method: 'totp' | 'recent_auth';
  iat: number;
  exp: number;
}

export function signStepUpToken(params: {
  uid: string;
  email: string;
  method: 'totp' | 'recent_auth';
  ttlMs?: number;
}): string {
  const now = Date.now();
  const requestedTtl =
    typeof params.ttlMs === 'number' && Number.isFinite(params.ttlMs) && params.ttlMs > 0
      ? Math.min(params.ttlMs, MAX_STEPUP_TTL_MS)
      : DEFAULT_STEPUP_TTL_MS;

  const payload: StepUpPayload = {
    uid: params.uid,
    email: params.email,
    method: params.method,
    iat: now,
    exp: now + requestedTtl,
  };

  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getStepUpSigningKey()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyStepUpToken(
  token: string | null | undefined,
  expectedUid: string
): StepUpTokenVerification {
  if (!token || !expectedUid) return { valid: false };
  const parts = token.trim().split('.');
  if (parts.length !== 2) return { valid: false };
  const [body, sig] = parts;
  if (!body || !sig) return { valid: false };

  const expectedSig = crypto.createHmac('sha256', getStepUpSigningKey()).update(body).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<StepUpPayload>;
    if (
      !parsed ||
      parsed.uid !== expectedUid ||
      (parsed.method !== 'totp' && parsed.method !== 'recent_auth') ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return { valid: false };
    }
    if (Date.now() > parsed.exp) return { valid: false };
    return { valid: true, method: parsed.method, exp: parsed.exp };
  } catch {
    return { valid: false };
  }
}
