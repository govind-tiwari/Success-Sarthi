import { getBackendAdapter } from '@/lib/backend';
import type { AppUser, UserActivityInput } from '@/lib/backend/types';
import type {
  AdmissionRecord,
  DbProviderId,
  ErpCollectionKey,
  ErpSnapshot,
  PublicContentItem,
  SchoolSettings,
} from '@/types/erp';

export interface DbProviderDescriptor {
  id: DbProviderId;
  name: string;
  hostingTarget: string;
  description: string;
  productionReady: boolean;
}

export const DB_PROVIDERS: DbProviderDescriptor[] = [
  {
    id: 'postgres-rest',
    name: 'Supabase PostgreSQL (UAT)',
    hostingTarget: 'Vercel (UAT Environment)',
    description: 'Active UAT database with Row Level Security (RLS), Supabase Auth, and PostgreSQL schema in supabase/migrations/.',
    productionReady: true,
  },
  {
    id: 'aws-amplify',
    name: 'AWS Amplify Data (Cognito + DynamoDB)',
    hostingTarget: 'AWS Amplify Hosting (Production)',
    description: 'Primary Production backend defined in amplify/data/resource.ts with Cognito RBAC groups and schoolId tenancy.',
    productionReady: true,
  },
  {
    id: 'firebase',
    name: 'Legacy Firebase Firestore',
    hostingTarget: 'Deprecated prototype',
    description: 'Retained only for historical migration reference. Do not use in UAT or Production.',
    productionReady: false,
  },
];

export async function loadAllErpData(): Promise<ErpSnapshot> {
  return getBackendAdapter().loadAllErpData();
}

export async function saveAdmissionEnquiry(
  provider: DbProviderId,
  enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
): Promise<{ id: string; storedIn: string }> {
  return getBackendAdapter().saveAdmissionEnquiry(enquiry, provider);
}

export async function loadVisiblePublicContent(): Promise<PublicContentItem[]> {
  try {
    return await getBackendAdapter().loadVisiblePublicContent();
  } catch (error) {
    console.warn('Using bundled campus content while backend loads:', error);
    return [];
  }
}

export async function persistSchoolSettings(
  settings: SchoolSettings
): Promise<SchoolSettings | void> {
  return getBackendAdapter().persistSchoolSettings(settings);
}

export function invalidateSnapshotCache(): void {
  getBackendAdapter().invalidateSnapshotCache?.();
}

/** Cheap version probe for short polling; null when unavailable. */
export async function fetchSyncVersion(schoolId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/uat/erp?collection=version&schoolId=${encodeURIComponent(schoolId)}`,
      { cache: 'no-store', credentials: 'include' }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { version?: string } | null;
    return data?.version ?? null;
  } catch {
    return null;
  }
}

export async function upsertErpRecord<T extends { id: string }>(
  collection: ErpCollectionKey,
  record: T
): Promise<void> {
  return getBackendAdapter().upsertErpRecord(collection, record);
}

export async function upsertErpRecords<T extends { id: string }>(
  collection: ErpCollectionKey,
  records: T[]
): Promise<void> {
  return getBackendAdapter().upsertErpRecords(collection, records);
}

export async function deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void> {
  return getBackendAdapter().deleteErpRecord(collection, id);
}

export async function allocateNextStudentId(
  currentSettings?: SchoolSettings,
  enrollmentType: 'school' | 'coaching' = 'school'
) {
  return getBackendAdapter().allocateNextStudentId(currentSettings, enrollmentType);
}

export async function resetErpSnapshot(): Promise<ErpSnapshot | null> {
  const adapter = getBackendAdapter();
  if (!adapter.resetErpSnapshot) return null;
  return adapter.resetErpSnapshot();
}

export async function appendAuditLog(entry: {
  actorUid: string;
  actorName: string;
  actorRole?: string;
  actorEmail?: string | null;
  authProvider?: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
}): Promise<void> {
  return getBackendAdapter().appendAuditLog(entry);
}

export async function syncUserProfile(user: AppUser, isSignIn = true): Promise<string[]> {
  return getBackendAdapter().syncUserProfile(user, isSignIn);
}

export async function recordActivity(event: UserActivityInput): Promise<string[]> {
  return getBackendAdapter().recordActivity(event);
}
