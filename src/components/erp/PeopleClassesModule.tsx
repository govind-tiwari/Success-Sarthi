'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CalendarCheck2,
  Check,
  Download,
  Edit3,
  FileText,
  GraduationCap,
  Hash,
  Loader2,
  Nfc,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SafeImage } from '../SafeImage';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { ModalDialog } from '../ui/ModalDialog';
import { AdminPageHeader } from '../ui/AdminPrimitives';
import { SlidingTabPill } from '../ui/motion';
import { ClientPaginationBar, useClientPagination } from '../ui/ClientPaginationBar';
import { UnifiedFileUploader } from '../ui/UnifiedFileUploader';
import { getPresignedDownloadUrl } from '../../lib/storage/r2';
import { auth } from '../../lib/firebase';
import { computeEnrollmentInitialPeriod, rupeesToPaise } from '../../lib/fees/engine';
import {
  parseStudentCsvImport,
  STUDENT_CSV_COLUMNS_HINT,
  STUDENT_CSV_IMPORT_NOTE,
} from '../../lib/studentCsvImport';
import type {
  AdmissionRecord,
  AttendanceEvent,
  SchoolClass,
  SchoolSettings,
  StaffRecord,
  StudentRecord,
} from '../../types/erp';
import {
  DEFAULT_SUBJECTS,
  areSectionsEnabled,
  calculateGrade,
  formatClassLabel,
  formatEnrollmentStudentId,
  formatStudentId,
  normalizeEnrollmentType,
  normalizeNfcUid, newRecordId } from '../../lib/erpHelpers';
import { parseOptionalNumber, PremiumDateInput, PremiumNumberInput, validateNumericDraft } from '@/components/ui/FormControls';
import { reconcileEditingDraft } from '../../lib/snapshotMerge';

interface Props {
  settings: SchoolSettings;
  classes: SchoolClass[];
  students: StudentRecord[];
  staff: StaffRecord[];
  admissions: AdmissionRecord[];
  onSaveSettings: (next: SchoolSettings) => Promise<void> | void;
  onAllocateStudentId: (enrollmentType?: 'school' | 'coaching') => Promise<string>;
  onAddClass: (cls: SchoolClass) => void;
  onUpdateClass: (cls: SchoolClass) => void;
  onDeleteClass: (id: string) => void;
  onAddStudents: (records: StudentRecord[]) => void;
  onUpdateStudent: (stu: StudentRecord) => void;
  onDeleteStudent: (id: string) => void;
  onResetStudentPassword?: (stu: StudentRecord) => Promise<void> | void;
  onAddAdmission: (adm: AdmissionRecord) => void;
  onUpdateAdmission: (adm: AdmissionRecord) => void;
  onDeleteAdmission: (id: string) => void;
  onConvertAdmission: (adm: AdmissionRecord) => Promise<StudentRecord | void> | void;
  onAddStaff: (st: StaffRecord) => void;
  onUpdateStaff: (st: StaffRecord) => void;
  onDeleteStaff: (id: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
  attendanceEvents?: AttendanceEvent[];
}

const OFFICE_MODULES = ['billing', 'admissions', 'attendance', 'academics', 'notices', 'inventory', 'library', 'cms'];

const PHONE_CHAR_RE = /^[+]?[\d\s()-]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizePhoneKey(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

function isValidGuardianPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!PHONE_CHAR_RE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function isValidGuardianEmail(raw: string): boolean {
  return EMAIL_RE.test(raw.trim());
}

function dedupeGuardianPhones(phones: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of phones) {
    const trimmed = p.trim();
    if (!trimmed) continue;
    const key = normalizePhoneKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function todayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthFromIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate.trim());
  return match ? `${match[1]}-${match[2]}` : todayLocalIso().slice(0, 7);
}

export const PeopleClassesModule: React.FC<Props> = ({
  settings,
  classes,
  students,
  staff,
  admissions,
  onSaveSettings,
  onAllocateStudentId,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onAddStudents,
  onUpdateStudent,
  onDeleteStudent,
  onResetStudentPassword,
  onAddAdmission,
  onUpdateAdmission,
  onDeleteAdmission,
  onConvertAdmission,
  onAddStaff,
  onUpdateStaff,
  onDeleteStaff,
  onAddAudit,
  attendanceEvents = [],
}) => {
  const sectionsEnabled = areSectionsEnabled(settings);
  const [subTab, setSubTab] = useState<'students' | 'admissions' | 'classes' | 'staff'>('students');
  // Derive the certificate preview from the authoritative students list
  // by id: a copied record went stale after snapshot updates and stayed
  // printable after the student was deleted.
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? null,
    [students, selectedStudentId],
  );
  const [docType, setDocType] = useState<'id' | 'bonafide' | 'transfer' | 'character'>('id');

  // Inline delete confirm state: `${entity}:${id}`
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [sectionToggleSaving, setSectionToggleSaving] = useState(false);

  // Student ID sequence configurator
  const [seqPrefix, setSeqPrefix] = useState(settings.studentIdPrefix);
  const [seqNext, setSeqNext] = useState(String(settings.studentIdNextSeq));
  const [seqPad, setSeqPad] = useState(String(settings.studentIdPadding));
  const [seqSuffix, setSeqSuffix] = useState(settings.studentIdSuffix);
  const [seqSavedMsg, setSeqSavedMsg] = useState<string | null>(null);
  const [isSavingIdRule, setIsSavingIdRule] = useState(false);

  // Sync sequence editor when settings hydrate or auto-advance
  React.useEffect(() => {
    setSeqPrefix(settings.studentIdPrefix);
    setSeqNext(String(settings.studentIdNextSeq));
    setSeqPad(String(settings.studentIdPadding));
    setSeqSuffix(settings.studentIdSuffix);
  }, [settings.studentIdPrefix, settings.studentIdNextSeq, settings.studentIdPadding, settings.studentIdSuffix]);

  const livePreviewId = formatStudentId(
    {
      studentIdPrefix: seqPrefix,
      studentIdPadding: Number(seqPad) || 0,
      studentIdSuffix: seqSuffix,
    },
    Number(seqNext) || 1
  );

