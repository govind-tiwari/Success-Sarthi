import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, SCHOOL_ID } from '../firebase';
import type { AdmissionRecord, DbProviderId, PublicContentItem, SchoolSettings } from '../../types/erp';

export interface DbProviderDescriptor {
  id: DbProviderId;
  name: string;
  hostingTarget: string;
  description: string;
  productionReady: boolean;
}

export const DB_PROVIDERS: DbProviderDescriptor[] = [
  {
    id: 'firebase',
    name: 'Firebase Firestore',
    hostingTarget: 'Google Cloud / AI Studio Preview',
    description: 'Active live database for this prototype with real-time security rules and Google Sign-In.',
    productionReady: true,
  },
  {
    id: 'aws-amplify',
    name: 'AWS Amplify Data (DynamoDB)',
    hostingTarget: 'AWS Amplify Basic (GitHub CI/CD)',
    description: 'Primary production target defined in amplify/data/resource.ts with Cognito RBAC groups and schoolId tenancy.',
    productionReady: true,
  },
  {
    id: 'postgres-rest',
    name: 'PostgreSQL / RDS + Spring Boot',
    hostingTarget: 'AWS RDS / Elastic Beanstalk or Amplify API',
    description: 'Relational SQL architecture aligned with PRD Section 6 for multi-school reporting and complex ledgers.',
    productionReady: true,
  },
];

export async function saveAdmissionEnquiry(
  provider: DbProviderId,
  enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
): Promise<{ id: string; storedIn: string }> {
  const id = `adm_${Date.now()}`;
  if (provider === 'firebase') {
    const path = `admissions/${id}`;
    try {
      await setDoc(doc(db, 'admissions', id), {
        schoolId: SCHOOL_ID,
        applicantName: enquiry.applicantName.trim().slice(0, 120),
        targetClass: enquiry.targetClass.trim().slice(0, 40),
        guardianName: enquiry.guardianName.trim().slice(0, 120),
        phone: enquiry.phone.trim().slice(0, 20),
        email: enquiry.email.trim().slice(0, 160),
        notes: enquiry.notes.trim().slice(0, 600),
        ...(enquiry.documentKey ? { documentKey: enquiry.documentKey.slice(0, 240) } : {}),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { id, storedIn: 'Firebase Firestore' };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
  return { id, storedIn: `${provider} adapter (local preview)` };
}

export async function loadVisiblePublicContent(): Promise<PublicContentItem[]> {
  try {
    const q = query(
      collection(db, 'public_content'),
      where('visible', '==', true),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        schoolId: String(data.schoolId ?? SCHOOL_ID),
        section: data.section as PublicContentItem['section'],
        title: String(data.title ?? ''),
        subtitle: String(data.subtitle ?? ''),
        category: String(data.category ?? ''),
        mediaUrl: String(data.mediaUrl ?? ''),
        r2Key: data.r2Key ? String(data.r2Key) : undefined,
        visible: Boolean(data.visible),
        sortOrder: Number(data.sortOrder ?? 0),
        consentVerified: Boolean(data.consentVerified ?? false),
        updatedAt: new Date().toISOString().slice(0, 10),
      };
    });
  } catch (error) {
    console.warn('Using bundled campus content while Firestore loads:', error);
    return [];
  }
}

export async function persistSchoolSettings(settings: SchoolSettings): Promise<void> {
  const path = `settings/${settings.schoolId}`;
  try {
    await setDoc(doc(db, 'settings', settings.schoolId), {
      schoolId: settings.schoolId,
      schoolName: settings.schoolName.trim().slice(0, 120),
      dbProvider: settings.dbProvider,
      r2BucketName: settings.r2BucketName.trim().slice(0, 80),
      r2PublicBaseUrl: settings.r2PublicBaseUrl.trim().slice(0, 240),
      cutoffTime: settings.cutoffTime.trim().slice(0, 16),
      schoolGstin: settings.schoolGstin.trim().slice(0, 30),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function appendAuditLog(entry: {
  actorUid: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
}): Promise<void> {
  const id = `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const path = `audit_logs/${id}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      schoolId: SCHOOL_ID,
      actorUid: entry.actorUid.slice(0, 128),
      actorName: entry.actorName.slice(0, 120),
      action: entry.action.slice(0, 80),
      entityType: entry.entityType.slice(0, 60),
      entityId: entry.entityId.slice(0, 80),
      reason: entry.reason.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
