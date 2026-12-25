'use client';

import type { AppUser, AuditLogInput, BackendAdapter, SaveAdmissionResult } from '../../types';
import type { AdmissionRecord, PublicContentItem, SchoolSettings } from '@/types/erp';

/**
 * Zero-config local preview adapter. Allowed ONLY when appEnv === 'development'.
 * Never used in UAT or Production.
 */
export class LocalPreviewAdapter implements BackendAdapter {
  readonly kind = 'local' as const;
  readonly displayName = 'Local Development Preview (In-Memory)';

  async getCurrentUser(): Promise<AppUser | null> {
    return null;
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    callback(null);
    return () => {};
  }

  async signIn(): Promise<AppUser | null> {
    return {
      id: 'local-admin',
      email: 'admin@localhost',
      displayName: 'Local Admin (Preview)',
      emailVerified: true,
      role: 'admin',
      provider: 'local',
    };
  }

  async signOut(): Promise<void> {}

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
    return [];
  }

  async saveAdmissionEnquiry(
    _enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
  ): Promise<SaveAdmissionResult> {
    return { id: `adm_local_${Date.now()}`, storedIn: 'Local Development Preview' };
  }

  async persistSchoolSettings(_settings: SchoolSettings): Promise<void> {}

  async appendAuditLog(_entry: AuditLogInput): Promise<void> {}
}
