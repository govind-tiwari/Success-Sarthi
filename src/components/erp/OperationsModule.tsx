'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Award, Bell, BookOpen, Calendar, Download, Edit3, FileText, Loader2, Lock, MailCheck, Package, Plus, RefreshCw, Send, Trash2, Users, X } from 'lucide-react';
import { getFirebaseAuthHeaders } from '../../lib/backend/providers/firebase/auth';
import { ModalDialog } from '../ui/ModalDialog';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { AdminPageHeader } from '../ui/AdminPrimitives';
import { SlidingTabPill } from '../ui/motion';
import { ClientPaginationBar, useClientPagination } from '../ui/ClientPaginationBar';
import { UnifiedFileUploader, type UploadedAsset } from '../ui/UnifiedFileUploader';
import { getPresignedDownloadUrl } from '../../lib/storage/r2';
import {
  DEFAULT_EXAMS,
  DEFAULT_SUBJECTS,
  calculateGrade,
  formatClassLabel,
  splitClassTag, newRecordId } from '../../lib/erpHelpers';
import {
  ASSIGNABLE_ROLES,
  ROLE_LABELS,
  getRoleDisplayLabel,
  isOwnerRole,
  normalizeRole,
  type AssignableRole,
} from '../../lib/auth/permissions';
import type {
  AcademicAttachment,
  AcademicItem,
  ApprovalStatus,
  AuditEntry,
  HolidayEvent,
  InventoryItem,
  NoticeRecord,
  NotificationOutboxRecord,
  SchoolClass,
  StaffRecord,
  StudentRecord,
  UserProfileRecord,
  UserRole,
} from '../../types/erp';
import { parseOptionalNumber, PremiumDateInput, PremiumNumberInput, SearchableSelect, validateNumericDraft } from '@/components/ui/FormControls';

function todayLocalDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tomorrowLocalDateKey(fromIso?: string): string {
  const base = fromIso && /^\d{4}-\d{2}-\d{2}/.test(fromIso)
    ? new Date(`${fromIso.slice(0, 10)}T00:00:00`)
    : new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + 1);
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(fallback.getDate()).padStart(2, '0')}`;
  }
  base.setDate(base.getDate() + 1);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
}

function isPastDueHomework(item: AcademicItem): boolean {
  return (
    item.kind === 'homework' &&
    item.published &&
    Boolean(item.dueDate) &&
    (item.dueDate || '').slice(0, 10) < todayLocalDateKey()
  );
}

function defaultColumnsForKind(kind: AcademicItem['kind']): string[] {
  return kind === 'exam' ? ['Date', 'Time', 'Subject'] : ['Day', 'Time', 'Subject'];
}

function defaultRowsForColumns(colCount: number): string[][] {
  return [
    Array.from({ length: colCount }, () => ''),
    Array.from({ length: colCount }, () => ''),
  ];
}

function normalizeTablePayload(
  columns: string[],
  rows: string[][]
): { tableColumns?: string[]; tableRows?: string[][] } {
  const cleanCols = columns.map((c, idx) => c.trim() || `Column ${idx + 1}`);
  if (cleanCols.length === 0) return {};
  const cleanRows = rows
    .map((r) => cleanCols.map((_, idx) => (r[idx] ?? '').trim()))
    .filter((r) => r.some((cell) => cell.length > 0));
  if (cleanRows.length === 0) return {};
  return { tableColumns: cleanCols, tableRows: cleanRows };
}

const AcademicTablePreview: React.FC<{
  columns: string[];
  rows: string[][];
  title?: string;
}> = ({ columns, rows, title }) => {
  if (!columns.length || !rows.length) return null;
  return (
    <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
      <table className="w-full min-w-[360px] text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[#0F2942]">
          <tr>
            {columns.map((col, idx) => (
              <th scope="col" key={idx} className="px-3 py-2 font-semibold whitespace-nowrap">
                {col || `Column ${idx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, rIdx) => (
            <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/40' : ''}>
              {columns.map((_, cIdx) => (
                <td key={cIdx} className="px-3 py-2 text-slate-700 align-top">
                  {row[cIdx] || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {title && (
        <p className="sr-only">Table preview for {title}</p>
      )}
    </div>
  );
};

interface SpreadsheetTableEditorProps {
  kindLabel: string;
  columns: string[];
  rows: string[][];
  onChange: (nextColumns: string[], nextRows: string[][]) => void;
}

const SpreadsheetTableEditor: React.FC<SpreadsheetTableEditorProps> = ({
  kindLabel,
  columns,
  rows,
  onChange,
}) => {
  const [showPreview, setShowPreview] = useState(true);
  const safeCols = columns.length > 0 ? columns : ['Day', 'Time', 'Subject'];
  const normalizedPreview = normalizeTablePayload(safeCols, rows);

  const handleHeaderChange = (cIdx: number, val: string) => {
    const nextCols = safeCols.map((c, i) => (i === cIdx ? val : c));
    onChange(nextCols, rows);
  };

  const handleCellChange = (rIdx: number, cIdx: number, val: string) => {
    const nextRows = rows.map((row, ri) =>
      ri === rIdx ? safeCols.map((_, ci) => (ci === cIdx ? val : row[ci] ?? '')) : row
    );
    onChange(safeCols, nextRows);
  };

  const handleAddRow = () => {
    onChange(safeCols, [...rows, Array.from({ length: safeCols.length }, () => '')]);
  };

  const handleDeleteRow = (rIdx: number) => {
    const next = rows.filter((_, i) => i !== rIdx);
    onChange(safeCols, next.length > 0 ? next : [Array.from({ length: safeCols.length }, () => '')]);
  };

  const handleAddColumn = () => {
    const nextCols = [...safeCols, `Column ${safeCols.length + 1}`];
    const nextRows = rows.map((row) => [...row, '']);
    onChange(nextCols, nextRows);
  };

  const handleRemoveColumn = (cIdx: number) => {
    if (safeCols.length <= 1) return;
    const nextCols = safeCols.filter((_, i) => i !== cIdx);
    const nextRows = rows.map((row) => row.filter((_, i) => i !== cIdx));
    onChange(nextCols, nextRows);
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-semibold text-[#0F2942] [overflow-wrap:anywhere]">
            Option B: Spreadsheet-Style Editor ({kindLabel})
          </p>
          <p className="text-[11px] text-slate-500">
            Edit headers and cells inline, add/remove rows or columns. Visible to students until you delete this entry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add Row
          </button>
          <button
            type="button"
            onClick={handleAddColumn}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add Column
          </button>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {showPreview ? 'Hide Preview' : 'Live Preview'}
          </button>
        </div>
      </div>

      <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
        <table className="w-full min-w-[460px] text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-100/80">
            <tr>
              {safeCols.map((col, cIdx) => (
                <th scope="col" key={cIdx} className="p-2 align-middle">
                  <div className="flex items-center gap-1">
                    <input
                      aria-label={`Column ${cIdx + 1} header`}
                      value={col}
                      onChange={(e) => handleHeaderChange(cIdx, e.target.value)}
                      placeholder={`Column ${cIdx + 1}`}
                      className="w-full min-w-[90px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F2942]"
                    />
                    {safeCols.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveColumn(cIdx)}
                        aria-label={`Remove column ${col || cIdx + 1}`}
                        title="Remove column"
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th scope="col" className="w-12 p-2 text-center text-[10px] font-medium text-slate-500">Row</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {safeCols.map((col, cIdx) => (
                  <td key={cIdx} className="p-1.5">
                    <input
                      aria-label={`Row ${rIdx + 1}, ${col || `Column ${cIdx + 1}`}`}
                      value={row[cIdx] ?? ''}
                      onChange={(e) => handleCellChange(rIdx, cIdx, e.target.value)}
                      placeholder={`Enter ${col || 'value'}`}
                      className="w-full min-w-[90px] rounded border border-slate-200 px-2 py-1 text-xs focus:border-[#0F2942] focus:outline-none"
                    />
                  </td>
                ))}
                <td className="p-1.5 text-center">
                  <button
                    type="button"
                    onClick={() => handleDeleteRow(rIdx)}
                    aria-label={`Delete row ${rIdx + 1}`}
                    title="Delete row"
                    className="inline-flex items-center justify-center rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showPreview && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-600">
            Live Preview Table (student portal view)
          </p>
          {normalizedPreview.tableColumns && normalizedPreview.tableRows ? (
            <AcademicTablePreview
              columns={normalizedPreview.tableColumns}
              rows={normalizedPreview.tableRows}
              title={kindLabel}
            />
          ) : (
            <p className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-2.5 text-[11px] text-slate-500">
              Fill at least one cell above to preview the formatted table.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

interface Props {
  section: 'academics' | 'notices' | 'operations' | 'audit';
  schoolId?: string;
  schoolName?: string;
  schoolLogoUrl?: string;
  sectionsEnabled?: boolean;
  currentUserRole?: UserRole | null;
  currentUserEmail?: string;
  currentUserName?: string;
  backendKind?: 'local' | 'supabase' | 'aws';
  classes?: SchoolClass[];
  academics: AcademicItem[];
  notices: NoticeRecord[];
  inventory: InventoryItem[];
  holidays: HolidayEvent[];
  staff: StaffRecord[];
  students: StudentRecord[];
  auditLogs: AuditEntry[];
  users?: UserProfileRecord[];
  onAddAcademic: (item: AcademicItem) => void;
  onUpdateAcademic: (item: AcademicItem) => void;
  onDeleteAcademic: (id: string) => void;
  onAddNotice: (notice: NoticeRecord) => void;
  onUpdateNotice: (notice: NoticeRecord) => void;
  onDeleteNotice: (id: string) => void;
  onAddInventory: (item: InventoryItem) => void;
  onUpdateInventory: (item: InventoryItem) => void;
  onDeleteInventory: (id: string) => void;
  onAddHoliday: (h: HolidayEvent) => void;
  onUpdateHoliday: (h: HolidayEvent) => void;
  onDeleteHoliday: (id: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
  onMarksSubmitted?: (payload: {
    updatedStudents: StudentRecord[];
    createdNotices: NoticeRecord[];
    auditEntry?: AuditEntry;
  }) => void;
}

export const OperationsModule: React.FC<Props> = ({
  section,
  schoolId = 'success-sarthi',
  schoolName,
  schoolLogoUrl,
  sectionsEnabled = true,
  currentUserRole = null,
  currentUserEmail,
  currentUserName,
  backendKind = 'supabase',
  classes = [],
  academics,
  notices,
  inventory,
  holidays,
  staff,
  students,
  users = [],
  onAddAcademic,
  onUpdateAcademic,
  onDeleteAcademic,
  onAddNotice,
  onUpdateNotice,
  onDeleteNotice,
  onAddInventory,
  onUpdateInventory,
  onDeleteInventory,
  onAddHoliday,
  onUpdateHoliday,
  onDeleteHoliday,
  onAddAudit,
  onMarksSubmitted,
}) => {
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Academics & Exam Marks Entry
  const [acSubTab, setAcSubTab] = useState<'schedule' | 'marks'>('schedule');
  const [acKindFilter, setAcKindFilter] = useState<'all' | AcademicItem['kind']>('all');
  const [acKind, setAcKind] = useState<AcademicItem['kind']>('homework');
  const [acClass, setAcClass] = useState(classes[0]?.name || 'Grade 5');
  const [acSection, setAcSection] = useState(classes[0]?.section || 'A');
  const [acSubject, setAcSubject] = useState('Mathematics');
  const [acTitle, setAcTitle] = useState('');
  const [acDescription, setAcDescription] = useState('');
  const [acDueDate, setAcDueDate] = useState(() => tomorrowLocalDateKey());
  const [acPublished, setAcPublished] = useState(true);
  const [acTableColumns, setAcTableColumns] = useState<string[]>(() => defaultColumnsForKind('timetable'));
  const [acTableRows, setAcTableRows] = useState<string[][]>(() => defaultRowsForColumns(3));
  const [acAttachments, setAcAttachments] = useState<AcademicAttachment[]>([]);
  const [acSlot, setAcSlot] = useState('Due next working day');
  const [acTeacher, setAcTeacher] = useState(staff[0]?.name || 'Teacher');
  const [editingAc, setEditingAc] = useState<AcademicItem | null>(null);
  const [downloadingAttKey, setDownloadingAttKey] = useState<string | null>(null);
  const [attError, setAttError] = useState<string | null>(null);

  const toAcademicAttachments = (assets: UploadedAsset[]): AcademicAttachment[] =>
    assets.map((a) => ({
      key: a.key,
      name: a.name,
      url: a.url && !a.url.startsWith('blob:') ? a.url : '',
      contentType: a.contentType,
      size: a.size,
    }));

  const toUploadedAssets = (attachments?: AcademicAttachment[]): UploadedAsset[] =>
    (attachments ?? []).map((a) => ({
      key: a.key,
      name: a.name,
      url: a.url,
      contentType: a.contentType,
      size: a.size,
      mode: a.key.startsWith('local-') || a.url.startsWith('blob:') ? 'prototype-local' : 'cloudflare-r2',
    }));

  const handleOpenAcademicAttachment = async (att: AcademicAttachment) => {
    setAttError(null);
    if (att.key && !att.key.startsWith('local-')) {
      setDownloadingAttKey(att.key);
      try {
        const res = await getPresignedDownloadUrl(att.key);
        window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
        return;
      } catch (err) {
        if (att.url) {
          window.open(att.url, '_blank', 'noopener,noreferrer');
          return;
        }
        setAttError(err instanceof Error ? err.message : 'Unable to download attachment.');
        return;
      } finally {
        setDownloadingAttKey(null);
      }
    }
    if (att.url) {
      window.open(att.url, '_blank', 'noopener,noreferrer');
    }
  };

  // Marks entry state
  const [mkExam, setMkExam] = useState<string>(DEFAULT_EXAMS[0]);
  const [mkCustomExam, setMkCustomExam] = useState('');
  const [mkClassTag, setMkClassTag] = useState(
    classes[0] ? formatClassLabel(classes[0].name, classes[0].section, sectionsEnabled) : (sectionsEnabled ? 'Grade 5-A' : 'Grade 5')
  );
  const [mkSubject, setMkSubject] = useState<string>(DEFAULT_SUBJECTS[0]);
  const [mkMaxScore, setMkMaxScore] = useState('100');
  const [mkScores, setMkScores] = useState<Record<string, string>>({});
  const [mkNotifyStudent, setMkNotifyStudent] = useState(true);
  const [mkNotifyClassTeacher, setMkNotifyClassTeacher] = useState(true);
  const [mkSubmitting, setMkSubmitting] = useState(false);

  // Notices CRUD
  const [ntTitle, setNtTitle] = useState('');
  const [ntBody, setNtBody] = useState('');
  const [ntAudience, setNtAudience] = useState<NoticeRecord['audience']>('everyone');
  const [ntTargetClass, setNtTargetClass] = useState(classes[0]?.name || 'Grade 5');
  const [ntTargetSection, setNtTargetSection] = useState(
    classes[0] ? formatClassLabel(classes[0].name, classes[0].section, sectionsEnabled) : (sectionsEnabled ? 'Grade 5-A' : 'Grade 5')
  );
  const [ntTargetStudentClassFilter, setNtTargetStudentClassFilter] = useState('all');
  const [ntTargetStudentId, setNtTargetStudentId] = useState(students[0]?.id || '');
  const [ntChannel, setNtChannel] = useState<NoticeRecord['channel']>('both');
  const [ntStatus, setNtStatus] = useState<NoticeRecord['status']>('sent');
  const [ntScheduledAt, setNtScheduledAt] = useState('');
  const [ntSubmitting, setNtSubmitting] = useState(false);
  const [editingNt, setEditingNt] = useState<NoticeRecord | null>(null);

  // Inventory CRUD
  const [invKind, setInvKind] = useState<InventoryItem['kind']>('book_set');
  const [invSku, setInvSku] = useState('');
  const [invTitle, setInvTitle] = useState('');
  const [invClassTag, setInvClassTag] = useState('All Grades');
  const [invPrice, setInvPrice] = useState('');
  const [invStock, setInvStock] = useState('10');
  const [editingInv, setEditingInv] = useState<InventoryItem | null>(null);
  const [editingInvDrafts, setEditingInvDrafts] = useState<Record<string, string>>({});
  const [editingInvError, setEditingInvError] = useState<string | null>(null);
  const [issueBookId, setIssueBookId] = useState<string | null>(null);
  const [issueStudentName, setIssueStudentName] = useState(students[0]?.name || '');
  const [issueDueDate, setIssueDueDate] = useState('2027-01-15');

  // Holiday CRUD
  const [holTitle, setHolTitle] = useState('');
  const [holDate, setHolDate] = useState('');
  const [holKind, setHolKind] = useState<HolidayEvent['kind']>('holiday');
  const [editingHolId, setEditingHolId] = useState<string | null>(null);

  // Admin user management + notification outbox state. Backend audit records
  // are intentionally not shown in this ordinary admin UI.
  const [remoteUsers, setRemoteUsers] = useState<UserProfileRecord[] | null>(null);
  const [notifications, setNotifications] = useState<NotificationOutboxRecord[]>([]);
  const [adminStatusMsg, setAdminStatusMsg] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  const isOwner = isOwnerRole(currentUserRole);
  const isExecutive = normalizeRole(currentUserRole) === 'executive';
  const canViewAdminData = isOwner || isExecutive;
  const displayedUsers = remoteUsers && remoteUsers.length > 0 ? remoteUsers : users;

  const linkedStaff = useMemo(() => {
    const email = currentUserEmail?.trim().toLowerCase();
    const name = currentUserName?.trim().toLowerCase();
    return (
      staff.find((s) => (email && s.email?.trim().toLowerCase() === email)) ||
      staff.find((s) => (name && s.name.trim().toLowerCase() === name)) ||
      null
    );
  }, [staff, currentUserEmail, currentUserName]);

  const classTagOptions = useMemo(() => {
    const all = Array.from(new Set(classes.map((c) => formatClassLabel(c.name, c.section, sectionsEnabled)))).filter(Boolean);
    const fallback =
      all.length > 0
        ? all
        : Array.from(new Set(students.map((s) => formatClassLabel(s.className, s.section, sectionsEnabled)))).filter(Boolean);
    if (!canViewAdminData && linkedStaff?.assignedClasses?.length) {
      const normalizedAssigned = linkedStaff.assignedClasses.map((tag) => {
        const parsed = splitClassTag(tag, sectionsEnabled);
        return formatClassLabel(parsed.className, parsed.section, sectionsEnabled);
      });
      return fallback.filter((tag) => normalizedAssigned.includes(tag));
    }
    return fallback;
  }, [classes, students, canViewAdminData, linkedStaff, sectionsEnabled]);

  const uniqueClassNames = useMemo(() => {
    const fromClasses = classes.map((c) => c.name);
    const fromStudents = students.map((s) => s.className);
    return Array.from(new Set([...fromClasses, ...fromStudents, 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10']));
  }, [classes, students]);

  const subjectOptions = useMemo(() => {
    if (!canViewAdminData && linkedStaff?.assignedSubjects?.length) {
      return linkedStaff.assignedSubjects;
    }
    return DEFAULT_SUBJECTS;
  }, [canViewAdminData, linkedStaff]);

  // Reconcile local copies/selections with authoritative snapshot updates:
  // close edit dialogs for deleted records instead of resurrecting them on
  // save, and drop selections/defaults that no longer exist. Dirty drafts
  // for records that still exist are kept (no safe field-level merge here).
  useEffect(() => {
    if (editingAc && !academics.some((a) => a.id === editingAc.id)) {
      setEditingAc(null);
      setFeedback('That academic item was removed in another session, so the edit dialog was closed.');
    }
    if (editingNt && !notices.some((n) => n.id === editingNt.id)) {
      setEditingNt(null);
      setFeedback('That notice was removed in another session, so the edit dialog was closed.');
    }
    if (editingInv && !inventory.some((i) => i.id === editingInv.id)) {
      setEditingInv(null);
      setEditingInvDrafts({});
      setEditingInvError(null);
      setFeedback('That inventory item was removed in another session, so the edit dialog was closed.');
    }
    if (editingHolId && !holidays.some((h) => h.id === editingHolId)) {
      setEditingHolId(null);
      setHolTitle('');
      setHolDate('');
    }
    if (issueBookId && !inventory.some((i) => i.id === issueBookId)) {
      setIssueBookId(null);
    }
    if (confirmDeleteKey) {
      const [entity, id] = confirmDeleteKey.split(/:(.+)/);
      const exists =
        entity === 'ac'
          ? academics.some((a) => a.id === id)
          : entity === 'nt'
            ? notices.some((n) => n.id === id)
            : entity === 'inv'
              ? inventory.some((i) => i.id === id)
              : entity === 'hol'
                ? holidays.some((h) => h.id === id)
                : true;
      if (!exists) setConfirmDeleteKey(null);
    }
    if (staff.length > 0 && !staff.some((s) => s.name === acTeacher)) {
      setAcTeacher(staff[0].name);
    }
    if (students.length > 0 && !students.some((s) => s.id === ntTargetStudentId)) {
      setNtTargetStudentId(students[0].id);
    }
    if (students.length > 0 && issueStudentName && !students.some((s) => s.name === issueStudentName)) {
      setIssueStudentName('');
    }
    if (ntTargetStudentClassFilter !== 'all' && classes.length > 0) {
      const labels = new Set(
        classes.flatMap((c) => [c.name, formatClassLabel(c.name, c.section, sectionsEnabled)]),
      );
      if (!labels.has(ntTargetStudentClassFilter)) setNtTargetStudentClassFilter('all');
    }
    if (students.length > 0 && Object.keys(mkScores).length > 0) {
      const ids = new Set(students.map((s) => s.id));
      if (Object.keys(mkScores).some((id) => !ids.has(id))) {
        setMkScores((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))));
      }
    }
  }, [
    academics, notices, inventory, holidays, classes, staff, students, sectionsEnabled,
    editingAc, editingNt, editingInv, editingHolId, issueBookId, confirmDeleteKey,
    acTeacher, ntTargetStudentId, issueStudentName, ntTargetStudentClassFilter, mkScores,
  ]);

  const refreshAdminUsers = async () => {
    if (!canViewAdminData) return;
    setAdminLoading(true);
    setAdminStatusMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch(`/api/admin/users?schoolId=${encodeURIComponent(schoolId)}`, {
        headers,
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as {
        users?: UserProfileRecord[];
        notifications?: NotificationOutboxRecord[];
        error?: string;
      } | null;
      if (!res.ok) {
        setAdminStatusMsg(data?.error || 'Could not load remote admin user records.');
        return;
      }
      setRemoteUsers(data?.users ?? []);
      setNotifications(data?.notifications ?? []);
    } catch {
      setAdminStatusMsg('Admin user sync unavailable right now.');
    } finally {
      setAdminLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'audit' && canViewAdminData) {
      void refreshAdminUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, canViewAdminData, schoolId]);

  const handleUpdateUserAccess = async (
    targetUserId: string,
    patch: { role?: AssignableRole; approvalStatus?: ApprovalStatus }
  ) => {
    setAdminStatusMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ schoolId, targetUserId, ...patch }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAdminStatusMsg(data.error || 'Role update rejected by server.');
        return;
      }
      setAdminStatusMsg('User access updated successfully.');
      await refreshAdminUsers();
    } catch {
      setAdminStatusMsg('Network error updating user access.');
    }
  };

  const handleRetryNotification = async (notificationId: string) => {
    setAdminStatusMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/admin/notifications/retry', {
        method: 'POST',
        headers,
        body: JSON.stringify({ schoolId, notificationId }),
      });
      const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      setAdminStatusMsg(
        res.ok
          ? 'Notification retried successfully.'
          : data.error || `Retry result: ${data.status || 'failed'}`
      );
      await refreshAdminUsers();
    } catch {
      setAdminStatusMsg('Network error retrying notification.');
    }
  };

  const filteredAcademics = useMemo(
    () => academics.filter((a) => acKindFilter === 'all' || a.kind === acKindFilter),
    [academics, acKindFilter]
  );

  const usersPagination = useClientPagination(displayedUsers, 10, schoolId);
  const notificationsPagination = useClientPagination(notifications, 10, schoolId);

  if (section === 'academics') {
    const activeMkClassTag = classTagOptions.includes(mkClassTag) ? mkClassTag : (classTagOptions[0] || mkClassTag);
    const activeMkSubject = subjectOptions.includes(mkSubject) ? mkSubject : (subjectOptions[0] || mkSubject);
    const parsedMk = splitClassTag(activeMkClassTag, sectionsEnabled);
    const mkClsName = parsedMk.className;
    const mkClsSec = sectionsEnabled ? parsedMk.section : '';
    const mkClassLabel = formatClassLabel(mkClsName, mkClsSec, sectionsEnabled);
    const matchedClassObj = classes.find(
      (c) => c.name === mkClsName && (!sectionsEnabled || c.section === mkClsSec)
    );
    const classStudents = students.filter(
      (s) => s.className === mkClsName && (!sectionsEnabled || s.section === mkClsSec)
    );
    const effectiveExamName = mkExam === '__custom__' ? mkCustomExam.trim() || 'Class Test' : mkExam;
    const examOptions = Array.from(
      new Set([
        ...DEFAULT_EXAMS,
        ...academics.filter((a) => a.kind === 'exam').map((a) => a.title),
      ])
    );

    const handleSubmitMarks = async (e: React.FormEvent) => {
      e.preventDefault();
      if (classStudents.length === 0) {
        setFeedback(`No students found in ${mkClassLabel}.`);
        return;
      }
      const maxScoreNum = Math.max(1, Number(mkMaxScore) || 100);
      const entries = classStudents
        .map((stu) => {
          const raw = mkScores[stu.id];
          if (raw === undefined || raw.trim() === '') return null;
          const score = Math.max(0, Math.min(maxScoreNum, Number(raw) || 0));
          return { studentId: stu.id, score, maxScore: maxScoreNum };
        })
        .filter((x): x is { studentId: string; score: number; maxScore: number } => Boolean(x));

      if (entries.length === 0) {
        setFeedback('Enter at least one student score before publishing marks.');
        return;
      }

      setMkSubmitting(true);
      setFeedback(null);
      try {
        if (backendKind !== 'local') {
          const headers = await getFirebaseAuthHeaders();
          const res = await fetch('/api/erp/marks/submit', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              schoolId,
              className: mkClsName,
              section: mkClsSec,
              subject: activeMkSubject,
              examName: effectiveExamName,
              notifyStudent: mkNotifyStudent,
              notifyClassTeacher: mkNotifyClassTeacher,
              entries,
            }),
          });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
            updatedCount?: number;
            notifiedCount?: number;
            classTeacherName?: string;
            updatedStudents?: StudentRecord[];
            createdNotices?: NoticeRecord[];
            auditEntry?: AuditEntry;
          } | null;
          if (!res.ok || !data?.ok) {
            setFeedback(data?.error || 'Could not publish exam marks.');
            return;
          }
          onMarksSubmitted?.({
            updatedStudents: data.updatedStudents ?? [],
            createdNotices: data.createdNotices ?? [],
            auditEntry: data.auditEntry,
          });
          setMkScores({});
          setFeedback(
            `Published ${activeMkSubject} (${effectiveExamName}) for ${data.updatedCount ?? entries.length} student(s). Sent ${data.notifiedCount ?? 0} notice(s)${data.classTeacherName ? ` · CC Class Teacher: ${data.classTeacherName}` : ''}.`
          );
        } else {
          // Local preview DB fallback
          const nowDate = new Date().toISOString().slice(0, 10);
          const updatedStudents: StudentRecord[] = [];
          const createdNotices: NoticeRecord[] = [];
          for (const entry of entries) {
            const target = students.find((s) => s.id === entry.studentId);
            if (!target) continue;
            const grade = calculateGrade(entry.score, entry.maxScore);
            const existingIdx = target.marks.findIndex(
              (m) =>
                m.subject.toLowerCase() === activeMkSubject.toLowerCase() &&
                (m.examName || '').toLowerCase() === effectiveExamName.toLowerCase()
            );
            const nextMark = {
              subject: activeMkSubject,
              examName: effectiveExamName,
              score: entry.score,
              maxScore: entry.maxScore,
              grade,
              enteredBy: currentUserName || 'Teacher',
              updatedAt: nowDate,
              notifiedStudent: mkNotifyStudent,
              notifiedClassTeacher: mkNotifyClassTeacher,
            };
            const nextMarks =
              existingIdx >= 0
                ? target.marks.map((m, i) => (i === existingIdx ? nextMark : m))
                : [...target.marks, nextMark];
            updatedStudents.push({ ...target, marks: nextMarks });
            if (mkNotifyStudent) {
              const nt: NoticeRecord = {
                id: newRecordId('nt-mk'),
                schoolId,
                title: `${effectiveExamName} Marks: ${activeMkSubject} (${entry.score}/${entry.maxScore})`,
                body: `Dear ${target.name}, your ${activeMkSubject} score for ${effectiveExamName} is ${entry.score}/${entry.maxScore} (Grade ${grade}).${mkNotifyClassTeacher && matchedClassObj?.teacherName ? ` Copy shared with Class Teacher ${matchedClassObj.teacherName}.` : ''}`,
                audience: 'student',
                targetValue: target.loginId || target.id,
                channel: 'portal_push',
                templateName: 'exam_marks_v1',
                scheduledAt: nowDate,
                status: 'sent',
                recipientCount: mkNotifyClassTeacher ? 2 : 1,
                optInCount: mkNotifyClassTeacher ? 2 : 1,
                senderName: currentUserName || 'Teacher',
                senderRole: String(currentUserRole || 'teacher'),
              };
              createdNotices.push(nt);
              onAddNotice(nt);
            }
          }
          onMarksSubmitted?.({ updatedStudents, createdNotices });
          onAddAudit(
            'SUBMIT_EXAM_MARKS',
            'marks',
            mkClassLabel + `:${activeMkSubject}`,
            `Published ${effectiveExamName} marks for ${updatedStudents.length} student(s)`
          );
          setMkScores({});
          setFeedback(`Saved ${activeMkSubject} (${effectiveExamName}) marks locally for ${updatedStudents.length} student(s).`);
        }
      } catch (err) {
        setFeedback(err instanceof Error ? err.message : 'Network error submitting marks.');
      } finally {
        setMkSubmitting(false);
      }
    };

    return (
      <div className="space-y-6">
        <AdminPageHeader
          icon={BookOpen}
          title="Academics, Timetable & Exam Marks"
          subtitle="Publish homework/exams and send subject marks directly to students and their assigned class teacher."
          actions={
            <SlidingTabPill<'schedule' | 'marks'>
              items={[
                { value: 'schedule', label: 'Homework & Exams' },
                {
                  value: 'marks',
                  label: 'Exam Marks Entry',
                  icon: <Award className="h-3.5 w-3.5" aria-hidden="true" />,
                },
              ]}
              value={acSubTab}
              onChange={setAcSubTab}
              ariaLabel="Academics view mode"
              size="sm"
              className="border border-slate-200/90 bg-slate-100/90"
              activeTabClassName="text-white"
              inactiveTabClassName="text-slate-600 hover:text-[#0F2942]"
              pillClassName="bg-[#0F2942] shadow-sm"
            />
          }
        />

        {acSubTab === 'marks' ? (
          <form onSubmit={(e) => void handleSubmitMarks(e)} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2942]">Send Subject Marks to Students & Class Teacher</h3>
                <p className="text-xs text-slate-500">
                  {canViewAdminData
                    ? 'Owner/Executive access: all classes and subjects enabled.'
                    : linkedStaff?.assignedSubjects?.length
                      ? `Scoped to your assigned subjects (${linkedStaff.assignedSubjects.join(', ')})`
                      : 'Tip: assign subjects & Google email in Staff tab to restrict teacher access.'}
                </p>
              </div>
              {matchedClassObj && (
                <span className="rounded-full bg-slate-100 border border-slate-200 px-3 py-1 text-xs text-slate-700">
                  Class Teacher: <strong>{matchedClassObj.teacherName || 'Unassigned'}</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Exam</label>
                <select
                  value={mkExam}
                  onChange={(e) => setMkExam(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2"
                >
                  {examOptions.map((ex) => (
                    <option key={ex} value={ex}>{ex}</option>
                  ))}
                  <option value="__custom__">+ Custom Exam Name…</option>
                </select>
                {mkExam === '__custom__' && (
                  <input
                    value={mkCustomExam}
                    onChange={(e) => setMkCustomExam(e.target.value)}
                    placeholder="Enter exam title"
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                )}
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">
                  {sectionsEnabled ? 'Class & Section' : 'Class'}
                </label>
                <select
                  value={activeMkClassTag}
                  onChange={(e) => setMkClassTag(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2"
                >
                  {classTagOptions.map((tag) => (
                    <option key={tag} value={tag}>{tag}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Subject</label>
                <select
                  value={activeMkSubject}
                  onChange={(e) => setMkSubject(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2"
                >
                  {subjectOptions.map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Max Marks</label>
                <PremiumNumberInput
                  min={1}
                  max={500}
                  value={mkMaxScore}
                  onChange={(e) => setMkMaxScore(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Existing Score</th>
                      <th scope="col" className="px-4 py-2.5 font-medium w-32">Score (/ {Number(mkMaxScore) || 100})</th>
                      <th scope="col" className="px-4 py-2.5 font-medium w-20 text-center">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {classStudents.map((stu) => {
                      const existing = stu.marks.find(
                        (m) =>
                          m.subject.toLowerCase() === activeMkSubject.toLowerCase() &&
                          (m.examName || '').toLowerCase() === effectiveExamName.toLowerCase()
                      );
                      const draft = mkScores[stu.id] ?? '';
                      const maxNum = Math.max(1, Number(mkMaxScore) || 100);
                      const liveGrade = draft.trim() !== '' ? calculateGrade(Number(draft) || 0, maxNum) : existing?.grade || '—';
                      return (
                        <tr key={stu.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-slate-900">{stu.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{stu.loginId} · Roll {stu.rollNo}</p>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600">
                            {existing ? `${existing.score}/${existing.maxScore} (${existing.grade})` : 'Not entered'}
                          </td>
                          <td className="px-4 py-2.5">
                            <PremiumNumberInput
                              aria-label={`Marks for ${stu.name}`}
                              min={0}
                              max={maxNum}
                              value={draft}
                              onChange={(e) => setMkScores((prev) => ({ ...prev, [stu.id]: e.target.value }))}
                              placeholder={existing ? String(existing.score) : 'Enter score'}
                              className="w-24 rounded border border-slate-300 px-2 py-1 font-mono"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-center font-mono font-semibold text-[#0F2942]">
                            {liveGrade}
                          </td>
                        </tr>
                      );
                    })}
                    {classStudents.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-6">
                          <EmptyStateCard
                            compact
                            icon={Users}
                            title={`No students enrolled in ${activeMkClassTag} yet`}
                            subtitle="Enroll students in People & Admissions or select a different class above to enter exam marks."
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mkNotifyStudent}
                    onChange={(e) => setMkNotifyStudent(e.target.checked)}
                  />
                  Send marks notice directly to student
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mkNotifyClassTeacher}
                    onChange={(e) => setMkNotifyClassTeacher(e.target.checked)}
                  />
                  Copy assigned class teacher
                </label>
              </div>
              <button
                type="submit"
                disabled={mkSubmitting || classStudents.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {mkSubmitting ? 'Publishing…' : 'Publish & Notify Marks'}
              </button>
            </div>
            {feedback && <p role="status" aria-live="polite" className="text-xs text-emerald-700">{feedback}</p>}
          </form>
        ) : (
        <>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            {(['all', 'homework', 'timetable', 'exam'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setAcKindFilter(k)}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize cursor-pointer ${
                  acKindFilter === k ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const isTabularKind = acKind === 'timetable' || acKind === 'exam';
              const tablePayload = isTabularKind
                ? normalizeTablePayload(acTableColumns, acTableRows)
                : {};
              const hasTable = Boolean(tablePayload.tableColumns && tablePayload.tableRows);
              const resolvedTitle =
                acTitle.trim() ||
                (acAttachments.length > 0
                  ? `${acSubject} ${acKind} (${acAttachments.length} attachment${acAttachments.length > 1 ? 's' : ''})`
                  : hasTable
                    ? `${acClass} ${acKind === 'exam' ? 'Exam Timetable' : 'Timetable'}`
                    : acDescription.trim().slice(0, 60));
              if (!resolvedTitle) return;
              const nowIso = new Date().toISOString();
              const effectiveDueDate =
                acKind === 'homework'
                  ? acDueDate || tomorrowLocalDateKey()
                  : acDueDate || undefined;
              const item: AcademicItem = {
                id: newRecordId('ac'),
                kind: acKind,
                className: acClass,
                section: sectionsEnabled ? (acSection || 'A') : '',
                subject: acSubject.trim() || 'General',
                title: resolvedTitle,
                dateOrSlot: acSlot.trim() || (effectiveDueDate ? `Due ${effectiveDueDate}` : 'Scheduled'),
                teacherName: acTeacher || staff[0]?.name || 'Teacher',
                published: acPublished,
                publishedAt: acPublished ? nowIso : undefined,
                description: acDescription.trim() || undefined,
                dueDate: effectiveDueDate,
                attachments: acAttachments.length > 0 ? acAttachments : undefined,
                ...tablePayload,
              };
              onAddAcademic(item);
              onAddAudit(
                'ADD_ACADEMIC',
                item.kind,
                item.id,
                `${item.published ? 'Published' : 'Saved draft'} ${item.title} (${formatClassLabel(item.className, item.section, sectionsEnabled)})`
              );
              setAcTitle('');
              setAcDescription('');
              setAcDueDate(acKind === 'homework' ? tomorrowLocalDateKey() : '');
              setAcAttachments([]);
              if (isTabularKind) {
                const cols = defaultColumnsForKind(acKind);
                setAcTableColumns(cols);
                setAcTableRows(defaultRowsForColumns(cols.length));
              }
              setFeedback(
                `${item.published ? 'Published' : 'Saved draft'} ${item.kind} item${hasTable ? ' with spreadsheet table' : ''}.`
              );
            }}
            className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
          >
            <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${sectionsEnabled ? 'lg:grid-cols-6' : 'lg:grid-cols-5'}`}>
              <select
                aria-label="Academic item type"
                value={acKind}
                onChange={(e) => {
                  const nextKind = e.target.value as AcademicItem['kind'];
                  setAcKind(nextKind);
                  if (nextKind === 'homework' && !acDueDate) {
                    setAcDueDate(tomorrowLocalDateKey());
                  }
                  if (nextKind === 'timetable' || nextKind === 'exam') {
                    const hasContent = acTableRows.some((r) => r.some((cell) => cell.trim().length > 0));
                    if (!hasContent) {
                      const cols = defaultColumnsForKind(nextKind);
                      setAcTableColumns(cols);
                      setAcTableRows(defaultRowsForColumns(cols.length));
                    }
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="homework">Homework</option>
                <option value="timetable">Timetable</option>
                <option value="exam">Exam Timetable</option>
              </select>
              <select aria-label="Target class" value={acClass} onChange={(e) => setAcClass(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs">
                {uniqueClassNames.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              {sectionsEnabled && (
                <select aria-label="Target section" value={acSection} onChange={(e) => setAcSection(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs">
                  {Array.from(new Set([...classes.filter((c) => c.name === acClass).map((c) => c.section).filter(Boolean), 'A', 'B', 'C', 'D'])).map((sec) => (
                    <option key={sec} value={sec}>Sec {sec}</option>
                  ))}
                </select>
              )}
              <select aria-label="Subject" value={acSubject} onChange={(e) => setAcSubject(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs">
                {subjectOptions.map((sub) => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
              </select>
              <input aria-label="Date or time slot" value={acSlot} onChange={(e) => setAcSlot(e.target.value)} placeholder="Date / Time slot" className="rounded-md border border-slate-300 px-2.5 py-2 text-xs" />
              <select aria-label="Teacher" value={acTeacher} onChange={(e) => setAcTeacher(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs">
                {staff.map((st) => (
                  <option key={st.id} value={st.name}>{st.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input
                aria-label="Homework, period, or exam title"
                value={acTitle}
                onChange={(e) => setAcTitle(e.target.value)}
                placeholder="Homework task, period title, or exam name (or attach files below)..."
                className="sm:col-span-3 rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <div>
                <PremiumDateInput
                  value={acDueDate}
                  onChange={(e) => setAcDueDate(e.target.value)}
                  aria-label="Due Date"
                  title="Due Date"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <textarea
              aria-label="Homework instructions or syllabus notes"
              rows={2}
              value={acDescription}
              onChange={(e) => setAcDescription(e.target.value)}
              placeholder="Homework instructions, chapter details, or exam syllabus notes (optional)..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="space-y-3">
              {(acKind === 'timetable' || acKind === 'exam') && (
                <p className="text-[11px] font-medium text-slate-600">
                  Option A: PDF / Image Upload — attach a printed schedule photo or PDF (you can also fill the spreadsheet editor below, or both).
                </p>
              )}
              <UnifiedFileUploader
                folder="homework"
                schoolId={schoolId}
                multiple
                allowCamera
                enableCrop
                accept="image/*,.pdf,application/pdf"
                maxSizeMb={10}
                schoolLogoUrl={schoolLogoUrl}
                schoolName={schoolName}
                label={
                  acKind === 'timetable'
                    ? 'Option A: Timetable PDF / Image (optional)'
                    : acKind === 'exam'
                      ? 'Option A: Exam Timetable PDF / Image (optional)'
                      : 'Attachments (Worksheets, Photos, or PDFs — optional)'
                }
                hint="Images or PDFs up to 10 MB each. Type text only, attach files only, or combine both."
                value={toUploadedAssets(acAttachments)}
                onUploaded={(assets) => {
                  const list = Array.isArray(assets) ? assets : [assets];
                  setAcAttachments(toAcademicAttachments(list));
                }}
                onRemove={(removed) => {
                  setAcAttachments((prev) => prev.filter((a) => a.key !== removed.key));
                }}
              />
              {(acKind === 'timetable' || acKind === 'exam') && (
                <SpreadsheetTableEditor
                  kindLabel={acKind === 'exam' ? 'Exam Timetable' : 'Class Timetable'}
                  columns={acTableColumns}
                  rows={acTableRows}
                  onChange={(cols, rows) => {
                    setAcTableColumns(cols);
                    setAcTableRows(rows);
                  }}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div
                  role="group"
                  aria-label="Publication status"
                  className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => setAcPublished(false)}
                    aria-pressed={!acPublished}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                      !acPublished ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => setAcPublished(true)}
                    aria-pressed={acPublished}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                      acPublished ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Published
                  </button>
                </div>
                {acKind === 'homework' && (
                  <span className="text-[11px] text-slate-500">
                    Defaults due date to +1 day ({tomorrowLocalDateKey()}). Past-due homework stays visible with a Past Due pill.
                  </span>
                )}
                <span role="status" aria-live="polite" className="text-xs text-emerald-700">{feedback}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  onClick={() => setAcPublished(false)}
                  disabled={
                    !acTitle.trim() &&
                    !acDescription.trim() &&
                    acAttachments.length === 0 &&
                    !acTableRows.some((r) => r.some((cell) => cell.trim().length > 0))
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="submit"
                  onClick={() => setAcPublished(true)}
                  disabled={
                    !acTitle.trim() &&
                    !acDescription.trim() &&
                    acAttachments.length === 0 &&
                    !acTableRows.some((r) => r.some((cell) => cell.trim().length > 0))
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Publish
                </button>
              </div>
            </div>
          </form>

          {attError && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {attError}
            </p>
          )}

        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {filteredAcademics.map((ac) => {
            const delKey = `ac:${ac.id}`;
            const pastDue = isPastDueHomework(ac);
            return (
              <div key={ac.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-xs">
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-slate-500 capitalize">
                      {ac.kind === 'exam' ? 'Exam Timetable' : ac.kind} · {formatClassLabel(ac.className, ac.section, sectionsEnabled)} · {ac.subject}
                    </p>
                    {ac.dueDate && (
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                          pastDue
                            ? 'border-rose-200 bg-rose-50 text-rose-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        Due: {ac.dueDate}
                      </span>
                    )}
                    {pastDue && (
                      <span className="rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-900">
                        Past Due
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-[#0F2942]">{ac.title}</p>
                  {ac.description && (
                    <p className="text-slate-600 whitespace-pre-line">{ac.description}</p>
                  )}
                  <p className="text-slate-500">{ac.dateOrSlot} · {ac.teacherName}</p>
                  {ac.tableColumns && ac.tableColumns.length > 0 && ac.tableRows && ac.tableRows.length > 0 && (
                    <AcademicTablePreview
                      columns={ac.tableColumns}
                      rows={ac.tableRows}
                      title={ac.title}
                    />
                  )}
                  {ac.attachments && ac.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {ac.attachments.map((att) => {
                        const isOpening = downloadingAttKey === att.key;
                        return (
                          <button
                            key={att.key}
                            type="button"
                            disabled={isOpening}
                            onClick={() => void handleOpenAcademicAttachment(att)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-[#0F2942] hover:border-[#0F2942] hover:bg-white disabled:opacity-60 cursor-pointer"
                          >
                            {isOpening ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : att.contentType === 'application/pdf' ? (
                              <FileText className="h-3 w-3 text-rose-600" />
                            ) : (
                              <Download className="h-3 w-3 text-[#0F2942]" />
                            )}
                            <span className="max-w-[160px] truncate">{att.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nextPublished = !ac.published;
                      onUpdateAcademic({
                        ...ac,
                        published: nextPublished,
                        publishedAt: nextPublished ? ac.publishedAt || new Date().toISOString() : ac.publishedAt,
                      });
                    }}
                    className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      ac.published
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {ac.published ? 'Published' : 'Draft'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${ac.title}`}
                    onClick={() => {
                      const cols =
                        ac.tableColumns && ac.tableColumns.length > 0
                          ? [...ac.tableColumns]
                          : defaultColumnsForKind(ac.kind);
                      const rows =
                        ac.tableRows && ac.tableRows.length > 0
                          ? ac.tableRows.map((r) => [...r])
                          : defaultRowsForColumns(cols.length);
                      setEditingAc({
                        ...ac,
                        ...(ac.kind === 'timetable' || ac.kind === 'exam'
                          ? { tableColumns: cols, tableRows: rows }
                          : {}),
                      });
                    }}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {confirmDeleteKey === delKey ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteAcademic(ac.id);
                          onAddAudit('DELETE_ACADEMIC', ac.kind, ac.id, `Deleted ${ac.title}`);
                          setConfirmDeleteKey(null);
                        }}
                        className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                      >
                        Del
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] text-slate-500 cursor-pointer">
                        No
                      </button>
                    </span>
                  ) : (
                    <button type="button" aria-label={`Delete ${ac.title}`} onClick={() => setConfirmDeleteKey(delKey)} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {filteredAcademics.length === 0 && (
            <p className="p-6 text-center text-xs text-slate-500">
              No {acKindFilter === 'all' ? 'academic' : acKindFilter} items published yet. Use the form above to add homework, timetables, or exams.
            </p>
          )}
        </div>

        <ModalDialog
          open={Boolean(editingAc)}
          onClose={() => setEditingAc(null)}
          title="Edit Academic Item"
          showCloseButton
          closeButtonLabel="Close"
          maxWidthClass="max-w-3xl"
          panelClassName="max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white p-6 shadow-xl space-y-3 text-xs"
        >
          {editingAc && (
            <>
              <input aria-label="Academic item title" value={editingAc.title} onChange={(e) => setEditingAc({ ...editingAc, title: e.target.value })} placeholder="Title" className="w-full rounded border border-slate-300 px-3 py-1.5" />
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Class" value={editingAc.className} onChange={(e) => setEditingAc({ ...editingAc, className: e.target.value })} placeholder="Class" className="rounded border border-slate-300 px-3 py-1.5" />
                {sectionsEnabled && (
                  <input aria-label="Section" value={editingAc.section} onChange={(e) => setEditingAc({ ...editingAc, section: e.target.value })} placeholder="Section" className="rounded border border-slate-300 px-3 py-1.5" />
                )}
                <input aria-label="Subject" value={editingAc.subject} onChange={(e) => setEditingAc({ ...editingAc, subject: e.target.value })} placeholder="Subject" className="rounded border border-slate-300 px-3 py-1.5" />
                <input aria-label="Date or slot" value={editingAc.dateOrSlot} onChange={(e) => setEditingAc({ ...editingAc, dateOrSlot: e.target.value })} placeholder="Date / Slot" className="rounded border border-slate-300 px-3 py-1.5" />
                <PremiumDateInput value={editingAc.dueDate || ''} onChange={(e) => setEditingAc({ ...editingAc, dueDate: e.target.value || undefined })} aria-label="Due Date" className="rounded border border-slate-300 px-3 py-1.5" />
                <input aria-label="Teacher name" value={editingAc.teacherName} onChange={(e) => setEditingAc({ ...editingAc, teacherName: e.target.value })} placeholder="Teacher Name" className="rounded border border-slate-300 px-3 py-1.5" />
              </div>
              <textarea
                aria-label="Homework instructions or description"
                rows={3}
                value={editingAc.description || ''}
                onChange={(e) => setEditingAc({ ...editingAc, description: e.target.value || undefined })}
                placeholder="Homework instructions / description..."
                className="w-full rounded border border-slate-300 px-3 py-1.5"
              />
              <UnifiedFileUploader
                folder="homework"
                schoolId={schoolId}
                multiple
                allowCamera
                enableCrop
                accept="image/*,.pdf,application/pdf"
                maxSizeMb={10}
                schoolLogoUrl={schoolLogoUrl}
                schoolName={schoolName}
                label={editingAc.kind === 'timetable' || editingAc.kind === 'exam' ? 'Option A: PDF / Image Attachments' : 'Attachments'}
                hint="Add or remove worksheets, images, or PDFs"
                value={toUploadedAssets(editingAc.attachments)}
                onUploaded={(assets) => {
                  const list = Array.isArray(assets) ? assets : [assets];
                  setEditingAc((prev) =>
                    prev ? { ...prev, attachments: toAcademicAttachments(list) } : prev
                  );
                }}
                onRemove={(removed) => {
                  setEditingAc((prev) =>
                    prev
                      ? {
                          ...prev,
                          attachments: (prev.attachments ?? []).filter((a) => a.key !== removed.key),
                        }
                      : prev
                  );
                }}
              />
              {(editingAc.kind === 'timetable' || editingAc.kind === 'exam') && (
                <SpreadsheetTableEditor
                  kindLabel={editingAc.kind === 'exam' ? 'Exam Timetable' : 'Class Timetable'}
                  columns={
                    editingAc.tableColumns && editingAc.tableColumns.length > 0
                      ? editingAc.tableColumns
                      : defaultColumnsForKind(editingAc.kind)
                  }
                  rows={
                    editingAc.tableRows && editingAc.tableRows.length > 0
                      ? editingAc.tableRows
                      : defaultRowsForColumns(
                          (editingAc.tableColumns && editingAc.tableColumns.length > 0
                            ? editingAc.tableColumns
                            : defaultColumnsForKind(editingAc.kind)
                          ).length
                        )
                  }
                  onChange={(cols, rows) =>
                    setEditingAc((prev) =>
                      prev ? { ...prev, tableColumns: cols, tableRows: rows } : prev
                    )
                  }
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div
                  role="group"
                  aria-label="Edit publication status"
                  className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => setEditingAc({ ...editingAc, published: false })}
                    aria-pressed={!editingAc.published}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                      !editingAc.published ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Draft
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingAc({
                        ...editingAc,
                        published: true,
                        publishedAt: editingAc.publishedAt || new Date().toISOString(),
                      })
                    }
                    aria-pressed={editingAc.published}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                      editingAc.published ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Published
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingAc(null)} className="rounded border border-slate-300 px-3 py-1.5 cursor-pointer">Cancel</button>
                  <button
                    type="button"
                    onClick={() => {
                      const isTabular = editingAc.kind === 'timetable' || editingAc.kind === 'exam';
                      const normalizedTable = isTabular
                        ? normalizeTablePayload(editingAc.tableColumns || [], editingAc.tableRows || [])
                        : {};
                      const payload: AcademicItem = {
                        ...editingAc,
                        tableColumns: isTabular ? normalizedTable.tableColumns : editingAc.tableColumns,
                        tableRows: isTabular ? normalizedTable.tableRows : editingAc.tableRows,
                        publishedAt: editingAc.published
                          ? editingAc.publishedAt || new Date().toISOString()
                          : editingAc.publishedAt,
                      };
                      onUpdateAcademic(payload);
                      onAddAudit('UPDATE_ACADEMIC', payload.kind, payload.id, `Updated ${payload.title}`);
                      setEditingAc(null);
                    }}
                    className="rounded bg-[#0F2942] px-4 py-1.5 text-white cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            </>
          )}
        </ModalDialog>
        </>
        )}
      </div>
    );
  }

  if (section === 'notices') {
    const pendingStudents = students.filter((s) => s.feeDue > 0);
    const effectiveNtAudience: NoticeRecord['audience'] =
      !sectionsEnabled && ntAudience === 'section' ? 'class' : ntAudience;
    const filteredTargetStudents =
      ntTargetStudentClassFilter === 'all'
        ? students
        : students.filter(
            (s) =>
              formatClassLabel(s.className, s.section, sectionsEnabled) === ntTargetStudentClassFilter ||
              s.className === ntTargetStudentClassFilter
          );
    const selectedTargetStudent =
      filteredTargetStudents.find((s) => s.id === ntTargetStudentId) ||
      filteredTargetStudents[0] ||
      null;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/90 pb-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2.5">
              <span
                className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F2942]/[0.07] text-[#0F2942] ring-1 ring-[#0F2942]/10"
                aria-hidden="true"
              >
                <Bell className="h-4 w-4" />
              </span>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#0F2942]">
                Notices, Reminders &amp; WhatsApp
              </h2>
            </div>
            <p className="text-sm text-slate-600">
              {sectionsEnabled
                ? 'Publish notices to everyone, a specific class/section, or directly to an individual student.'
                : 'Publish notices to everyone, a specific class, or directly to an individual student.'}
            </p>
          </div>
          <button
            type="button"
            disabled={pendingStudents.length === 0 || ntSubmitting}
            onClick={() => {
              if (ntSubmitting) return;
              setNtSubmitting(true);
              window.setTimeout(() => setNtSubmitting(false), 1500);
              const nowIso = new Date().toISOString().slice(0, 16).replace('T', ' ');
              const period = nowIso.slice(0, 7);
              pendingStudents.forEach((stu) => {
                onAddNotice({
                  // Deterministic per student+month: re-clicking overwrites
                  // the same reminder instead of duplicating notices/pushes.
                  id: `nt-fee-${stu.id}-${period}`,
                  schoolId,
                  title: `Pending Fee Reminder (${stu.name})`,
                  body: `Friendly reminder: ₹${stu.feeDue.toLocaleString('en-IN')} is pending for ${stu.name}. Please clear school tuition dues via the portal.`,
                  audience: 'student',
                  targetValue: stu.loginId || stu.id,
                  channel: 'both',
                  templateName: 'fee_reminder_v2',
                  scheduledAt: nowIso,
                  status: 'sent',
                  recipientCount: 1,
                  optInCount: 1,
                  senderName: currentUserName || 'Admin',
                  senderRole: String(currentUserRole || 'owner'),
                });
              });
              onAddAudit('SEND_FEE_REMINDERS', 'notice', 'fee_reminder_v2', `Sent direct reminders to ${pendingStudents.length} student(s) with pending dues`);
              setFeedback(`Queued ${pendingStudents.length} fee reminder notice(s) via portal/in-app + email/push channels.`);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
          >
            <Bell className="h-3.5 w-3.5" />
            Send Fee Reminders ({pendingStudents.length})
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ntSubmitting || !ntTitle.trim() || !ntBody.trim()) return;
            if (ntStatus === 'scheduled') {
              const when = ntScheduledAt ? new Date(ntScheduledAt) : null;
              if (!when || Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
                setFeedback('Choose a future date and time for the scheduled notice.');
                return;
              }
            }
            setNtSubmitting(true);
            let resolvedTarget = 'All Families';
            let recipientCount = students.length;
            if (effectiveNtAudience === 'class') {
              resolvedTarget = ntTargetClass;
              recipientCount = students.filter((s) => s.className === ntTargetClass).length;
            } else if (effectiveNtAudience === 'section') {
              resolvedTarget = ntTargetSection;
              recipientCount = students.filter((s) => formatClassLabel(s.className, s.section, sectionsEnabled) === ntTargetSection).length;
            } else if (effectiveNtAudience === 'student') {
              if (!selectedTargetStudent) {
                setFeedback('Select a student to send a student-specific notice.');
                return;
              }
              resolvedTarget = selectedTargetStudent.loginId || selectedTargetStudent.id;
              recipientCount = 1;
            }
            const rec: NoticeRecord = {
              id: newRecordId('nt'),
              schoolId,
              title: ntTitle.trim(),
              body: ntBody.trim(),
              audience: effectiveNtAudience,
              targetValue: resolvedTarget,
              channel: ntChannel,
              templateName: 'school_notice_v1',
              scheduledAt: ntStatus === 'scheduled' && ntScheduledAt ? ntScheduledAt.replace('T', ' ') : new Date().toISOString().slice(0, 16).replace('T', ' '),
              status: ntStatus,
              recipientCount,
              optInCount: recipientCount,
              senderName: currentUserName || 'Staff',
              senderRole: String(currentUserRole || 'teacher'),
            };
            onAddNotice(rec);
            onAddAudit('ADD_NOTICE', 'notice', rec.id, `Created notice "${rec.title}" for ${rec.audience}: ${rec.targetValue}`);
            setNtTitle('');
            setNtBody('');
            setNtScheduledAt('');
            setNtStatus('sent');
            window.setTimeout(() => setNtSubmitting(false), 800);
            setFeedback(`Notice published to ${resolvedTarget} (${recipientCount} recipient${recipientCount === 1 ? '' : 's'}).`);
          }}
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input aria-label="Notice title" required value={ntTitle} onChange={(e) => setNtTitle(e.target.value)} placeholder="Notice title" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <select aria-label="Notice audience" value={effectiveNtAudience} onChange={(e) => setNtAudience(e.target.value as NoticeRecord['audience'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="everyone">Everyone (Whole School)</option>
              <option value="class">Specific Class</option>
              {sectionsEnabled && <option value="section">Specific Class-Section</option>}
              <option value="student">Single Student (Direct)</option>
            </select>
            <select aria-label="Delivery channel" value={ntChannel} onChange={(e) => setNtChannel(e.target.value as NoticeRecord['channel'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="both">Portal Push + WhatsApp</option>
              <option value="portal_push">Portal Push Only</option>
              <option value="whatsapp">WhatsApp Template</option>
            </select>
            <select aria-label="Delivery timing" value={ntStatus} onChange={(e) => setNtStatus(e.target.value as NoticeRecord['status'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="sent">Send Now</option>
              <option value="scheduled">Schedule</option>
            </select>
          </div>

          {ntStatus === 'scheduled' && (
            <div className="text-xs">
              <label htmlFor="notice-scheduled-at" className="block font-medium text-slate-600 mb-1">Schedule Date &amp; Time *</label>
              <PremiumDateInput mode="datetime-local"
                id="notice-scheduled-at"
                required
                value={ntScheduledAt}
                onChange={(e) => setNtScheduledAt(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          )}

          {effectiveNtAudience === 'class' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs bg-slate-50 border border-slate-200 rounded-md p-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Select Target Class</label>
                <select
                  value={ntTargetClass}
                  onChange={(e) => setNtTargetClass(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {uniqueClassNames.map((clsName) => {
                    const matched = classes.find((c) => c.name === clsName);
                    const isMine =
                      linkedStaff &&
                      (matched?.classTeacherId === linkedStaff.id ||
                        matched?.teacherName === linkedStaff.name);
                    return (
                      <option key={clsName} value={clsName}>
                        {clsName}
                        {matched?.teacherName ? ` · Class Teacher: ${matched.teacherName}` : ''}
                        {isMine ? ' (Your Class)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="flex items-end text-slate-600 pb-1">
                Recipients: <strong className="ml-1">{students.filter((s) => s.className === ntTargetClass).length} student(s)</strong>
              </div>
            </div>
          )}

          {sectionsEnabled && effectiveNtAudience === 'section' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs bg-slate-50 border border-slate-200 rounded-md p-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Select Target Class-Section</label>
                <select
                  value={ntTargetSection}
                  onChange={(e) => setNtTargetSection(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {classes.map((c) => {
                    const tag = formatClassLabel(c.name, c.section, sectionsEnabled);
                    const isMine =
                      linkedStaff &&
                      (c.classTeacherId === linkedStaff.id || c.teacherName === linkedStaff.name);
                    return (
                      <option key={c.id} value={tag}>
                        {tag} · {c.teacherName || 'No teacher'}{isMine ? ' (Your Class)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="flex items-end text-slate-600 pb-1">
                Recipients: <strong className="ml-1">{students.filter((s) => formatClassLabel(s.className, s.section, sectionsEnabled) === ntTargetSection).length} student(s)</strong>
              </div>
            </div>
          )}

          {effectiveNtAudience === 'student' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs bg-slate-50 border border-slate-200 rounded-md p-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Filter by Class (optional)</label>
                <select
                  value={ntTargetStudentClassFilter}
                  onChange={(e) => setNtTargetStudentClassFilter(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="all">All Classes</option>
                  {classTagOptions.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Select Student</label>
                <select
                  value={selectedTargetStudent?.id || ''}
                  onChange={(e) => setNtTargetStudentId(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {filteredTargetStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.loginId} ({formatClassLabel(s.className, s.section, sectionsEnabled)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <textarea aria-label="Notice body" rows={2} required value={ntBody} onChange={(e) => setNtBody(e.target.value)} placeholder="Notice body..." className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
          <div className="flex items-center justify-between">
            <span role="status" aria-live="polite" className="text-xs text-emerald-700">{feedback || 'Respects WhatsApp opt-in consent log.'}</span>
            <button type="submit" disabled={ntSubmitting} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer disabled:opacity-50">
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> {ntSubmitting ? 'Saving...' : ntStatus === 'scheduled' ? 'Schedule Notice' : 'Save Notice'}
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {notices.map((n) => {
            const delKey = `nt:${n.id}`;
            return (
              <div key={n.id} className="p-4 text-xs flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap gap-2 text-slate-500">
                    <span>Template: <span className="font-mono">{n.templateName}</span> · {n.targetValue}</span>
                    <span className="font-mono tabular-nums">{n.optInCount}/{n.recipientCount} opted-in</span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#0F2942]">{n.title}</p>
                  <p className="mt-1 text-slate-600">{n.body}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateNotice({ ...n, status: n.status === 'sent' ? 'scheduled' : 'sent' })}
                    className={`rounded border px-2 py-0.5 text-[11px] capitalize cursor-pointer ${
                      n.status === 'sent' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {n.status}
                  </button>
                  <button type="button" aria-label={`Edit notice ${n.title}`} onClick={() => setEditingNt({ ...n })} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer">
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {confirmDeleteKey === delKey ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteNotice(n.id);
                          onAddAudit('DELETE_NOTICE', 'notice', n.id, `Deleted notice: ${n.title}`);
                          setConfirmDeleteKey(null);
                        }}
                        className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                      >
                        Del
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] text-slate-500 cursor-pointer">No</button>
                    </span>
                  ) : (
                    <button type="button" aria-label={`Delete notice ${n.title}`} onClick={() => setConfirmDeleteKey(delKey)} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {notices.length === 0 && (
            <p className="p-6 text-center text-xs text-slate-500">
              No school notices published yet. Create an announcement above to notify parents and staff.
            </p>
          )}
        </div>

        <ModalDialog
          open={Boolean(editingNt)}
          onClose={() => setEditingNt(null)}
          title="Edit Notice"
          showCloseButton
          closeButtonLabel="Close"
          maxWidthClass="max-w-md"
          panelClassName="w-full rounded-xl bg-white p-6 shadow-xl space-y-3 text-xs"
        >
          {editingNt && (
            <>
              <input aria-label="Notice title" value={editingNt.title} onChange={(e) => setEditingNt({ ...editingNt, title: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5" />
              <textarea aria-label="Notice body" rows={3} value={editingNt.body} onChange={(e) => setEditingNt({ ...editingNt, body: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5" />
              <div className="grid grid-cols-2 gap-2">
                <select aria-label="Delivery channel" value={editingNt.channel} onChange={(e) => setEditingNt({ ...editingNt, channel: e.target.value as NoticeRecord['channel'] })} className="rounded border border-slate-300 bg-white px-3 py-1.5">
                  <option value="both">Portal Push + WhatsApp</option>
                  <option value="portal_push">Portal Push Only</option>
                  <option value="whatsapp">WhatsApp Template</option>
                </select>
                <select aria-label="Delivery timing" value={editingNt.status} onChange={(e) => setEditingNt({ ...editingNt, status: e.target.value as NoticeRecord['status'] })} className="rounded border border-slate-300 bg-white px-3 py-1.5">
                  <option value="sent">Send Now</option>
                  <option value="scheduled">Schedule</option>
                </select>
              </div>
              {editingNt.status === 'scheduled' && (
                <PremiumDateInput mode="datetime-local"
                  aria-label="Schedule date and time"
                  value={editingNt.scheduledAt ? editingNt.scheduledAt.replace(' ', 'T').slice(0, 16) : ''}
                  onChange={(e) => setEditingNt({ ...editingNt, scheduledAt: e.target.value.replace('T', ' ') })}
                  className="w-full rounded border border-slate-300 px-3 py-1.5"
                />
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingNt(null)} className="rounded border border-slate-300 px-3 py-1.5 cursor-pointer">Cancel</button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateNotice(editingNt);
                    onAddAudit('UPDATE_NOTICE', 'notice', editingNt.id, `Updated notice: ${editingNt.title}`);
                    setEditingNt(null);
                  }}
                  className="rounded bg-[#0F2942] px-4 py-1.5 text-white cursor-pointer"
                >
                  Save Notice
                </button>
              </div>
            </>
          )}
        </ModalDialog>
      </div>
    );
  }

  if (section === 'operations') {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          icon={Package}
          title="Library, Inventory & Calendar"
          subtitle="Full CRUD for books, library issue/return & fines, uniforms, lab assets, and holidays."
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!invTitle.trim() || !invSku.trim()) return;
                const rec: InventoryItem = {
                  id: newRecordId('inv'),
                  schoolId: 'success-sarthi',
                  kind: invKind,
                  sku: invSku.trim().toUpperCase(),
                  title: invTitle.trim(),
                  classTag: invClassTag.trim() || 'All Grades',
                  price: Number(invPrice || 0),
                  stock: Number(invStock || 0),
                };
                onAddInventory(rec);
                onAddAudit('ADD_INVENTORY', 'inventory', rec.sku, `Added ${rec.title} (stock: ${rec.stock})`);
                setInvSku('');
                setInvTitle('');
                setInvPrice('');
                setInvStock('10');
              }}
              className="rounded-lg border border-slate-200 bg-white p-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 text-xs"
            >
              <select aria-label="Item category" value={invKind} onChange={(e) => setInvKind(e.target.value as InventoryItem['kind'])} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                <option value="book_set">Book Set</option>
                <option value="book">Book</option>
                <option value="stationery">Stationery</option>
                <option value="uniform">Uniform</option>
                <option value="library_book">Library Book</option>
                <option value="asset">Lab/Asset</option>
              </select>
              <input aria-label="Item SKU" required value={invSku} onChange={(e) => setInvSku(e.target.value)} placeholder="SKU" className="rounded border border-slate-300 px-2 py-1.5 font-mono" />
              <input aria-label="Item title" required value={invTitle} onChange={(e) => setInvTitle(e.target.value)} placeholder="Item title" className="col-span-2 rounded border border-slate-300 px-2 py-1.5" />
              <PremiumNumberInput aria-label="Item price in rupees" min={0} value={invPrice} onChange={(e) => setInvPrice(e.target.value)} placeholder="Price ₹" className="rounded border border-slate-300 px-2 py-1.5 font-mono" />
              <div className="flex gap-1">
                <PremiumNumberInput aria-label="Stock quantity" min={0} value={invStock} onChange={(e) => setInvStock(e.target.value)} placeholder="Qty" className="w-16 rounded border border-slate-300 px-2 py-1.5 font-mono" />
                <button type="submit" className="flex-1 rounded bg-[#0F2942] px-2 py-1.5 text-white cursor-pointer">Add</button>
              </div>
            </form>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5">
                <BookOpen className="h-4 w-4 text-[#0F2942]" />
                <h3 className="text-sm font-semibold text-[#0F2942]">Inventory, Library & Assets ({inventory.length})</h3>
              </div>
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">SKU</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Item</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Stock</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Price</th>
                      <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inventory.map((it) => {
                      const delKey = `inv:${it.id}`;
                      return (
                        <tr key={it.id}>
                          <td className="px-4 py-2.5 font-mono text-[11px]">{it.sku}</td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900">{it.title}</p>
                            <p className="text-[11px] capitalize text-slate-500">{it.kind.replace('_', ' ')} · {it.classTag}</p>
                            {it.issuedTo && (
                              <p className="text-[11px] text-amber-700">Issued to {it.issuedTo} · Due {it.dueDate} · Fine ₹{it.fineAmount || 0}</p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <button type="button" aria-label={`Decrease stock for ${it.title}`} onClick={() => onUpdateInventory({ ...it, stock: Math.max(0, it.stock - 1) })} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">−</button>
                            <span className="px-1">{it.stock}</span>
                            <button type="button" aria-label={`Increase stock for ${it.title}`} onClick={() => onUpdateInventory({ ...it, stock: it.stock + 1 })} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">+</button>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">₹{it.price.toLocaleString('en-IN')}</td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {it.kind === 'library_book' && (
                                it.issuedTo ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateInventory({ ...it, issuedTo: undefined, dueDate: undefined, fineAmount: 0, stock: it.stock + 1 });
                                      onAddAudit('RETURN_LIBRARY_BOOK', 'inventory', it.sku, `Returned from ${it.issuedTo}`);
                                    }}
                                    className="rounded px-2 py-0.5 text-[11px] text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                                  >
                                    Return
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setIssueBookId(it.id)}
                                    className="rounded px-2 py-0.5 text-[11px] text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                                  >
                                    Issue
                                  </button>
                                )
                              )}
                              <button type="button" aria-label={`Edit ${it.title}`} onClick={() => setEditingInv({ ...it })} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer">
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              {confirmDeleteKey === delKey ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteInventory(it.id);
                                      onAddAudit('DELETE_INVENTORY', 'inventory', it.sku, `Deleted ${it.title}`);
                                      setConfirmDeleteKey(null);
                                    }}
                                    className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                                  >
                                    Del
                                  </button>
                                  <button type="button" onClick={() => setConfirmDeleteKey(null)} className="text-[10px] text-slate-500 cursor-pointer">No</button>
                                </span>
                              ) : (
                                <button type="button" aria-label={`Delete ${it.title}`} onClick={() => setConfirmDeleteKey(delKey)} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer">
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {inventory.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-4">
                          <EmptyStateCard
                            compact
                            icon={BookOpen}
                            title="You're all set to add inventory"
                            subtitle="Books, uniforms, stationery, and library items will appear here once you add your first entry above."
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {issueBookId && (
                <div className="border-t border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center gap-2 text-xs">
                  <div className="min-w-[min(18rem,100%)] flex-1">
                    <SearchableSelect
                      label="Student to issue book"
                      required
                      value={issueStudentName}
                      onChange={setIssueStudentName}
                      placeholder="Search student"
                      options={students.map((s) => ({
                        value: s.name,
                        label: s.name,
                        group: formatClassLabel(s.className, s.section, sectionsEnabled),
                        keywords: `${s.loginId} ${s.rollNo}`,
                      }))}
                    />
                  </div>
                  <PremiumDateInput aria-label="Book return due date" value={issueDueDate} onChange={(e) => setIssueDueDate(e.target.value)} className="rounded border border-slate-300 px-2 py-1" />
                  <button
                    type="button"
                    onClick={() => {
                      const book = inventory.find((b) => b.id === issueBookId);
                      if (!book) return;
                      onUpdateInventory({ ...book, issuedTo: issueStudentName, dueDate: issueDueDate, fineAmount: 0, stock: Math.max(0, book.stock - 1) });
                      onAddAudit('ISSUE_LIBRARY_BOOK', 'inventory', book.sku, `Issued to ${issueStudentName} due ${issueDueDate}`);
                      setIssueBookId(null);
                    }}
                    className="rounded bg-[#0F2942] px-3 py-1 text-white cursor-pointer"
                  >
                    Confirm Issue
                  </button>
                  <button type="button" onClick={() => setIssueBookId(null)} className="text-slate-500 cursor-pointer">Cancel</button>
                </div>
              )}
            </div>
          </div>

          {/* Calendar / Holidays CRUD */}
          <div className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0F2942]" />
              <h3 className="text-sm font-semibold text-[#0F2942]">School Calendar</h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {holidays.map((h) => {
                const delKey = `hol:${h.id}`;
                return (
                  <div key={h.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="font-medium text-slate-900">{h.title}</p>
                      <p className="capitalize text-slate-500">{h.kind} · <span className="font-mono">{h.date}</span></p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Edit event ${h.title}`}
                        onClick={() => {
                          setEditingHolId(h.id);
                          setHolTitle(h.title);
                          setHolDate(h.date);
                          setHolKind(h.kind);
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {confirmDeleteKey === delKey ? (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteHoliday(h.id);
                            setConfirmDeleteKey(null);
                          }}
                          className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                        >
                          Del
                        </button>
                      ) : (
                        <button type="button" aria-label={`Delete event ${h.title}`} onClick={() => setConfirmDeleteKey(delKey)} className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer">
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {holidays.length === 0 && (
                <p className="py-4 text-center text-slate-500">No holidays or school events scheduled yet.</p>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!holTitle.trim() || !holDate) return;
                if (editingHolId) {
                  onUpdateHoliday({ id: editingHolId, title: holTitle.trim(), date: holDate, kind: holKind });
                } else {
                  onAddHoliday({ id: newRecordId('hol'), title: holTitle.trim(), date: holDate, kind: holKind });
                }
                setEditingHolId(null);
                setHolTitle('');
                setHolDate('');
              }}
              className="border-t border-slate-200 pt-3 space-y-2 text-xs"
            >
              <p className="font-semibold text-[#0F2942]">{editingHolId ? 'Edit Event' : 'Add Holiday / Event'}</p>
              <input aria-label="Event or holiday title" required value={holTitle} onChange={(e) => setHolTitle(e.target.value)} placeholder="Title" className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
              <div className="flex gap-2">
                <PremiumDateInput aria-label="Event date" required value={holDate} onChange={(e) => setHolDate(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1.5" />
                <select aria-label="Event category" value={holKind} onChange={(e) => setHolKind(e.target.value as HolidayEvent['kind'])} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                  <option value="holiday">Holiday</option>
                  <option value="exam">Exam</option>
                  <option value="event">Event</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 rounded bg-[#0F2942] px-3 py-1.5 text-white cursor-pointer">
                  {editingHolId ? 'Save Event' : 'Add Event'}
                </button>
                {editingHolId && (
                  <button type="button" onClick={() => { setEditingHolId(null); setHolTitle(''); setHolDate(''); }} className="rounded border border-slate-300 px-3 py-1.5 cursor-pointer">
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>

        <ModalDialog
          open={Boolean(editingInv)}
          onClose={() => setEditingInv(null)}
          title="Edit Inventory Item"
          showCloseButton
          closeButtonLabel="Close"
          maxWidthClass="max-w-md"
          panelClassName="w-full rounded-xl bg-white p-6 shadow-xl space-y-3 text-xs"
        >
          {editingInv && (
            <>
              <input aria-label="Item title" value={editingInv.title} onChange={(e) => setEditingInv({ ...editingInv, title: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input aria-label="Item SKU" value={editingInv.sku} onChange={(e) => setEditingInv({ ...editingInv, sku: e.target.value })} className="rounded border border-slate-300 px-3 py-1.5 font-mono" />
                <input aria-label="Class tag" value={editingInv.classTag} onChange={(e) => setEditingInv({ ...editingInv, classTag: e.target.value })} className="rounded border border-slate-300 px-3 py-1.5" />
                <PremiumNumberInput aria-label="Price" required min={0} value={editingInvDrafts.price ?? editingInv.price} onChange={(e) => { const draft = e.target.value; setEditingInvDrafts((prev) => ({ ...prev, price: draft })); const parsed = parseOptionalNumber(draft); if (parsed !== null && parsed >= 0) setEditingInv({ ...editingInv, price: parsed }); }} className="rounded border border-slate-300 px-3 py-1.5 font-mono" />
                <PremiumNumberInput aria-label="Stock quantity" required allowDecimal={false} min={0} value={editingInvDrafts.stock ?? editingInv.stock} onChange={(e) => { const draft = e.target.value; setEditingInvDrafts((prev) => ({ ...prev, stock: draft })); const parsed = parseOptionalNumber(draft); if (parsed !== null && Number.isInteger(parsed) && parsed >= 0) setEditingInv({ ...editingInv, stock: parsed }); }} className="rounded border border-slate-300 px-3 py-1.5 font-mono" />
              </div>
              {editingInvError ? <p role="alert" className="text-xs font-medium text-rose-700">{editingInvError}</p> : null}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setEditingInv(null); setEditingInvDrafts({}); setEditingInvError(null); }} className="min-h-11 rounded border border-slate-300 px-3 py-1.5 cursor-pointer">Cancel</button>
                <button
                  type="button"
                  onClick={() => {
                    const priceError = editingInvDrafts.price === undefined ? null : validateNumericDraft(editingInvDrafts.price, { required: true, min: 0 });
                    const stockError = editingInvDrafts.stock === undefined ? null : validateNumericDraft(editingInvDrafts.stock, { required: true, min: 0, allowDecimal: false });
                    if (priceError || stockError) {
                      setEditingInvError(priceError ? 'Price is required. Enter 0 only for a free item.' : 'Stock quantity is required. Enter 0 only when out of stock.');
                      return;
                    }
                    setEditingInvError(null);
                    onUpdateInventory(editingInv);
                    onAddAudit('UPDATE_INVENTORY', 'inventory', editingInv.sku, `Updated ${editingInv.title}`);
                    setEditingInv(null);
                    setEditingInvDrafts({});
                  }}
                  className="min-h-11 rounded bg-[#0F2942] px-4 py-1.5 text-white cursor-pointer"
                >
                  Save Item
                </button>
              </div>
            </>
          )}
        </ModalDialog>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Users}
        title="Users & Notifications"
        subtitle="Manage sign-in access and roles, and check notification delivery. New sign-ins and access changes also appear in the bell notifications at the top."
      />
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-[#0F2942]">
              User Management &amp; Synced Profiles ({displayedUsers.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              New sign-ins land on the home page as Pending Review until the Owner assigns one of the 5 roles: Owner, Executive, Staff, Teacher, or Parent.
            </p>
          </div>
          {canViewAdminData && (
            <button
              type="button"
              onClick={() => void refreshAdminUsers()}
              disabled={adminLoading}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${adminLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          )}
        </div>
        {adminStatusMsg && (
          <div role="status" aria-live="polite" className="border-b border-slate-200 bg-slate-50 px-5 py-2 text-[11px] text-[#0F2942]">
            {adminStatusMsg}
          </div>
        )}
        <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
          {displayedUsers.length === 0 ? (
            <p className="px-5 py-4 text-xs text-slate-500">
              No signed-in user profiles recorded yet. Sign in with Google OAuth to sync your profile across active databases.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">User</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Role</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Approval</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Auth Method(s)</th>
                  <th scope="col" className="px-4 py-2.5 font-medium text-right">Logins</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Last Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersPagination.pageItems.map((u) => {
                  const locked = Boolean(u.isProtectedAdmin);
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900 flex items-center gap-1.5">
                          {u.displayName}
                          {locked && <Lock className="h-3 w-3 text-emerald-700" aria-label="Protected primary admin" />}
                        </p>
                        <p className="text-[11px] text-slate-500">{u.email || u.id}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        {isOwner && !locked && remoteUsers ? (
                          <select
                            aria-label={`Assign role for ${u.displayName}`}
                            value={normalizeRole(u.role) || 'parent'}
                            onChange={(e) =>
                              void handleUpdateUserAccess(u.id, { role: e.target.value as AssignableRole })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-700">{getRoleDisplayLabel(u.role)}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {isOwner && !locked && remoteUsers ? (
                          <select
                            aria-label={`Approval status for ${u.displayName}`}
                            value={u.approvalStatus || 'pending_review'}
                            onChange={(e) =>
                              void handleUpdateUserAccess(u.id, {
                                approvalStatus: e.target.value as ApprovalStatus,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                          >
                            <option value="pending_review">Pending Review</option>
                            <option value="approved">Approved</option>
                            <option value="suspended">Suspended</option>
                          </select>
                        ) : (
                          <span
                            className={`capitalize text-[11px] font-medium ${
                              u.approvalStatus === 'pending_review'
                                ? 'text-amber-700'
                                : u.approvalStatus === 'suspended'
                                  ? 'text-rose-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {(u.approvalStatus || 'approved').replace('_', ' ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        {(u.authMethods && u.authMethods.length > 0 ? u.authMethods : [u.authProvider]).join(', ')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{u.loginCount}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {(u.lastLoginAt || '').slice(0, 16).replace('T', ' ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <ClientPaginationBar
          page={usersPagination.page}
          pageSize={usersPagination.pageSize}
          totalItems={usersPagination.totalItems}
          totalPages={usersPagination.totalPages}
          startIndex={usersPagination.startIndex}
          endIndex={usersPagination.endIndex}
          label="users"
          onPageSizeChange={usersPagination.setPageSize}
          onPrev={usersPagination.prevPage}
          onNext={usersPagination.nextPage}
        />
      </div>

      {canViewAdminData && (
        <div>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3">
              <MailCheck className="h-4 w-4 shrink-0 text-[#0F2942]" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#0F2942]">
                  Notification Outbox ({notifications.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Delivery queue for email and push alerts. Failed email alerts can be retried here;
                  everyone also keeps their in-app notification history in the bell.
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="p-4 text-slate-500">No notification deliveries queued yet. New sign-ins, access changes, fees, and notices will appear here when alerts are sent.</p>
              ) : (
                notificationsPagination.pageItems.map((n) => (
                  <div key={n.id} className="flex items-start justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 break-words">{n.subject || n.eventType.replace(/[._]/g, ' ')}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-semibold capitalize ${
                            n.status === 'sent'
                              ? 'bg-emerald-50 text-emerald-700'
                              : n.status === 'failed'
                                ? 'bg-rose-50 text-rose-700'
                                : n.status === 'pending'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {n.status.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono">
                          {n.channel.replace(/_/g, ' ')} · attempts: {n.attempts}
                          {n.recipient ? ` · to ${n.recipient}` : ''}
                        </span>
                      </p>
                      {n.lastError && <p className="text-[10px] text-amber-700 mt-0.5 break-words">{n.lastError}</p>}
                    </div>
                    {n.channel === 'email_resend' && n.status !== 'sent' && (
                      <button
                        type="button"
                        onClick={() => void handleRetryNotification(n.id)}
                        aria-label={`Retry notification: ${n.subject || n.eventType}`}
                        className="inline-flex min-h-[36px] items-center rounded border border-slate-300 px-2.5 py-0.5 text-[10px] font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            <ClientPaginationBar
              page={notificationsPagination.page}
              pageSize={notificationsPagination.pageSize}
              totalItems={notificationsPagination.totalItems}
              totalPages={notificationsPagination.totalPages}
              startIndex={notificationsPagination.startIndex}
              endIndex={notificationsPagination.endIndex}
              label="notifications"
              onPageSizeChange={notificationsPagination.setPageSize}
              onPrev={notificationsPagination.prevPage}
              onNext={notificationsPagination.nextPage}
            />
          </div>
        </div>
      )}
    </div>
  );
};
