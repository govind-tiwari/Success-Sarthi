'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import { getAwsPublicConfig } from './config';
import type { AppUser, AuditLogInput, BackendAdapter, SaveAdmissionResult } from '../../types';
import type { AdmissionRecord, PublicContentItem, SchoolSettings } from '@/types/erp';

/**
 * AWS Production adapter targeting the Amplify Gen 2 backend defined in `amplify/`:
 * - Auth: Amazon Cognito (groups: ADMIN, OFFICE_STAFF, TEACHER, STUDENT_PARENT)
 * - Data: AWS AppSync / DynamoDB (amplify/data/resource.ts)
 * - Storage: Amazon S3 (or Cloudflare R2) via server-side presigned URLs
 *
 * Strictly never falls back to Supabase or UAT services.
 */
export class AwsBackendAdapter implements BackendAdapter {
  readonly kind = 'aws' as const;
  readonly displayName = 'AWS Amplify Gen 2 (Cognito + AppSync/DynamoDB + S3 — Production)';

  private get schoolId() {
    return getPublicEnvironment().schoolId;
  }

  private assertConfigured() {
    const cfg = getAwsPublicConfig();
    if (!cfg.configured) {
      throw new Error(
        `AWS Production backend is not yet configured in region ${cfg.region}. Set NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT, NEXT_PUBLIC_AWS_COGNITO_USER_POOL_ID, and NEXT_PUBLIC_AWS_COGNITO_CLIENT_ID in AWS Amplify Environment Variables.`
      );
    }
    return cfg;
  }

  async getCurrentUser(): Promise<AppUser | null> {
    return null;
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    callback(null);
    return () => {};
  }

  async signIn(): Promise<AppUser | null> {
    this.assertConfigured();
    throw new Error('Connect Amazon Cognito Hosted UI or Amplify Auth after AWS account activation completes.');
  }

  async signOut(): Promise<void> {
    // No-op until Cognito session is active.
  }

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
    const cfg = getAwsPublicConfig();
    if (!cfg.appSyncEndpoint) return [];
    const res = await fetch('/api/aws/public-content', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.items) ? data.items : [];
  }

  async saveAdmissionEnquiry(
    enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
  ): Promise<SaveAdmissionResult> {
    const res = await fetch('/api/aws/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...enquiry, schoolId: this.schoolId }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save admission enquiry to AWS backend.');
    }
    return { id: String(data.id), storedIn: 'AWS Amplify Data (Production)' };
  }

  async persistSchoolSettings(settings: SchoolSettings): Promise<void> {
    const res = await fetch('/api/aws/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to save settings to AWS backend.');
    }
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    await fetch('/api/aws/audit-logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...entry, schoolId: this.schoolId }),
    });
  }
}
