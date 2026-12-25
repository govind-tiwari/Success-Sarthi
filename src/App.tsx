'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicWebsite } from './components/PublicWebsite';
import { PortalWorkspace } from './components/PortalWorkspace';
import { OfflineIndicator } from './components/PWAInstallButton';
import { getBackendAdapter, type AppUser } from './lib/backend';
import { getPublicEnvironment } from './lib/config/environment';
import { appendAuditLog, loadVisiblePublicContent } from './lib/db/provider';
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
} from './lib/seedData';
import type {
  AcademicItem,
  AdmissionRecord,
  AttendanceEvent,
  AuditEntry,
  CardReaderDevice,
  FeeBill,
  InventoryItem,
  NoticeRecord,
  PublicContentItem,
  SchoolClass,
  SchoolSettings,
  StudentRecord,
} from './types/erp';

export default function App() {
  const [view, setView] = useState<'website' | 'portal'>('website');
  const [user, setUser] = useState<AppUser | null>(null);

  const envConfig = useMemo(() => getPublicEnvironment(), []);
  const [settings, setSettings] = useState<SchoolSettings>({
    ...INITIAL_SETTINGS,
    schoolId: envConfig.schoolId,
    dbProvider: envConfig.backendProvider === 'aws' ? 'aws-amplify' : 'postgres-rest',
  });
  const [content, setContent] = useState<PublicContentItem[]>(INITIAL_CONTENT);
  const [classes, setClasses] = useState<SchoolClass[]>(INITIAL_CLASSES);
  const [students, setStudents] = useState<StudentRecord[]>(INITIAL_STUDENTS);
  const [staff] = useState(INITIAL_STAFF);
  const [admissions, setAdmissions] = useState<AdmissionRecord[]>(INITIAL_ADMISSIONS);
  const [readers, setReaders] = useState<CardReaderDevice[]>(INITIAL_READERS);
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>(INITIAL_ATTENDANCE);
  const [inventory, setInventory] = useState<InventoryItem[]>(INITIAL_INVENTORY);
  const [bills, setBills] = useState<FeeBill[]>(INITIAL_BILLS);
  const [notices, setNotices] = useState<NoticeRecord[]>(INITIAL_NOTICES);
  const [academics, setAcademics] = useState<AcademicItem[]>(INITIAL_ACADEMICS);
  const [holidays] = useState(INITIAL_HOLIDAYS);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>(INITIAL_AUDIT);

  const isAdminEmail = Boolean(user?.role === 'admin' && user.emailVerified);

  useEffect(() => {
    const adapter = getBackendAdapter();
    let unsubscribe = () => {};
    try {
      unsubscribe = adapter.onAuthChange((currentUser) => {
        setUser(currentUser);
      });
    } catch (error) {
      console.warn('Backend auth listener unavailable in current setup:', error);
    }

    loadVisiblePublicContent()
      .then((remote) => {
        if (remote.length > 0) setContent(remote);
      })
      .catch((error) => console.warn('Using bundled campus content:', error));

    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    try {
      const signedIn = await getBackendAdapter().signIn();
      if (signedIn) setUser(signedIn);
    } catch (err) {
      console.error('Sign-In failed:', err);
    }
  };

  const handleSignOut = async () => {
    try {
      await getBackendAdapter().signOut();
      setUser(null);
    } catch (err) {
      console.error('Sign-Out failed:', err);
    }
  };

  const addAudit = (action: string, entityType: string, entityId: string, reason: string) => {
    const actorName = user?.displayName || user?.email || 'Admin';
    const entry: AuditEntry = {
      id: `aud-${Date.now()}`,
      actorName,
      actorRole: isAdminEmail ? 'Admin' : 'Staff',
      action,
      entityType,
      entityId,
      reason,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setAuditLogs((prev) => [entry, ...prev]);

    if (isAdminEmail && user) {
      appendAuditLog({
        actorUid: user.id,
        actorName,
        actorRole: entry.actorRole,
        action,
        entityType,
        entityId,
        reason,
      }).catch((e) => console.warn('Audit log write skipped:', e));
    }
  };

  const handleCreateBill = (bill: FeeBill, stockChanges: { sku: string; qty: number }[]) => {
    setBills((prev) => [bill, ...prev]);
    if (stockChanges.length > 0) {
      setInventory((prev) =>
        prev.map((item) => {
          const change = stockChanges.find((c) => c.sku === item.sku);
          return change ? { ...item, stock: Math.max(0, item.stock - change.qty) } : item;
        })
      );
    }
    setStudents((prev) =>
      prev.map((s) => (s.id === bill.studentId ? { ...s, feeDue: 0 } : s))
    );
  };

  const handleReturnBill = (billId: string, reason: string) => {
    const target = bills.find((b) => b.id === billId);
    if (!target) return;
    setBills((prev) => prev.map((b) => (b.id === billId ? { ...b, status: 'returned', reason } : b)));
    const skuLines = target.items.filter((i) => i.sku);
    if (skuLines.length > 0) {
      setInventory((prev) =>
        prev.map((inv) => {
          const returned = skuLines.find((l) => l.sku === inv.sku);
          return returned ? { ...inv, stock: inv.stock + returned.qty } : inv;
        })
      );
    }
    addAudit('RETURN_BILL', 'bill', target.billNumber, reason);
  };

  const handleConvertAdmission = (adm: AdmissionRecord) => {
    const nextNum = 101 + students.length;
    const newStu: StudentRecord = {
      id: `stu-${Date.now()}`,
      schoolId: settings.schoolId,
      loginId: `SS-2026-${nextNum}`,
      name: adm.applicantName,
      className: adm.targetClass,
      section: 'A',
      rollNo: String(nextNum - 90).padStart(2, '0'),
      cardCode: `NTAG-NEW-${nextNum}`,
      guardianName: adm.guardianName,
      guardianPhone: adm.phone,
      parentalConsent: false,
      status: 'active',
      feeDue: 3000,
      attendancePct: 100,
      lastRemarks: `Converted from admission enquiry ${adm.id}.`,
      achievements: [],
      marks: [],
    };
    setStudents((prev) => [newStu, ...prev]);
    setAdmissions((prev) => prev.map((a) => (a.id === adm.id ? { ...a, status: 'converted' } : a)));
    addAudit('CONVERT_ADMISSION', 'admission', adm.id, `Created student ${newStu.loginId}`);
  };

  return (
    <ErrorBoundary>
      {view === 'website' ? (
        <PublicWebsite
          content={content}
          settings={settings}
          activeDbProvider={settings.dbProvider}
          onOpenPortal={() => setView('portal')}
          onAdmissionCreated={(record) => setAdmissions((prev) => [record, ...prev])}
        />
      ) : (
        <PortalWorkspace
          user={user}
          isAdminEmail={isAdminEmail}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onBackToWebsite={() => setView('website')}
          settings={settings}
          onUpdateSettings={setSettings}
          content={content}
          onUpdateContent={setContent}
          classes={classes}
          onAddClass={(cls) => setClasses((prev) => [...prev, cls])}
          students={students}
          onAddStudents={(recs) => setStudents((prev) => [...recs, ...prev])}
          onUpdateStudentConsent={(id, consent) => {
            setStudents((prev) => prev.map((s) => (s.id === id ? { ...s, parentalConsent: consent } : s)));
            addAudit('UPDATE_CONSENT', 'student', id, `Parental website consent set to ${consent ? 'GRANTED' : 'PRIVATE'}`);
          }}
          staff={staff}
          admissions={admissions}
          onConvertAdmission={handleConvertAdmission}
          onUpdateAdmissionStatus={(id, status) =>
            setAdmissions((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)))
          }
          readers={readers}
          onToggleReaderApproval={(readerId) =>
            setReaders((prev) => prev.map((r) => (r.id === readerId ? { ...r, approved: !r.approved } : r)))
          }
          attendanceEvents={attendanceEvents}
          onRecordAttendance={(evt) => setAttendanceEvents((prev) => [evt, ...prev])}
          inventory={inventory}
          bills={bills}
          onCreateBill={handleCreateBill}
          onReturnBill={handleReturnBill}
          notices={notices}
          onAddNotice={(n) => setNotices((prev) => [n, ...prev])}
          academics={academics}
          onAddAcademic={(ac) => setAcademics((prev) => [ac, ...prev])}
          holidays={holidays}
          auditLogs={auditLogs}
          onAddAudit={addAudit}
        />
      )}
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