  const handleSaveIdRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingIdRule) return;
    setIsSavingIdRule(true);
    try {
      const updated: SchoolSettings = {
        ...settings,
        studentIdPrefix: seqPrefix.slice(0, 24),
        studentIdNextSeq: Math.max(1, Math.floor(Number(seqNext) || 1)),
        studentIdPadding: Math.min(8, Math.max(0, Math.floor(Number(seqPad) || 0))),
        studentIdSuffix: seqSuffix.slice(0, 16),
      };
      await onSaveSettings(updated);
      onAddAudit(
        'UPDATE_STUDENT_ID_SEQUENCE',
        'settings',
        settings.schoolId,
        `Next Student ID set to ${formatStudentId(updated, updated.studentIdNextSeq)}`
      );
      setSeqSavedMsg(`Saved! Next admission ID: ${formatStudentId(updated, updated.studentIdNextSeq)}`);
      setTimeout(() => setSeqSavedMsg(null), 4000);
    } catch (err) {
      setSeqSavedMsg(err instanceof Error ? err.message : 'Unable to save ID rule.');
    } finally {
      setIsSavingIdRule(false);
    }
  };

  // Students filters & create form
  const [stuSearch, setStuSearch] = useState('');
  const [stuClassFilter, setStuClassFilter] = useState('all');
  const [stuStatusFilter, setStuStatusFilter] = useState('all');
  const [stuStreamFilter, setStuStreamFilter] = useState<'all' | 'school' | 'coaching'>('all');
  const [stuName, setStuName] = useState('');
  const [stuLoginOverride, setStuLoginOverride] = useState('');
  const [stuEnrollmentType, setStuEnrollmentType] = useState<'school' | 'coaching'>('school');
  const [stuRollNo, setStuRollNo] = useState('');
  const [stuDob, setStuDob] = useState('');
  const [stuAddress, setStuAddress] = useState('');
  const [stuClass, setStuClass] = useState(classes[0]?.name || 'Grade 5');
  const stuClassTouchedRef = useRef(false);
  const [stuSection, setStuSection] = useState(classes[0]?.section || 'A');
  const [stuCard, setStuCard] = useState('');
  const [stuCardUid, setStuCardUid] = useState('');
  const [stuCardStatus, setStuCardStatus] = useState<'active' | 'unassigned' | 'revoked'>('active');
  const [stuPhotoUrl, setStuPhotoUrl] = useState<string>('');
  const [stuPhotoR2Key, setStuPhotoR2Key] = useState<string>('');
  const [stuGuardian, setStuGuardian] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [stuExtraPhones, setStuExtraPhones] = useState<string[]>([]);
  const [stuNewPhoneInput, setStuNewPhoneInput] = useState('');
  const [stuPhoneErr, setStuPhoneErr] = useState<string | null>(null);
  const [stuGuardianEmail, setStuGuardianEmail] = useState('');
  const [stuEmailErr, setStuEmailErr] = useState<string | null>(null);
  // Joining & Fee Details state (New / Old Student + Monthly & Lump-Sum / Opening Balance)
  const [enrollFeeEnabled, setEnrollFeeEnabled] = useState(true);
  const [enrollAdmissionType, setEnrollAdmissionType] = useState<'new' | 'old'>('new');
  const [enrollDate, setEnrollDate] = useState(() => todayLocalIso());
  const [enrollPendingFromMonth, setEnrollPendingFromMonth] = useState(() => todayLocalIso().slice(0, 7));
  const [enrollMonthlyFeeRupees, setEnrollMonthlyFeeRupees] = useState(() => {
    const initialCls = classes[0];
    return String(initialCls?.monthlyFee ?? 3000);
  });
  const [enrollOpeningBalanceRupees, setEnrollOpeningBalanceRupees] = useState('0');
  const [enrollInitialNote, setEnrollInitialNote] = useState('');
  const [stuFeedback, setStuFeedback] = useState<string | null>(null);
  const [stuFeedbackTone, setStuFeedbackTone] = useState<'ok' | 'err'>('ok');
  const [isSavingStudent, setIsSavingStudent] = useState(false);
  const [convertingAdmId, setConvertingAdmId] = useState<string | null>(null);
  const [nfcScanningFor, setNfcScanningFor] = useState<'add' | 'edit' | null>(null);
  const [nfcStatusMsg, setNfcStatusMsg] = useState<string | null>(null);

  // Full Student Edit Modal
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [editStudentStaleNotice, setEditStudentStaleNotice] = useState<string | null>(null);
  const editingStudentBaseRef = useRef<{
    id: string;
    baseAuthoritativeJson: string;
    baseDraftJson: string;
    warnedJson?: string;
  } | null>(null);
  const [editStudentErr, setEditStudentErr] = useState<string | null>(null);
  const [editNumericDrafts, setEditNumericDrafts] = useState<Record<string, string>>({});
  const [editNewPhoneInput, setEditNewPhoneInput] = useState('');
  const [editPhoneErr, setEditPhoneErr] = useState<string | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetPasswordFeedback, setResetPasswordFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [newAchievement, setNewAchievement] = useState('');
  const [newMarkSubject, setNewMarkSubject] = useState('');
  const [newMarkExam, setNewMarkExam] = useState('Unit Test 1');
  const [newMarkScore, setNewMarkScore] = useState('');
  const [newMarkMax, setNewMarkMax] = useState('');

  // Admissions state
  const [admSearch, setAdmSearch] = useState('');
  const [admStatusFilter, setAdmStatusFilter] = useState('all');
  const [openingDocKey, setOpeningDocKey] = useState<string | null>(null);
  const [admDocError, setAdmDocError] = useState<string | null>(null);
  const [admApplicant, setAdmApplicant] = useState('');
  const [admClass, setAdmClass] = useState(classes[0]?.name || 'Grade 5');
  const admClassTouchedRef = useRef(false);
  const [admGuardian, setAdmGuardian] = useState('');
  const [admPhone, setAdmPhone] = useState('');
  const [admEmail, setAdmEmail] = useState('');
  const [admNotes, setAdmNotes] = useState('');
  const [editingAdm, setEditingAdm] = useState<AdmissionRecord | null>(null);
  const [editAdmStaleNotice, setEditAdmStaleNotice] = useState<string | null>(null);
  const editingAdmBaseRef = useRef<{
    id: string;
    baseAuthoritativeJson: string;
    baseDraftJson: string;
    warnedJson?: string;
  } | null>(null);
  const [admFeedback, setAdmFeedback] = useState<string | null>(null);

  // Classes create/edit state
  const teachers = useMemo(() => staff.filter((s) => s.role === 'teacher'), [staff]);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [clsName, setClsName] = useState('');
  const [clsSection, setClsSection] = useState('A');
  const [clsCap, setClsCap] = useState('');
  const [clsFee, setClsFee] = useState('3000');
  const [clsTeacherId, setClsTeacherId] = useState(teachers[0]?.id || '');
  const clsTeacherTouchedRef = useRef(false);
  const [clsCoTeachers, setClsCoTeachers] = useState<string[]>([]);

  // Staff create/edit/payslip state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [stName, setStName] = useState('');
  const [stLoginId, setStLoginId] = useState('');
  const [stRole, setStRole] = useState<'teacher' | 'office_staff'>('teacher');
  const [stDept, setStDept] = useState('');
  const [stCard, setStCard] = useState('');
  const [stCardUid, setStCardUid] = useState('');
  const [stEmail, setStEmail] = useState('');
  const [stPhone, setStPhone] = useState('');
  const [stSalary, setStSalary] = useState('35000');
  const [stLeaveBal, setStLeaveBal] = useState('12');
  const [stClasses, setStClasses] = useState<string[]>([]);
  const [stSubjects, setStSubjects] = useState<string[]>([]);
  const [stCustomSubject, setStCustomSubject] = useState('');
  const [stModules, setStModules] = useState<string[]>(['attendance', 'academics', 'notices']);
  const [stPhotoUrl, setStPhotoUrl] = useState('');
  const [stPhotoR2Key, setStPhotoR2Key] = useState('');
  const [staffFormError, setStaffFormError] = useState<string | null>(null);
  const [payslipStaffId, setPayslipStaffId] = useState<string | null>(null);
  const payslipStaff = useMemo(
    () => staff.find((s) => s.id === payslipStaffId) ?? null,
    [staff, payslipStaffId],
  );
  const [leaveDate, setLeaveDate] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveTargetStaffId, setLeaveTargetStaffId] = useState<string | null>(null);

  const classNameOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...classes.map((c) => c.name),
          'Grade 1',
          'Grade 2',
          'Grade 3',
          'Grade 4',
          'Grade 5',
          'Grade 6',
          'Grade 7',
          'Grade 8',
          'Grade 9',
          'Grade 10',
        ])
      ),
    [classes]
  );

  const getSectionOptionsForClass = (clsName: string) =>
    Array.from(
      new Set([
        ...classes.filter((c) => c.name === clsName).map((c) => c.section),
        'A',
        'B',
        'C',
        'D',
      ])
    );

  const enrollStartPeriodPreview = useMemo(() => {
    if (enrollAdmissionType === 'old' && /^\d{4}-\d{2}$/.test(enrollPendingFromMonth)) {
      return enrollPendingFromMonth;
    }
    try {
      return computeEnrollmentInitialPeriod(enrollDate);
    } catch {
      return monthFromIsoDate(enrollDate);
    }
  }, [enrollAdmissionType, enrollDate, enrollPendingFromMonth]);

  // Keep New Student pending-from month synced with joining date
  React.useEffect(() => {
    if (enrollAdmissionType === 'new') {
      setEnrollPendingFromMonth(monthFromIsoDate(enrollDate));
    }
  }, [enrollAdmissionType, enrollDate]);

  const handleAddStuExtraPhone = () => {
    const candidate = stuNewPhoneInput.trim();
    if (!candidate) return;
    if (!isValidGuardianPhone(candidate)) {
      setStuPhoneErr('Enter a valid phone number (7–15 digits).');
      return;
    }
    const existingKeys = new Set(
      [stuPhone, ...stuExtraPhones].filter(Boolean).map(normalizePhoneKey)
    );
    if (existingKeys.has(normalizePhoneKey(candidate))) {
      setStuPhoneErr('This phone number is already added.');
      return;
    }
    setStuPhoneErr(null);
    if (!stuPhone.trim()) {
      setStuPhone(candidate);
    } else {
      setStuExtraPhones((prev) => [...prev, candidate]);
    }
    setStuNewPhoneInput('');
  };

  const handleAddEditPhone = () => {
    if (!editingStudent) return;
    const candidate = editNewPhoneInput.trim();
    if (!candidate) return;
    if (!isValidGuardianPhone(candidate)) {
      setEditPhoneErr('Enter a valid phone number (7–15 digits).');
      return;
    }
    const currentPhones = dedupeGuardianPhones([
      ...(editingStudent.guardianPhones || []),
      ...(editingStudent.guardianPhone ? [editingStudent.guardianPhone] : []),
    ]);
    const existingKeys = new Set(currentPhones.map(normalizePhoneKey));
    if (existingKeys.has(normalizePhoneKey(candidate))) {
      setEditPhoneErr('This phone number is already listed.');
      return;
    }
    const nextPhones = [...currentPhones, candidate];
    setEditPhoneErr(null);
    setEditNewPhoneInput('');
    setEditingStudent({
      ...editingStudent,
      guardianPhone: nextPhones[0] || '',
      guardianPhones: nextPhones,
    });
  };


  // --- Edit-dialog reconciliation with authoritative snapshot updates ---
  // Opening captures the authoritative record + normalized draft. A later
  // snapshot closes the dialog if the record was deleted, refreshes an
  // untouched draft, and flags (never silently discards) a dirty draft.
  const closeEditStudent = () => {
    editingStudentBaseRef.current = null;
    setEditStudentStaleNotice(null);
    setEditStudentErr(null);
    setEditPhoneErr(null);
    setEditNewPhoneInput('');
    setEditNumericDrafts({});
    setResetPasswordFeedback(null);
    setEditingStudent(null);
  };

  const openEditStudent = (s: StudentRecord) => {
    setEditStudentErr(null);
    setEditPhoneErr(null);
    setEditNewPhoneInput('');
    setEditNumericDrafts({});
    setNewAchievement('');
    setNewMarkSubject('');
    setNewMarkScore('');
    setNewMarkMax('');
    setEditStudentStaleNotice(null);
    const cloned = structuredClone(s);
    const normalizedPhones = dedupeGuardianPhones([
      ...(cloned.guardianPhones || []),
      ...(cloned.guardianPhone ? [cloned.guardianPhone] : []),
    ]);
    const draft: StudentRecord = {
      ...cloned,
      admissionType: cloned.admissionType || 'new',
      joiningDate: cloned.joiningDate || todayLocalIso(),
      pendingFromMonth:
        cloned.pendingFromMonth || monthFromIsoDate(cloned.joiningDate || todayLocalIso()),
      guardianPhones: normalizedPhones,
      guardianPhone: normalizedPhones[0] || cloned.guardianPhone,
    };
    editingStudentBaseRef.current = {
      id: s.id,
      baseAuthoritativeJson: JSON.stringify(s),
      baseDraftJson: JSON.stringify(draft),
    };
    setEditingStudent(draft);
  };

  React.useEffect(() => {
    const base = editingStudentBaseRef.current;
    if (!editingStudent || !base || base.id !== editingStudent.id) return;
    const authoritative = students.find((s) => s.id === editingStudent.id) ?? null;
    const action = reconcileEditingDraft({
      authoritative,
      draft: editingStudent,
      baseAuthoritativeJson: base.baseAuthoritativeJson,
      baseDraftJson: base.baseDraftJson,
    });
    if (action === 'close-deleted') {
      closeEditStudent();
      setStuFeedbackTone('err');
      setStuFeedback('This student was removed in another session, so the edit dialog was closed.');
    } else if (action === 'refresh' && authoritative) {
      if (Object.keys(editNumericDrafts).length === 0 && !editNewPhoneInput.trim()) {
        openEditStudent(authoritative);
      } else if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setEditStudentStaleNotice(
          'This student was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.',
        );
      }
    } else if (action === 'keep-dirty-changed' && authoritative) {
      if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setEditStudentStaleNotice(
          'This student was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.',
        );
      }
    }
    // closeEditStudent/openEditStudent are stable enough for this guard;
    // re-running on draft/aux changes is intentional (dirty detection).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, editingStudent, editNumericDrafts, editNewPhoneInput]);

  const closeEditAdm = () => {
    editingAdmBaseRef.current = null;
    setEditAdmStaleNotice(null);
    setEditingAdm(null);
  };

  const openEditAdm = (a: AdmissionRecord) => {
    setEditAdmStaleNotice(null);
    editingAdmBaseRef.current = {
      id: a.id,
      baseAuthoritativeJson: JSON.stringify(a),
      baseDraftJson: JSON.stringify(a),
    };
    setEditingAdm({ ...a });
  };

  React.useEffect(() => {
    const base = editingAdmBaseRef.current;
    if (!editingAdm || !base || base.id !== editingAdm.id) return;
    const authoritative = admissions.find((a) => a.id === editingAdm.id) ?? null;
    const action = reconcileEditingDraft({
      authoritative,
      draft: editingAdm,
      baseAuthoritativeJson: base.baseAuthoritativeJson,
      baseDraftJson: base.baseDraftJson,
    });
    if (action === 'close-deleted') {
      closeEditAdm();
      setAdmFeedback('This enquiry was removed in another session, so the edit dialog was closed.');
    } else if (action === 'refresh' && authoritative) {
      openEditAdm(authoritative);
    } else if (action === 'keep-dirty-changed' && authoritative) {
      if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setEditAdmStaleNotice(
          'This enquiry was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.',
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admissions, editingAdm]);

  // Defaults chosen before hydration (empty classes/staff) must not stick
  // once the authoritative snapshot arrives, unless the user picked a value.
  React.useEffect(() => {
    if (classes.length > 0) {
      if (!stuClassTouchedRef.current && !classes.some((c) => c.name === stuClass)) {
        setStuClass(classes[0].name);
        setStuSection(classes[0].section || 'A');
      }
      if (!admClassTouchedRef.current && !classes.some((c) => c.name === admClass)) {
        setAdmClass(classes[0].name);
      }
      if (stuClassFilter !== 'all') {
        const labels = new Set(
          classes.flatMap((c) => [c.name, formatClassLabel(c.name, c.section, sectionsEnabled)]),
        );
        if (!labels.has(stuClassFilter)) setStuClassFilter('all');
      }
    }
    if (
      !editingClassId &&
      !clsTeacherTouchedRef.current &&
      teachers.length > 0 &&
      !teachers.some((t) => t.id === clsTeacherId)
    ) {
      setClsTeacherId(teachers[0].id);
    }
    if (staff.length > 0 && clsCoTeachers.length > 0) {
      const names = new Set(staff.map((s) => s.name));
      if (clsCoTeachers.some((name) => !names.has(name))) {
        setClsCoTeachers((prev) => prev.filter((name) => names.has(name)));
      }
    }
  }, [classes, staff, teachers, stuClass, admClass, stuClassFilter, sectionsEnabled, editingClassId, clsTeacherId, clsCoTeachers]);

  // A pending delete confirmation for a record another session removed
  // must not linger (or fire) after the snapshot update.
  React.useEffect(() => {
    if (!confirmDeleteKey) return;
    const [entity, id] = confirmDeleteKey.split(/:(.+)/);
    const exists =
      entity === 'stu'
        ? students.some((s) => s.id === id)
        : entity === 'adm'
          ? admissions.some((a) => a.id === id)
          : entity === 'cls'
            ? classes.some((c) => c.id === id)
            : entity === 'stf'
              ? staff.some((s) => s.id === id)
              : true;
    if (!exists) setConfirmDeleteKey(null);
  }, [confirmDeleteKey, students, admissions, classes, staff]);

  // Prefill Enrollment Billing monthly fee when the selected class/section
  // changes. Keyed by class identity, not the classes array: every snapshot
  // poll replaces that array, which used to overwrite a manually edited fee.
  const enrollFeeClassKeyRef = useRef<string | null>(null);
  React.useEffect(() => {
    const resolvedSection = sectionsEnabled ? stuSection : '';
    const key = `${stuClass}|${resolvedSection}`;
    if (enrollFeeClassKeyRef.current === key) return;
    const match = classes.find(
      (c) => c.name === stuClass && (!sectionsEnabled || c.section === resolvedSection)
    );
    if (match && typeof match.monthlyFee === 'number') {
      enrollFeeClassKeyRef.current = key;
      setEnrollMonthlyFeeRupees(String(match.monthlyFee));
    }
  }, [stuClass, stuSection, sectionsEnabled, classes]);

  const findDuplicateCardOwner = (
    codeOrUid: string,
    excludeStudentId?: string,
    excludeStaffId?: string
  ): string | null => {
    const cleanUpper = codeOrUid.trim().toUpperCase();
    const cleanUid = normalizeNfcUid(codeOrUid);
    if (!cleanUpper && !cleanUid) return null;
    const stuHit = students.find(
      (s) =>
        s.id !== excludeStudentId &&
        ((cleanUpper && s.cardCode?.trim().toUpperCase() === cleanUpper) ||
          (cleanUid.length >= 4 && normalizeNfcUid(s.cardUid) === cleanUid) ||
          (cleanUid.length >= 4 && normalizeNfcUid(s.cardCode) === cleanUid))
    );
    if (stuHit) return `${stuHit.name} (${stuHit.loginId})`;
    const stfHit = staff.find(
      (st) =>
        st.id !== excludeStaffId &&
        ((cleanUpper && st.cardCode?.trim().toUpperCase() === cleanUpper) ||
          (cleanUid.length >= 4 && normalizeNfcUid(st.cardUid) === cleanUid) ||
          (cleanUid.length >= 4 && normalizeNfcUid(st.cardCode) === cleanUid))
    );
    if (stfHit) return `${stfHit.name} (Staff ${stfHit.loginId})`;
    return null;
  };

  const applyScannedNfc = (target: 'add' | 'edit', serialHex: string, cardLabel?: string) => {
    const normalizedUid = normalizeNfcUid(serialHex);
    const normalizedCode = (cardLabel || normalizedUid).trim().toUpperCase();
    if (target === 'add') {
      setStuCardUid(normalizedUid);
      setStuCard(normalizedCode);
      setStuCardStatus('active');
    } else if (editingStudent) {
      setEditingStudent({
        ...editingStudent,
        cardUid: normalizedUid,
        cardCode: normalizedCode,
        cardStatus: 'active',
      });
    }
    const dup = findDuplicateCardOwner(normalizedUid, target === 'edit' ? editingStudent?.id : undefined);
    setNfcStatusMsg(
      dup
        ? `Scanned UID ${normalizedUid} — WARNING: already mapped to ${dup}`
        : `Mapped NFC UID ${normalizedUid}`
    );
  };

  const handleScanWebNfc = async (target: 'add' | 'edit') => {
    setNfcStatusMsg(null);
    const w = typeof window !== 'undefined' ? (window as unknown as { NDEFReader?: new () => { scan: () => Promise<void>; onreading: ((e: { serialNumber?: string }) => void) | null } }) : null;
    if (!w?.NDEFReader) {
      setNfcStatusMsg('Web NFC needs Chrome on Android. Use the Android app, "Use Last Scanned", or enter the UUID manually.');
      return;
    }
    try {
      setNfcScanningFor(target);
      setNfcStatusMsg('Hold NFC card near the back of your phone...');
      const reader = new w.NDEFReader();
      await reader.scan();
      reader.onreading = (event) => {
        const serial = normalizeNfcUid(event.serialNumber || '');
        if (serial) {
          applyScannedNfc(target, serial, `NTAG-${serial.slice(-8)}`);
        } else {
          setNfcStatusMsg('Card tapped, but no serial UID returned.');
        }
        setNfcScanningFor(null);
      };
    } catch (err) {
      setNfcScanningFor(null);
      setNfcStatusMsg(err instanceof Error ? err.message : 'Unable to start NFC scan.');
    }
  };

  const handleUseLastScanned = (target: 'add' | 'edit') => {
    const latest = attendanceEvents.find((e) => Boolean(e.cardCode?.trim()));
    if (!latest) {
      setNfcStatusMsg('No recent NFC card scans found in attendance logs yet.');
      return;
    }
    applyScannedNfc(target, latest.cardCode, latest.cardCode);
  };

  const handleOpenAdmissionDoc = async (documentKey: string) => {
    setAdmDocError(null);
    setOpeningDocKey(documentKey);
    try {
      const res = await getPresignedDownloadUrl(documentKey);
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setAdmDocError(err instanceof Error ? err.message : 'Could not open admission document.');
    } finally {
      setOpeningDocKey(null);
    }
  };

  // Computed class student counts dynamically from real students list
  const getClassStudentCount = (cls: SchoolClass) =>
    students.filter((s) => s.className === cls.name && (!sectionsEnabled || s.section === cls.section)).length;

  const filteredStudents = useMemo(() => {
    const q = stuSearch.trim().toLowerCase();
    return students.filter((s) => {
      const matchClass =
        stuClassFilter === 'all' ||
        formatClassLabel(s.className, s.section, sectionsEnabled) === stuClassFilter ||
        s.className === stuClassFilter;
      const matchStatus = stuStatusFilter === 'all' || s.status === stuStatusFilter;
      const stream = normalizeEnrollmentType(s.enrollmentType);
      const matchStream = !settings.hasCoaching || stuStreamFilter === 'all' || stream === stuStreamFilter;
      const matchQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.loginId.toLowerCase().includes(q) ||
        (s.rollNo || '').toLowerCase().includes(q) ||
        s.cardCode.toLowerCase().includes(q) ||
        s.guardianName.toLowerCase().includes(q);
      return matchClass && matchStatus && matchStream && matchQuery;
    });
  }, [students, stuSearch, stuClassFilter, stuStatusFilter, stuStreamFilter, settings.hasCoaching, sectionsEnabled]);

  const filteredAdmissions = useMemo(() => {
    const q = admSearch.trim().toLowerCase();
    return admissions.filter((a) => {
      const matchStatus = admStatusFilter === 'all' || a.status === admStatusFilter;
      const matchQ =
        !q ||
        a.applicantName.toLowerCase().includes(q) ||
        a.guardianName.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.targetClass.toLowerCase().includes(q);
      return matchStatus && matchQ;
    });
  }, [admissions, admSearch, admStatusFilter]);

  const admissionsPagination = useClientPagination(
    filteredAdmissions,
    10,
    `${admSearch}|${admStatusFilter}`
  );

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stuName.trim() || !stuGuardian.trim() || isSavingStudent) return;
    const normalizedUid = normalizeNfcUid(stuCardUid);
    const dupCheck =
      findDuplicateCardOwner(normalizedUid) || findDuplicateCardOwner(stuCard);
    if (dupCheck) {
      setStuFeedbackTone('err');
      setStuFeedback(`Cannot assign duplicate NFC card: already mapped to ${dupCheck}.`);
      return;
    }
    const customId = stuLoginOverride.trim();
    if (customId) {
      const dupLogin = students.find((s) => s.loginId.trim().toLowerCase() === customId.toLowerCase());
      if (dupLogin) {
        setStuFeedbackTone('err');
        setStuFeedback(`Student ID "${customId}" is already assigned to ${dupLogin.name}. Please choose a unique ID.`);
        return;
      }
    }
    if (stuGuardianEmail.trim() && !isValidGuardianEmail(stuGuardianEmail)) {
      setStuEmailErr('Enter a valid guardian email address or leave blank.');
      setStuFeedbackTone('err');
      setStuFeedback('Please enter a valid guardian email address.');
      return;
    }
    setStuEmailErr(null);
    if (stuPhone.trim() && !isValidGuardianPhone(stuPhone)) {
      setStuPhoneErr('Primary guardian mobile number must be 7–15 digits.');
      setStuFeedbackTone('err');
      setStuFeedback('Please enter a valid primary guardian mobile number.');
      return;
    }
    setStuPhoneErr(null);
    const parsedOpeningRupees = Number(enrollOpeningBalanceRupees || 0);
    if (enrollFeeEnabled && (!Number.isFinite(parsedOpeningRupees) || parsedOpeningRupees < 0)) {
      setStuFeedbackTone('err');
      setStuFeedback('Lump-sum / opening balance must be a non-negative amount.');
      return;
    }
    const parsedMonthlyRupeesCheck = Number(enrollMonthlyFeeRupees || 0);
    if (enrollFeeEnabled && (!Number.isFinite(parsedMonthlyRupeesCheck) || parsedMonthlyRupeesCheck < 0)) {
      setStuFeedbackTone('err');
      setStuFeedback('Monthly fee must be a non-negative amount.');
      return;
    }
    setIsSavingStudent(true);
    setStuFeedback(null);
    try {
      const resolvedStream: 'school' | 'coaching' = settings.hasCoaching ? stuEnrollmentType : 'school';
      const loginId = customId || (await onAllocateStudentId(resolvedStream));
      const resolvedSection = sectionsEnabled ? stuSection : '';
      const classCount = students.filter(
        (s) => s.className === stuClass && (!sectionsEnabled || s.section === resolvedSection)
      ).length;
      const clsMatch = classes.find(
        (c) => c.name === stuClass && (!sectionsEnabled || c.section === resolvedSection)
      );
      const parsedMonthlyFeeRupees = Number(enrollMonthlyFeeRupees);
      const effectiveMonthlyFeeRupees =
        enrollFeeEnabled && Number.isFinite(parsedMonthlyFeeRupees) && parsedMonthlyFeeRupees >= 0
          ? parsedMonthlyFeeRupees
          : clsMatch?.monthlyFee ?? 3000;
      const effectiveOpeningBalanceRupees =
        enrollFeeEnabled && Number.isFinite(parsedOpeningRupees) && parsedOpeningRupees > 0
          ? parsedOpeningRupees
          : 0;
      const effectivePendingFromMonth =
        enrollAdmissionType === 'old' && /^\d{4}-\d{2}$/.test(enrollPendingFromMonth)
          ? enrollPendingFromMonth
          : monthFromIsoDate(enrollDate);
      const combinedPhones = dedupeGuardianPhones([
        ...(stuPhone.trim() ? [stuPhone.trim()] : []),
        ...stuExtraPhones,
      ]);
      const primaryGuardianPhone = combinedPhones[0] || '+91 98000 00000';
      const resolvedEmail = stuGuardianEmail.trim() || undefined;
      const resolvedCard =
        stuCard.trim().toUpperCase() ||
        (normalizedUid
          ? `NTAG-${normalizedUid.slice(-8)}`
          : `NTAG-${Math.floor(1000 + Math.random() * 8999)}-${Math.floor(1000 + Math.random() * 8999)}`);
      const rec: StudentRecord = {
        id: newRecordId('stu'),
        schoolId: settings.schoolId,
        loginId,
        name: stuName.trim(),
        className: stuClass,
        section: resolvedSection,
        rollNo: stuRollNo.trim() || String(classCount + 1).padStart(2, '0'),
        enrollmentType: resolvedStream,
        admissionType: enrollAdmissionType,
        joiningDate: enrollDate,
        pendingFromMonth: effectivePendingFromMonth,
        openingBalancePaise: rupeesToPaise(effectiveOpeningBalanceRupees),
        dateOfBirth: stuDob.trim() || undefined,
        address: stuAddress.trim() || undefined,
        cardCode: resolvedCard,
        cardUid: normalizedUid || undefined,
        cardStatus: normalizedUid || stuCard.trim() ? stuCardStatus : 'unassigned',
        photoUrl: stuPhotoUrl && !stuPhotoUrl.startsWith('blob:') ? stuPhotoUrl : undefined,
        photoR2Key: stuPhotoR2Key || undefined,
        guardianName: stuGuardian.trim(),
        guardianPhone: primaryGuardianPhone,
        guardianPhones: combinedPhones,
        guardianEmail: resolvedEmail,
        parentalConsent: false,
        status: 'active',
        feeDue: effectiveMonthlyFeeRupees + effectiveOpeningBalanceRupees,
        attendancePct: 100,
        lastRemarks: 'New enrolment record created.',
        achievements: [],
        marks: [
          { subject: 'Mathematics', score: 0, maxScore: 100, grade: '-' },
          { subject: 'Science', score: 0, maxScore: 100, grade: '-' },
        ],
        mustChangePassword: true,
      };
      onAddStudents([rec]);
      onAddAudit(
        'ADD_STUDENT',
        'student',
        rec.loginId,
        `Enrolled ${rec.name} (${enrollAdmissionType === 'old' ? 'Old' : 'New'} · ${resolvedStream}) in ${formatClassLabel(rec.className, rec.section, sectionsEnabled)}${rec.cardUid ? ` · NFC UID ${rec.cardUid}` : ''}`
      );
      let billingNote = '';
      let billingFailed = false;
      if (enrollFeeEnabled && (effectiveMonthlyFeeRupees > 0 || effectiveOpeningBalanceRupees > 0)) {
        try {
          const token = await auth.currentUser?.getIdToken?.().catch(() => undefined);
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) headers.Authorization = `Bearer ${token}`;
          const feeRes = await fetch('/api/fees/admin/enroll', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify({
              schoolId: settings.schoolId,
              studentId: rec.id,
              studentName: rec.name,
              className: rec.className,
              section: rec.section || undefined,
              admissionType: enrollAdmissionType,
              joiningDate: enrollDate,
              enrollmentDate: enrollDate,
              pendingFromMonth: effectivePendingFromMonth,
              monthlyFeePaise: rupeesToPaise(effectiveMonthlyFeeRupees),
              openingBalancePaise: rupeesToPaise(effectiveOpeningBalanceRupees),
              initialPaymentStatus: enrollInitialNote.trim() ? 'pending_note' : 'unpaid',
              notes: enrollInitialNote.trim() || undefined,
            }),
          });
          if (feeRes.ok) {
            const parts: string[] = [];
            if (effectiveMonthlyFeeRupees > 0) parts.push(`₹${effectiveMonthlyFeeRupees}/mo from ${effectivePendingFromMonth}`);
            if (effectiveOpeningBalanceRupees > 0) parts.push(`Opening ₹${effectiveOpeningBalanceRupees}`);
            billingNote = ` · Fee enrolled (${parts.join(' + ')})`;
          } else {
            const errJson = (await feeRes.json().catch(() => ({}))) as { error?: string };
            billingFailed = true;
            billingNote = ` · Fee enrollment failed: ${errJson.error || `HTTP ${feeRes.status}`}. Retry from Billing → Student Billing Overview.`;
          }
        } catch (feeErr) {
          billingFailed = true;
          billingNote = ` · Fee enrollment failed: ${feeErr instanceof Error ? feeErr.message : 'billing API unreachable'}.`;
        }
      }
      setStuFeedbackTone(billingFailed ? 'err' : 'ok');
      setStuFeedback(`Enrolled ${rec.name} (${enrollAdmissionType === 'old' ? 'Old Student' : 'New Student'} · ${resolvedStream === 'coaching' ? 'Coaching' : 'School'}) · Login ID: ${rec.loginId} · Roll #${rec.rollNo}${rec.cardUid ? ` · NFC UID: ${rec.cardUid}` : ''}${billingNote} · Default Password: password (must change on first login)`);
      setStuName('');
      setStuLoginOverride('');
      setStuRollNo('');
      setStuDob('');
      setStuAddress('');
      setStuCard('');
      setStuCardUid('');
      setStuCardStatus('active');
      setStuPhotoUrl('');
      setStuPhotoR2Key('');
      setStuGuardian('');
      setStuPhone('');
      setStuExtraPhones([]);
      setStuNewPhoneInput('');
      setStuPhoneErr(null);
      setStuGuardianEmail('');
      setStuEmailErr(null);
      setEnrollAdmissionType('new');
      setEnrollOpeningBalanceRupees('0');
      setEnrollInitialNote('');
      setNfcStatusMsg(null);
    } catch (err) {
      setStuFeedbackTone('err');
      setStuFeedback(err instanceof Error ? err.message : 'Unable to enrol student. Entered values were preserved.');
    } finally {
      setIsSavingStudent(false);
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { rows, errors } = parseStudentCsvImport(text, {
        existingStudents: students,
        existingStaffCardCodes: staff.map((s) => s.cardCode || ''),
        classes,
        sectionsEnabled,
      });
      if (errors.length > 0) {
        setStuFeedbackTone('err');
        setStuFeedback(
          `CSV import aborted (no IDs consumed): ${errors.slice(0, 3).join(' ')}${errors.length > 3 ? ` (+${errors.length - 3} more)` : ''}`
        );
        return;
      }
      if (rows.length === 0) {
        setStuFeedbackTone('err');
        setStuFeedback(`No valid rows found. Columns: ${STUDENT_CSV_COLUMNS_HINT}`);
        return;
      }
      // Allocate IDs only after every row validated. Records are built once
      // with their allocated IDs, then saved in chunks; a retry of the same
      // file reuses explicit LoginIds and upserts by record ID.
      const parsed: StudentRecord[] = [];
      for (const row of rows) {
        const loginId = row.explicitLoginId || (await onAllocateStudentId());
        parsed.push({
          id: newRecordId('stu-imp'),
          schoolId: settings.schoolId,
          loginId,
          name: row.name,
          className: row.className,
          section: row.section,
          rollNo: row.rollNo,
          cardCode: row.cardCode,
          guardianName: row.guardianName,
          guardianPhone: row.phone,
          parentalConsent: false,
          status: 'active',
          feeDue: row.feeDue,
          attendancePct: 100,
          lastRemarks: 'Imported from CSV/Excel sheet.',
          achievements: [],
          marks: [],
        });
      }
      for (let i = 0; i < parsed.length; i += 50) {
        onAddStudents(parsed.slice(i, i + 50));
      }
      onAddAudit('BULK_IMPORT_STUDENTS', 'student', 'csv', `Imported ${parsed.length} student records using ID sequence`);
      setStuFeedbackTone('ok');
      setStuFeedback(
        `Imported ${parsed.length} student(s) from ${file.name}. ${STUDENT_CSV_IMPORT_NOTE}`
      );
    } catch (err) {
      setStuFeedbackTone('err');
      setStuFeedback(err instanceof Error ? err.message : 'Failed to import CSV.');
    } finally {
      e.target.value = '';
    }
  };

  const resetClassForm = () => {
    setEditingClassId(null);
    setClsName('');
    setClsSection('A');
    setClsCap('');
    setClsFee('3000');
    setClsTeacherId(teachers[0]?.id || '');
    setClsCoTeachers([]);
  };

  const startEditClass = (cls: SchoolClass) => {
    setEditingClassId(cls.id);
    setClsName(cls.name);
    setClsSection(cls.section);
    setClsCap(cls.capacity === null ? '' : String(cls.capacity));
    setClsFee(String(cls.monthlyFee));
    const matchedTeacher = staff.find((s) => s.id === cls.classTeacherId || s.name === cls.teacherName);
    setClsTeacherId(matchedTeacher?.id || '');
    setClsCoTeachers(cls.coTeachers || []);
  };

  const handleToggleSectionsEnabled = async (enabled: boolean) => {
    setSectionToggleSaving(true);
    try {
      await onSaveSettings({ ...settings, sectionsEnabled: enabled });
      onAddAudit(
        'UPDATE_SECTIONS_MODE',
        'settings',
        settings.schoolId,
        enabled ? 'Enabled sections for this school' : 'Disabled sections platform-wide for this school'
      );
      if (!enabled) {
        setClsSection('');
        setStuSection('');
        setStuClassFilter('all');
      } else if (!clsSection) {
        setClsSection('A');
      }
    } finally {
      setSectionToggleSaving(false);
    }
  };

  const handleSaveClass = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsName.trim()) return;
    const assignedTeacher = staff.find((s) => s.id === clsTeacherId);
    const teacherName = assignedTeacher?.name || 'Unassigned';
    const resolvedSection = sectionsEnabled ? (clsSection.trim() || 'A') : '';
    const classLabel = formatClassLabel(clsName.trim(), resolvedSection, sectionsEnabled);
    if (editingClassId) {
      const existing = classes.find((c) => c.id === editingClassId);
      if (!existing) {
        resetClassForm();
        return;
      }
      const updated: SchoolClass = {
        id: editingClassId,
        schoolId: existing?.schoolId || settings.schoolId,
        name: clsName.trim(),
        section: resolvedSection,
        capacity: clsCap.trim() ? Number(clsCap) : null,
        classTeacherId: assignedTeacher?.id,
        teacherName,
        coTeachers: clsCoTeachers,
        monthlyFee: Number(clsFee || 0),
        studentCount: students.filter(
          (s) => s.className === clsName.trim() && (!sectionsEnabled || s.section === resolvedSection)
        ).length,
      };
      onUpdateClass(updated);
      onAddAudit('UPDATE_CLASS', 'class', classLabel, `Updated class manager to ${teacherName} (Co: ${clsCoTeachers.join(', ') || 'None'})`);
    } else {
      const rec: SchoolClass = {
        id: newRecordId('cls'),
        schoolId: settings.schoolId,
        name: clsName.trim(),
        section: resolvedSection,
        capacity: clsCap.trim() ? Number(clsCap) : null,
        classTeacherId: assignedTeacher?.id,
        teacherName,
        coTeachers: clsCoTeachers,
        monthlyFee: Number(clsFee || 0),
        studentCount: 0,
      };
      onAddClass(rec);
      onAddAudit('ADD_CLASS', 'class', classLabel, `Created class managed by ${teacherName}`);
    }
    resetClassForm();
  };

  const resetStaffForm = () => {
    setEditingStaffId(null);
    setStName('');
    setStLoginId('');
    setStRole('teacher');
    setStDept('');
    setStCard('');
    setStCardUid('');
    setStEmail('');
    setStPhone('');
    setStSalary('35000');
    setStLeaveBal('12');
    setStClasses([]);
    setStSubjects([]);
    setStCustomSubject('');
    setStModules(['attendance', 'academics', 'notices']);
    setStPhotoUrl('');
    setStPhotoR2Key('');
    setStaffFormError(null);
  };

  const startEditStaff = (st: StaffRecord) => {
    setEditingStaffId(st.id);
    setStName(st.name);
    setStLoginId(st.loginId);
    setStRole(st.role);
    setStDept(st.department);
    setStCard(st.cardCode);
    setStCardUid(st.cardUid || '');
    setStEmail(st.email || '');
    setStPhone(st.phone);
    setStSalary(String(st.salary));
    setStLeaveBal(String(st.leaveBalance));
    setStClasses(st.assignedClasses || []);
    setStSubjects(st.assignedSubjects || []);
    setStCustomSubject('');
    setStModules(st.modules || []);
    setStPhotoUrl(st.photoUrl || '');
    setStPhotoR2Key(st.photoR2Key || '');
  };

  // Inline class/staff edit forms hold field copies keyed by editing id.
  // If another session deletes the record, reset instead of resurrecting
  // it on save. (Authoritative edits to a still-existing record keep the
  // user's draft; there is no safe field-level merge for these forms.)
  React.useEffect(() => {
    if (editingClassId && !classes.some((c) => c.id === editingClassId)) {
      resetClassForm();
    }
    if (editingStaffId && !staff.some((s) => s.id === editingStaffId)) {
      resetStaffForm();
      setStaffFormError('This staff member was removed in another session, so the edit form was reset.');
    }
    // resetClassForm/resetStaffForm read current teachers/staff by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classes, staff, editingClassId, editingStaffId]);

  const handleSaveStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stName.trim()) return;
    setStaffFormError(null);
    const normalizedUid = normalizeNfcUid(stCardUid);
    const dupOwner =
      (normalizedUid ? findDuplicateCardOwner(normalizedUid, undefined, editingStaffId || undefined) : null) ||
      (stCard.trim() ? findDuplicateCardOwner(stCard, undefined, editingStaffId || undefined) : null);
    if (dupOwner) {
      setStaffFormError(`Cannot assign duplicate NFC card: already mapped to ${dupOwner}.`);
      return;
    }
    const prefix = stRole === 'teacher' ? 'TCH' : 'OFC';
    const existing = editingStaffId ? staff.find((s) => s.id === editingStaffId) : null;
    if (editingStaffId && !existing) {
      resetStaffForm();
      setStaffFormError('This staff member was removed in another session, so these edits were not saved.');
      return;
    }
    const record: StaffRecord = {
      id: editingStaffId || newRecordId('stf'),
      schoolId: settings.schoolId,
      loginId: stLoginId.trim() || `${prefix}-2026-${String(staff.length + 1).padStart(2, '0')}`,
      name: stName.trim(),
      email: stEmail.trim() || undefined,
      role: stRole,
      department: stDept.trim() || (stRole === 'teacher' ? 'Academics' : 'Administration'),
      cardCode: stCard.trim().toUpperCase() || `NTAG-${prefix}-${Math.floor(1000 + Math.random() * 8999)}`,
      cardUid: normalizedUid || undefined,
      phone: stPhone.trim(),
      salary: Number(stSalary || 0),
      leaveBalance: Number(stLeaveBal || 0),
      assignedClasses: stClasses,
      assignedSubjects: stSubjects,
      modules: stModules,
      leaveRequests: existing?.leaveRequests || [],
      photoUrl: stPhotoUrl.trim() && !stPhotoUrl.trim().startsWith('blob:') ? stPhotoUrl.trim() : undefined,
      photoR2Key: stPhotoR2Key.trim() || undefined,
    };
    if (editingStaffId) {
      onUpdateStaff(record);
      onAddAudit('UPDATE_STAFF', 'staff', record.loginId, `Updated ${record.name} (${record.role}, Subjects: ${record.assignedSubjects?.join(', ') || 'None'})`);
    } else {
      onAddStaff(record);
      onAddAudit('ADD_STAFF', 'staff', record.loginId, `Added ${record.name} (${record.role}, Subjects: ${record.assignedSubjects?.join(', ') || 'None'})`);
    }
    resetStaffForm();
  };

  const handleAddAdmission = (e: React.FormEvent) => {
    e.preventDefault();
    if (!admApplicant.trim() || !admGuardian.trim()) return;
    const rec: AdmissionRecord = {
      id: newRecordId('adm'),
      schoolId: settings.schoolId,
      applicantName: admApplicant.trim(),
      targetClass: admClass,
      guardianName: admGuardian.trim(),
      phone: admPhone.trim() || '+91 98000 00000',
      email: admEmail.trim(),
      notes: admNotes.trim(),
      status: 'pending',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    onAddAdmission(rec);
    onAddAudit('ADD_ADMISSION', 'admission', rec.id, `Walk-in enquiry for ${rec.applicantName} (${rec.targetClass})`);
    setAdmApplicant('');
    setAdmGuardian('');
    setAdmPhone('');
    setAdmEmail('');
    setAdmNotes('');
    setAdmFeedback(`Saved enquiry for ${rec.applicantName}.`);
  };

  const handleAddMarkToEditing = () => {
    if (!editingStudent || !newMarkSubject.trim()) return;
    const score = parseOptionalNumber(newMarkScore);
    const maxScore = parseOptionalNumber(newMarkMax);
    if (score === null || maxScore === null || score < 0 || maxScore <= 0 || score > maxScore) {
      setEditStudentErr('Enter both score and maximum score. Score cannot be more than the maximum; enter 0 only for a real zero score.');
      return;
    }
    setEditStudentErr(null);
    const grade = calculateGrade(score, maxScore);
    setEditingStudent({
      ...editingStudent,
      marks: [
        ...editingStudent.marks,
        {
          subject: newMarkSubject.trim(),
          examName: newMarkExam.trim() || undefined,
          score,
          maxScore,
          grade,
          updatedAt: new Date().toISOString().slice(0, 10),
        },
      ],
    });
    setNewMarkSubject('');
    setNewMarkScore('');
    setNewMarkMax('');
  };

  const handleAddAchievementToEditing = () => {
    if (!editingStudent || !newAchievement.trim()) return;
    setEditingStudent({
      ...editingStudent,
      achievements: [...editingStudent.achievements, newAchievement.trim()],
    });
    setNewAchievement('');
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Users}
        title="People, Admissions & Classes"
        subtitle="Complete A-to-Z CRUD with Admin-controlled Student ID sequence, class manager assignments, marks, staff leave & payslips."
        className="no-print"
        actions={
          <SlidingTabPill<'students' | 'admissions' | 'classes' | 'staff'>
            items={(['students', 'admissions', 'classes', 'staff'] as const).map((t) => {
              const pendingAdm = t === 'admissions' ? admissions.filter((a) => a.status === 'pending').length : 0;
              return {
                value: t,
                label: t.charAt(0).toUpperCase() + t.slice(1),
                badge:
                  pendingAdm > 0 ? (
                    <span
                      className={`ml-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        subTab === t ? 'bg-amber-400 text-[#0F2942]' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {pendingAdm}
                    </span>
                  ) : undefined,
              };
            })}
            value={subTab}
            onChange={setSubTab}
            ariaLabel="People and admissions sections"
            size="sm"
            className="max-w-full overflow-x-auto overscroll-x-contain border border-slate-200/90 bg-slate-100/90"
            tabClassName="shrink-0"
            activeTabClassName="text-white"
            inactiveTabClassName="text-slate-600 hover:text-[#0F2942]"
            pillClassName="bg-[#0F2942] shadow-sm"
          />
        }
      />

      {/* STUDENTS TAB */}
      {subTab === 'students' && (
        <div className="space-y-5">
          {/* Admin Student ID Sequence Configurator */}
          <form
            onSubmit={handleSaveIdRule}
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 no-print"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Hash className="h-4 w-4 text-[#0F2942]" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0F2942]">
                  Admin Student ID Sequence
                </h3>
              </div>
              <span className="rounded-md bg-white border border-slate-200 px-2.5 py-1 text-xs font-mono text-[#0F2942]">
                Next Auto ID: <strong>{livePreviewId}</strong>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
              <div>
                <label htmlFor="seq-prefix" className="block text-[11px] font-medium text-slate-600">Prefix / Words</label>
                <input
                  id="seq-prefix"
                  value={seqPrefix}
                  onChange={(e) => setSeqPrefix(e.target.value)}
                  placeholder="SS-2026-"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="seq-next" className="block text-[11px] font-medium text-slate-600">Next Number</label>
                <PremiumNumberInput
                  id="seq-next"
                  min={1}
                  value={seqNext}
                  onChange={(e) => setSeqNext(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="seq-pad" className="block text-[11px] font-medium text-slate-600">Zero Padding</label>
                <PremiumNumberInput
                  id="seq-pad"
                  min={0}
                  max={8}
                  value={seqPad}
                  onChange={(e) => setSeqPad(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="seq-suffix" className="block text-[11px] font-medium text-slate-600">Suffix (Optional)</label>
                <input
                  id="seq-suffix"
                  value={seqSuffix}
                  onChange={(e) => setSeqSuffix(e.target.value)}
                  placeholder="-A"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isSavingIdRule}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                >
                  {isSavingIdRule && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  {isSavingIdRule ? 'Saving...' : 'Save ID Rule'}
                </button>
              </div>
            </div>
            {seqSavedMsg && <p role="status" aria-live="polite" className="anim-pulse-confirm mt-2 text-xs font-medium text-emerald-700">{seqSavedMsg}</p>}
          </form>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="@container min-w-0 space-y-4 no-print xl:col-span-7">
              <form onSubmit={handleAddStudent} className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 space-y-3 sm:p-5">
                <div className="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
                  <h3 className="min-w-0 text-sm font-semibold text-[#0F2942] [overflow-wrap:anywhere]">Enrol Student or Import CSV/Excel</h3>
                  <label className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-[#0F2942] focus-within:ring-2 focus-within:ring-[#0F2942]/30">
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Import CSV
                    <input type="file" accept=".csv,.txt" className="sr-only" onChange={handleCsvImport} />
                  </label>
                </div>
                <div className="space-y-3">
                  <UnifiedFileUploader
                    folder="students"
                    schoolId={settings.schoolId}
                    cropPreset="portrait"
                    allowCamera
                    cameraFacing="user"
                    deleteRemoteOnRemove
                    schoolLogoUrl={settings.schoolLogoUrl}
                    schoolName={settings.schoolName}
                    label="Passport Photo (3:4)"
                    hint="Drag & drop, browse, or capture student portrait photo"
                    value={
                      stuPhotoUrl
                        ? {
                            key: stuPhotoR2Key || 'student-photo-preview',
                            url: stuPhotoUrl,
                            name: stuName.trim() ? `${stuName.trim()} Photo` : 'Student Photo',
                            contentType: 'image/webp',
                            size: 1,
                            mode: stuPhotoR2Key && !stuPhotoUrl.startsWith('blob:') ? 'cloudflare-r2' : 'prototype-local',
                          }
                        : null
                    }
                    onUploaded={(asset) => {
                      const single = Array.isArray(asset) ? asset[0] : asset;
                      if (single) {
                        setStuPhotoUrl(single.url);
                        setStuPhotoR2Key(single.key);
                        setNfcStatusMsg('Passport photo cropped (3:4) and ready to save.');
                      }
                    }}
                    onRemove={() => {
                      setStuPhotoUrl('');
                      setStuPhotoR2Key('');
                    }}
                  />

                  <div className="grid grid-cols-1 gap-3 @min-[30rem]:grid-cols-2 @min-[44rem]:grid-cols-3">
                    <input
                      required
                      aria-label="Student Full Name"
                      value={stuName}
                      onChange={(e) => setStuName(e.target.value)}
                      placeholder="Student Name *"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-xs @min-[30rem]:col-span-2 @min-[44rem]:col-span-1"
                    />
                    <select
                      aria-label="Student Class"
                      value={stuClass}
                      onChange={(e) => {
                        const nextClass = e.target.value;
                        stuClassTouchedRef.current = true;
                        setStuClass(nextClass);
                        const secs = getSectionOptionsForClass(nextClass);
                        if (!secs.includes(stuSection)) setStuSection(secs[0] || 'A');
                      }}
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {classNameOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                    {sectionsEnabled && (
                      <select
                        aria-label="Student Section"
                        value={stuSection}
                        onChange={(e) => setStuSection(e.target.value)}
                        className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        {getSectionOptionsForClass(stuClass).map((sec) => (
                          <option key={sec} value={sec}>Section {sec}</option>
                        ))}
                      </select>
                    )}
                    <input
                      required
                      aria-label="Parent or Guardian Name"
                      value={stuGuardian}
                      onChange={(e) => setStuGuardian(e.target.value)}
                      placeholder="Parent / Guardian *"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      aria-label="Primary Guardian Mobile Number"
                      value={stuPhone}
                      onChange={(e) => {
                        setStuPhone(e.target.value);
                        if (stuPhoneErr) setStuPhoneErr(null);
                      }}
                      placeholder="Primary Mobile"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                    <select
                      aria-label="NFC Card Status"
                      value={stuCardStatus}
                      onChange={(e) => setStuCardStatus(e.target.value as 'active' | 'unassigned' | 'revoked')}
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="active">Card Active</option>
                      <option value="unassigned">Card Unassigned</option>
                      <option value="revoked">Card Revoked</option>
                    </select>
                    {settings.hasCoaching && (
                      <select
                        value={stuEnrollmentType}
                        onChange={(e) => setStuEnrollmentType(e.target.value as 'school' | 'coaching')}
                        aria-label="Enrollment type"
                        className="min-h-[44px] w-full min-w-0 rounded-md border border-indigo-300 bg-indigo-50/70 px-3 py-2 text-xs font-medium text-indigo-950"
                      >
                        <option value="school">School Student</option>
                        <option value="coaching">Coaching Student</option>
                      </select>
                    )}
                    <input
                      aria-label="Custom Roll Number"
                      value={stuRollNo}
                      onChange={(e) => setStuRollNo(e.target.value)}
                      placeholder="Custom Roll No (optional)"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                    <PremiumDateInput
                      value={stuDob}
                      onChange={(e) => setStuDob(e.target.value)}
                      aria-label="Date of Birth"
                      title="Date of Birth"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      aria-label="Student Residential Address"
                      value={stuAddress}
                      onChange={(e) => setStuAddress(e.target.value)}
                      placeholder="Student Address"
                      className={`${settings.hasCoaching ? '@min-[30rem]:col-span-2 @min-[44rem]:col-span-3' : '@min-[30rem]:col-span-2 @min-[44rem]:col-span-1'} min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-xs`}
                    />
                  </div>
                </div>

                {/* NFC Registration Strip */}
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F2942]">
                      <Nfc className="h-3.5 w-3.5" />
                      Register NFC Card / Tap UUID
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleScanWebNfc('add')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded border border-[#0F2942] bg-[#0F2942] px-3 py-2 text-[11px] font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
                      >
                        <Nfc className="h-3 w-3" />
                        {nfcScanningFor === 'add' ? 'Tap card now…' : 'Tap NFC Card'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUseLastScanned('add')}
                        className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded border border-slate-300 bg-white px-3 py-2 text-[11px] text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Use Last Scanned
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 @min-[42rem]:grid-cols-2">
                    <input
                      aria-label="NFC Card Label or Code"
                      value={stuCard}
                      onChange={(e) => setStuCard(e.target.value)}
                      placeholder="Card Label / Code (e.g. NTAG-001)"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                    <input
                      aria-label="Hardware NFC UUID"
                      value={stuCardUid}
                      onChange={(e) => setStuCardUid(e.target.value)}
                      placeholder="Hardware NFC UUID (auto-filled on tap)"
                      className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  {(findDuplicateCardOwner(stuCardUid) || findDuplicateCardOwner(stuCard)) && (
                    <p role="alert" className="flex items-center gap-1.5 text-[11px] text-rose-700">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Duplicate card detected: already mapped to{' '}
                      <strong>{findDuplicateCardOwner(stuCardUid) || findDuplicateCardOwner(stuCard)}</strong>
                    </p>
                  )}
                  {nfcStatusMsg && <p role="status" aria-live="polite" className="text-[11px] text-[#0F2942]">{nfcStatusMsg}</p>}
                </div>

                {/* Multiple Contact Numbers & Guardian Email */}
                <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#0F2942]">
                      Guardian Contacts &amp; Email (Multiple Numbers Supported)
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Primary mobile mirrors to guardian phone for SMS/reminders
                    </span>
                  </div>
                  {(stuPhone.trim() || stuExtraPhones.length > 0) && (
                    <div className="flex flex-wrap gap-1.5">
                      {stuPhone.trim() && (
                        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#0F2942]/20 bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#0F2942] [overflow-wrap:anywhere]">
                          <span className="rounded bg-[#0F2942] px-1 py-0.5 font-sans text-[9px] font-semibold text-white">
                            Primary
                          </span>
                          {stuPhone.trim()}
                        </span>
                      )}
                      {stuExtraPhones.map((ph) => (
                        <span
                          key={ph}
                          className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-[11px] text-slate-700 [overflow-wrap:anywhere]"
                        >
                          {ph}
                          <button
                            type="button"
                            aria-label={`Remove phone ${ph}`}
                            onClick={() => setStuExtraPhones((prev) => prev.filter((p) => p !== ph))}
                            className="-mr-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 @min-[42rem]:grid-cols-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-col gap-1.5 min-[420px]:flex-row">
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          aria-label="Additional Guardian Contact Number"
                          value={stuNewPhoneInput}
                          onChange={(e) => {
                            setStuNewPhoneInput(e.target.value);
                            if (stuPhoneErr) setStuPhoneErr(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddStuExtraPhone();
                            }
                          }}
                          placeholder="+91 98765 43210 (alternate)"
                          className="min-h-[44px] w-full min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleAddStuExtraPhone}
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-[11px] font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          Add Phone
                        </button>
                      </div>
                      {stuPhoneErr && (
                        <p role="alert" className="text-[10px] font-medium text-rose-700">
                          {stuPhoneErr}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <input
                        type="email"
                        aria-label="Guardian Email (optional)"
                        value={stuGuardianEmail}
                        onChange={(e) => {
                          setStuGuardianEmail(e.target.value);
                          if (stuEmailErr) setStuEmailErr(null);
                        }}
                        placeholder="Guardian Email (optional, for fee reminders)"
                        className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      {stuEmailErr && (
                        <p role="alert" className="text-[10px] font-medium text-rose-700">
                          {stuEmailErr}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Joining & Fee Details Strip (New / Old Student + Monthly & Lump-Sum Opening Balance) */}
                <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex min-h-[44px] min-w-0 items-center gap-2 text-[11px] font-semibold text-[#0F2942] cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0"
                        checked={enrollFeeEnabled}
                        onChange={(e) => setEnrollFeeEnabled(e.target.checked)}
                      />
                      Joining &amp; Fee Details (optional)
                    </label>
                    {enrollFeeEnabled && enrollStartPeriodPreview && (
                      <span className="max-w-full rounded border border-emerald-200 bg-emerald-50 px-2 py-1 font-mono text-[10px] font-medium text-emerald-800 [overflow-wrap:anywhere]">
                        Pending from: {enrollStartPeriodPreview}{' '}
                        {enrollAdmissionType === 'new' ? '(Full joining month)' : '(Custom)'}
                      </span>
                    )}
                  </div>
                  {enrollFeeEnabled && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-medium text-slate-600">Admission Type:</span>
                        <div
                          role="group"
                          aria-label="Admission Type"
                          className="inline-flex max-w-full rounded-md border border-slate-300 bg-white p-0.5 text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => setEnrollAdmissionType('new')}
                            aria-pressed={enrollAdmissionType === 'new'}
                            className={`min-h-[44px] whitespace-nowrap rounded px-3 py-2 font-medium cursor-pointer transition-colors ${
                              enrollAdmissionType === 'new'
                                ? 'bg-[#0F2942] text-white'
                                : 'text-slate-600 hover:text-[#0F2942]'
                            }`}
                          >
                            New Student
                          </button>
                          <button
                            type="button"
                            onClick={() => setEnrollAdmissionType('old')}
                            aria-pressed={enrollAdmissionType === 'old'}
                            className={`min-h-[44px] whitespace-nowrap rounded px-3 py-2 font-medium cursor-pointer transition-colors ${
                              enrollAdmissionType === 'old'
                                ? 'bg-[#0F2942] text-white'
                                : 'text-slate-600 hover:text-[#0F2942]'
                            }`}
                          >
                            Old Student
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 @min-[34rem]:grid-cols-2">
                        <div className="flex min-w-0 flex-col">
                          <label htmlFor="enroll-billing-date" className="flex min-h-8 items-end text-[10px] font-medium text-slate-600">
                            Joining Date
                          </label>
                          <PremiumDateInput
                            id="enroll-billing-date"
                            value={enrollDate}
                            onChange={(e) => setEnrollDate(e.target.value)}
                            className="mt-0.5 min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <label htmlFor="enroll-pending-month" className="flex min-h-8 items-end text-[10px] font-medium text-slate-600">
                            Pending From Month
                          </label>
                          <PremiumDateInput mode="month"
                            id="enroll-pending-month"
                            value={enrollPendingFromMonth}
                            disabled={enrollAdmissionType === 'new'}
                            onChange={(e) => setEnrollPendingFromMonth(e.target.value)}
                            className="mt-0.5 min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-500"
                          />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <label htmlFor="enroll-monthly-fee" className="flex min-h-8 items-end text-[10px] font-medium text-slate-600">
                            Monthly Fee (₹)
                          </label>
                          <PremiumNumberInput
                            id="enroll-monthly-fee"
                            min={0}
                            step="1"
                            value={enrollMonthlyFeeRupees}
                            onChange={(e) => setEnrollMonthlyFeeRupees(e.target.value)}
                            className="mt-0.5 min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <label htmlFor="enroll-opening-balance" className="flex min-h-8 items-end text-[10px] font-medium text-slate-600">
                            Lump-Sum / Opening Dues (₹)
                          </label>
                          <PremiumNumberInput
                            id="enroll-opening-balance"
                            min={0}
                            step="1"
                            value={enrollOpeningBalanceRupees}
                            onChange={(e) => setEnrollOpeningBalanceRupees(e.target.value)}
                            className="mt-0.5 min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>
                      <input
                        id="enroll-payment-note"
                        aria-label="Initial Payment Note (optional)"
                        type="text"
                        value={enrollInitialNote}
                        onChange={(e) => setEnrollInitialNote(e.target.value)}
                        placeholder="Optional initial fee note (e.g. Admission fee paid, previous session balance carried forward)"
                        className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 @min-[36rem]:flex-row @min-[36rem]:items-center">
                  <input
                    aria-label="Custom Student Login ID"
                    value={stuLoginOverride}
                    onChange={(e) => setStuLoginOverride(e.target.value)}
                    placeholder={`Custom Student ID (blank = auto ${formatEnrollmentStudentId(settings, settings.hasCoaching ? stuEnrollmentType : 'school', (settings.hasCoaching && stuEnrollmentType === 'coaching' ? settings.coachingIdNextSeq : settings.studentIdNextSeq) ?? 1)})`}
                    className="min-h-[44px] w-full min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={isSavingStudent}
                    className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer @min-[36rem]:w-auto"
                  >
                    {isSavingStudent ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                    {isSavingStudent ? 'Adding Student...' : 'Add Student'}
                  </button>
                </div>
                {stuFeedback && (
                  <p
                    role={stuFeedbackTone === 'err' ? 'alert' : 'status'}
                    aria-live="polite"
                    className={`text-xs ${stuFeedbackTone === 'err' ? 'text-rose-700 font-medium' : 'text-emerald-700'}`}
                  >
                    {stuFeedback}
                  </p>
                )}
              </form>

              {/* Filters */}
              <div className="flex flex-col gap-2 @min-[36rem]:flex-row @min-[36rem]:flex-wrap @min-[36rem]:items-center">
                <div className="relative w-full min-w-0 flex-1 @min-[36rem]:w-auto @min-[36rem]:basis-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    aria-label="Search students by name, ID, card, or parent"
                    value={stuSearch}
                    onChange={(e) => setStuSearch(e.target.value)}
                    placeholder="Search name, ID, card, parent..."
                    className="min-h-[44px] w-full min-w-0 rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter students by class"
                  value={stuClassFilter}
                  onChange={(e) => setStuClassFilter(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs @min-[36rem]:w-auto @min-[36rem]:basis-36"
                >
                  <option value="all">All Classes</option>
                  {Array.from(
                    new Set(classes.map((c) => formatClassLabel(c.name, c.section, sectionsEnabled)))
                  )
                    .filter(Boolean)
                    .map((label) => (
                      <option key={label} value={label}>
                        {label}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="Filter students by status"
                  value={stuStatusFilter}
                  onChange={(e) => setStuStatusFilter(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs @min-[36rem]:w-auto @min-[36rem]:basis-32"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="promoted">Promoted</option>
                  <option value="transferred">Transferred</option>
                </select>
                {settings.hasCoaching && (
                  <select
                    aria-label="Filter students by stream"
                    value={stuStreamFilter}
                    onChange={(e) => setStuStreamFilter(e.target.value as 'all' | 'school' | 'coaching')}
                    className="min-h-[44px] w-full min-w-0 flex-1 rounded-md border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-900 @min-[36rem]:w-auto @min-[36rem]:basis-40"
                  >
                    <option value="all">School + Coaching</option>
                    <option value="school">School Only</option>
                    <option value="coaching">Coaching Only</option>
                  </select>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <p className="sm:hidden border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
                  Swipe horizontally to view all student columns →
                </p>
                <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th scope="col" className="px-4 py-2.5 font-medium">Student / Login ID</th>
                        <th scope="col" className="px-4 py-2.5 font-medium">Class</th>
                        <th scope="col" className="px-4 py-2.5 font-medium">Consent</th>
                        <th scope="col" className="px-4 py-2.5 font-medium text-right">Due</th>
                        <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudents.map((s) => {
                        const delKey = `stu:${s.id}`;
                        return (
                          <tr
                            key={s.id}
                            className="hover:bg-slate-50 transition-colors duration-150"
                          >
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <div className="h-10 w-[30px] shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100 flex items-center justify-center">
                                  {(s.photoUrl || s.photoR2Key) ? (
                                    <SafeImage
                                      src={s.photoUrl}
                                      r2Key={s.photoR2Key}
                                      alt={s.name}
                                      className="h-full w-full object-cover"
                                      fallbackLabel={s.name}
                                      schoolLogoUrl={settings.schoolLogoUrl}
                                      schoolName={settings.schoolName}
                                    />
                                  ) : (
                                    <User className="h-4 w-4 text-slate-400" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="min-w-0 font-semibold text-slate-900 [overflow-wrap:anywhere]">{s.name}</p>
                                    {s.enrollmentType === 'coaching' && (
                                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 border border-indigo-200">
                                        Coaching
                                      </span>
                                    )}
                                  </div>
                                  <p className="font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere]">
                                    {s.loginId} · Roll #{s.rollNo} · {s.cardCode}
                                  </p>
                                  {(s.cardUid || s.dateOfBirth) && (
                                    <p className="font-mono text-[10px] text-emerald-700">
                                      {s.cardUid ? `UID: ${s.cardUid}` : ''}
                                      {s.cardUid && s.dateOfBirth ? ' · ' : ''}
                                      {s.dateOfBirth ? `DOB: ${s.dateOfBirth}` : ''}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <p>{formatClassLabel(s.className, s.section, sectionsEnabled)}</p>
                              <p className="text-[11px] capitalize text-slate-500">{s.status}</p>
                            </td>
                            <td className="px-4 py-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const next = { ...s, parentalConsent: !s.parentalConsent };
                                  onUpdateStudent(next);
                                  onAddAudit('UPDATE_CONSENT', 'student', s.loginId, `Parental consent set to ${next.parentalConsent}`);
                                }}
                                className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded px-3 py-2 text-[11px] font-medium cursor-pointer ${
                                  s.parentalConsent
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-700 border border-slate-300'
                                }`}
                              >
                                {s.parentalConsent ? 'Granted' : 'Private'}
                              </button>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                              ₹{s.feeDue.toLocaleString('en-IN')}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedStudentId(s.id)}
                                  aria-label={`Certificate and ID card for ${s.name}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded px-3 py-2 text-[11px] font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                                >
                                  PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditStudent(s)}
                                  aria-label={`Edit ${s.name}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded p-2 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  title="Edit student"
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                {confirmDeleteKey === delKey ? (
                                  <span className="anim-origin-pop inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteStudent(s.id);
                                        if (selectedStudentId === s.id) setSelectedStudentId(null);
                                        onAddAudit('DELETE_STUDENT', 'student', s.loginId, `Deleted student ${s.name}`);
                                        setConfirmDeleteKey(null);
                                      }}
                                      className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded bg-rose-700 px-3 py-2 text-[11px] font-semibold text-white ring-1 ring-rose-300 transition-transform active:scale-95 cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteKey(null)}
                                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded px-2 py-2 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                    >
                                      No
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKey(delKey)}
                                    aria-label={`Delete ${s.name}`}
                                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Delete student"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredStudents.length === 0 && (
                        <tr>
                          <td colSpan={5} className="p-4">
                            {stuSearch.trim() || stuClassFilter !== 'all' || stuStatusFilter !== 'all' || stuStreamFilter !== 'all' ? (
                              <EmptyStateCard
                                compact
                                icon={Users}
                                title="No matching students"
                                subtitle="We couldn't find any students matching your current search or filters. Try adjusting or clearing them."
                                actionLabel="Clear filters"
                                onAction={() => {
                                  setStuSearch('');
                                  setStuClassFilter('all');
                                  setStuStatusFilter('all');
                                  setStuStreamFilter('all');
                                }}
                              />
                            ) : (
                              <EmptyStateCard
                                compact
                                icon={Users}
                                title="Your roster is ready"
                                subtitle="No students have been enrolled yet. Use the form above to add your first student or import a CSV."
                              />
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Printable Profile & Certificate Generator */}
            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 xl:col-span-5">
              <div className="flex flex-col gap-2 no-print min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
                <h3 className="min-w-0 text-sm font-semibold text-[#0F2942] [overflow-wrap:anywhere]">ID Card & Certificate PDF</h3>
                {selectedStudent && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={docType === 'transfer'}
                    title={docType === 'transfer' ? 'Transfer Certificate is draft-only until formal issuance is implemented' : undefined}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {docType === 'transfer' ? 'Print disabled (draft)' : 'Print'}
                  </button>
                )}
              </div>

              {selectedStudent ? (
                <div className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-1 rounded bg-slate-100 p-1 no-print min-[420px]:flex min-[420px]:flex-wrap">
                    {(['id', 'bonafide', 'transfer', 'character'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDocType(k)}
                        className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded px-3 py-2 text-[11px] font-medium capitalize cursor-pointer ${
                          docType === k ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {k === 'id' ? 'ID Card' : k}
                      </button>
                    ))}
                  </div>

                  <div className="print-only-area min-w-0 rounded-lg border border-slate-300 p-4 text-xs sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                      <div className="min-w-0">
                        <p className="font-display text-lg font-semibold text-[#0F2942] [overflow-wrap:anywhere]">{settings.schoolName}</p>
                        <p className="text-[11px] text-slate-500">
                          {docType === 'id' && 'Student Identity Card · Session 2026–27'}
                          {docType === 'bonafide' && 'Bonafide Student Certificate'}
                          {docType === 'transfer' && 'Transfer Certificate (TC) — DRAFT ONLY, NOT A FORMAL TC'}
                          {docType === 'character' && 'Character & Conduct Certificate'}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere]">{selectedStudent.loginId}</span>
                    </div>

                    {docType === 'id' ? (
                      <div className="mt-4 flex flex-col gap-4 min-[420px]:flex-row min-[420px]:items-start">
                        <div className="h-[96px] w-[72px] shrink-0 overflow-hidden rounded border border-slate-300 bg-slate-50 flex items-center justify-center">
                          {(selectedStudent.photoUrl || selectedStudent.photoR2Key) ? (
                            <SafeImage
                              src={selectedStudent.photoUrl}
                              r2Key={selectedStudent.photoR2Key}
                              alt={selectedStudent.name}
                              className="h-full w-full object-cover"
                              fallbackLabel={selectedStudent.name}
                              schoolLogoUrl={settings.schoolLogoUrl}
                              schoolName={settings.schoolName}
                            />
                          ) : (
                            <User className="h-7 w-7 text-slate-300" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-1.5 [overflow-wrap:anywhere]">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="min-w-0 text-base font-semibold text-slate-900">{selectedStudent.name}</p>
                            {selectedStudent.enrollmentType === 'coaching' && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 border border-indigo-200">
                                Coaching
                              </span>
                            )}
                          </div>
                          <p>
                            Class: <strong>{formatClassLabel(selectedStudent.className, selectedStudent.section, sectionsEnabled)}</strong> · Roll:{' '}
                            {selectedStudent.rollNo}
                          </p>
                          {(selectedStudent.dateOfBirth || selectedStudent.address) && (
                            <p className="text-[11px] text-slate-600">
                              {selectedStudent.dateOfBirth ? `DOB: ${selectedStudent.dateOfBirth}` : ''}
                              {selectedStudent.dateOfBirth && selectedStudent.address ? ' · ' : ''}
                              {selectedStudent.address ? `Address: ${selectedStudent.address}` : ''}
                            </p>
                          )}
                          <p>
                            Guardian: {selectedStudent.guardianName} ({selectedStudent.guardianPhone})
                          </p>
                          <p className="font-mono text-[11px] text-slate-600">
                            NFC: {selectedStudent.cardCode}
                            {selectedStudent.cardUid ? ` · UID ${selectedStudent.cardUid}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Attendance: {selectedStudent.attendancePct}% · Fee Due: ₹{selectedStudent.feeDue.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    ) : docType === 'transfer' ? (
                      <div className="mt-4 space-y-2 leading-relaxed text-slate-700">
                        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 font-semibold text-amber-900">
                          DRAFT ONLY — this is not a formal Transfer Certificate and must not be issued to a parent or another school.
                        </p>
                        <p>
                          Formal TC issuance is not implemented yet. It still needs leaving date, reason for
                          leaving, dues clearance, date of birth verification, a serial number and a persisted
                          issuance/audit record for <strong>{selectedStudent.name}</strong> (Login ID:{' '}
                          <span className="font-mono">{selectedStudent.loginId}</span>).
                        </p>
                      </div>
                    ) : (
                      <p className="mt-4 leading-relaxed text-slate-700">
                        This certifies that <strong>{selectedStudent.name}</strong> (Login ID:{' '}
                        <span className="font-mono">{selectedStudent.loginId}</span>), ward of{' '}
                        <strong>{selectedStudent.guardianName}</strong>, is enrolled in{' '}
                        <strong>{formatClassLabel(selectedStudent.className, selectedStudent.section, sectionsEnabled)}</strong> at {settings.schoolName} during
                        the academic session 2026–27. Attendance stands at <strong>{selectedStudent.attendancePct}%</strong>.
                        Conduct observed by faculty is satisfactory.
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                      <span>Issued: {new Date().toISOString().slice(0, 10)}</span>
                      <span>Principal Signature</span>
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyStateCard
                  compact
                  icon={FileText}
                  title="No student selected"
                  subtitle="Select any student row's PDF button to preview and print ID cards or certificates."
                  className="mt-4"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* FULL STUDENT EDIT MODAL */}
      <ModalDialog
        open={Boolean(editingStudent)}
        onClose={closeEditStudent}
        titleId="edit-student-modal-title"
        maxWidthClass="max-w-2xl"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-2 no-print sm:p-4"
        panelClassName="max-h-[92dvh] w-full min-w-0 overflow-y-auto rounded-xl bg-white p-4 shadow-xl space-y-5 sm:p-6"
      >
        {editingStudent && (
          <>
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h3 id="edit-student-modal-title" className="font-display text-lg font-semibold text-[#0F2942]">
                  Edit Student Profile
                </h3>
                <p className="font-mono text-xs text-slate-500 [overflow-wrap:anywhere]">
                  Login ID: {editingStudent.loginId} ·{' '}
                  {editingStudent.mustChangePassword === false ? 'Custom password set' : 'Default password ("password") — reset required on first login'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onResetStudentPassword && (
                  <button
                    type="button"
                    disabled={isResettingPassword}
                    onClick={async () => {
                      if (isResettingPassword) return;
                      const targetStudent = editingStudent;
                      setIsResettingPassword(true);
                      setResetPasswordFeedback(null);
                      try {
                        await onResetStudentPassword(targetStudent);
                        const base = editingStudentBaseRef.current;
                        if (base && base.id === targetStudent.id) {
                          const draftBase = JSON.parse(base.baseDraftJson) as Record<string, unknown>;
                          draftBase.mustChangePassword = true;
                          base.baseDraftJson = JSON.stringify(draftBase);
                          const authBase = JSON.parse(base.baseAuthoritativeJson) as Record<string, unknown>;
                          authBase.mustChangePassword = true;
                          base.baseAuthoritativeJson = JSON.stringify(authBase);
                        }
                        setEditingStudent((prev) =>
                          prev && prev.id === targetStudent.id ? { ...prev, mustChangePassword: true } : prev
                        );
                        const msg = `Reset password for ${targetStudent.loginId} back to "password" (forced reset on next login).`;
                        setStuFeedbackTone('ok');
                        setStuFeedback(msg);
                        setResetPasswordFeedback({ tone: 'ok', text: msg });
                      } catch (err) {
                        const msg =
                          err instanceof Error
                            ? err.message
                            : `Failed to reset password for ${targetStudent.loginId}.`;
                        setStuFeedbackTone('err');
                        setStuFeedback(msg);
                        setResetPasswordFeedback({ tone: 'err', text: msg });
                      } finally {
                        setIsResettingPassword(false);
                      }
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
                  >
                    {isResettingPassword && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                    {isResettingPassword ? 'Resetting…' : 'Reset Password'}
                  </button>
                )}
              <button
                type="button"
                aria-label="Close"
                onClick={closeEditStudent}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
              </div>
            </div>

            {resetPasswordFeedback && (
              <div
                role={resetPasswordFeedback.tone === 'err' ? 'alert' : 'status'}
                aria-live="polite"
                className={`rounded-md border px-3 py-2 text-xs ${
                  resetPasswordFeedback.tone === 'err'
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                {resetPasswordFeedback.text}
              </div>
            )}

            {editStudentStaleNotice && (
              <div role="status" aria-live="polite" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {editStudentStaleNotice}
              </div>
            )}

            {/* Passport photo & NFC mapping inside Edit modal */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <UnifiedFileUploader
                folder="students"
                schoolId={settings.schoolId}
                cropPreset="portrait"
                allowCamera
                cameraFacing="user"
                deleteRemoteOnRemove
                schoolLogoUrl={settings.schoolLogoUrl}
                schoolName={settings.schoolName}
                label="Student Portrait Photo (3:4)"
                hint="Upload, capture, or crop student passport photo"
                value={
                  editingStudent.photoUrl || editingStudent.photoR2Key
                    ? {
                        key: editingStudent.photoR2Key || 'student-edit-photo',
                        url: editingStudent.photoUrl || '',
                        name: `${editingStudent.name} Photo`,
                        contentType: 'image/webp',
                        size: 1,
                        mode:
                          editingStudent.photoR2Key &&
                          editingStudent.photoUrl &&
                          !editingStudent.photoUrl.startsWith('blob:')
                            ? 'cloudflare-r2'
                            : 'prototype-local',
                      }
                    : null
                }
                onUploaded={(asset) => {
                  const single = Array.isArray(asset) ? asset[0] : asset;
                  if (single) {
                    setEditingStudent((prev) =>
                      prev ? { ...prev, photoUrl: single.url, photoR2Key: single.key } : prev
                    );
                  }
                }}
                onRemove={() => {
                  setEditingStudent((prev) =>
                    prev ? { ...prev, photoUrl: undefined, photoR2Key: undefined } : prev
                  );
                }}
              />
              <div className="space-y-2 border-t border-slate-200 pt-2">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleScanWebNfc('edit')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded bg-[#0F2942] px-3 py-2 text-[11px] font-medium text-white cursor-pointer"
                  >
                    <Nfc className="h-3 w-3" aria-hidden="true" />
                    {nfcScanningFor === 'edit' ? 'Tap card now…' : 'Tap NFC to Map'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUseLastScanned('edit')}
                    className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded border border-slate-300 bg-white px-3 py-2 text-[11px] cursor-pointer"
                  >
                    Use Last Scanned
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <input
                    aria-label="NFC Hardware UUID"
                    value={editingStudent.cardUid || ''}
                    onChange={(e) => setEditingStudent({ ...editingStudent, cardUid: e.target.value.toUpperCase() })}
                    placeholder="NFC Hardware UUID"
                    className="min-h-[44px] w-full min-w-0 rounded border border-slate-300 bg-white px-3 py-2 font-mono"
                  />
                  <select
                    aria-label="NFC Card Status"
                    value={editingStudent.cardStatus || 'active'}
                    onChange={(e) =>
                      setEditingStudent({
                        ...editingStudent,
                        cardStatus: e.target.value as StudentRecord['cardStatus'],
                      })
                    }
                    className="min-h-[44px] w-full min-w-0 rounded border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="active">Card Active</option>
                    <option value="unassigned">Card Unassigned</option>
                    <option value="revoked">Card Revoked</option>
                  </select>
                </div>
                {(findDuplicateCardOwner(editingStudent.cardUid || '', editingStudent.id) ||
                  findDuplicateCardOwner(editingStudent.cardCode || '', editingStudent.id)) && (
                  <p role="alert" className="text-[11px] text-rose-700">
                    Warning: NFC card already mapped to{' '}
                    {findDuplicateCardOwner(editingStudent.cardUid || '', editingStudent.id) ||
                      findDuplicateCardOwner(editingStudent.cardCode || '', editingStudent.id)}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <label htmlFor="edit-stu-name" className="block font-medium text-slate-600">Full Name</label>
                <input
                  id="edit-stu-name"
                  value={editingStudent.name}
                  onChange={(e) => setEditingStudent({ ...editingStudent, name: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-login" className="block font-medium text-slate-600">Login ID</label>
                <input
                  id="edit-stu-login"
                  value={editingStudent.loginId}
                  onChange={(e) => setEditingStudent({ ...editingStudent, loginId: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-card-code" className="block font-medium text-slate-600">NFC Card Code</label>
                <input
                  id="edit-stu-card-code"
                  value={editingStudent.cardCode}
                  onChange={(e) => setEditingStudent({ ...editingStudent, cardCode: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-class" className="block font-medium text-slate-600">Class</label>
                <select
                  id="edit-stu-class"
                  value={editingStudent.className}
                  onChange={(e) => setEditingStudent({ ...editingStudent, className: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {Array.from(new Set([...classNameOptions, editingStudent.className])).map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
              {sectionsEnabled && (
                <div>
                  <label htmlFor="edit-stu-section" className="block font-medium text-slate-600">Section</label>
                  <select
                    id="edit-stu-section"
                    value={editingStudent.section}
                    onChange={(e) => setEditingStudent({ ...editingStudent, section: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    {Array.from(new Set([...getSectionOptionsForClass(editingStudent.className), editingStudent.section].filter(Boolean))).map((sec) => (
                      <option key={sec} value={sec}>{sec}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="edit-stu-roll" className="block font-medium text-slate-600">Roll No</label>
                <input
                  id="edit-stu-roll"
                  value={editingStudent.rollNo}
                  onChange={(e) => setEditingStudent({ ...editingStudent, rollNo: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              {settings.hasCoaching && (
                <div>
                  <label htmlFor="edit-stu-enrollment" className="block font-medium text-slate-600">Enrollment Type</label>
                  <select
                    id="edit-stu-enrollment"
                    value={normalizeEnrollmentType(editingStudent.enrollmentType)}
                    onChange={(e) =>
                      setEditingStudent({
                        ...editingStudent,
                        enrollmentType: e.target.value as 'school' | 'coaching',
                      })
                    }
                    className="mt-1 w-full rounded border border-indigo-300 bg-indigo-50/60 px-2.5 py-1.5 text-indigo-950"
                  >
                    <option value="school">School Student</option>
                    <option value="coaching">Coaching Student</option>
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="edit-stu-dob" className="block font-medium text-slate-600">Date of Birth</label>
                <PremiumDateInput
                  id="edit-stu-dob"
                  value={editingStudent.dateOfBirth || ''}
                  onChange={(e) => setEditingStudent({ ...editingStudent, dateOfBirth: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="edit-stu-address" className="block font-medium text-slate-600">Address</label>
                <input
                  id="edit-stu-address"
                  value={editingStudent.address || ''}
                  onChange={(e) => setEditingStudent({ ...editingStudent, address: e.target.value })}
                  placeholder="Student residential address"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-guardian" className="block font-medium text-slate-600">Guardian Name</label>
                <input
                  id="edit-stu-guardian"
                  value={editingStudent.guardianName}
                  onChange={(e) => setEditingStudent({ ...editingStudent, guardianName: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-phone" className="block font-medium text-slate-600">Guardian Phone</label>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  id="edit-stu-phone"
                  value={editingStudent.guardianPhone}
                  onChange={(e) => setEditingStudent({ ...editingStudent, guardianPhone: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-status" className="block font-medium text-slate-600">Status</label>
                <select
                  id="edit-stu-status"
                  value={editingStudent.status}
                  onChange={(e) =>
                    setEditingStudent({ ...editingStudent, status: e.target.value as StudentRecord['status'] })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="active">Active</option>
                  <option value="promoted">Promoted</option>
                  <option value="transferred">Transferred</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-stu-fee" className="block font-medium text-slate-600">Fee Due (₹)</label>
                <PremiumNumberInput
                  id="edit-stu-fee"
                  min={0}
                  required
                  value={editNumericDrafts.feeDue ?? editingStudent.feeDue}
                  onChange={(e) => {
                    const draft = e.target.value;
                    setEditNumericDrafts((prev) => ({ ...prev, feeDue: draft }));
                    const parsed = parseOptionalNumber(draft);
                    if (parsed !== null && parsed >= 0) setEditingStudent({ ...editingStudent, feeDue: parsed });
                  }}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label htmlFor="edit-stu-att" className="block font-medium text-slate-600">Attendance (%)</label>
                <PremiumNumberInput
                  id="edit-stu-att"
                  min={0}
                  max={100}
                  required
                  value={editNumericDrafts.attendancePct ?? editingStudent.attendancePct}
                  onChange={(e) => {
                    const draft = e.target.value;
                    setEditNumericDrafts((prev) => ({ ...prev, attendancePct: draft }));
                    const parsed = parseOptionalNumber(draft);
                    if (parsed !== null && parsed >= 0 && parsed <= 100) {
                      setEditingStudent({ ...editingStudent, attendancePct: parsed });
                    }
                  }}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingStudent.parentalConsent}
                    onChange={(e) => setEditingStudent({ ...editingStudent, parentalConsent: e.target.checked })}
                  />
                  Parental public consent
                </label>
              </div>
            </div>

            {/* Joining & Fee Details + Multiple Contacts inside Edit modal */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[#0F2942]">Joining &amp; Fee Details</p>
                <div
                  role="group"
                  aria-label="Edit Admission Type"
                  className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setEditingStudent({
                        ...editingStudent,
                        admissionType: 'new',
                        pendingFromMonth: monthFromIsoDate(editingStudent.joiningDate || todayLocalIso()),
                      })
                    }
                    aria-pressed={(editingStudent.admissionType || 'new') === 'new'}
                    className={`min-h-[44px] whitespace-nowrap rounded px-3 py-2 font-medium cursor-pointer ${
                      (editingStudent.admissionType || 'new') === 'new'
                        ? 'bg-[#0F2942] text-white'
                        : 'text-slate-600 hover:text-[#0F2942]'
                    }`}
                  >
                    New Student
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingStudent({ ...editingStudent, admissionType: 'old' })}
                    aria-pressed={editingStudent.admissionType === 'old'}
                    className={`min-h-[44px] whitespace-nowrap rounded px-3 py-2 font-medium cursor-pointer ${
                      editingStudent.admissionType === 'old'
                        ? 'bg-[#0F2942] text-white'
                        : 'text-slate-600 hover:text-[#0F2942]'
                    }`}
                  >
                    Old Student
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex min-w-0 flex-col">
                  <label htmlFor="edit-stu-joining" className="flex min-h-8 items-end font-medium text-slate-600">Joining Date</label>
                  <PremiumDateInput
                    id="edit-stu-joining"
                    value={editingStudent.joiningDate || ''}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setEditingStudent({
                        ...editingStudent,
                        joiningDate: nextDate,
                        pendingFromMonth:
                          (editingStudent.admissionType || 'new') === 'new' && nextDate
                            ? monthFromIsoDate(nextDate)
                            : editingStudent.pendingFromMonth,
                      });
                    }}
                    className="mt-1 min-h-[44px] w-full min-w-0 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="flex min-w-0 flex-col">
                  <label htmlFor="edit-stu-pending-month" className="flex min-h-8 items-end font-medium text-slate-600">Pending From Month</label>
                  <PremiumDateInput mode="month"
                    id="edit-stu-pending-month"
                    value={editingStudent.pendingFromMonth || ''}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, pendingFromMonth: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div className="flex min-w-0 flex-col sm:col-span-2">
                  <label htmlFor="edit-stu-opening-balance" className="flex min-h-8 items-end font-medium text-slate-600">
                    Opening / Lump-Sum Dues (₹)
                  </label>
                  <PremiumNumberInput
                    id="edit-stu-opening-balance"
                    min={0}
                    step="1"
                    required
                    value={editNumericDrafts.openingBalance ?? Math.round((editingStudent.openingBalancePaise || 0) / 100)}
                    onChange={(e) => {
                      const draft = e.target.value;
                      setEditNumericDrafts((prev) => ({ ...prev, openingBalance: draft }));
                      const parsed = parseOptionalNumber(draft);
                      if (parsed !== null && parsed >= 0) {
                        setEditingStudent({ ...editingStudent, openingBalancePaise: rupeesToPaise(parsed) });
                      }
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>
              <div className="space-y-2 border-t border-slate-200 pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">Guardian Contact Numbers</span>
                  <span className="text-[10px] text-slate-500">First number is primary</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {dedupeGuardianPhones([
                    ...(editingStudent.guardianPhones || []),
                    ...(editingStudent.guardianPhone ? [editingStudent.guardianPhone] : []),
                  ]).map((ph, idx, arr) => (
                    <span
                      key={ph}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-[11px] text-slate-700 [overflow-wrap:anywhere]"
                    >
                      {idx === 0 && (
                        <span className="rounded bg-[#0F2942] px-1 py-0.5 font-sans text-[9px] font-semibold text-white">
                          Primary
                        </span>
                      )}
                      {ph}
                      {arr.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove phone ${ph}`}
                          onClick={() => {
                            const nextPhones = arr.filter((item) => item !== ph);
                            setEditingStudent({
                              ...editingStudent,
                              guardianPhones: nextPhones,
                              guardianPhone: nextPhones[0] || '',
                            });
                          }}
                          className="-mr-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-col gap-1.5 min-[420px]:flex-row">
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        aria-label="Add guardian phone number"
                        value={editNewPhoneInput}
                        onChange={(e) => {
                          setEditNewPhoneInput(e.target.value);
                          if (editPhoneErr) setEditPhoneErr(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddEditPhone();
                          }
                        }}
                        placeholder="Add phone number..."
                        className="min-h-[44px] w-full min-w-0 flex-1 rounded border border-slate-300 bg-white px-3 py-2 font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleAddEditPhone}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-3 py-2 font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" /> Add
                      </button>
                    </div>
                    {editPhoneErr && (
                      <p role="alert" className="text-[10px] font-medium text-rose-700">{editPhoneErr}</p>
                    )}
                  </div>
                  <input
                    type="email"
                    aria-label="Edit guardian email"
                    value={editingStudent.guardianEmail || ''}
                    onChange={(e) =>
                      setEditingStudent({ ...editingStudent, guardianEmail: e.target.value })
                    }
                    placeholder="Guardian Email (optional)"
                    className="min-h-[44px] w-full min-w-0 rounded border border-slate-300 bg-white px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div className="text-xs">
              <label htmlFor="edit-stu-remarks" className="block font-medium text-slate-600">Teacher Remarks</label>
              <textarea
                id="edit-stu-remarks"
                rows={2}
                value={editingStudent.lastRemarks}
                onChange={(e) => setEditingStudent({ ...editingStudent, lastRemarks: e.target.value })}
                className="mt-1 w-full min-w-0 rounded border border-slate-300 px-3 py-2"
              />
            </div>

            {/* Achievements */}
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#0F2942]">Achievements</p>
              <div className="flex flex-wrap gap-1.5">
                {editingStudent.achievements.map((ach, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1">
                    {ach}
                    <button
                      type="button"
                      aria-label={`Remove achievement ${ach}`}
                      onClick={() =>
                        setEditingStudent({
                          ...editingStudent,
                          achievements: editingStudent.achievements.filter((_, i) => i !== idx),
                        })
                      }
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-2 min-[420px]:flex-row">
                <input
                  aria-label="Add achievement"
                  value={newAchievement}
                  onChange={(e) => setNewAchievement(e.target.value)}
                  placeholder="Add achievement..."
                  className="min-h-[44px] w-full min-w-0 flex-1 rounded border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  onClick={handleAddAchievementToEditing}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50 cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>

            {/* Marks CRUD */}
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#0F2942]">Subject Marks & Auto-Grading</p>
              <div className="divide-y divide-slate-100 rounded border border-slate-200">
                {editingStudent.marks.map((m, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2 p-2">
                    <input
                      aria-label={`Subject name row ${idx + 1}`}
                      value={m.subject}
                      onChange={(e) => {
                        const copy = [...editingStudent.marks];
                        copy[idx] = { ...copy[idx], subject: e.target.value };
                        setEditingStudent({ ...editingStudent, marks: copy });
                      }}
                      className="min-h-[44px] w-full min-w-0 flex-1 rounded border border-slate-200 px-3 py-2"
                    />
                    <PremiumNumberInput
                      aria-label={`Score for ${m.subject}`}
                      required
                      min={0}
                      max={m.maxScore}
                      value={editNumericDrafts[`mark-${idx}-score`] ?? m.score}
                      onChange={(e) => {
                        const draft = e.target.value;
                        setEditNumericDrafts((prev) => ({ ...prev, [`mark-${idx}-score`]: draft }));
                        const score = parseOptionalNumber(draft);
                        if (score !== null && score >= 0 && score <= m.maxScore) {
                          const copy = [...editingStudent.marks];
                          copy[idx] = { ...copy[idx], score, grade: calculateGrade(score, copy[idx].maxScore) };
                          setEditingStudent({ ...editingStudent, marks: copy });
                        }
                      }}
                      className="w-16 rounded border border-slate-200 px-2 py-1 font-mono"
                    />
                    <span className="text-slate-400">/</span>
                    <PremiumNumberInput
                      aria-label={`Maximum score for ${m.subject}`}
                      required
                      min={1}
                      value={editNumericDrafts[`mark-${idx}-max`] ?? m.maxScore}
                      onChange={(e) => {
                        const draft = e.target.value;
                        setEditNumericDrafts((prev) => ({ ...prev, [`mark-${idx}-max`]: draft }));
                        const maxScore = parseOptionalNumber(draft);
                        if (maxScore !== null && maxScore > 0 && m.score <= maxScore) {
                          const copy = [...editingStudent.marks];
                          copy[idx] = { ...copy[idx], maxScore, grade: calculateGrade(copy[idx].score, maxScore) };
                          setEditingStudent({ ...editingStudent, marks: copy });
                        }
                      }}
                      className="w-16 rounded border border-slate-200 px-2 py-1 font-mono"
                    />
                    <span className="w-8 text-center font-mono font-semibold text-[#0F2942]">{m.grade}</span>
                    <button
                      type="button"
                      aria-label={`Delete marks for ${m.subject}`}
                      onClick={() =>
                        setEditingStudent({
                          ...editingStudent,
                          marks: editingStudent.marks.filter((_, i) => i !== idx),
                        })
                      }
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  aria-label="Exam name"
                  value={newMarkExam}
                  onChange={(e) => setNewMarkExam(e.target.value)}
                  placeholder="Exam (e.g. Unit Test 1)"
                  className="w-32 rounded border border-slate-300 px-2.5 py-1.5"
                />
                <input
                  aria-label="New subject name"
                  value={newMarkSubject}
                  onChange={(e) => setNewMarkSubject(e.target.value)}
                  placeholder="Subject"
                  list="subject-suggestions"
                  className="flex-1 min-w-[120px] rounded border border-slate-300 px-2.5 py-1.5"
                />
                <datalist id="subject-suggestions">
                  {DEFAULT_SUBJECTS.map((sub) => (
                    <option key={sub} value={sub} />
                  ))}
                </datalist>
                <PremiumNumberInput
                  aria-label="New subject score"
                  required
                  min={0}
                  value={newMarkScore}
                  onChange={(e) => setNewMarkScore(e.target.value)}
                  placeholder="Score"
                  className="w-20 rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
                <PremiumNumberInput
                  aria-label="New subject maximum score"
                  required
                  min={1}
                  value={newMarkMax}
                  onChange={(e) => setNewMarkMax(e.target.value)}
                  placeholder="Max"
                  className="w-20 rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={handleAddMarkToEditing}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" /> Add Subject
                </button>
              </div>
            </div>

            {editStudentErr && (
              <p role="alert" className="text-xs font-medium text-rose-700">{editStudentErr}</p>
            )}
            <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 min-[420px]:flex-row min-[420px]:justify-end">
              <button
                type="button"
                onClick={closeEditStudent}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-md border border-slate-300 px-4 py-2 text-xs text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const numericRules: Record<string, { min: number; max?: number; label: string }> = {
                    feeDue: { min: 0, label: 'Fee due' },
                    attendancePct: { min: 0, max: 100, label: 'Attendance' },
                    openingBalance: { min: 0, label: 'Opening / lump-sum dues' },
                  };
                  for (const [key, draft] of Object.entries(editNumericDrafts)) {
                    const rule = numericRules[key] ?? (key.endsWith('-max') ? { min: 1, label: 'Maximum score' } : { min: 0, label: 'Score' });
                    if (validateNumericDraft(draft, { required: true, min: rule.min, max: rule.max })) {
                      setEditStudentErr(`${rule.label} is required. Enter 0 only when zero is the real value.`);
                      return;
                    }
                  }
                  if (editingStudent.marks.some((mark) => mark.score < 0 || mark.maxScore <= 0 || mark.score > mark.maxScore)) {
                    setEditStudentErr('Check subject marks: score cannot be more than maximum score.');
                    return;
                  }
                  const trimmedLogin = editingStudent.loginId.trim();
                  if (!trimmedLogin) {
                    setEditStudentErr('Student ID / Login ID cannot be empty.');
                    return;
                  }
                  const dupLogin = students.find(
                    (s) =>
                      s.id !== editingStudent.id &&
                      s.loginId.trim().toLowerCase() === trimmedLogin.toLowerCase()
                  );
                  if (dupLogin) {
                    setEditStudentErr(`Student ID "${trimmedLogin}" is already assigned to ${dupLogin.name}.`);
                    return;
                  }
                  if (editingStudent.guardianEmail?.trim() && !isValidGuardianEmail(editingStudent.guardianEmail)) {
                    setEditStudentErr('Guardian email address is invalid.');
                    return;
                  }
                  const normalizedPhones = dedupeGuardianPhones([
                    ...(editingStudent.guardianPhone?.trim() ? [editingStudent.guardianPhone.trim()] : []),
                    ...(editingStudent.guardianPhones || []),
                  ]);
                  if (normalizedPhones.some((p) => !isValidGuardianPhone(p))) {
                    setEditStudentErr('One or more guardian phone numbers are invalid (use 7–15 digits).');
                    return;
                  }
                  setEditStudentErr(null);
                  const normalizedEdit: StudentRecord = {
                    ...editingStudent,
                    loginId: trimmedLogin,
                    rollNo: editingStudent.rollNo.trim(),
                    enrollmentType: normalizeEnrollmentType(editingStudent.enrollmentType),
                    admissionType: editingStudent.admissionType || 'new',
                    joiningDate: editingStudent.joiningDate?.trim() || undefined,
                    pendingFromMonth: editingStudent.pendingFromMonth?.trim() || undefined,
                    openingBalancePaise: Math.max(0, Math.round(editingStudent.openingBalancePaise || 0)),
                    guardianPhone: normalizedPhones[0] || editingStudent.guardianPhone,
                    guardianPhones: normalizedPhones,
                    guardianEmail: editingStudent.guardianEmail?.trim() || undefined,
                    dateOfBirth: editingStudent.dateOfBirth?.trim() || undefined,
                    address: editingStudent.address?.trim() || undefined,
                    photoUrl:
                      editingStudent.photoUrl && !editingStudent.photoUrl.startsWith('blob:')
                        ? editingStudent.photoUrl
                        : undefined,
                    photoR2Key: editingStudent.photoR2Key?.trim() || undefined,
                    cardUid: normalizeNfcUid(editingStudent.cardUid) || undefined,
                    cardCode: editingStudent.cardCode?.trim().toUpperCase() || editingStudent.cardCode,
                  };
                  if (!students.some((s) => s.id === normalizedEdit.id)) {
                    closeEditStudent();
                    setStuFeedbackTone('err');
                    setStuFeedback('This student was removed in another session, so these edits were not saved.');
                    return;
                  }
                  onUpdateStudent(normalizedEdit);
                  onAddAudit('UPDATE_STUDENT', 'student', normalizedEdit.loginId, `Updated profile, marks or dues for ${normalizedEdit.name}`);
                  closeEditStudent();
                }}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                Save Student Changes
              </button>
            </div>
          </>
        )}
      </ModalDialog>

      {/* ADMISSIONS TAB */}
      {subTab === 'admissions' && (
        <div className="space-y-4">
          <form onSubmit={handleAddAdmission} className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0F2942]">Add Walk-In Admission Enquiry</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                aria-label="Applicant Name"
                value={admApplicant}
                onChange={(e) => setAdmApplicant(e.target.value)}
                placeholder="Applicant Name *"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                aria-label="Target Class"
                value={admClass}
                onChange={(e) => { admClassTouchedRef.current = true; setAdmClass(e.target.value); }}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {Array.from(new Set([...classes.map((c) => c.name), 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10'])).map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <input
                required
                aria-label="Guardian Name"
                value={admGuardian}
                onChange={(e) => setAdmGuardian(e.target.value)}
                placeholder="Guardian Name *"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                aria-label="Guardian Phone"
                value={admPhone}
                onChange={(e) => setAdmPhone(e.target.value)}
                placeholder="Phone"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                aria-label="Guardian Email"
                value={admEmail}
                onChange={(e) => setAdmEmail(e.target.value)}
                placeholder="Email (optional)"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                aria-label="Admission Notes"
                value={admNotes}
                onChange={(e) => setAdmNotes(e.target.value)}
                placeholder="Notes..."
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center justify-between">
              <span role="status" aria-live="polite" className="text-xs text-emerald-700">
                {admFeedback || `Converting an enquiry automatically assigns ${livePreviewId} and advances the counter.`}
              </span>
              <button type="submit" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Enquiry
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                aria-label="Search admission enquiries"
                value={admSearch}
                onChange={(e) => setAdmSearch(e.target.value)}
                placeholder="Search applicant, guardian, phone..."
                className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              aria-label="Filter enquiries by status"
              value={admStatusFilter}
              onChange={(e) => setAdmStatusFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="reviewed">Reviewed</option>
              <option value="approved">Approved</option>
              <option value="converted">Converted</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {admDocError && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {admDocError}
            </div>
          )}

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <p className="sm:hidden border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
              Swipe horizontally to view all enquiry columns →
            </p>
            <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Applicant</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Class</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Guardian</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                    <th scope="col" className="px-4 py-2.5 font-medium text-right">Workflow & CRUD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {admissionsPagination.pageItems.map((a) => {
                    const delKey = `adm:${a.id}`;
                    return (
                      <tr
                        key={a.id}
                        className="hover:bg-slate-50 transition-colors duration-150"
                      >
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{a.applicantName}</p>
                          {a.documentKey ? (
                            <button
                              type="button"
                              disabled={openingDocKey === a.documentKey}
                              onClick={() => void handleOpenAdmissionDoc(a.documentKey!)}
                              className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F2942] hover:underline disabled:opacity-60 cursor-pointer"
                            >
                              {openingDocKey === a.documentKey ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <FileText className="h-3 w-3" />
                              )}
                              <span>{a.documentName || 'View Document'}</span>
                              <Download className="h-2.5 w-2.5" />
                            </button>
                          ) : (
                            <p className="text-[11px] text-slate-500">{a.documentName || a.notes || a.createdAt}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5">{a.targetClass}</td>
                        <td className="px-4 py-2.5">
                          {a.guardianName} · <span className="font-mono text-slate-500">{a.phone}</span>
                        </td>
                        <td className="px-4 py-2.5 capitalize font-medium text-slate-700">{a.status}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {a.status !== 'converted' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onUpdateAdmission({ ...a, status: 'approved' })}
                                  className="text-emerald-700 hover:underline cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateAdmission({ ...a, status: 'rejected' })}
                                  className="text-amber-700 hover:underline cursor-pointer"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  disabled={convertingAdmId === a.id}
                                  onClick={async () => {
                                    setConvertingAdmId(a.id);
                                    try {
                                      const created = await onConvertAdmission(a);
                                      if (created) {
                                        setAdmFeedback(`Converted ${a.applicantName} → Student ID ${created.loginId}`);
                                      }
                                    } finally {
                                      setConvertingAdmId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-[#0F2942] px-2.5 py-1 text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                                >
                                  {convertingAdmId === a.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Check className="h-3 w-3" />
                                  )}
                                  {convertingAdmId === a.id ? 'Converting...' : 'Convert'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              aria-label={`Edit enquiry for ${a.applicantName}`}
                              onClick={() => openEditAdm(a)}
                              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {confirmDeleteKey === delKey ? (
                              <span className="anim-origin-pop inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteAdmission(a.id);
                                    onAddAudit('DELETE_ADMISSION', 'admission', a.id, `Deleted enquiry ${a.applicantName}`);
                                    setConfirmDeleteKey(null);
                                  }}
                                  className="ring-1 ring-rose-300 rounded bg-rose-700 px-2 py-0.5 text-[10px] font-semibold text-white transition-transform active:scale-95 cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Delete enquiry for ${a.applicantName}`}
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {admissionsPagination.pageItems.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-4">
                        {admSearch.trim() || admStatusFilter !== 'all' ? (
                          <EmptyStateCard
                            compact
                            icon={UserPlus}
                            title="No matching enquiries"
                            subtitle="Try clearing your search or status filter to see all admission enquiries."
                            actionLabel="Clear filters"
                            onAction={() => {
                              setAdmSearch('');
                              setAdmStatusFilter('all');
                            }}
                          />
                        ) : (
                          <EmptyStateCard
                            compact
                            icon={UserPlus}
                            title="No enquiries waiting"
                            subtitle="You're all caught up. Use the form above whenever a family submits a walk-in enquiry."
                          />
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <ClientPaginationBar
              page={admissionsPagination.page}
              pageSize={admissionsPagination.pageSize}
              totalItems={admissionsPagination.totalItems}
              totalPages={admissionsPagination.totalPages}
              startIndex={admissionsPagination.startIndex}
              endIndex={admissionsPagination.endIndex}
              label="enquiries"
              onPageSizeChange={admissionsPagination.setPageSize}
              onPrev={admissionsPagination.prevPage}
              onNext={admissionsPagination.nextPage}
            />
          </div>
        </div>
      )}

      {/* EDIT ADMISSION MODAL */}
      <ModalDialog
        open={Boolean(editingAdm)}
        onClose={closeEditAdm}
        title="Edit Admission Enquiry"
        showCloseButton
        closeButtonLabel="Close"
        maxWidthClass="max-w-lg"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
        panelClassName="w-full rounded-xl bg-white p-6 shadow-xl space-y-4"
      >
        {editingAdm && (
          <>
            {editAdmStaleNotice && (
              <div role="status" aria-live="polite" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {editAdmStaleNotice}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <input aria-label="Applicant name" value={editingAdm.applicantName} onChange={(e) => setEditingAdm({ ...editingAdm, applicantName: e.target.value })} placeholder="Applicant" className="rounded border border-slate-300 px-3 py-1.5" />
              <select
                aria-label="Target class"
                value={editingAdm.targetClass}
                onChange={(e) => setEditingAdm({ ...editingAdm, targetClass: e.target.value })}
                className="rounded border border-slate-300 bg-white px-3 py-1.5"
              >
                {Array.from(new Set([...classNameOptions, editingAdm.targetClass])).map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <input aria-label="Guardian name" value={editingAdm.guardianName} onChange={(e) => setEditingAdm({ ...editingAdm, guardianName: e.target.value })} placeholder="Guardian" className="rounded border border-slate-300 px-3 py-1.5" />
              <input aria-label="Guardian phone" value={editingAdm.phone} onChange={(e) => setEditingAdm({ ...editingAdm, phone: e.target.value })} placeholder="Phone" className="rounded border border-slate-300 px-3 py-1.5" />
              <input aria-label="Guardian email" value={editingAdm.email} onChange={(e) => setEditingAdm({ ...editingAdm, email: e.target.value })} placeholder="Email" className="rounded border border-slate-300 px-3 py-1.5" />
              <select aria-label="Enquiry status" value={editingAdm.status} onChange={(e) => setEditingAdm({ ...editingAdm, status: e.target.value as AdmissionRecord['status'] })} className="rounded border border-slate-300 bg-white px-3 py-1.5">
                <option value="pending">Pending</option>
                <option value="reviewed">Reviewed</option>
                <option value="approved">Approved</option>
                <option value="converted">Converted</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <textarea aria-label="Admission enquiry notes" rows={2} value={editingAdm.notes} onChange={(e) => setEditingAdm({ ...editingAdm, notes: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeEditAdm} className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded border border-slate-300 px-4 py-2 text-xs cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  if (!admissions.some((a) => a.id === editingAdm.id)) {
                    closeEditAdm();
                    setAdmFeedback('This enquiry was removed in another session, so these edits were not saved.');
                    return;
                  }
                  onUpdateAdmission(editingAdm);
                  onAddAudit('UPDATE_ADMISSION', 'admission', editingAdm.id, `Updated enquiry for ${editingAdm.applicantName}`);
                  closeEditAdm();
                }}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer"
              >
                Save Enquiry
              </button>
            </div>
          </>
        )}
      </ModalDialog>

      {/* CLASSES TAB */}
      {subTab === 'classes' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {classes.map((c) => {
              const liveCount = getClassStudentCount(c);
              const delKey = `cls:${c.id}`;
              return (
                <div
                  key={c.id}
                  className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between gap-3 transition-shadow duration-150 hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-medium text-slate-500">
                          Class Teacher: <span className="text-[#0F2942] font-semibold">{c.teacherName || 'Unassigned'}</span>
                        </p>
                        <h3 className="mt-0.5 font-display text-xl font-semibold text-[#0F2942]">
                          {sectionsEnabled && c.section ? `${c.name} — ${c.section}` : c.name}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditClass(c)}
                          aria-label={`Edit class ${c.name}`}
                          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Edit class & teacher"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {confirmDeleteKey === delKey ? (
                          <span className="anim-origin-pop inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteClass(c.id);
                                onAddAudit('DELETE_CLASS', 'class', formatClassLabel(c.name, c.section, sectionsEnabled), 'Deleted class record');
                                setConfirmDeleteKey(null);
                              }}
                              className="ring-1 ring-rose-300 rounded bg-rose-700 px-2 py-0.5 text-[10px] font-semibold text-white transition-transform active:scale-95 cursor-pointer"
                            >
                              Del
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            aria-label={`Delete class ${c.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete class"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    {c.coTeachers && c.coTeachers.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-slate-600">
                        Co-teachers / Managers: {c.coTeachers.join(', ')}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex justify-between text-xs font-mono tabular-nums">
                      <span>
                        Students: <strong>{liveCount}</strong> / {c.capacity ?? '∞'}
                      </span>
                      <span>Fee: ₹{c.monthlyFee.toLocaleString('en-IN')}/mo</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStuClassFilter(formatClassLabel(c.name, c.section, sectionsEnabled));
                        setSubTab('students');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F2942] hover:underline cursor-pointer"
                    >
                      <Users className="h-3 w-3" /> View Students in {formatClassLabel(c.name, c.section, sectionsEnabled)}
                    </button>
                  </div>
                </div>
              );
            })}
            {classes.length === 0 && (
              <div className="sm:col-span-2">
                <EmptyStateCard
                  icon={GraduationCap}
                  title="No classes set up yet"
                  subtitle="Create your first class on the right to organize students, teachers, and monthly fees."
                />
              </div>
            )}
          </div>

          <form onSubmit={handleSaveClass} className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-5 space-y-3 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F2942]">
                {editingClassId
                  ? 'Edit Class & Managers'
                  : sectionsEnabled
                    ? 'Create Class / Section'
                    : 'Create Class'}
              </h3>
              {editingClassId && (
                <button type="button" onClick={resetClassForm} className="text-xs text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              )}
            </div>
            <label className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={sectionsEnabled}
                disabled={sectionToggleSaving}
                onChange={(e) => void handleToggleSectionsEnabled(e.target.checked)}
              />
              <span>
                <strong>Keep Sections (A, B, C...)?</strong>
                <span className="block text-[10px] text-emerald-800 mt-0.5">
                  {sectionsEnabled
                    ? 'ON: This school uses sections inside classes.'
                    : 'OFF: Sections are hidden everywhere for this school — only Classes are used.'}
                </span>
              </span>
            </label>
            <input aria-label="Class name" required value={clsName} onChange={(e) => setClsName(e.target.value)} placeholder="Grade 9" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            {sectionsEnabled && (
              <input aria-label="Section name" value={clsSection} onChange={(e) => setClsSection(e.target.value)} placeholder="Section (e.g., A)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            )}
            <PremiumNumberInput aria-label="Class capacity" value={clsCap} onChange={(e) => setClsCap(e.target.value)} placeholder="Capacity (blank = Unlimited)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <PremiumNumberInput aria-label="Monthly Fee" value={clsFee} onChange={(e) => setClsFee(e.target.value)} placeholder="Monthly Fee (₹)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Primary Class Teacher (Manager)</label>
              <select
                value={clsTeacherId}
                onChange={(e) => { clsTeacherTouchedRef.current = true; setClsTeacherId(e.target.value); }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">Unassigned</option>
                {staff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} ({st.department})
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Co-Teachers / Subject Managers</label>
              <div className="max-h-32 overflow-y-auto space-y-1 rounded border border-slate-200 p-2 bg-slate-50">
                {staff
                  .filter((st) => st.id !== clsTeacherId)
                  .map((st) => {
                    const checked = clsCoTeachers.includes(st.name);
                    return (
                      <label key={st.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setClsCoTeachers((prev) =>
                              checked ? prev.filter((n) => n !== st.name) : [...prev, st.name]
                            )
                          }
                        />
                        <span>{st.name}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <button type="submit" className="min-h-[40px] w-full rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer">
              {editingClassId ? 'Save Class Changes' : 'Add Class'}
            </button>
          </form>
        </div>
      )}

      {/* STAFF TAB */}
      {subTab === 'staff' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 space-y-4">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <p className="sm:hidden border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
                Swipe horizontally to view all staff columns →
              </p>
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">Name / ID</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Role & Managed Classes</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Modules</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Salary</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {staff.map((st) => {
                      const delKey = `stf:${st.id}`;
                      return (
                        <tr
                          key={st.id}
                          className="hover:bg-slate-50 transition-colors duration-150"
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {st.photoUrl || st.photoR2Key ? (
                                <SafeImage
                                  src={st.photoUrl && !st.photoUrl.startsWith('blob:') ? st.photoUrl : undefined}
                                  r2Key={st.photoR2Key}
                                  alt={`${st.name} photo`}
                                  className="h-10 w-8 shrink-0 rounded border border-slate-200 object-cover"
                                />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="inline-flex h-10 w-8 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-100 text-slate-400"
                                >
                                  <User className="h-4 w-4" />
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900">{st.name}</p>
                                <p className="font-mono text-[11px] text-slate-500">{st.loginId} · {st.cardCode}</p>
                                {st.email && <p className="text-[10px] text-slate-500 truncate max-w-[180px]">{st.email}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="capitalize">{st.role.replace('_', ' ')} · {st.department}</p>
                            <p className="text-[11px] text-slate-500">
                              Classes: {st.assignedClasses.length ? st.assignedClasses.join(', ') : 'None'}
                            </p>
                            {st.assignedSubjects && st.assignedSubjects.length > 0 && (
                              <p className="text-[11px] text-[#0F2942] font-medium">
                                Subjects: {st.assignedSubjects.join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 text-[11px]">{st.modules.join(', ')}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            ₹{st.salary.toLocaleString('en-IN')}
                            <p className="text-[10px] text-slate-500">Leave bal: {st.leaveBalance}</p>
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setPayslipStaffId(st.id)}
                                className="rounded px-2 py-1 text-[11px] text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                              >
                                Payslip
                              </button>
                              <button
                                type="button"
                                onClick={() => setLeaveTargetStaffId(st.id)}
                                className="rounded px-2 py-1 text-[11px] text-amber-800 hover:bg-amber-50 cursor-pointer"
                              >
                                Leave
                              </button>
                              <button
                                type="button"
                                aria-label={`Edit ${st.name}`}
                                onClick={() => startEditStaff(st)}
                                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              {confirmDeleteKey === delKey ? (
                                <span className="anim-origin-pop inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteStaff(st.id);
                                      onAddAudit('DELETE_STAFF', 'staff', st.loginId, `Deleted staff ${st.name}`);
                                      setConfirmDeleteKey(null);
                                    }}
                                    className="ring-1 ring-rose-300 rounded bg-rose-700 px-2 py-0.5 text-[10px] font-semibold text-white transition-transform active:scale-95 cursor-pointer"
                                  >
                                    Del
                                  </button>
                                  <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Delete ${st.name}`}
                                  onClick={() => setConfirmDeleteKey(delKey)}
                                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {staff.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-4">
                          <EmptyStateCard
                            compact
                            icon={Briefcase}
                            title="No staff members yet"
                            subtitle="Add your teachers and office staff on the right to assign classes, subjects, and ERP modules."
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Leave Requests Queue */}
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#0F2942]">Staff Leave Requests</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {staff.flatMap((st) =>
                  st.leaveRequests.map((lv) => (
                    <div key={`${st.id}-${lv.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-semibold text-slate-900">{st.name}</span> ·{' '}
                        <span className="font-mono text-slate-500">{lv.date}</span> — {lv.reason}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="capitalize font-medium text-slate-600">{lv.status}</span>
                        {lv.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = {
                                  ...st,
                                  leaveBalance: Math.max(0, st.leaveBalance - 1),
                                  leaveRequests: st.leaveRequests.map((r) =>
                                    r.id === lv.id ? { ...r, status: 'approved' as const } : r
                                  ),
                                };
                                onUpdateStaff(updated);
                                onAddAudit('APPROVE_LEAVE', 'staff', st.loginId, `Approved leave on ${lv.date}`);
                              }}
                              className="text-emerald-700 hover:underline cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = {
                                  ...st,
                                  leaveRequests: st.leaveRequests.map((r) =>
                                    r.id === lv.id ? { ...r, status: 'rejected' as const } : r
                                  ),
                                };
                                onUpdateStaff(updated);
                                onAddAudit('REJECT_LEAVE', 'staff', st.loginId, `Rejected leave on ${lv.date}`);
                              }}
                              className="text-rose-700 hover:underline cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {staff.every((st) => st.leaveRequests.length === 0) && (
                  <EmptyStateCard
                    compact
                    icon={CalendarCheck2}
                    title="You're all caught up"
                    subtitle="No staff leave requests are waiting for review right now."
                    className="my-2"
                  />
                )}
              </div>
              {leaveTargetStaffId && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-xs">
                  <span className="font-medium text-slate-700">
                    New leave for {staff.find((s) => s.id === leaveTargetStaffId)?.name}:
                  </span>
                  <PremiumDateInput value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="rounded border border-slate-300 px-2 py-1" />
                  <input value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} placeholder="Reason..." className="flex-1 min-w-[140px] rounded border border-slate-300 px-2 py-1" />
                  <button
                    type="button"
                    onClick={() => {
                      const target = staff.find((s) => s.id === leaveTargetStaffId);
                      if (!target || !leaveDate || !leaveReason.trim()) return;
                      onUpdateStaff({
                        ...target,
                        leaveRequests: [
                          { id: newRecordId('lv'), date: leaveDate, reason: leaveReason.trim(), status: 'pending' },
                          ...target.leaveRequests,
                        ],
                      });
                      setLeaveTargetStaffId(null);
                      setLeaveDate('');
                      setLeaveReason('');
                    }}
                    className="rounded bg-[#0F2942] px-3 py-1 text-white cursor-pointer"
                  >
                    Submit
                  </button>
                  <button type="button" onClick={() => setLeaveTargetStaffId(null)} className="text-slate-500 cursor-pointer">
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Add / Edit Staff Form */}
          <form onSubmit={handleSaveStaff} className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-5 space-y-3 h-fit text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F2942]">
                {editingStaffId ? 'Edit Staff Member' : 'Add Teacher / Office Staff'}
              </h3>
              {editingStaffId && (
                <button type="button" onClick={resetStaffForm} className="text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              )}
            </div>
            <UnifiedFileUploader
              folder="staff"
              schoolId={settings.schoolId}
              cropPreset="portrait"
              allowCamera
              cameraFacing="user"
              deleteRemoteOnRemove
              schoolLogoUrl={settings.schoolLogoUrl}
              schoolName={settings.schoolName}
              label="Passport Photo (3:4)"
              hint="Drag & drop, browse, or capture staff portrait photo"
              value={
                stPhotoUrl
                  ? {
                      key: stPhotoR2Key || 'staff-photo-preview',
                      url: stPhotoUrl,
                      name: stName.trim() ? `${stName.trim()} Photo` : 'Staff Photo',
                      contentType: 'image/webp',
                      size: 1,
                      mode: stPhotoR2Key && !stPhotoUrl.startsWith('blob:') ? 'cloudflare-r2' : 'prototype-local',
                    }
                  : null
              }
              onUploaded={(asset) => {
                const single = Array.isArray(asset) ? asset[0] : asset;
                if (single) {
                  setStPhotoUrl(single.url);
                  setStPhotoR2Key(single.key);
                }
              }}
              onRemove={() => {
                setStPhotoUrl('');
                setStPhotoR2Key('');
              }}
            />
            <input aria-label="Staff Full Name" required value={stName} onChange={(e) => setStName(e.target.value)} placeholder="Full Name *" className="w-full rounded border border-slate-300 px-3 py-2" />
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Staff role" value={stRole} onChange={(e) => setStRole(e.target.value as 'teacher' | 'office_staff')} className="rounded border border-slate-300 bg-white px-2 py-2">
                <option value="teacher">Teacher</option>
                <option value="office_staff">Office Staff</option>
              </select>
              <input aria-label="Staff login ID" value={stLoginId} onChange={(e) => setStLoginId(e.target.value)} placeholder="ID (auto)" className="rounded border border-slate-300 px-2 py-2 font-mono" />
            </div>
            <input aria-label="Staff Google Email" value={stEmail} onChange={(e) => setStEmail(e.target.value)} type="email" placeholder="Google Email (links teacher login)" className="w-full rounded border border-slate-300 px-3 py-2" />
            <input aria-label="Department" value={stDept} onChange={(e) => setStDept(e.target.value)} placeholder="Department" className="w-full rounded border border-slate-300 px-3 py-2" />
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Staff phone" value={stPhone} onChange={(e) => setStPhone(e.target.value)} placeholder="Phone" className="rounded border border-slate-300 px-2 py-2" />
              <input aria-label="Staff NFC card code" value={stCard} onChange={(e) => setStCard(e.target.value)} placeholder="NFC Card Code" className="rounded border border-slate-300 px-2 py-2 font-mono" />
            </div>
            <input aria-label="Staff NFC hardware UUID" value={stCardUid} onChange={(e) => setStCardUid(e.target.value)} placeholder="NFC Hardware UUID (optional)" className="w-full rounded border border-slate-300 px-3 py-2 font-mono" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-600">Salary (₹)</label>
                <PremiumNumberInput value={stSalary} onChange={(e) => setStSalary(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600">Leave Balance</label>
                <PremiumNumberInput value={stLeaveBal} onChange={(e) => setStLeaveBal(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Assigned Classes</label>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(
                  new Set(classes.map((c) => formatClassLabel(c.name, c.section, sectionsEnabled)))
                )
                  .filter(Boolean)
                  .map((tag) => {
                    const active = stClasses.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setStClasses((prev) => (active ? prev.filter((x) => x !== tag) : [...prev, tag]))
                        }
                        className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                          active ? 'border-[#0F2942] bg-[#0F2942] text-white' : 'border-slate-300 bg-white text-slate-600'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Assigned Subjects (for Exam Marks)</label>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...DEFAULT_SUBJECTS, ...stSubjects])).map((subj) => {
                  const active = stSubjects.includes(subj);
                  return (
                    <button
                      key={subj}
                      type="button"
                      onClick={() =>
                        setStSubjects((prev) => (active ? prev.filter((x) => x !== subj) : [...prev, subj]))
                      }
                      className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                        active ? 'border-amber-600 bg-amber-600 text-white' : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  value={stCustomSubject}
                  onChange={(e) => setStCustomSubject(e.target.value)}
                  placeholder="Add custom subject..."
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const s = stCustomSubject.trim();
                    if (!s || stSubjects.includes(s)) return;
                    setStSubjects((prev) => [...prev, s]);
                    setStCustomSubject('');
                  }}
                  className="rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50 cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Granted ERP Modules</label>
              <div className="flex flex-wrap gap-1.5">
                {OFFICE_MODULES.map((m) => {
                  const active = stModules.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        setStModules((prev) => (active ? prev.filter((x) => x !== m) : [...prev, m]))
                      }
                      className={`rounded border px-2 py-0.5 text-[11px] capitalize cursor-pointer ${
                        active ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
            {staffFormError && (
              <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800">
                {staffFormError}
              </p>
            )}
            <button type="submit" className="min-h-[40px] w-full rounded-md bg-[#0F2942] px-4 py-2 font-medium text-white cursor-pointer">
              {editingStaffId ? 'Save Staff Changes' : 'Add Staff Member'}
            </button>
          </form>
        </div>
      )}

      {/* PRINTABLE PAYSLIP MODAL */}
      <ModalDialog
        open={Boolean(payslipStaff)}
        onClose={() => setPayslipStaffId(null)}
        titleId="payslip-modal-title"
        maxWidthClass="max-w-md"
        panelClassName="w-full rounded-xl bg-white p-6 shadow-xl space-y-4"
      >
        {payslipStaff && (
          <>
            <div className="flex items-center justify-between no-print">
              <h3 id="payslip-modal-title" className="text-sm font-semibold text-[#0F2942]">Salary Payslip Preview</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
                </button>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setPayslipStaffId(null)}
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="print-only-area rounded-lg border border-slate-300 p-4 text-xs space-y-3">
              <div className="flex justify-between border-b border-slate-200 pb-2">
                <div>
                  <p className="font-display text-lg font-semibold text-[#0F2942]">{settings.schoolName}</p>
                  <p className="text-slate-500">Monthly Salary Slip</p>
                </div>
                <span className="font-mono text-slate-500">{new Date().toISOString().slice(0, 7)}</span>
              </div>
              <p><strong>Employee:</strong> {payslipStaff.name} ({payslipStaff.loginId})</p>
              <p><strong>Department:</strong> {payslipStaff.department}</p>
              <p><strong>Leave Balance:</strong> {payslipStaff.leaveBalance} days</p>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-mono text-sm font-semibold text-[#0F2942]">
                <span>Net Payable</span>
                <span>₹{payslipStaff.salary.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </>
        )}
      </ModalDialog>
    </div>
  );
};
