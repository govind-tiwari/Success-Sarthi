import 'server-only';
import crypto from 'node:crypto';
import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import type { SupabaseClient } from '@supabase/supabase-js';
import firebaseConfig from '../../../firebase-applet-config.json';
import { resolveAppEnvironment } from '../config/environment';
import { decryptSecret, encryptSecret, getConfigMasterKeyInfo, maskSecret } from './devCrypto';
import { redactSensitiveString } from './devRedaction';

export type ConfigEnvironment = 'uat' | 'production' | 'shared';
export type ConfigCategory =
  | 'supabase'
  | 'storage_r2'
  | 'firebase_fcm'
  | 'email_resend'
  | 'ai_gemini'
  | 'auth_policy'
  | 'payments'
  | 'messaging'
  | 'developer'
  | 'vercel'
  | 'aws'
  | 'general';

export type IntegrationKey =
  | 'supabase'
  | 'r2'
  | 'fcm'
  | 'resend'
  | 'gemini'
  | 'vercel'
  | 'firebase';

export interface KnownConfigKeySpec {
  key: string;
  category: ConfigCategory;
  isSecret: boolean;
  requiresRestart: boolean;
  description: string;
  validator?: (value: string) => string | null;
}

const isValidHttpUrl = (label: string) => (val: string): string | null => {
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return `${label} must use http:// or https://`;
    }
    return null;
  } catch {
    return `${label} must be a valid URL`;
  }
};

const isValidEmail = (label: string) => (val: string): string | null =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) ? null : `${label} must be a valid email address`;

