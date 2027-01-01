'use client';

import React, { useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  LogOut,
  Nfc,
  Receipt,
  Table2,
  UserCheck,
} from 'lucide-react';
import { SafeImage } from './SafeImage';
import { SchoolLogoMark } from './ui/SchoolLogoLoader';
import { EmptyStateCard } from './ui/EmptyStateCard';
import { StudentMarksheetCard, summarizeMarksheet } from './StudentMarksheetCard';
import { StudentFeesTab } from './student/StudentFeesTab';
import { NotificationCenter } from './notifications/NotificationCenter';
import { formatClassLabel, normalizeNfcUid, toIstDateKey } from '@/lib/erpHelpers';
import { getPresignedDownloadUrl } from '@/lib/storage/r2';
import { formatPublishedAt } from '@/lib/dateFormatting';
import type {
  AcademicAttachment,
  AcademicItem,
  AttendanceEvent,
  FeeBill,
  HolidayEvent,
  NoticeRecord,
  StudentRecord,
} from '@/types/erp';

interface StudentPortalViewProps {
  schoolId?: string;
  schoolName: string;
  schoolLogoUrl?: string;
  sectionsEnabled?: boolean;
  student: StudentRecord;
  attendance: AttendanceEvent[];
  bills: FeeBill[];
  notices: NoticeRecord[];
  academics: AcademicItem[];
  holidays: HolidayEvent[];
  onToggleConsent?: (student: StudentRecord) => void;
  onChangePassword: () => void;
  onBackToWebsite: () => void;
  onSignOut: () => void;
  impersonation?: {
    superAdminEmail?: string | null;
    reason?: string;
    targetUserName?: string;
    targetUserRole?: string;
    schoolId?: string;
  } | null;
  onExitImpersonation?: () => Promise<void>;
}

function formatIstDateTime(ms?: number, fallbackDate?: string): string {
  if (!ms || !Number.isFinite(ms)) return fallbackDate || '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return fallbackDate || '';
  }
}

function formatIstClockOnly(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

function formatPrettyDay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      weekday: 'short',
    }).format(new Date(Date.UTC(y, m - 1, d, 6, 0, 0)));
  } catch {
    return dateKey;
  }
}

