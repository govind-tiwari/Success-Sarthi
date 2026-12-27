'use client';

import React, { useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  FileSpreadsheet,
  Globe,
  KeyRound,
  LogOut,
  Nfc,
  Receipt,
} from 'lucide-react';
import { StudentMarksheetCard, summarizeMarksheet } from './StudentMarksheetCard';
import type {
  AcademicItem,
  AttendanceEvent,
  FeeBill,
  HolidayEvent,
  NoticeRecord,
  StudentRecord,
} from '@/types/erp';

interface StudentPortalViewProps {
  schoolName: string;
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

function noticeAudienceLabel(n: NoticeRecord): string {
  if (n.audience === 'everyone') return 'All Students';
  if (n.audience === 'class') return `Class ${n.targetValue}`;
  if (n.audience === 'section') return `Section ${n.targetValue}`;
  return 'Personal Notice';
}

export const StudentPortalView: React.FC<StudentPortalViewProps> = ({
  schoolName,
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
}) => {
  const [tab, setTab] = useState<'overview' | 'academics' | 'attendance' | 'fees' | 'notices'>('overview');
  const [studySubTab, setStudySubTab] = useState<'marksheet' | 'study'>('marksheet');

  const studentClass = (student.className || '').trim().toLowerCase();
  const studentSection = (student.section || '').trim().toLowerCase();
  const classTag = `${studentClass}-${studentSection}`;
  const studentCard = (student.cardCode || '').trim().toUpperCase();

  const myAttendance = useMemo(
    () =>
      attendance
        .filter((a) => {
          if (a.personId && a.personId === student.id) return true;
          return Boolean(studentCard && (a.cardCode || '').trim().toUpperCase() === studentCard);
        })
        .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0)),
    [attendance, student.id, studentCard]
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

  const myAcademics = useMemo(
    () =>
      academics.filter(
        (ac) =>
          ac.published !== false &&
          (ac.className || '').trim().toLowerCase() === studentClass &&
          (!ac.section || ac.section.trim().toLowerCase() === studentSection)
      ),
    [academics, studentClass, studentSection]
  );

  const myNotices = useMemo(
    () =>
      notices
        .filter((n) => {
          if (n.audience === 'everyone') return true;
          const t = (n.targetValue || '').trim().toLowerCase();
          if (n.audience === 'class') return t === studentClass || t === classTag;
          if (n.audience === 'section') return t === classTag || t === studentSection;
          if (n.audience === 'student') {
            return t === student.id.toLowerCase() || t === (student.loginId || '').trim().toLowerCase();
          }
          return false;
        })
        .sort((a, b) => (b.scheduledAt || '').localeCompare(a.scheduledAt || '')),
    [notices, studentClass, studentSection, classTag, student.id, student.loginId]
  );

  const sortedHolidays = useMemo(
    () => holidays.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    [holidays]
  );

