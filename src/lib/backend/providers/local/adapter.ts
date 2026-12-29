'use client';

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
  AuditEntry,
  ErpCollectionKey,
  ErpSnapshot,
  PublicContentItem,
  SchoolSettings,
  UserProfileRecord,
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
import firebaseConfig from '../../../../../firebase-applet-config.json';
import { formatEnrollmentStudentId } from '@/lib/erpHelpers';
import { mirrorActivityToServer, mirrorUserProfileToServer } from '@/lib/db/sync';

function hasValidFirebaseConfig(): boolean {
  return Boolean(firebaseConfig?.apiKey && firebaseConfig?.authDomain && firebaseConfig?.projectId);
}

const STORAGE_KEY = 'success_sarthi_db_v1';

function cloneSeedSnapshot(): ErpSnapshot {
  return structuredClone({
    settings: INITIAL_SETTINGS,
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
  }) as ErpSnapshot;
}

function readSnapshotFromStorage(): ErpSnapshot {
  const seed = cloneSeedSnapshot();
  if (typeof window === 'undefined') return seed;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<ErpSnapshot>;
    return {
      settings: {
        ...seed.settings,
        ...(parsed.settings ?? {}),
      },
      content: Array.isArray(parsed.content) ? parsed.content : seed.content,
      classes: Array.isArray(parsed.classes) ? parsed.classes : seed.classes,
      students: Array.isArray(parsed.students) ? parsed.students : seed.students,
      staff: Array.isArray(parsed.staff) ? parsed.staff : seed.staff,
      admissions: Array.isArray(parsed.admissions) ? parsed.admissions : seed.admissions,
      readers: Array.isArray(parsed.readers) ? parsed.readers : seed.readers,
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : seed.attendance,
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : seed.inventory,
      bills: Array.isArray(parsed.bills) ? parsed.bills : seed.bills,
      notices: Array.isArray(parsed.notices) ? parsed.notices : seed.notices,
      academics: Array.isArray(parsed.academics) ? parsed.academics : seed.academics,
      holidays: Array.isArray(parsed.holidays) ? parsed.holidays : seed.holidays,
      audit_logs: Array.isArray(parsed.audit_logs) ? parsed.audit_logs : seed.audit_logs,
      users: Array.isArray(parsed.users) ? parsed.users : [],
    };
  } catch {
    return seed;
  }
}

function writeSnapshotToStorage(snapshot: ErpSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.warn('Could not persist to localStorage:', err);
  }
}

/**
 * Local persistent preview adapter backed by browser localStorage (`success_sarthi_db_v1`).
 * Uses real Firebase Google OAuth when `firebase-applet-config.json` is configured.
 * Allowed ONLY when appEnv === 'development'. Never used in UAT or Production.
 */
export class LocalPreviewAdapter implements BackendAdapter {
  readonly kind = 'local' as const;
  readonly displayName = 'Local Persistent DB (localStorage)';

  private get useFirebaseGoogleAuth(): boolean {
    return hasValidFirebaseConfig();
  }

