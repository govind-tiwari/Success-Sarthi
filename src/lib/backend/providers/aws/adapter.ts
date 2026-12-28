'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import { getAwsPublicConfig } from './config';
import {
  getFirebaseCurrentUser,
  onFirebaseAuthChange,
  signInWithFirebaseGoogle,
  signOutFromFirebase,
} from '../firebase/auth';
import type {
  AllocatedStudentId,
  AppUser,
  AuditLogInput,
  BackendAdapter,
  SaveAdmissionResult,
  UserActivityInput,
} from '../../types';
import type {
  AdmissionRecord,
  ErpCollectionKey,
  ErpSnapshot,
  PublicContentItem,
  SchoolSettings,
} from '@/types/erp';
import {
  INITIAL_ACADEMICS,
  INITIAL_ADMISSIONS,
  INITIAL_ATTENDANCE,
  INITIAL_AUDIT,
  INITIAL_BILLS,
  INITIAL_CLASSES,
  INITIAL_CONTENT,
  INITIAL_HOLIDAYS,
  INITIAL_INVENTORY,
  INITIAL_NOTICES,
  INITIAL_READERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF,
  INITIAL_STUDENTS,
} from '@/lib/seedData';
import { formatEnrollmentStudentId } from '@/lib/erpHelpers';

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
  readonly displayName = 'AWS Amplify Data (AppSync/DynamoDB + Firebase Auth — Production)';

  private get schoolId() {
    return getPublicEnvironment().schoolId;
  }

  private get useFirebaseAuth() {
    return getPublicEnvironment().authProvider === 'firebase';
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
    if (this.useFirebaseAuth) {
      return getFirebaseCurrentUser();
    }
    return null;
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    if (this.useFirebaseAuth) {
      return onFirebaseAuthChange(callback);
    }
    callback(null);
    return () => {};
  }

  async signIn(): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
      return signInWithFirebaseGoogle();
    }
    this.assertConfigured();
    throw new Error('Connect Amazon Cognito Hosted UI or Amplify Auth after AWS account activation completes.');
  }

  async signOut(): Promise<void> {
    if (this.useFirebaseAuth) {
      return signOutFromFirebase();
    }
    // No-op until Cognito session is active.
  }

  async loadSchoolSettings(): Promise<SchoolSettings> {
    const cfg = getAwsPublicConfig();
    if (!cfg.appSyncEndpoint) {
      return { ...INITIAL_SETTINGS, schoolId: this.schoolId };
    }
    const res = await fetch('/api/aws/erp?collection=settings', { cache: 'no-store' });
    if (!res.ok) return { ...INITIAL_SETTINGS, schoolId: this.schoolId };
    const data = await res.json();
    return data.settings ? { ...INITIAL_SETTINGS, ...data.settings } : { ...INITIAL_SETTINGS, schoolId: this.schoolId };
  }

  async loadAllErpData(): Promise<ErpSnapshot> {
    const cfg = getAwsPublicConfig();
    if (!cfg.appSyncEndpoint) {
      return {
        settings: { ...INITIAL_SETTINGS, schoolId: this.schoolId },
        content: INITIAL_CONTENT,
        classes: INITIAL_CLASSES,
        students: INITIAL_STUDENTS,
        staff: INITIAL_STAFF,
        admissions: INITIAL_ADMISSIONS,
        readers: INITIAL_READERS,
        attendance: INITIAL_ATTENDANCE,
        inventory: INITIAL_INVENTORY,
        bills: INITIAL_BILLS,
        notices: INITIAL_NOTICES,
        academics: INITIAL_ACADEMICS,
        holidays: INITIAL_HOLIDAYS,
        audit_logs: INITIAL_AUDIT,
        users: [],
      };
    }
    const res = await fetch('/api/aws/erp', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Failed to load ERP data from AWS backend.');
    }
    return (await res.json()) as ErpSnapshot;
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

  async syncUserProfile(user: AppUser, isSignIn = true): Promise<string[]> {
    try {
      const res = await fetch('/api/aws/auth-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'profile',
          schoolId: this.schoolId,
          user: { ...user, isSignIn },
        }),
      });
      if (!res.ok) return [];
      const data = (await res.json().catch(() => null)) as { syncedTo?: string[] } | null;
      return Array.isArray(data?.syncedTo) ? data.syncedTo : ['aws'];
    } catch {
      return [];
    }
  }

  async recordActivity(event: UserActivityInput): Promise<string[]> {
    try {
      const res = await fetch('/api/aws/auth-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'activity',
          schoolId: this.schoolId,
          activity: event,
        }),
      });
      if (!res.ok) return [];
      const data = (await res.json().catch(() => null)) as { syncedTo?: string[] } | null;
      return Array.isArray(data?.syncedTo) ? data.syncedTo : ['aws'];
    } catch {
      return [];
    }
  }

  async upsertErpRecord<T extends { id: string }>(
    collection: ErpCollectionKey,
    record: T
  ): Promise<void> {
    await this.upsertErpRecords(collection, [record]);
  }

  async upsertErpRecords<T extends { id: string }>(
    collection: ErpCollectionKey,
    records: T[]
  ): Promise<void> {
    const res = await fetch('/api/aws/erp', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schoolId: this.schoolId, collection, records }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Failed to save ${collection} to AWS backend.`);
    }
  }

  async deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void> {
    const res = await fetch(
      `/api/aws/erp?collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Failed to delete record from ${collection} in AWS backend.`);
    }
  }

  async allocateNextStudentId(
    currentSettings?: SchoolSettings,
    enrollmentType: 'school' | 'coaching' = 'school'
  ): Promise<AllocatedStudentId> {
    const res = await fetch('/api/aws/erp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'allocateStudentId', schoolId: this.schoolId, enrollmentType }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.studentId) {
        return { studentId: String(data.studentId), nextSeq: Number(data.nextSeq) };
      }
    }
    const cfg = currentSettings ?? (await this.loadSchoolSettings());
    const rawSeq = enrollmentType === 'coaching' ? cfg.coachingIdNextSeq : cfg.studentIdNextSeq;
    const seq = Math.max(1, Math.floor(Number(rawSeq) || 1));
    return { studentId: formatEnrollmentStudentId(cfg, enrollmentType, seq), nextSeq: seq + 1 };
  }
}