  const marksSummary = useMemo(() => summarizeMarksheet(student.marks), [student.marks]);
  const latestNotice = myNotices[0];
  const latestTap = myAttendance[0];

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#0F172A]">
      <header className="print:hidden sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div>
            <p className="font-display text-lg font-semibold text-[#0F2942]">{schoolName}</p>
            <p className="text-[11px] text-slate-500">
              Student &amp; Parent Portal · <span className="font-mono">{student.loginId}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToWebsite}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" />
              Home
            </button>
            <button
              type="button"
              onClick={onChangePassword}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-6 py-6 space-y-6">
        <div className="print:hidden rounded-lg border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {student.photoUrl && (
              <div className="h-16 w-12 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                <img
                  src={student.photoUrl}
                  alt={student.name}
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-semibold text-[#0F2942]">{student.name}</h1>
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-emerald-700 border border-emerald-200">
                  {student.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Class {student.className}-{student.section} · Roll #{student.rollNo} · Login ID{' '}
                <span className="font-mono font-medium">{student.loginId}</span> · Guardian: {student.guardianName} (
                {student.guardianPhone})
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1 text-xs font-medium">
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
                onClick={() => setTab(key)}
                className={`rounded-md px-3 py-1.5 cursor-pointer ${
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
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
                  <button
                    type="button"
                    onClick={() => onToggleConsent({ ...student, parentalConsent: !student.parentalConsent })}
                    className="mt-1 text-[11px] font-semibold text-[#0F2942] underline underline-offset-4 cursor-pointer"
                  >
                    Photo: {student.parentalConsent ? 'Granted (Revoke)' : 'Private (Grant)'}
                  </button>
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
                        {noticeAudienceLabel(latestNotice)}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{latestNotice.scheduledAt}</span>
                    </div>
                    <p className="mt-1.5 font-semibold text-slate-900">{latestNotice.title}</p>
                    <p className="mt-1 text-slate-600">{latestNotice.body}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">No notices published for your class yet.</p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                    <Nfc className="h-4 w-4 text-[#0F2942]" />
                    Latest Attendance Tap
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('attendance')}
                    className="text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
                  >
                    Full history ({myAttendance.length})
                  </button>
                </div>
                {latestTap ? (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {formatIstDateTime(latestTap.timestampMs, latestTap.dateKey)}
                      </p>
                      <p className="mt-0.5 text-slate-600">
                        {latestTap.reason || `Card ${latestTap.cardCode}`}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        attendanceStatusInfo(latestTap).badgeClass
                      }`}
                    >
                      {attendanceStatusInfo(latestTap).label}
                    </span>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">No NFC attendance logs recorded yet.</p>
                )}
              </div>
            </div>

            <StudentMarksheetCard
              student={student}
              schoolName={schoolName}
              showPrintButton
              showAchievements
            />
          </div>
        )}

        {tab === 'academics' && (
          <div className="space-y-4">
            <div className="print:hidden inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setStudySubTab('marksheet')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 cursor-pointer ${
                  studySubTab === 'marksheet'
                    ? 'bg-[#0F2942] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Marksheet
              </button>
              <button
                type="button"
                onClick={() => setStudySubTab('study')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 cursor-pointer ${
                  studySubTab === 'study'
                    ? 'bg-[#0F2942] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Homework, Timetable &amp; Exams ({myAcademics.length})
              </button>
            </div>

            {studySubTab === 'marksheet' ? (
              <StudentMarksheetCard
                student={student}
                schoolName={schoolName}
                showPrintButton
                showAchievements
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                  <BookOpen className="h-4 w-4" />
                  Homework, Timetable &amp; Exams ({student.className}-{student.section})
                </h2>
                <div className="mt-4 divide-y divide-slate-100 text-xs">
                  {myAcademics.length === 0 ? (
                    <p className="py-4 text-slate-500">No academic items published for your class yet.</p>
                  ) : (
                    myAcademics.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <div>
                          <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-800 border border-amber-200">
                            {item.kind}
                          </span>
                          <p className="mt-1 font-semibold text-slate-900">{item.title}</p>
                          <p className="text-slate-500">
                            {item.subject} · {item.teacherName}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[#0F2942]">{item.dateOrSlot}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'attendance' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
              <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-4">
                <p className="text-[11px] text-sky-700">Tap-Out Logs</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-800">
                  {attendanceSummary.tapOut}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Nfc className="h-4 w-4" />
                Attendance History ({myAttendance.length})
              </h2>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {myAttendance.length === 0 ? (
                  <p className="py-4 text-slate-500">No attendance tap logs found for your ID yet.</p>
                ) : (
                  myAttendance.map((evt) => {
                    const status = attendanceStatusInfo(evt);
                    return (
                      <div key={evt.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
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
                          <p className="mt-1 text-slate-500">
                            {evt.reason || `Card ${evt.cardCode}`}
                            {evt.credentialType ? ` · ${evt.credentialType}` : ''}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">{evt.dateKey}</span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'fees' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total Paid</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                  ₹{totalPaid.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Pending Fee Due</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                  ₹{student.feeDue.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Receipt className="h-4 w-4" />
                Fee Bills &amp; Receipts ({myBills.length})
              </h2>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {myBills.length === 0 ? (
                  <p className="py-4 text-slate-500">No billing receipts recorded yet.</p>
                ) : (
                  myBills.map((b) => (
                    <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{b.billNumber}</p>
                        <p className="text-slate-500">
                          {b.dateKey} · {b.paymentMode.toUpperCase()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-[#0F2942]">
                          ₹{b.total.toLocaleString('en-IN')}
                        </p>
                        <span
                          className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            b.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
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
                  <p className="py-4 text-slate-500">No notices right now.</p>
                ) : (
                  myNotices.map((n) => (
                    <div key={n.id} className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#0F2942]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F2942]">
                            {noticeAudienceLabel(n)}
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
                  <p className="py-4 text-slate-500">No holidays scheduled.</p>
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