const isValidJson = (label: string) => (val: string): string | null => {
  try {
    const raw = val.startsWith('{') ? val : Buffer.from(val, 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return `${label} must be a JSON object`;
    return null;
  } catch {
    return `${label} must be valid JSON (or base64-encoded JSON)`;
  }
};

const isMinLen = (label: string, min: number) => (val: string): string | null =>
  val.length >= min ? null : `${label} must be at least ${min} characters`;

export const KNOWN_CONFIG_KEYS: KnownConfigKeySpec[] = [
  // Supabase
  {
    key: 'NEXT_PUBLIC_SUPABASE_URL',
    category: 'supabase',
    isSecret: false,
    requiresRestart: true,
    description: 'Supabase project URL used by client and server.',
    validator: isValidHttpUrl('NEXT_PUBLIC_SUPABASE_URL'),
  },
  {
    key: 'SUPABASE_URL',
    category: 'supabase',
    isSecret: false,
    requiresRestart: true,
    description: 'Server-side Supabase project URL override.',
    validator: isValidHttpUrl('SUPABASE_URL'),
  },
  {
    key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    category: 'supabase',
    isSecret: true,
    requiresRestart: true,
    description: 'Supabase public anon key (subject to RLS).',
    validator: isMinLen('NEXT_PUBLIC_SUPABASE_ANON_KEY', 20),
  },
  {
    key: 'SUPABASE_SERVICE_ROLE_KEY',
    category: 'supabase',
    isSecret: true,
    requiresRestart: true,
    description: 'Supabase privileged service_role key (server-only).',
    validator: isMinLen('SUPABASE_SERVICE_ROLE_KEY', 20),
  },

  // Cloudflare R2
  {
    key: 'R2_ACCOUNT_ID',
    category: 'storage_r2',
    isSecret: false,
    requiresRestart: false,
    description: 'Cloudflare account ID hosting the R2 bucket.',
  },
  {
    key: 'R2_BUCKET_NAME',
    category: 'storage_r2',
    isSecret: false,
    requiresRestart: false,
    description: 'Cloudflare R2 bucket name for uploaded media and documents.',
  },
  {
    key: 'R2_PUBLIC_BASE_URL',
    category: 'storage_r2',
    isSecret: false,
    requiresRestart: false,
    description: 'Optional public CDN base URL for R2 objects.',
    validator: isValidHttpUrl('R2_PUBLIC_BASE_URL'),
  },
  {
    key: 'R2_ACCESS_KEY_ID',
    category: 'storage_r2',
    isSecret: true,
    requiresRestart: false,
    description: 'Cloudflare R2 S3-compatible access key ID.',
  },
  {
    key: 'R2_SECRET_ACCESS_KEY',
    category: 'storage_r2',
    isSecret: true,
    requiresRestart: false,
    description: 'Cloudflare R2 S3-compatible secret access key.',
  },

  // Firebase & FCM
  {
    key: 'FCM_SERVICE_ACCOUNT_JSON',
    category: 'firebase_fcm',
    isSecret: true,
    requiresRestart: false,
    description: 'Firebase Admin service account JSON (raw or base64) for FCM HTTP v1 push.',
    validator: isValidJson('FCM_SERVICE_ACCOUNT_JSON'),
  },
  {
    key: 'NEXT_PUBLIC_FIREBASE_FCM_API_KEY',
    category: 'firebase_fcm',
    isSecret: true,
    requiresRestart: true,
    description: 'Firebase web push API key.',
  },
  {
    key: 'NEXT_PUBLIC_FIREBASE_FCM_PROJECT_ID',
    category: 'firebase_fcm',
    isSecret: false,
    requiresRestart: true,
    description: 'Firebase project ID for web push messaging.',
  },
  {
    key: 'NEXT_PUBLIC_FIREBASE_FCM_MESSAGING_SENDER_ID',
    category: 'firebase_fcm',
    isSecret: false,
    requiresRestart: true,
    description: 'Firebase Cloud Messaging sender ID.',
  },
  {
    key: 'NEXT_PUBLIC_FIREBASE_FCM_APP_ID',
    category: 'firebase_fcm',
    isSecret: false,
    requiresRestart: true,
    description: 'Firebase Web App ID for FCM.',
  },
  {
    key: 'NEXT_PUBLIC_FIREBASE_VAPID_KEY',
    category: 'firebase_fcm',
    isSecret: false,
    requiresRestart: true,
    description: 'Web Push VAPID public key for browser push subscriptions.',
  },

  // Resend Email
  {
    key: 'RESEND_API_KEY',
    category: 'email_resend',
    isSecret: true,
    requiresRestart: false,
    description: 'Resend API key for transactional email delivery.',
    validator: (val) => (val.startsWith('re_') ? null : 'RESEND_API_KEY should start with re_'),
  },
  {
    key: 'RESEND_FROM_EMAIL',
    category: 'email_resend',
    isSecret: false,
    requiresRestart: false,
    description: 'Verified sender address used by Resend emails.',
  },

  // Gemini AI
  {
    key: 'GEMINI_API_KEY',
    category: 'ai_gemini',
    isSecret: true,
    requiresRestart: false,
    description: 'Google Gemini API key for AI assistant and automation features.',
    validator: isMinLen('GEMINI_API_KEY', 16),
  },

  // Auth & Policy
  {
    key: 'SUPER_ADMIN_EMAIL',
    category: 'auth_policy',
    isSecret: false,
    requiresRestart: true,
    description: 'Single verified email allowed to hold Platform Super Admin privileges.',
    validator: isValidEmail('SUPER_ADMIN_EMAIL'),
  },
  {
    key: 'ADMIN_NOTIFICATION_EMAIL',
    category: 'auth_policy',
    isSecret: false,
    requiresRestart: false,
    description: 'Primary owner email receiving security and sign-in notifications.',
    validator: isValidEmail('ADMIN_NOTIFICATION_EMAIL'),
  },
  {
    key: 'IMPERSONATION_SESSION_SECRET',
    category: 'auth_policy',
    isSecret: true,
    requiresRestart: true,
    description: 'HMAC secret signing short-lived Super Admin impersonation sessions.',
    validator: isMinLen('IMPERSONATION_SESSION_SECRET', 16),
  },
  {
    key: 'STUDENT_SESSION_SECRET',
    category: 'auth_policy',
    isSecret: true,
    requiresRestart: true,
    description: 'HMAC secret signing student/parent session tokens.',
    validator: isMinLen('STUDENT_SESSION_SECRET', 16),
  },
  {
    key: 'SESSION_SECRET',
    category: 'auth_policy',
    isSecret: true,
    requiresRestart: true,
    description: 'General fallback session signing secret.',
    validator: isMinLen('SESSION_SECRET', 16),
  },
  {
    key: 'NEW_STAFF_ACCESS_POLICY',
    category: 'auth_policy',
    isSecret: false,
    requiresRestart: false,
    description: 'Initial access status for new sign-ins (pending_review or immediate).',
    validator: (val) =>
      val === 'pending_review' || val === 'immediate'
        ? null
        : 'Must be "pending_review" or "immediate"',
  },
  {
    key: 'NOTIFICATION_LOGIN_POLICY',
    category: 'auth_policy',
    isSecret: false,
    requiresRestart: false,
    description: 'When to alert owner on logins (first_login or every_login).',
    validator: (val) =>
      val === 'first_login' || val === 'every_login'
        ? null
        : 'Must be "first_login" or "every_login"',
  },
  {
    key: 'NEXT_PUBLIC_SCHOOL_ID',
    category: 'auth_policy',
    isSecret: false,
    requiresRestart: true,
    description: 'Default tenant school identifier.',
  },

  // Developer Control Plane
  {
    key: 'DEVELOPER_CONFIG_MASTER_KEY',
    category: 'developer',
    isSecret: true,
    requiresRestart: true,
    description: 'Dedicated AES-256-GCM master secret for encrypting developer config entries.',
    validator: isMinLen('DEVELOPER_CONFIG_MASTER_KEY', 24),
  },
  {
    key: 'DEVELOPER_MFA_TOTP_SECRET',
    category: 'developer',
    isSecret: true,
    requiresRestart: false,
    description: 'Base32 RFC 6238 TOTP secret required for destructive Developer Control Plane actions.',
    validator: (val) =>
      /^[A-Z2-7\s=]{16,}$/i.test(val)
        ? null
        : 'Must be a valid Base32 secret (at least 16 characters)',
  },

  // Vercel
  {
    key: 'VERCEL_TOKEN',
    category: 'vercel',
    isSecret: true,
    requiresRestart: false,
    description: 'Vercel API token for deployment and environment diagnostics.',
  },
  {
    key: 'VERCEL_PROJECT_ID',
    category: 'vercel',
    isSecret: false,
    requiresRestart: false,
    description: 'Vercel project ID for deployment status checks.',
  },
  {
    key: 'VERCEL_TEAM_ID',
    category: 'vercel',
    isSecret: false,
    requiresRestart: false,
    description: 'Optional Vercel team/scope ID.',
  },

  // Payments
  {
    key: 'RAZORPAY_KEY_ID',
    category: 'payments',
    isSecret: false,
    requiresRestart: false,
    description: 'Razorpay API key ID for fee payments.',
  },
  {
    key: 'RAZORPAY_KEY_SECRET',
    category: 'payments',
    isSecret: true,
    requiresRestart: false,
    description: 'Razorpay API key secret (server-only).',
  },
  {
    key: 'RAZORPAY_WEBHOOK_SECRET',
    category: 'payments',
    isSecret: true,
    requiresRestart: false,
    description: 'Razorpay webhook signature verification secret.',
  },
  {
    key: 'CASHFREE_APP_ID',
    category: 'payments',
    isSecret: false,
    requiresRestart: false,
    description: 'Cashfree payment gateway app ID.',
  },

  // Messaging
  {
    key: 'WHATSAPP_ACCESS_TOKEN',
    category: 'messaging',
    isSecret: true,
    requiresRestart: false,
    description: 'Meta WhatsApp Business API access token.',
  },
  {
    key: 'SMS_ENABLED',
    category: 'messaging',
    isSecret: false,
    requiresRestart: false,
    description: 'Master SMS switch. Keep false until a deployment model and gateway are approved.',
  },
  {
    key: 'SMS_PROVIDER',
    category: 'messaging',
    isSecret: false,
    requiresRestart: false,
    description: 'SMS provider name (httpsms when approved).',
  },
  {
    key: 'HTTPSMS_API_KEY',
    category: 'messaging',
    isSecret: true,
    requiresRestart: false,
    description: 'httpSMS API key (server-only, never in frontend/APK).',
  },
  {
    key: 'HTTPSMS_FROM_NUMBER',
    category: 'messaging',
    isSecret: false,
    requiresRestart: false,
    description: 'Gateway Android SIM number in E.164 format.',
  },
  {
    key: 'HTTPSMS_WEBHOOK_SIGNING_KEY',
    category: 'messaging',
    isSecret: true,
    requiresRestart: false,
    description: 'httpSMS webhook signing key for JWT verification (server-only).',
  },
  {
    key: 'WHATSAPP_PHONE_NUMBER_ID',
    category: 'messaging',
    isSecret: false,
    requiresRestart: false,
    description: 'Meta WhatsApp Business phone number ID.',
  },

  // AWS
  {
    key: 'AWS_REGION',
    category: 'aws',
    isSecret: false,
    requiresRestart: true,
    description: 'AWS selected Region for production services.',
  },
  {
    key: 'AWS_S3_BUCKET',
    category: 'aws',
    isSecret: false,
    requiresRestart: true,
    description: 'AWS S3 bucket name for production object storage.',
  },
  {
    key: 'AWS_APPSYNC_ENDPOINT',
    category: 'aws',
    isSecret: false,
    requiresRestart: true,
    description: 'AWS AppSync GraphQL endpoint.',
    validator: isValidHttpUrl('AWS_APPSYNC_ENDPOINT'),
  },
];

const KNOWN_KEY_MAP = new Map<string, KnownConfigKeySpec>(
  KNOWN_CONFIG_KEYS.map((spec) => [spec.key, spec])
);

const VALID_ENVS: ConfigEnvironment[] = ['uat', 'production', 'shared'];
const CONFIG_KEY_FORMAT_RE = /^[A-Z][A-Z0-9_]{1,95}$/;

export interface ConfigEntrySummary {
  id: string | null;
  configKey: string;
  environment: ConfigEnvironment;
  category: string;
  isSecret: boolean;
  maskedPreview: string;
  description: string;
  requiresRestart: boolean;
  isEnabled: boolean;
  version: number;
  source: 'database' | 'env_only' | 'unset';
  inDatabase: boolean;
  inProcessEnv: boolean;
  envPreview: string;
  isKnown: boolean;
  updatedByUid: string | null;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

export interface ListConfigResult {
  entries: ConfigEntrySummary[];
  masterKeyInfo: { source: 'dedicated' | 'derived_fallback' | 'ephemeral'; isPersistent: boolean };
}

interface DbConfigRow {
  id: string;
  config_key: string;
  environment: ConfigEnvironment;
  category: string;
  is_secret: boolean;
  encrypted_value: string | null;
  iv: string | null;
  auth_tag: string | null;
  masked_preview: string;
  description: string;
  requires_restart: boolean;
  is_enabled: boolean;
  version: number;
  updated_by_uid: string;
  updated_by_email: string | null;
  updated_at: string;
}

function formatPreview(value: string, isSecret: boolean): string {
  if (!value) return '';
  if (isSecret) return maskSecret(value);
  return value.length > 64 ? `${value.slice(0, 61)}...` : value;
}

export async function listConfigEntries(
  supabase: SupabaseClient,
  env?: ConfigEnvironment
): Promise<ListConfigResult> {
  let query = supabase
    .from('developer_config_entries')
    .select(
      'id, config_key, environment, category, is_secret, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .order('category', { ascending: true })
    .order('config_key', { ascending: true });

  if (env && VALID_ENVS.includes(env)) {
    query = query.eq('environment', env);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to list developer config entries: ${redactSensitiveString(error.message)}`);
  }

  const rows = (data ?? []) as Omit<DbConfigRow, 'encrypted_value' | 'iv' | 'auth_tag'>[];
  const dbKeysSeen = new Set<string>();
  const entries: ConfigEntrySummary[] = [];

  for (const row of rows) {
    const spec = KNOWN_KEY_MAP.get(row.config_key);
    const liveVal = process.env[row.config_key]?.trim() || '';
    dbKeysSeen.add(`${row.config_key}`);
    entries.push({
      id: row.id,
      configKey: row.config_key,
      environment: row.environment,
      category: row.category || spec?.category || 'general',
      isSecret: row.is_secret,
      maskedPreview: row.masked_preview || '',
      description: row.description || spec?.description || '',
      requiresRestart: Boolean(row.requires_restart),
      isEnabled: Boolean(row.is_enabled),
      version: Number(row.version || 1),
      source: 'database',
      inDatabase: true,
      inProcessEnv: Boolean(liveVal),
      envPreview: liveVal ? formatPreview(liveVal, row.is_secret || Boolean(spec?.isSecret)) : '',
      isKnown: Boolean(spec),
      updatedByUid: row.updated_by_uid,
      updatedByEmail: row.updated_by_email,
      updatedAt: row.updated_at,
    });
  }

  const defaultEnv: ConfigEnvironment = env && VALID_ENVS.includes(env) ? env : 'shared';
  for (const spec of KNOWN_CONFIG_KEYS) {
    if (dbKeysSeen.has(spec.key)) continue;
    const liveVal = process.env[spec.key]?.trim() || '';
    entries.push({
      id: null,
      configKey: spec.key,
      environment: defaultEnv,
      category: spec.category,
      isSecret: spec.isSecret,
      maskedPreview: liveVal ? formatPreview(liveVal, spec.isSecret) : '',
      description: spec.description,
      requiresRestart: spec.requiresRestart,
      isEnabled: true,
      version: 0,
      source: liveVal ? 'env_only' : 'unset',
      inDatabase: false,
      inProcessEnv: Boolean(liveVal),
      envPreview: liveVal ? formatPreview(liveVal, spec.isSecret) : '',
      isKnown: true,
      updatedByUid: null,
      updatedByEmail: null,
      updatedAt: null,
    });
  }

  const mk = getConfigMasterKeyInfo();
  return {
    entries,
    masterKeyInfo: { source: mk.source, isPersistent: mk.isPersistent },
  };
}

export interface UpsertConfigParams {
  configKey: string;
  environment: ConfigEnvironment;
  value: string;
  category?: string;
  isSecret?: boolean;
  description?: string;
  requiresRestart?: boolean;
  isEnabled?: boolean;
  actorUid: string;
  actorEmail?: string | null;
}

export async function upsertConfigEntry(
  supabase: SupabaseClient,
  params: UpsertConfigParams
): Promise<ConfigEntrySummary> {
  const configKey = String(params.configKey || '').trim().toUpperCase();
  if (!CONFIG_KEY_FORMAT_RE.test(configKey)) {
    throw new Error('Config key must match ^[A-Z][A-Z0-9_]{1,95}$.');
  }
  if (!VALID_ENVS.includes(params.environment)) {
    throw new Error('Environment must be uat, production, or shared.');
  }

  const spec = KNOWN_KEY_MAP.get(configKey);
  const rawValue = typeof params.value === 'string' ? params.value : '';
  if (!rawValue.trim()) {
    throw new Error('Config value must not be empty.');
  }
  if (spec?.validator) {
    const validationError = spec.validator(rawValue.trim());
    if (validationError) throw new Error(validationError);
  }

  const isSecret = params.isSecret !== undefined ? Boolean(params.isSecret) : spec?.isSecret ?? true;
  const category = String(params.category || spec?.category || 'general').slice(0, 60);
  const description = String(params.description ?? spec?.description ?? '').slice(0, 500);
  const requiresRestart =
    params.requiresRestart !== undefined ? Boolean(params.requiresRestart) : spec?.requiresRestart ?? false;
  const isEnabled = params.isEnabled !== undefined ? Boolean(params.isEnabled) : true;

  const { data: existing, error: lookupError } = await supabase
    .from('developer_config_entries')
    .select(
      'id, config_key, environment, category, is_secret, encrypted_value, iv, auth_tag, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .eq('config_key', configKey)
    .eq('environment', params.environment)
    .maybeSingle();

  if (lookupError) {
    throw new Error(`Config lookup failed: ${redactSensitiveString(lookupError.message)}`);
  }

  const encrypted = encryptSecret(rawValue);
  const maskedPreview = formatPreview(rawValue, isSecret);
  const nextVersion = existing ? Number(existing.version || 1) + 1 : 1;

  const { data: saved, error: upsertError } = await supabase
    .from('developer_config_entries')
    .upsert(
      {
        config_key: configKey,
        environment: params.environment,
        category,
        is_secret: isSecret,
        encrypted_value: encrypted.ciphertext,
        iv: encrypted.iv,
        auth_tag: encrypted.authTag,
        masked_preview: maskedPreview,
        description,
        requires_restart: requiresRestart,
        is_enabled: isEnabled,
        version: nextVersion,
        updated_by_uid: params.actorUid,
        updated_by_email: params.actorEmail ?? null,
      },
      { onConflict: 'config_key,environment' }
    )
    .select(
      'id, config_key, environment, category, is_secret, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .single();

  if (upsertError || !saved) {
    throw new Error(`Failed to save config entry: ${redactSensitiveString(upsertError?.message || 'unknown')}`);
  }

  await supabase.from('developer_config_history').insert({
    entry_id: saved.id,
    config_key: configKey,
    environment: params.environment,
    version: nextVersion,
    action: existing ? (isSecret ? 'rotated' : 'updated') : 'created',
    is_secret: isSecret,
    prev_encrypted_value: existing?.encrypted_value ?? null,
    prev_iv: existing?.iv ?? null,
    prev_auth_tag: existing?.auth_tag ?? null,
    prev_masked_preview: existing?.masked_preview ?? null,
    prev_is_enabled: existing ? Boolean(existing.is_enabled) : null,
    actor_uid: params.actorUid,
    actor_email: params.actorEmail ?? null,
  });

  const liveVal = process.env[configKey]?.trim() || '';
  return {
    id: saved.id,
    configKey: saved.config_key,
    environment: saved.environment,
    category: saved.category,
    isSecret: saved.is_secret,
    maskedPreview: saved.masked_preview,
    description: saved.description,
    requiresRestart: Boolean(saved.requires_restart),
    isEnabled: Boolean(saved.is_enabled),
    version: Number(saved.version),
    source: 'database',
    inDatabase: true,
    inProcessEnv: Boolean(liveVal),
    envPreview: liveVal ? formatPreview(liveVal, isSecret) : '',
    isKnown: Boolean(spec),
    updatedByUid: saved.updated_by_uid,
    updatedByEmail: saved.updated_by_email,
    updatedAt: saved.updated_at,
  };
}

export async function toggleConfigEntry(
  supabase: SupabaseClient,
  params: {
    configKey: string;
    environment: ConfigEnvironment;
    isEnabled: boolean;
    actorUid: string;
    actorEmail?: string | null;
  }
): Promise<ConfigEntrySummary> {
  const configKey = String(params.configKey || '').trim().toUpperCase();
  const { data: existing, error: lookupError } = await supabase
    .from('developer_config_entries')
    .select(
      'id, config_key, environment, category, is_secret, encrypted_value, iv, auth_tag, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .eq('config_key', configKey)
    .eq('environment', params.environment)
    .maybeSingle();

  if (lookupError || !existing) {
    throw new Error(`Config entry ${configKey} (${params.environment}) not found.`);
  }

  const nextVersion = Number(existing.version || 1) + 1;
  const { data: updated, error: updateError } = await supabase
    .from('developer_config_entries')
    .update({
      is_enabled: Boolean(params.isEnabled),
      version: nextVersion,
      updated_by_uid: params.actorUid,
      updated_by_email: params.actorEmail ?? null,
    })
    .eq('id', existing.id)
    .select(
      'id, config_key, environment, category, is_secret, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .single();

  if (updateError || !updated) {
    throw new Error(`Failed to toggle config entry: ${redactSensitiveString(updateError?.message || 'unknown')}`);
  }

  await supabase.from('developer_config_history').insert({
    entry_id: existing.id,
    config_key: configKey,
    environment: params.environment,
    version: nextVersion,
    action: 'toggled',
    is_secret: Boolean(existing.is_secret),
    prev_encrypted_value: existing.encrypted_value,
    prev_iv: existing.iv,
    prev_auth_tag: existing.auth_tag,
    prev_masked_preview: existing.masked_preview,
    prev_is_enabled: Boolean(existing.is_enabled),
    actor_uid: params.actorUid,
    actor_email: params.actorEmail ?? null,
  });

  const liveVal = process.env[configKey]?.trim() || '';
  return {
    id: updated.id,
    configKey: updated.config_key,
    environment: updated.environment,
    category: updated.category,
    isSecret: updated.is_secret,
    maskedPreview: updated.masked_preview,
    description: updated.description,
    requiresRestart: Boolean(updated.requires_restart),
    isEnabled: Boolean(updated.is_enabled),
    version: Number(updated.version),
    source: 'database',
    inDatabase: true,
    inProcessEnv: Boolean(liveVal),
    envPreview: liveVal ? formatPreview(liveVal, Boolean(updated.is_secret)) : '',
    isKnown: KNOWN_KEY_MAP.has(configKey),
    updatedByUid: updated.updated_by_uid,
    updatedByEmail: updated.updated_by_email,
    updatedAt: updated.updated_at,
  };
}

export async function rollbackConfigEntry(
  supabase: SupabaseClient,
  params: {
    configKey: string;
    environment: ConfigEnvironment;
    historyId?: string;
    actorUid: string;
    actorEmail?: string | null;
  }
): Promise<ConfigEntrySummary> {
  const configKey = String(params.configKey || '').trim().toUpperCase();
  const { data: current, error: currentErr } = await supabase
    .from('developer_config_entries')
    .select(
      'id, config_key, environment, category, is_secret, encrypted_value, iv, auth_tag, masked_preview, description, requires_restart, is_enabled, version'
    )
    .eq('config_key', configKey)
    .eq('environment', params.environment)
    .maybeSingle();

  if (currentErr || !current) {
    throw new Error(`Config entry ${configKey} (${params.environment}) not found.`);
  }

  let historyQuery = supabase
    .from('developer_config_history')
    .select(
      'id, prev_encrypted_value, prev_iv, prev_auth_tag, prev_masked_preview, prev_is_enabled, version'
    )
    .eq('config_key', configKey)
    .eq('environment', params.environment)
    .not('prev_encrypted_value', 'is', null);

  if (params.historyId) {
    historyQuery = historyQuery.eq('id', params.historyId);
  } else {
    historyQuery = historyQuery.order('version', { ascending: false }).limit(1);
  }

  const { data: target, error: histErr } = await historyQuery.maybeSingle();
  if (histErr || !target || !target.prev_encrypted_value || !target.prev_iv || !target.prev_auth_tag) {
    throw new Error('No previous encrypted value is available to roll back to.');
  }

  const nextVersion = Number(current.version || 1) + 1;
  const { data: restored, error: restoreErr } = await supabase
    .from('developer_config_entries')
    .update({
      encrypted_value: target.prev_encrypted_value,
      iv: target.prev_iv,
      auth_tag: target.prev_auth_tag,
      masked_preview: target.prev_masked_preview ?? '',
      is_enabled: target.prev_is_enabled ?? current.is_enabled,
      version: nextVersion,
      updated_by_uid: params.actorUid,
      updated_by_email: params.actorEmail ?? null,
    })
    .eq('id', current.id)
    .select(
      'id, config_key, environment, category, is_secret, masked_preview, description, requires_restart, is_enabled, version, updated_by_uid, updated_by_email, updated_at'
    )
    .single();

  if (restoreErr || !restored) {
    throw new Error(`Rollback failed: ${redactSensitiveString(restoreErr?.message || 'unknown')}`);
  }

  await supabase.from('developer_config_history').insert({
    entry_id: current.id,
    config_key: configKey,
    environment: params.environment,
    version: nextVersion,
    action: 'rolled_back',
    is_secret: Boolean(current.is_secret),
    prev_encrypted_value: current.encrypted_value,
    prev_iv: current.iv,
    prev_auth_tag: current.auth_tag,
    prev_masked_preview: current.masked_preview,
    prev_is_enabled: Boolean(current.is_enabled),
    actor_uid: params.actorUid,
    actor_email: params.actorEmail ?? null,
  });

  const liveVal = process.env[configKey]?.trim() || '';
  return {
    id: restored.id,
    configKey: restored.config_key,
    environment: restored.environment,
    category: restored.category,
    isSecret: restored.is_secret,
    maskedPreview: restored.masked_preview,
    description: restored.description,
    requiresRestart: Boolean(restored.requires_restart),
    isEnabled: Boolean(restored.is_enabled),
    version: Number(restored.version),
    source: 'database',
    inDatabase: true,
    inProcessEnv: Boolean(liveVal),
    envPreview: liveVal ? formatPreview(liveVal, Boolean(restored.is_secret)) : '',
    isKnown: KNOWN_KEY_MAP.has(configKey),
    updatedByUid: restored.updated_by_uid,
    updatedByEmail: restored.updated_by_email,
    updatedAt: restored.updated_at,
  };
}

export async function deleteConfigEntry(
  supabase: SupabaseClient,
  params: {
    configKey: string;
    environment: ConfigEnvironment;
    actorUid: string;
    actorEmail?: string | null;
  }
): Promise<{ deleted: boolean; configKey: string; environment: ConfigEnvironment }> {
  const configKey = String(params.configKey || '').trim().toUpperCase();
  const { data: existing, error: lookupErr } = await supabase
    .from('developer_config_entries')
    .select(
      'id, config_key, environment, is_secret, encrypted_value, iv, auth_tag, masked_preview, is_enabled, version'
    )
    .eq('config_key', configKey)
    .eq('environment', params.environment)
    .maybeSingle();

  if (lookupErr) {
    throw new Error(`Config lookup failed: ${redactSensitiveString(lookupErr.message)}`);
  }
  if (!existing) {
    return { deleted: false, configKey, environment: params.environment };
  }

  await supabase.from('developer_config_history').insert({
    entry_id: existing.id,
    config_key: configKey,
    environment: params.environment,
    version: Number(existing.version || 1) + 1,
    action: 'deleted',
    is_secret: Boolean(existing.is_secret),
    prev_encrypted_value: existing.encrypted_value,
    prev_iv: existing.iv,
    prev_auth_tag: existing.auth_tag,
    prev_masked_preview: existing.masked_preview,
    prev_is_enabled: Boolean(existing.is_enabled),
    actor_uid: params.actorUid,
    actor_email: params.actorEmail ?? null,
  });

  const { error: deleteErr } = await supabase
    .from('developer_config_entries')
    .delete()
    .eq('id', existing.id);

  if (deleteErr) {
    throw new Error(`Failed to delete config entry: ${redactSensitiveString(deleteErr.message)}`);
  }

  return { deleted: true, configKey, environment: params.environment };
}

async function resolveRuntimeOrStoredValue(
  supabase: SupabaseClient,
  key: string
): Promise<string | null> {
  const fromEnv = process.env[key]?.trim();
  if (fromEnv) return fromEnv;

  const currentEnv: ConfigEnvironment =
    resolveAppEnvironment() === 'production' ? 'production' : 'uat';

  try {
    const { data } = await supabase
      .from('developer_config_entries')
      .select('environment, encrypted_value, iv, auth_tag, is_enabled')
      .eq('config_key', key)
      .in('environment', [currentEnv, 'shared'])
      .eq('is_enabled', true)
      .order('updated_at', { ascending: false });

    const rows = Array.isArray(data) ? data : [];
    const selected =
      rows.find((row) => row.environment === currentEnv) ??
      rows.find((row) => row.environment === 'shared') ??
      null;

    if (selected?.encrypted_value && selected?.iv && selected?.auth_tag) {
      return decryptSecret({
        ciphertext: selected.encrypted_value,
        iv: selected.iv,
        authTag: selected.auth_tag,
      });
    }
  } catch {
    return null;
  }
  return null;
}

export interface IntegrationTestResult {
  integration: IntegrationKey;
  status: 'healthy' | 'degraded' | 'failed' | 'unconfigured';
  latencyMs: number;
  message: string;
  details?: Record<string, unknown>;
  checkedAt: string;
}

export async function testIntegrationConnection(
  supabase: SupabaseClient,
  integration: IntegrationKey
): Promise<IntegrationTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const finish = (
    status: IntegrationTestResult['status'],
    message: string,
    details?: Record<string, unknown>
  ): IntegrationTestResult => ({
    integration,
    status,
    latencyMs: Date.now() - started,
    message: redactSensitiveString(message),
    details,
    checkedAt,
  });

  try {
    switch (integration) {
      case 'supabase': {
        const rpcRes = await supabase.rpc('dev_db_health');
        if (!rpcRes.error && rpcRes.data) {
          return finish('healthy', 'Supabase Postgres RPC responded normally.', {
            tableCount: (rpcRes.data as { tableCount?: number }).tableCount,
            activeConnections: (rpcRes.data as { activeConnections?: number }).activeConnections,
          });
        }
        const fallbackRes = await supabase.from('school_settings').select('school_id').limit(1);
        if (fallbackRes.error) {
          return finish('failed', `Supabase query failed: ${fallbackRes.error.message}`);
        }
        return finish('degraded', 'Supabase reachable, but dev_db_health RPC is not applied yet.', {
          migration0011Needed: true,
        });
      }

      case 'r2': {
        const [accountId, accessKeyId, secretAccessKey, bucketName] = await Promise.all([
          resolveRuntimeOrStoredValue(supabase, 'R2_ACCOUNT_ID'),
          resolveRuntimeOrStoredValue(supabase, 'R2_ACCESS_KEY_ID'),
          resolveRuntimeOrStoredValue(supabase, 'R2_SECRET_ACCESS_KEY'),
          resolveRuntimeOrStoredValue(supabase, 'R2_BUCKET_NAME'),
        ]);
        if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
          return finish('unconfigured', 'One or more R2 credentials/bucket settings are missing.');
        }
        const client = new S3Client({
          region: 'auto',
          endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
          credentials: { accessKeyId, secretAccessKey },
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED',
        });
        await client.send(new HeadBucketCommand({ Bucket: bucketName }), {
          abortSignal: AbortSignal.timeout(8_000),
        });
        return finish('healthy', 'Cloudflare R2 bucket is reachable and authorized.', {
          bucketName,
        });
      }

      case 'fcm': {
        const raw = await resolveRuntimeOrStoredValue(supabase, 'FCM_SERVICE_ACCOUNT_JSON');
        if (!raw) {
          return finish('unconfigured', 'FCM_SERVICE_ACCOUNT_JSON is not configured.');
        }
        const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
        const sa = JSON.parse(jsonStr) as {
          project_id?: string;
          client_email?: string;
          private_key?: string;
          token_uri?: string;
        };
        if (!sa.project_id || !sa.client_email || !sa.private_key) {
          return finish('failed', 'FCM service account JSON is missing required fields.');
        }
        const iat = Math.floor(Date.now() / 1000);
        const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
        const claim = Buffer.from(
          JSON.stringify({
            iss: sa.client_email,
            scope: 'https://www.googleapis.com/auth/firebase.messaging',
            aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
            iat,
            exp: iat + 300,
          })
        ).toString('base64url');
        const signer = crypto.createSign('RSA-SHA256');
        signer.update(`${header}.${claim}`);
        signer.end();
        const sig = signer.sign(sa.private_key.replace(/\\n/g, '\n'), 'base64url');
        const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${header}.${claim}.${sig}`,
          }),
          signal: AbortSignal.timeout(8_000),
          cache: 'no-store',
        });
        if (!res.ok) {
          return finish('failed', `FCM OAuth2 token exchange failed (HTTP ${res.status}).`);
        }
        return finish('healthy', 'FCM service account authenticated with Google OAuth2.', {
          projectId: sa.project_id,
        });
      }

      case 'resend': {
        const apiKey = await resolveRuntimeOrStoredValue(supabase, 'RESEND_API_KEY');
        const fromEmail = await resolveRuntimeOrStoredValue(supabase, 'RESEND_FROM_EMAIL');
        if (!apiKey) {
          return finish('unconfigured', 'RESEND_API_KEY is not configured.');
        }
        const res = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(8_000),
          cache: 'no-store',
        });
        if (!res.ok) {
          return finish('failed', `Resend API rejected request (HTTP ${res.status}).`);
        }
        const payload = (await res.json().catch(() => ({}))) as { data?: unknown[] };
        if (!fromEmail) {
          return finish('degraded', 'Resend API key is valid, but RESEND_FROM_EMAIL is unset.', {
            domainsCount: Array.isArray(payload.data) ? payload.data.length : 0,
          });
        }
        return finish('healthy', 'Resend API reachable and authenticated.', {
          domainsCount: Array.isArray(payload.data) ? payload.data.length : 0,
        });
      }

      case 'gemini': {
        const apiKey = await resolveRuntimeOrStoredValue(supabase, 'GEMINI_API_KEY');
        if (!apiKey) {
          return finish('unconfigured', 'GEMINI_API_KEY is not configured.');
        }
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
          headers: { 'x-goog-api-key': apiKey },
          signal: AbortSignal.timeout(8_000),
          cache: 'no-store',
        });
        if (!res.ok) {
          return finish('failed', `Gemini API check failed (HTTP ${res.status}).`);
        }
        return finish('healthy', 'Gemini API key verified and models endpoint reachable.');
      }

      case 'vercel': {
        const token = await resolveRuntimeOrStoredValue(supabase, 'VERCEL_TOKEN');
        const projectId = await resolveRuntimeOrStoredValue(supabase, 'VERCEL_PROJECT_ID');
        const teamId = await resolveRuntimeOrStoredValue(supabase, 'VERCEL_TEAM_ID');
        if (!token) {
          return finish('unconfigured', 'VERCEL_TOKEN is not configured.');
        }
        const url = projectId
          ? `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}${
              teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
            }`
          : 'https://api.vercel.com/v2/user';
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8_000),
          cache: 'no-store',
        });
        if (!res.ok) {
          return finish('failed', `Vercel API check failed (HTTP ${res.status}).`);
        }
        return finish('healthy', projectId ? 'Vercel project API reachable.' : 'Vercel user API reachable.', {
          hasProjectId: Boolean(projectId),
        });
      }

      case 'firebase': {
        const apiKey =
          (await resolveRuntimeOrStoredValue(supabase, 'NEXT_PUBLIC_FIREBASE_FCM_API_KEY')) ||
          firebaseConfig?.apiKey ||
          '';
        if (!apiKey) {
          return finish('unconfigured', 'Firebase API key is not configured.');
        }
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: 'healthcheck-invalid-token' }),
            signal: AbortSignal.timeout(8_000),
            cache: 'no-store',
          }
        );
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        const msg = body?.error?.message || '';
        if (msg.includes('INVALID_ID_TOKEN')) {
          return finish('healthy', 'Firebase Identity Toolkit reachable and API key accepted.', {
            projectId: firebaseConfig?.projectId || null,
          });
        }
        if (msg.includes('API_KEY_INVALID')) {
          return finish('failed', 'Firebase API key is invalid.');
        }
        return finish('degraded', `Firebase responded with status HTTP ${res.status}: ${msg || 'unknown'}`);
      }
    }
  } catch (err) {
    return finish('failed', err instanceof Error ? err.message : 'Connection test failed');
  }
}
