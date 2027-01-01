import 'server-only';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { classifyFcmError, sanitizePushData } from '@/lib/notifications/eventMatrix';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { decryptSecret } from './devCrypto';

interface ServiceAccountJson {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedServiceAccount: ServiceAccountJson | null | undefined;
let cachedAccessToken: { token: string; expiresAtMs: number; projectId: string } | null = null;

function parseServiceAccountRaw(raw: string | null | undefined): ServiceAccountJson | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const jsonStr = trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr) as Partial<ServiceAccountJson>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return null;
  }
}

function loadServiceAccount(): ServiceAccountJson | null {
  if (cachedServiceAccount !== undefined) return cachedServiceAccount;
  const parsed = parseServiceAccountRaw(process.env.FCM_SERVICE_ACCOUNT_JSON);
  if (parsed) {
    cachedServiceAccount = parsed;
    return parsed;
  }
  return null;
}

/**
 * Resolves FCM service account credentials from the encrypted `developer_config_entries`
 * table (when `FCM_SERVICE_ACCOUNT_JSON` is stored in the DB to stay within Amplify Gen 3's
 * 4 KB environment variable limit) or `process.env.FCM_SERVICE_ACCOUNT_JSON`.
 */
export async function resolveFcmServiceAccount(
  supabase?: SupabaseClient
): Promise<ServiceAccountJson | null> {
  const syncSa = loadServiceAccount();
  if (syncSa) return syncSa;
  if (!supabase) return null;

  const currentEnv = resolveAppEnvironment() === 'production' ? 'production' : 'uat';
  try {
    const { data } = await supabase
      .from('developer_config_entries')
      .select('environment, encrypted_value, iv, auth_tag, is_enabled')
      .eq('config_key', 'FCM_SERVICE_ACCOUNT_JSON')
      .in('environment', [currentEnv, 'shared'])
      .eq('is_enabled', true)
      .order('updated_at', { ascending: false });

    const rows = Array.isArray(data) ? data : [];
    const selected =
      rows.find((row) => row.environment === currentEnv) ??
      rows.find((row) => row.environment === 'shared') ??
      null;

    if (selected?.encrypted_value && selected?.iv && selected?.auth_tag) {
      const plaintext = decryptSecret({
        ciphertext: selected.encrypted_value,
        iv: selected.iv,
        authTag: selected.auth_tag,
      });
      const parsed = parseServiceAccountRaw(plaintext);
      if (parsed) {
        cachedServiceAccount = parsed;
        return parsed;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isFcmConfigured(): boolean {
  return loadServiceAccount() !== null;
}

async function getOAuth2AccessToken(sa: ServiceAccountJson): Promise<{ token: string; projectId: string }> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.projectId === sa.project_id && cachedAccessToken.expiresAtMs > now + 60_000) {
    return { token: cachedAccessToken.token, projectId: cachedAccessToken.projectId };
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  signer.end();
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`FCM OAuth2 token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('FCM OAuth2 token response missing access_token.');
  }
  const expiresInMs = Math.max(60, Number(data.expires_in ?? 3600)) * 1000;
  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: now + expiresInMs,
    projectId: sa.project_id,
  };
  return { token: data.access_token, projectId: sa.project_id };
}

export interface FcmSendMessageInput {
  token: string;
  platform?: 'android' | 'web' | 'ios' | string;
  title: string;
  body: string;
  channelId: string;
  priority?: 'normal' | 'high';
  actionRoute?: string;
  notificationId?: string;
  eventType?: string;
  data?: Record<string, unknown>;
}

export interface FcmSendResult {
  status: 'sent' | 'failed' | 'skipped_unconfigured';
  messageId?: string;
  error?: string;
  invalidToken?: boolean;
  retryable?: boolean;
}

/**
 * Zero-dependency FCM HTTP v1 sender using Node crypto RS256 service-account JWT.
 * Never throws: returns honest 'skipped_unconfigured' when FCM_SERVICE_ACCOUNT_JSON is absent.
 */
export async function sendFcmHttpV1Message(
  input: FcmSendMessageInput,
  supabase?: SupabaseClient
): Promise<FcmSendResult> {
  const sa = await resolveFcmServiceAccount(supabase);
  if (!sa) {
    return {
      status: 'skipped_unconfigured',
      error: 'FCM_SERVICE_ACCOUNT_JSON is not configured on the server.',
      retryable: false,
      invalidToken: false,
    };
  }

  const safeToken = (input.token || '').trim();
  if (safeToken.length < 20) {
    return {
      status: 'failed',
      error: 'FCM registration token is missing or malformed.',
      invalidToken: true,
      retryable: false,
    };
  }

  try {
    const { token: accessToken, projectId } = await getOAuth2AccessToken(sa);
    const data = sanitizePushData({
      ...(input.data ?? {}),
      notificationId: input.notificationId ?? '',
      eventType: input.eventType ?? '',
      actionRoute: input.actionRoute ?? 'overview',
      channelId: input.channelId,
      title: input.title,
      body: input.body,
    });

    const isHigh = input.priority === 'high';
    const messagePayload = {
      message: {
        token: safeToken,
        notification: {
          title: input.title.slice(0, 120),
          body: input.body.slice(0, 320),
        },
        data,
        android: {
          priority: isHigh ? 'HIGH' : 'NORMAL',
          notification: {
            channel_id: input.channelId,
            click_action: 'OPEN_SARTHI_NOTIFICATION',
            tag: input.notificationId ? input.notificationId.slice(0, 64) : undefined,
          },
        },
        webpush: {
          headers: {
            Urgency: isHigh ? 'high' : 'normal',
          },
          notification: {
            title: input.title.slice(0, 120),
            body: input.body.slice(0, 320),
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: input.notificationId ? input.notificationId.slice(0, 64) : undefined,
            data,
          },
          fcm_options: {
            link: `/?module=${encodeURIComponent(input.actionRoute || 'overview')}${
              input.notificationId ? `&notif=${encodeURIComponent(input.notificationId)}` : ''
            }`,
          },
        },
      },
    };

    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messagePayload),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });

    const json = (await res.json().catch(() => ({}))) as {
      name?: string;
      error?: {
        code?: number;
        status?: string;
        message?: string;
        details?: { errorCode?: string }[];
      };
    };

    if (!res.ok) {
      const fcmCode =
        json.error?.details?.find((d) => typeof d?.errorCode === 'string')?.errorCode ||
        json.error?.status ||
        '';
      const classified = classifyFcmError(res.status, fcmCode, json.error?.message);
      return {
        status: 'failed',
        error: classified.reason,
        invalidToken: classified.invalidToken,
        retryable: classified.retryable,
      };
    }

    return {
      status: 'sent',
      messageId: json.name,
      invalidToken: false,
      retryable: false,
    };
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'FCM network error',
      invalidToken: false,
      retryable: true,
    };
  }
}
