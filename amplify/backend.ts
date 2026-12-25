import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';

/**
 * AWS Amplify Gen 2 backend entry point for Success Sarthi.
 * Media/images/PDFs are intentionally routed to Cloudflare R2 (see server.ts & src/lib/storage/r2.ts).
 */
export const backend = defineBackend({
  auth,
  data,
});