function attendanceStatusInfo(evt: AttendanceEvent): { label: string; badgeClass: string } {
  const s = (evt.attendanceStatus || '').toUpperCase();
  if (evt.eventType === 'duplicate_ignored' || s === 'DUPLICATE') {
    return { label: 'DUPLICATE', badgeClass: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  if (
    evt.eventType === 'rejected_unknown' ||
    evt.eventType === 'rejected_blocked' ||
    s === 'REJECTED'
  ) {
    return { label: 'REJECTED', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (evt.eventType === 'tap_out' || s === 'TAP_OUT') {
    return { label: 'TAP OUT', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (s === 'LATE') {
    return { label: 'LATE', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  return { label: 'PRESENT', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
}

type AcademicItemCompat = AcademicItem & {
  tableColumns?: string[];
  tableRows?: string[][];
  publishedAt?: string | null;
};

function isHomeworkPastDue(item: AcademicItemCompat, todayKey: string): boolean {
  if (item.kind !== 'homework' || !item.dueDate) return false;
  const normalized = item.dueDate.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) && normalized < todayKey;
}

function hasSpreadsheetTable(item: AcademicItemCompat): boolean {
  return (
    Array.isArray(item.tableColumns) &&
    item.tableColumns.length > 0 &&
    Array.isArray(item.tableRows) &&
    item.tableRows.length > 0
  );
}

function noticeAudienceLabel(n: NoticeRecord, sectionsEnabled: boolean): string {
  if (n.audience === 'everyone') return 'All Students';
  if (n.audience === 'class') return `Class ${n.targetValue}`;
  if (n.audience === 'section') return sectionsEnabled ? `Section ${n.targetValue}` : `Class ${n.targetValue}`;
  return 'Personal Notice';
}

export const StudentPortalView: React.FC<StudentPortalViewProps> = ({
  schoolId,
  schoolName,
  schoolLogoUrl,
  sectionsEnabled = true,
  student,
  attendance,
  bills,
  notices,
  academics,
  holidays,
  onToggleConsent,
  onChangePassword,
  onBackToWebsite,
  onSignOut,
  impersonation,
  onExitImpersonation,
}) => {
  const [tab, setTab] = useState<'overview' | 'academics' | 'attendance' | 'fees' | 'notices'>('overview');
  const [studySubTab, setStudySubTab] = useState<'marksheet' | 'study'>('marksheet');
  const [studyKindFilter, setStudyKindFilter] = useState<'all' | 'homework' | 'timetable' | 'exam'>('all');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [consentFeedback, setConsentFeedback] = useState<string | null>(null);
  const [exitingImpersonation, setExitingImpersonation] = useState(false);

  const handleOpenAttachment = async (att: AcademicAttachment) => {
    setAttachmentError(null);
    if (att.key && !att.key.startsWith('local-')) {
      setDownloadingKey(att.key);
      try {
        const res = await getPresignedDownloadUrl(att.key);
        window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
        return;
      } catch (err) {
        if (att.url) {
          window.open(att.url, '_blank', 'noopener,noreferrer');
          return;
        }
        setAttachmentError(err instanceof Error ? err.message : 'Unable to download attachment.');
        return;
      } finally {
        setDownloadingKey(null);
      }
    }
    if (att.url) {
      window.open(att.url, '_blank', 'noopener,noreferrer');
    }
  };

  const studentClass = (student.className || '').trim().toLowerCase();
  const studentSection = (student.section || '').trim().toLowerCase();
  const classLabel = formatClassLabel(student.className, student.section, sectionsEnabled);
  const classTag = `${studentClass}-${studentSection}`;
  const studentCard = (student.cardCode || '').trim().toUpperCase();
  const studentUid = normalizeNfcUid(student.cardUid);
  const todayKey = useMemo(() => toIstDateKey(Date.now()), []);

  const myAttendance = useMemo(
    () =>
      attendance
        .filter((a) => {
          if (a.personId && (a.personId === student.id || a.personId === student.loginId)) return true;
          const evtCode = (a.cardCode || '').trim().toUpperCase();
          const evtUid = normalizeNfcUid(evtCode);
          if (studentCard && evtCode === studentCard) return true;
          if (studentUid.length >= 4 && evtUid === studentUid) return true;
          return false;
        })
        .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0)),
    [attendance, student.id, student.loginId, studentCard, studentUid]
  );

  const attendanceSummary = useMemo(() => {
    const days = new Set<string>();
    let present = 0;
    let late = 0;
    let tapOut = 0;
    for (const evt of myAttendance) {
      const info = attendanceStatusInfo(evt);
      if (info.label === 'PRESENT') {
        present += 1;
        if (evt.dateKey) days.add(evt.dateKey);
      } else if (info.label === 'LATE') {
        late += 1;
        if (evt.dateKey) days.add(evt.dateKey);
      } else if (info.label === 'TAP OUT') {
        tapOut += 1;
        if (evt.dateKey) days.add(evt.dateKey);
      }
    }
    return { distinctDays: days.size, present, late, tapOut };
  }, [myAttendance]);

  const dailyAttendanceRows = useMemo(() => {
    const valid = myAttendance.filter(
      (evt) =>
        evt.dateKey &&
        evt.eventType !== 'rejected_unknown' &&
        evt.eventType !== 'rejected_blocked' &&
        evt.eventType !== 'duplicate_ignored' &&
        evt.attendanceStatus !== 'REJECTED' &&
        evt.attendanceStatus !== 'DUPLICATE'
    );
    const byDate = new Map<string, AttendanceEvent[]>();
    for (const evt of valid) {
      const list = byDate.get(evt.dateKey) || [];
      list.push(evt);
      byDate.set(evt.dateKey, list);
    }
    const holidaySet = new Set(holidays.filter((h) => h.kind === 'holiday').map((h) => h.date));
    const dateSet = new Set<string>(byDate.keys());
    const [y, m, d] = todayKey.split('-').map(Number);
    if (y && m && d) {
      const cur = new Date(Date.UTC(y, m - 1, d));
      for (let i = 0; i < 14; i += 1) {
        const key = cur.toISOString().slice(0, 10);
        if (cur.getUTCDay() !== 0 && !holidaySet.has(key)) {
          dateSet.add(key);
        }
        cur.setUTCDate(cur.getUTCDate() - 1);
      }
    }
    return Array.from(dateSet)
      .sort((a, b) => b.localeCompare(a))
      .map((dateKey) => {
        const dayEvts = byDate.get(dateKey) || [];
        const tapIn = dayEvts
          .filter((e) => e.eventType === 'tap_in' || e.eventType === 'manual_correction')
          .sort((a, b) => a.timestampMs - b.timestampMs)[0];
        const tapOut = dayEvts
          .filter((e) => e.eventType === 'tap_out')
          .sort((a, b) => b.timestampMs - a.timestampMs)[0];
        const status: 'PRESENT' | 'LATE' | 'ABSENT' =
          !tapIn && !tapOut
            ? 'ABSENT'
            : tapIn?.attendanceStatus === 'LATE'
            ? 'LATE'
            : 'PRESENT';
        return { dateKey, status, tapInMs: tapIn?.timestampMs, tapOutMs: tapOut?.timestampMs };
      });
  }, [myAttendance, holidays, todayKey]);

  const todayStatus = useMemo(
    () => dailyAttendanceRows.find((r) => r.dateKey === todayKey),
    [dailyAttendanceRows, todayKey]
  );
  const absentDays = useMemo(
    () => dailyAttendanceRows.filter((r) => r.status === 'ABSENT').length,
    [dailyAttendanceRows]
  );

  const myBills = useMemo(
    () =>
      bills
        .filter((b) => b.studentId === student.id || b.studentName === student.name)
        .sort((a, b) =>
          `${b.dateKey || ''}${b.createdAt || ''}`.localeCompare(`${a.dateKey || ''}${a.createdAt || ''}`)
        ),
    [bills, student.id, student.name]
  );

  const totalPaid = useMemo(
    () => myBills.filter((b) => b.status === 'paid').reduce((sum, b) => sum + (b.total || 0), 0),
    [myBills]
  );

  const myAcademics = useMemo<AcademicItemCompat[]>(
    () =>
      (academics as AcademicItemCompat[]).filter(
        (ac) =>
          ac.published === true
            ? (ac.className || '').trim().toLowerCase() === studentClass &&
              (!sectionsEnabled || !ac.section || ac.section.trim().toLowerCase() === studentSection)
            : false
      ),
    [academics, studentClass, studentSection, sectionsEnabled]
  );

  const homeworkItems = useMemo(
    () => myAcademics.filter((i) => i.kind === 'homework'),
    [myAcademics]
  );
  const timetableItems = useMemo(
    () => myAcademics.filter((i) => i.kind === 'timetable'),
    [myAcademics]
  );
  const examItems = useMemo(
    () => myAcademics.filter((i) => i.kind === 'exam'),
    [myAcademics]
  );

  const renderAcademicCard = (item: AcademicItemCompat) => {
    const pastDue = isHomeworkPastDue(item, todayKey);
    const showTable = hasSpreadsheetTable(item);
    const hasAttachments = Boolean(item.attachments && item.attachments.length > 0);
    const tableCols = showTable
      ? (() => {
          const base = item.tableColumns || [];
          const rows = item.tableRows || [];
          const maxLen = Math.max(
            base.length,
            ...rows.map((r) => (Array.isArray(r) ? r.length : 0))
          );
          return Array.from({ length: maxLen }, (_, idx) => base[idx] ?? '');
        })()
      : [];
    const tableRows = showTable ? item.tableRows || [] : [];
    const kindBadge =
      item.kind === 'timetable'
        ? { label: 'Timetable', cls: 'bg-sky-50 text-sky-800 border-sky-200' }
        : item.kind === 'exam'
          ? { label: 'Exam Timetable', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' }
          : { label: 'Homework', cls: 'bg-amber-50 text-amber-800 border-amber-200' };

    return (
      <div key={item.id} className="space-y-2.5 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${kindBadge.cls}`}
              >
                {kindBadge.label}
              </span>
              {item.dueDate && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                    pastDue
                      ? 'border-rose-200 bg-rose-50 text-rose-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  Due: {item.dueDate}
                </span>
              )}
              {pastDue && (
                <span className="inline-flex rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-800">
                  Past Due
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm font-semibold text-slate-900">{item.title}</p>
            <p className="text-[11px] text-slate-500">
              {item.subject}
              {item.teacherName ? ` · ${item.teacherName}` : ''}
              {item.publishedAt ? ` · Published ${formatPublishedAt(item.publishedAt)}` : ''}
            </p>
          </div>
          {item.dateOrSlot && (
            <span className="shrink-0 font-mono text-[11px] text-[#0F2942]">{item.dateOrSlot}</span>
          )}
        </div>

        {item.description && (
          <p className="rounded-md bg-slate-50 px-3 py-2 text-slate-700 whitespace-pre-line">
            {item.description}
          </p>
        )}

        {showTable && (
          <div className="space-y-1.5 pt-0.5">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <Table2 className="h-3 w-3" aria-hidden="true" />
              Schedule Table
            </p>
            <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable timetable">
              <table className="w-full min-w-[360px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[#0F2942]">
                  <tr>
                    {tableCols.map((col, colIdx) => (
                      <th scope="col"
                        key={`${item.id}-col-${colIdx}`}
                        className="border-r border-slate-200 px-3 py-2 font-semibold whitespace-nowrap last:border-r-0"
                      >
                        {col || `Column ${colIdx + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tableRows.map((row, rowIdx) => (
                    <tr
                      key={`${item.id}-row-${rowIdx}`}
                      className={rowIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}
                    >
                      {tableCols.map((_, colIdx) => (
                        <td
                          key={`${item.id}-cell-${rowIdx}-${colIdx}`}
                          className="border-r border-slate-100 px-3 py-2 align-top text-slate-700 last:border-r-0"
                        >
                          {Array.isArray(row) && row[colIdx] !== undefined && row[colIdx] !== ''
                            ? row[colIdx]
                            : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {hasAttachments && (
          <div className="space-y-1.5 pt-0.5">
            {showTable && (
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Downloadable Attachments
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {(item.attachments || []).map((att) => {
                const isLoading = downloadingKey === att.key;
                const isPdf = att.contentType === 'application/pdf';
                const isImage = (att.contentType || '').startsWith('image/');
                return (
                  <button
                    key={att.key}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleOpenAttachment(att)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0F2942] hover:border-[#0F2942] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                  >
                    {isLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : isPdf ? (
                      <FileText className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                    ) : isImage ? (
                      <ImageIcon className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
                    )}
                    <span className="max-w-[200px] truncate">{att.name}</span>
                    <Download className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const myNotices = useMemo(
    () =>
      notices
        .filter((n) => {
          if (n.status === 'scheduled') {
            const when = n.scheduledAt ? Date.parse(n.scheduledAt) : NaN;
            if (!Number.isFinite(when) || when > Date.now()) return false;
          } else if (n.status && n.status !== 'sent') {
            return false;
          }
          if (n.audience === 'everyone') return true;
          const t = (n.targetValue || '').trim().toLowerCase();
          if (n.audience === 'class') return t === studentClass || (sectionsEnabled && t === classTag);
          if (n.audience === 'section') {
            return sectionsEnabled ? t === classTag || t === studentSection : t === studentClass || t.startsWith(`${studentClass}-`);
          }
          if (n.audience === 'student') {
            return t === student.id.toLowerCase() || t === (student.loginId || '').trim().toLowerCase();
          }
          return false;
        })
        .sort((a, b) => (b.scheduledAt || '').localeCompare(a.scheduledAt || '')),
    [notices, studentClass, studentSection, classTag, sectionsEnabled, student.id, student.loginId]
  );

  const sortedHolidays = useMemo(
    () => holidays.toSorted((a, b) => (a.date || '').localeCompare(b.date || '')),
    [holidays]
  );

  const marksSummary = useMemo(() => summarizeMarksheet(student.marks), [student.marks]);
  const latestNotice = myNotices[0];
  const latestTap = myAttendance[0];

  return (
    <div className="portal-shell min-h-screen bg-[var(--admin-canvas)] text-[var(--portal-text)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#0F2942] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {impersonation && (
        <div
          role="region"
          aria-label="Active impersonation session"
          className="print:hidden flex flex-wrap items-center justify-between gap-3 border-b-2 border-amber-400 bg-[#0F2942] px-4 py-2.5 text-xs text-white sm:px-6"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <UserCheck className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span className="font-semibold text-amber-300">IMPERSONATION MODE:</span>
            <span className="truncate">
              Viewing Student Portal as{' '}
              <strong>{impersonation.targetUserName || student.name}</strong> (
              <span className="font-mono">{impersonation.targetUserRole || 'student'}</span>)
              {impersonation.schoolId ? (
                <>
                  {' '}
                  · School <span className="font-mono">{impersonation.schoolId}</span>
                </>
              ) : null}
            </span>
            {impersonation.reason && (
              <span className="hidden md:inline text-slate-300">
                · Reason: &ldquo;{impersonation.reason}&rdquo;
              </span>
            )}
          </div>
          {onExitImpersonation && (
            <button
              type="button"
              disabled={exitingImpersonation}
              onClick={() => {
                if (exitingImpersonation) return;
                setExitingImpersonation(true);
                void onExitImpersonation().finally(() => setExitingImpersonation(false));
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md bg-amber-400 px-3.5 py-1 text-xs font-semibold text-[#0F2942] hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
            >
              {exitingImpersonation ? 'Exiting...' : 'Exit Impersonation'}
            </button>
          )}
        </div>
      )}
      <header className="print:hidden sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="portal-container flex flex-wrap items-center justify-between gap-3 py-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <SchoolLogoMark logoUrl={schoolLogoUrl} schoolName={schoolName} size="md" />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-semibold text-[#0F2942]">{schoolName}</p>
              <p className="text-[11px] text-slate-500">
                Student &amp; Parent Portal · <span className="font-mono">{student.loginId}</span>
              </p>
            </div>
          </div>
          <div className="portal-action-row">
            <NotificationCenter
              schoolId={schoolId || student.schoolId || 'success-sarthi'}
              authMode="student"
              onNavigate={(route) => {
                const key = route.trim().toLowerCase();
                if (key === 'marks') {
                  setStudySubTab('marksheet');
                  setTab('academics');
                } else if (key === 'academics') {
                  setStudySubTab('study');
                  setTab('academics');
                } else if (key === 'attendance') {
                  setTab('attendance');
                } else if (key === 'fees' || key === 'billing') {
                  setTab('fees');
                } else if (key === 'notices' || key === 'holidays') {
                  setTab('notices');
                } else {
                  setTab('overview');
                }
              }}
            />
            <button
              type="button"
              onClick={onBackToWebsite}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" />
              Home
            </button>
            <button
              type="button"
              disabled={Boolean(impersonation)}
              title={
                impersonation
                  ? 'Password changes are disabled during impersonation'
                  : 'Change student portal password'
              }
              onClick={onChangePassword}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="portal-container space-y-5 py-4 sm:space-y-6 sm:py-6">
        <div className="portal-card print:hidden flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {(student.photoUrl || student.photoR2Key) && (
              <div className="h-16 w-12 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                <SafeImage
                  src={student.photoUrl}
                  r2Key={student.photoR2Key}
                  alt={student.name}
                  className="h-full w-full object-cover"
                  fallbackLabel={student.name}
                  schoolLogoUrl={schoolLogoUrl}
                  schoolName={schoolName}
                />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="portal-safe-text font-display text-[clamp(1.375rem,5vw,1.75rem)] font-semibold text-[#0F2942]">{student.name}</h1>
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-emerald-700 border border-emerald-200">
                  {student.status}
                </span>
                {student.enrollmentType === 'coaching' && (
                  <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 border border-indigo-200">
                    Coaching
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Class {classLabel} · Roll #{student.rollNo} · Login ID{' '}
                <span className="font-mono font-medium">{student.loginId}</span> · Guardian: {student.guardianName} (
                {student.guardianPhone})
              </p>
              {(student.dateOfBirth || student.address) && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {student.dateOfBirth ? `DOB: ${student.dateOfBirth}` : ''}
                  {student.dateOfBirth && student.address ? ' · ' : ''}
                  {student.address ? `Address: ${student.address}` : ''}
                </p>
              )}
            </div>
          </div>
          <div
            role="tablist"
            aria-label="Student portal sections"
            className="portal-tablist w-full rounded-xl bg-slate-100 p-1 text-[13px] font-medium lg:w-auto"
          >
            {([
              ['overview', 'Overview'],
              ['academics', 'Marksheet & Study'],
              ['attendance', 'Attendance'],
              ['fees', 'Fees & Bills'],
              ['notices', `Notices${myNotices.length > 0 ? ` (${myNotices.length})` : ''}`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`rounded-lg px-3.5 py-2 cursor-pointer ${
                  tab === key ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="portal-kpi-grid">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Attendance</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                  {student.attendancePct}%
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {attendanceSummary.distinctDays} day(s) logged via NFC
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Overall Score</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                  {student.marks.length > 0 ? `${marksSummary.percentage.toFixed(1)}%` : '-'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {student.marks.length > 0
                    ? `Grade ${marksSummary.overallGrade} · ${student.marks.length} subject(s)`
                    : 'No marks published yet'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Pending Fee Due</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                  ₹{student.feeDue.toLocaleString('en-IN')}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Paid: ₹{totalPaid.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">NFC Card &amp; Consent</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                  {student.cardCode || 'Unlinked'}
                </p>
                {onToggleConsent ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const nextGranted = !student.parentalConsent;
                        onToggleConsent({ ...student, parentalConsent: nextGranted });
                        setConsentFeedback(
                          nextGranted
                            ? 'Photo consent granted (DPDP). Student photo may appear on approved school notices.'
                            : 'Photo consent revoked (DPDP). Student photo is now kept private.'
                        );
                      }}
                      className="mt-1 text-[11px] font-semibold text-[#0F2942] underline underline-offset-4 cursor-pointer"
                    >
                      Photo: {student.parentalConsent ? 'Granted (Revoke)' : 'Private (Grant)'}
                    </button>
                    {consentFeedback && (
                      <p role="status" aria-live="polite" className="mt-1.5 text-[11px] font-medium text-emerald-700">
                        {consentFeedback}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Photo consent: {student.parentalConsent ? 'Granted' : 'Private'}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                    <Bell className="h-4 w-4 text-amber-600" />
                    Latest Notice
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('notices')}
                    className="text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
                  >
                    View all ({myNotices.length})
                  </button>
                </div>
                {latestNotice ? (
                  <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#0F2942]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F2942]">
                        {noticeAudienceLabel(latestNotice, sectionsEnabled)}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{latestNotice.scheduledAt}</span>
                    </div>
                    <p className="mt-1.5 font-semibold text-slate-900">{latestNotice.title}</p>
                    <p className="mt-1 text-slate-600">{latestNotice.body}</p>
                  </div>
                ) : (
                  <EmptyStateCard
                    compact
                    icon={Bell}
                    title="You're all caught up"
                    subtitle="New notices and announcements for your class will appear right here."
                    className="mt-3"
                  />
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                    <Nfc className="h-4 w-4 text-[#0F2942]" />
                    Today&apos;s Attendance ({todayKey})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('attendance')}
                    className="text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
                  >
                    Full report ({dailyAttendanceRows.length}d)
                  </button>
                </div>
                {todayStatus && (todayStatus.status === 'PRESENT' || todayStatus.status === 'LATE') ? (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3.5 text-xs">
                    <div>
                      <p className="font-semibold text-emerald-900">
                        Present Today · Tap-In {formatIstClockOnly(todayStatus.tapInMs)}
                      </p>
                      <p className="mt-0.5 font-mono text-emerald-800/80">
                        Tap-Out: {formatIstClockOnly(todayStatus.tapOutMs)}
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                      {todayStatus.status}
                    </span>
                  </div>
                ) : latestTap ? (
                  <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                    Not tapped in yet today. Last tap: {formatIstDateTime(latestTap.timestampMs, latestTap.dateKey)}
                  </div>
                ) : (
                  <EmptyStateCard
                    compact
                    icon={Nfc}
                    title="No attendance taps yet"
                    subtitle="Your daily NFC tap-in and tap-out records will appear here automatically."
                    className="mt-3"
                  />
                )}
              </div>
            </div>

            <StudentMarksheetCard
              student={student}
              schoolName={schoolName}
              sectionsEnabled={sectionsEnabled}
              showPrintButton
              showAchievements
            />
          </div>
        )}

        {tab === 'academics' && (
          <div className="space-y-4">
            <div role="tablist" aria-label="Academic records view" className="portal-tablist print:hidden rounded-xl border border-slate-200 bg-white p-1 text-[13px] font-medium">
              <button
                type="button"
                role="tab"
                aria-selected={studySubTab === 'marksheet'}
                onClick={() => setStudySubTab('marksheet')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 cursor-pointer ${
                  studySubTab === 'marksheet'
                    ? 'bg-[#0F2942] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Marksheet
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studySubTab === 'study'}
                onClick={() => setStudySubTab('study')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 cursor-pointer ${
                  studySubTab === 'study'
                    ? 'bg-[#0F2942] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Homework, Timetable &amp; Exams ({myAcademics.length})
              </button>
            </div>

            {studySubTab === 'marksheet' ? (
              <StudentMarksheetCard
                student={student}
                schoolName={schoolName}
                sectionsEnabled={sectionsEnabled}
                showPrintButton
                showAchievements
              />
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    Study Material, Timetables &amp; Exams ({classLabel})
                  </h2>
                  <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-medium">
                    {([
                      ['all', 'All'],
                      ['homework', `Homework (${homeworkItems.length})`],
                      ['timetable', `Timetable (${timetableItems.length})`],
                      ['exam', `Examination Timetable (${examItems.length})`],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStudyKindFilter(key)}
                        className={`rounded-md px-2.5 py-1 cursor-pointer ${
                          studyKindFilter === key
                            ? 'bg-white text-[#0F2942] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {attachmentError && (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {attachmentError}
                  </p>
                )}

                {studyKindFilter === 'all' && myAcademics.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-white p-5">
                    <EmptyStateCard
                      compact
                      icon={BookOpen}
                      title="You're all caught up"
                      subtitle="Homework, class timetables, and examination timetables will appear right here."
                    />
                  </div>
                ) : (
                  <>
                    {(studyKindFilter === 'all' || studyKindFilter === 'homework') &&
                      (studyKindFilter === 'homework' || homeworkItems.length > 0) && (
                        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                              <BookOpen className="h-4 w-4 text-amber-600" aria-hidden="true" />
                              Homework ({homeworkItems.length})
                            </h3>
                            <span className="text-[11px] text-slate-500">
                              Published &amp; past-due assignments remain visible
                            </span>
                          </div>
                          {homeworkItems.length === 0 ? (
                            <div className="py-3">
                              <EmptyStateCard
                                compact
                                icon={BookOpen}
                                title="No homework right now"
                                subtitle="New homework assignments for your class will appear here as soon as teachers publish them."
                              />
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-100 text-xs">
                              {homeworkItems.map(renderAcademicCard)}
                            </div>
                          )}
                        </section>
                      )}

                    {(studyKindFilter === 'all' || studyKindFilter === 'timetable') &&
                      (studyKindFilter === 'timetable' || timetableItems.length > 0) && (
                        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                              <Calendar className="h-4 w-4 text-sky-600" aria-hidden="true" />
                              Timetable ({timetableItems.length})
                            </h3>
                            <span className="text-[11px] text-slate-500">
                              Visible until removed by the school admin
                            </span>
                          </div>
                          {timetableItems.length === 0 ? (
                            <div className="py-3">
                              <EmptyStateCard
                                compact
                                icon={Calendar}
                                title="Timetable coming soon"
                                subtitle="Your class timetable table and downloadable files will show up here once published."
                              />
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-100 text-xs">
                              {timetableItems.map(renderAcademicCard)}
                            </div>
                          )}
                        </section>
                      )}

                    {(studyKindFilter === 'all' || studyKindFilter === 'exam') &&
                      (studyKindFilter === 'exam' || examItems.length > 0) && (
                        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                              <FileSpreadsheet className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                              Examination Timetable ({examItems.length})
                            </h3>
                            <span className="text-[11px] text-slate-500">
                              Visible until removed by the school admin
                            </span>
                          </div>
                          {examItems.length === 0 ? (
                            <div className="py-3">
                              <EmptyStateCard
                                compact
                                icon={FileSpreadsheet}
                                title="No examination timetable posted"
                                subtitle="Examination schedules, tables, and downloadable PDFs will appear here when announced."
                              />
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-100 text-xs">
                              {examItems.map(renderAcademicCard)}
                            </div>
                          )}
                        </section>
                      )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'attendance' && (
          <div className="space-y-4">
            <div className="portal-kpi-grid">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-[11px] text-slate-500">Days Recorded</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0F2942]">
                  {attendanceSummary.distinctDays}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="text-[11px] text-emerald-700">Present Taps</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-800">
                  {attendanceSummary.present}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                <p className="text-[11px] text-amber-700">Late Arrivals</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-800">
                  {attendanceSummary.late}
                </p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-4">
                <p className="text-[11px] text-rose-700">Absent Days (14d)</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-rose-800">
                  {absentDays}
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                  <Nfc className="h-4 w-4" />
                  Daily Attendance Report
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Tap-In confirms Present for the day (Tap-Out is optional). Sundays &amp; holidays are excluded.
                </p>
              </div>
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                {dailyAttendanceRows.length === 0 ? (
                  <div className="p-4">
                    <EmptyStateCard
                      compact
                      icon={Nfc}
                      title="No attendance records yet"
                      subtitle="Daily NFC tap-in and tap-out summaries will appear here once attendance starts."
                    />
                  </div>
                ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">Date</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Tap-In</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Tap-Out</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyAttendanceRows.map((row) => (
                      <tr key={row.dateKey} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                          {formatPrettyDay(row.dateKey)}
                          {row.dateKey === todayKey && (
                            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-[#0F2942]">
                              Today
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              row.status === 'PRESENT'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : row.status === 'LATE'
                                ? 'border-amber-200 bg-amber-50 text-amber-700'
                                : 'border-rose-200 bg-rose-50 text-rose-700'
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {formatIstClockOnly(row.tapInMs)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                          {formatIstClockOnly(row.tapOutMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                )}
              </div>
            </div>

            {myAttendance.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Raw Tap Logs ({myAttendance.length})
                </h3>
                <div className="mt-3 divide-y divide-slate-100 text-xs">
                  {myAttendance.slice(0, 20).map((evt) => {
                    const status = attendanceStatusInfo(evt);
                    return (
                      <div key={evt.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${status.badgeClass}`}
                            >
                              {status.label}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatIstDateTime(evt.timestampMs, evt.dateKey)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-500">
                            {evt.reason || `Card ${evt.cardCode}`}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">{evt.dateKey}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'fees' && (
          <StudentFeesTab
            schoolId={schoolId || student.schoolId || 'success-sarthi'}
            schoolName={schoolName}
            student={student}
            fallbackBills={myBills}
          />
        )}

        {tab === 'notices' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Bell className="h-4 w-4" />
                Notices For You ({myNotices.length})
              </h2>
              <div className="mt-4 space-y-3 text-xs">
                {myNotices.length === 0 ? (
                  <EmptyStateCard
                    compact
                    icon={Bell}
                    title="You're all caught up"
                    subtitle="New circulars, exam announcements, and campus reminders will show up right here."
                  />
                ) : (
                  myNotices.map((n) => (
                    <div key={n.id} className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#0F2942]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F2942]">
                            {noticeAudienceLabel(n, sectionsEnabled)}
                          </span>
                          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] capitalize text-slate-600">
                            {n.status}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">{n.scheduledAt}</span>
                      </div>
                      <p className="mt-2 font-semibold text-slate-900">{n.title}</p>
                      <p className="mt-1 text-slate-600 whitespace-pre-line">{n.body}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Calendar className="h-4 w-4" />
                School Holidays &amp; Events ({sortedHolidays.length})
              </h2>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {sortedHolidays.length === 0 ? (
                  <div className="py-2">
                    <EmptyStateCard
                      compact
                      icon={Calendar}
                      title="No holidays scheduled yet"
                      subtitle="Upcoming school holidays, exams, and campus events will be listed here."
                    />
                  </div>
                ) : (
                  sortedHolidays.map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            h.kind === 'exam'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : h.kind === 'event'
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {h.kind}
                        </span>
                        <span className="font-medium text-slate-800">{h.title}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">{h.date}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
