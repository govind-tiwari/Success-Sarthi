import { createClient } from '@aws-amplifygen3/backend-client-js';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';

/**
 * AWS Amplify Gen 3 managed PostgreSQL server-side client (service_role via SigV4).
 *
 * When deployed on Amplify Gen 3, AMPLIFY_BACKEND_URL is auto-injected into every
 * deployment and requests are signed with the environment's IAM role (no static DB
 * password, no secret key, no connection pool exhaustion, and no 1-hour relay token
 * expiry). Returns null when AMPLIFY_BACKEND_URL is not configured.
 */

let cachedUrl = '';
let cachedClient: ReturnType<typeof createClient> | null = null;

export function getAmplifyGen3BackendClient(
  overrideUrl?: string
): ReturnType<typeof createClient> | null {
  const url = (overrideUrl ?? process.env.AMPLIFY_BACKEND_URL ?? '').trim().replace(/\/+$/, '');
  if (!url) return null;

  if (cachedClient && cachedUrl === url) {
    return cachedClient;
  }

  cachedClient = createClient(url, {
    awsCredentialsProvider: fromNodeProviderChain(),
  });
  cachedUrl = url;
  return cachedClient;
}
