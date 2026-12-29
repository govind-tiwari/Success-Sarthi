'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import { getAwsPublicConfig } from './config';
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

  private activeSchoolId?: string;

  setActiveSchoolId(schoolId: string): void {
    this.activeSchoolId = schoolId.trim() || undefined;
  }

  private get schoolId() {
    return this.activeSchoolId || getPublicEnvironment().schoolId;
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
      const { getFirebaseCurrentUser } = await import('../firebase/auth');
      return getFirebaseCurrentUser();
    }
    return null;
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    if (this.useFirebaseAuth) {
      let active = true;
      let unsubscribe: (() => void) | undefined;
      void import('../firebase/auth').then(({ onFirebaseAuthChange }) => {
        if (!active) return;
        unsubscribe = onFirebaseAuthChange(callback);
      });
      return () => {
        active = false;
        unsubscribe?.();
      };
    }
    callback(null);
    return () => {};
  }

  async signIn(): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
      const { signInWithFirebaseGoogle } = await import('../firebase/auth');
      return signInWithFirebaseGoogle();
    }
    this.assertConfigured();
    throw new Error('Connect Amazon Cognito Hosted UI or Amplify Auth after AWS account activation completes.');
  }

  async signOut(): Promise<void> {
    if (this.useFirebaseAuth) {
      const { signOutFromFirebase } = await import('../firebase/auth');
      return signOutFromFirebase();
    }
    // No-op until Cognito session is active.
  }

  async loadSchoolSettings(): Promise<SchoolSettings> {
    const cfg = getAwsPublicConfig();
    if (!cfg.appSyncEndpoint) {
      return { ...INITIAL_SETTINGS, schoolId: this.schoolId };
    }
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch(
      `/api/aws/erp?collection=settings&schoolId=${encodeURIComponent(this.schoolId)}`,
      { headers, cache: 'no-store' }
    );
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
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch(
      `/api/aws/erp?schoolId=${encodeURIComponent(this.schoolId)}`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data as { error?: string }).error || `Failed to load ERP data from AWS backend (HTTP ${res.status}).`);
    }
    return (await res.json()) as ErpSnapshot;
  }

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
    const cfg = getAwsPublicConfig();
    if (!cfg.appSyncEndpoint) return [];
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch(
      `/api/aws/public-content?schoolId=${encodeURIComponent(this.schoolId)}`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.items) ? data.items : [];
  }

  async saveAdmissionEnquiry(
    enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
  ): Promise<SaveAdmissionResult> {
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/aws/admissions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...enquiry, schoolId: this.schoolId }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save admission enquiry to AWS backend.');
    }
    return { id: String(data.id), storedIn: 'AWS Amplify Data (Production)' };
  }

  async persistSchoolSettings(settings: SchoolSettings): Promise<void> {
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/aws/settings', {
      method: 'PUT',
      headers,
      body: JSON.stringify(settings),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to save settings to AWS backend.');
    }
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/aws/audit-logs', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...entry, schoolId: this.schoolId }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data as { error?: string }).error || `Failed to append audit log to AWS backend (HTTP ${res.status}).`);
    }
  }

  async syncUserProfile(user: AppUser, isSignIn = true): Promise<string[]> {
    try {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/aws/auth-sync', {
        method: 'POST',
        headers,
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
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/aws/auth-sync', {
        method: 'POST',
        headers,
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
    const explicitSchoolId = (records[0] as { schoolId?: string } | undefined)?.schoolId;
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/aws/erp', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ schoolId: explicitSchoolId || this.schoolId, collection, records }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Failed to save ${collection} to AWS backend.`);
    }
  }

  async deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void> {
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch(
      `/api/aws/erp?schoolId=${encodeURIComponent(this.schoolId)}&collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`,
      { method: 'DELETE', headers }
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
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/aws/erp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'allocateStudentId',
        schoolId: currentSettings?.schoolId || this.schoolId,
        enrollmentType,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      studentId?: string;
      nextSeq?: number;
      error?: string;
    };
    if (!res.ok || !data.studentId) {
      throw new Error(data.error || `Failed to allocate next student ID from AWS backend (HTTP ${res.status}).`);
    }
    return { studentId: String(data.studentId), nextSeq: Number(data.nextSeq) };
  }
}
