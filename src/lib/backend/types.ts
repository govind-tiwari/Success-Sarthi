import type { AdmissionRecord, DbProviderId, PublicContentItem, SchoolSettings } from '@/types/erp';
import type { BackendProviderKind } from '@/lib/config/environment';

export interface AppUser {
  id: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  role: 'admin' | 'office_staff' | 'teacher' | 'student_parent' | 'visitor';
  provider: BackendProviderKind;
}

export interface SaveAdmissionResult {
  id: string;
  storedIn: string;
}

export interface AuditLogInput {
  actorUid: string;
  actorName: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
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
}
