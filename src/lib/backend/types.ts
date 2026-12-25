import type {
  AdmissionRecord,
  DbProviderId,
  ErpCollectionKey,
  ErpSnapshot,
  PublicContentItem,
  SchoolSettings,
} from '@/types/erp';
import type { AuthProviderKind, BackendProviderKind } from '@/lib/config/environment';

export interface AppUser {
  id: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  role: 'admin' | 'staff' | 'office_staff' | 'teacher' | 'student_parent' | 'visitor';
  approvalStatus?: 'pending_review' | 'approved' | 'suspended';
  provider: AuthProviderKind | BackendProviderKind;
}

export interface SaveAdmissionResult {
  id: string;
  storedIn: string;
}

export interface AuditLogInput {
  actorUid: string;
  actorName: string;
  actorRole?: string;
  actorEmail?: string | null;
  authProvider?: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
}

export interface UserActivityInput {
  actorUid: string;
  actorEmail?: string | null;
  actorName: string;
  actorRole: string;
  authProvider: string;
  eventType: 'auth_sign_in' | 'auth_sign_out' | 'navigation' | 'crud_action';
  moduleKey?: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
}

export interface AllocatedStudentId {
  studentId: string;
  nextSeq: number;
}

export interface BackendAdapter {
  readonly kind: BackendProviderKind;
  readonly displayName: string;
  getCurrentUser(): Promise<AppUser | null>;
  onAuthChange(callback: (user: AppUser | null) => void): () => void;
  signIn(email?: string, password?: string): Promise<AppUser | null>;
  signOut(): Promise<void>;
  loadVisiblePublicContent(): Promise<PublicContentItem[]>;
  saveAdmissionEnquiry(
    enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>,
    requestedProvider?: DbProviderId
  ): Promise<SaveAdmissionResult>;
  persistSchoolSettings(settings: SchoolSettings): Promise<void>;
  appendAuditLog(entry: AuditLogInput): Promise<void>;

  // Unified Auth Profile & Activity sync (mirrors Firebase / Supabase / Cognito to active DB)
  syncUserProfile(user: AppUser, isSignIn?: boolean): Promise<string[]>;
  recordActivity(event: UserActivityInput): Promise<string[]>;

  // Full ERP CRUD & sequence allocation
  loadAllErpData(): Promise<ErpSnapshot>;
  loadSchoolSettings(): Promise<SchoolSettings>;
  upsertErpRecord<T extends { id: string }>(collection: ErpCollectionKey, record: T): Promise<void>;
  upsertErpRecords<T extends { id: string }>(collection: ErpCollectionKey, records: T[]): Promise<void>;
  deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void>;
  allocateNextStudentId(currentSettings?: SchoolSettings): Promise<AllocatedStudentId>;
  resetErpSnapshot?(): Promise<ErpSnapshot>;
}