  async getCurrentUser(): Promise<AppUser | null> {
    if (this.useFirebaseGoogleAuth) {
      const { getFirebaseCurrentUser } = await import('../firebase/auth');
      return getFirebaseCurrentUser();
    }
    return null;
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    if (this.useFirebaseGoogleAuth) {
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
    if (this.useFirebaseGoogleAuth) {
      const { signInWithFirebaseGoogle } = await import('../firebase/auth');
      return signInWithFirebaseGoogle();
    }
    throw new Error('Google OAuth is not configured for this development preview. Configure Firebase or Supabase auth.');
  }

  async signOut(): Promise<void> {
    if (this.useFirebaseGoogleAuth) {
      const { signOutFromFirebase } = await import('../firebase/auth');
      await signOutFromFirebase();
    }
  }

  async loadAllErpData(): Promise<ErpSnapshot> {
    return readSnapshotFromStorage();
  }

  async loadSchoolSettings(): Promise<SchoolSettings> {
    return readSnapshotFromStorage().settings;
  }

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
    return readSnapshotFromStorage()
      .content.filter((c) => c.visible)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async saveAdmissionEnquiry(
    enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
  ): Promise<SaveAdmissionResult> {
    const snap = readSnapshotFromStorage();
    const id = `adm_${Date.now()}`;
    const record: AdmissionRecord = {
      id,
      schoolId: snap.settings.schoolId,
      applicantName: enquiry.applicantName.trim(),
      targetClass: enquiry.targetClass.trim(),
      guardianName: enquiry.guardianName.trim(),
      phone: enquiry.phone.trim(),
      email: enquiry.email.trim(),
      notes: enquiry.notes.trim(),
      documentKey: enquiry.documentKey,
      documentName: enquiry.documentName,
      status: 'pending',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    snap.admissions = [record, ...snap.admissions];
    writeSnapshotToStorage(snap);
    return { id, storedIn: 'Local Persistent DB (localStorage)' };
  }

  async persistSchoolSettings(settings: SchoolSettings): Promise<void> {
    const snap = readSnapshotFromStorage();
    snap.settings = {
      ...snap.settings,
      ...settings,
      studentIdNextSeq: Math.max(1, Math.floor(Number(settings.studentIdNextSeq) || 1)),
      studentIdPadding: Math.min(8, Math.max(1, Math.floor(Number(settings.studentIdPadding) || 3))),
    };
    writeSnapshotToStorage(snap);
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    const snap = readSnapshotFromStorage();
    const audit: AuditEntry = {
      id: `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      actorName: entry.actorName,
      actorRole: entry.actorRole || 'Admin',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      reason: entry.reason,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    snap.audit_logs = [audit, ...snap.audit_logs].slice(0, 500);
    writeSnapshotToStorage(snap);
  }

  async syncUserProfile(user: AppUser, isSignIn = true): Promise<string[]> {
    const snap = readSnapshotFromStorage();
    const list: UserProfileRecord[] = Array.isArray(snap.users) ? [...snap.users] : [];
    const nowIso = new Date().toISOString();
    const existingIdx = list.findIndex((u) => u.id === user.id);
    const existing = existingIdx >= 0 ? list[existingIdx] : null;
    const remoteTargets = await mirrorUserProfileToServer(snap.settings.schoolId, user, isSignIn);
    const mergedTargets = Array.from(new Set(['local', ...remoteTargets]));

    const nextRecord: UserProfileRecord = {
      id: user.id,
      schoolId: snap.settings.schoolId,
      email: user.email,
      displayName: user.displayName || user.email || 'Signed-in User',
      emailVerified: Boolean(user.emailVerified),
      role: user.role,
      approvalStatus: user.approvalStatus ?? 'approved',
      authProvider: user.provider,
      loginCount: (existing?.loginCount ?? 0) + (isSignIn ? 1 : 0),
      lastLoginAt: isSignIn ? nowIso : (existing?.lastLoginAt ?? nowIso),
      syncedTo: mergedTargets,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = nextRecord;
    } else {
      list.unshift(nextRecord);
    }
    snap.users = list;
    writeSnapshotToStorage(snap);
    return mergedTargets;
  }

  async recordActivity(event: UserActivityInput): Promise<string[]> {
    const snap = readSnapshotFromStorage();
    if (event.eventType !== 'navigation') {
      const audit: AuditEntry = {
        id: `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        actorName: event.actorName,
        actorRole: event.actorRole || 'Visitor',
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        reason: event.reason,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };
      snap.audit_logs = [audit, ...snap.audit_logs].slice(0, 500);
      writeSnapshotToStorage(snap);
    }
    const remoteTargets = await mirrorActivityToServer(snap.settings.schoolId, event);
    return Array.from(new Set(['local', ...remoteTargets]));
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
    if (!records.length) return;
    const snap = readSnapshotFromStorage();
    const rawList = snap[collection];
    const list = Array.isArray(rawList) ? [...(rawList as unknown as { id: string }[])] : [];
    for (const rec of records) {
      const idx = list.findIndex((item) => item.id === rec.id);
      if (idx >= 0) {
        list[idx] = rec;
      } else {
        if (collection === 'attendance' || collection === 'bills' || collection === 'admissions' || collection === 'audit_logs' || collection === 'notices' || collection === 'users') {
          list.unshift(rec);
        } else {
          list.push(rec);
        }
      }
    }
    (snap as unknown as Record<string, unknown>)[collection] = list;
    writeSnapshotToStorage(snap);
  }

  async deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void> {
    const snap = readSnapshotFromStorage();
    const rawList = snap[collection];
    const list = (Array.isArray(rawList) ? (rawList as unknown as { id: string }[]) : []).filter(
      (item) => item.id !== id
    );
    (snap as unknown as Record<string, unknown>)[collection] = list;
    writeSnapshotToStorage(snap);
  }

  async allocateNextStudentId(
    currentSettings?: SchoolSettings,
    enrollmentType: 'school' | 'coaching' = 'school'
  ): Promise<AllocatedStudentId> {
    const snap = readSnapshotFromStorage();
    const cfg = currentSettings ? { ...snap.settings, ...currentSettings } : snap.settings;
    const rawSeq = enrollmentType === 'coaching' ? cfg.coachingIdNextSeq : cfg.studentIdNextSeq;
    const seq = Math.max(1, Math.floor(Number(rawSeq) || 1));
    const studentId = formatEnrollmentStudentId(cfg, enrollmentType, seq);
    const nextSeq = seq + 1;
    snap.settings =
      enrollmentType === 'coaching'
        ? { ...cfg, coachingIdNextSeq: nextSeq }
        : { ...cfg, studentIdNextSeq: nextSeq };
    writeSnapshotToStorage(snap);
    return { studentId, nextSeq };
  }

  async resetErpSnapshot(): Promise<ErpSnapshot> {
    const seed = cloneSeedSnapshot();
    writeSnapshotToStorage(seed);
    return seed;
  }
}
