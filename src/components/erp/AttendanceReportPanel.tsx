'use client';

import React, { useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileSpreadsheet, Printer, User } from 'lucide-react';
import { formatClassLabel, normalizeNfcUid, toIstDateKey } from '../../lib/erpHelpers';
import { normalizeRole } from '../../lib/auth/permissions';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import type { AttendanceEvent, SchoolClass, StaffRecord, StudentRecord } from '../../types/erp';
import { PremiumDateInput } from '@/components/ui/FormControls';

interface AttendanceReportPanelProps {
  schoolName: string;
  sectionsEnabled?: boolean;
  classes: SchoolClass[];
  students: StudentRecord[];
  staff: StaffRecord[];
  events: AttendanceEvent[];
  currentUserRole?: string;
  currentUserName?: string;
  currentUserEmail?: string;
}

interface DailyRow {
  student: StudentRecord;
  status: 'PRESENT' | 'LATE' | 'ABSENT';
  tapInMs?: number;
  tapOutMs?: number;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return toIstDateKey(Date.now());
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function formatIstClock(ms?: number): string {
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

function formatDatePretty(dateKey: string): string {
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

function matchesStudentEvent(student: StudentRecord, evt: AttendanceEvent): boolean {
  if (evt.personId && (evt.personId === student.id || evt.personId === student.loginId)) return true;
  const evtCode = (evt.cardCode || '').trim().toUpperCase();
  const evtUid = normalizeNfcUid(evtCode);
  const stuCode = (student.cardCode || '').trim().toUpperCase();
  const stuUid = normalizeNfcUid(student.cardUid);
  if (stuCode && evtCode === stuCode) return true;
  if (stuUid.length >= 4 && evtUid === stuUid) return true;
  return false;
}

function csvCell(val: string | number): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  const escaped = s.replace(/"/g, '""');
  return /[",\n]/.test(escaped) ? `"${escaped}"` : escaped;
}

export const AttendanceReportPanel: React.FC<AttendanceReportPanelProps> = ({
  schoolName,
  sectionsEnabled = true,
  classes,
  students,
  staff,
  events,
  currentUserRole,
  currentUserName,
  currentUserEmail,
}) => {
  const idPrefix = useId();
  const todayKey = useMemo(() => toIstDateKey(Date.now()), []);
  const isTeacherOnly = normalizeRole(currentUserRole) === 'teacher';

  const linkedTeacher = useMemo(
    () =>
      staff.find(
        (st) =>
          (currentUserEmail && st.email?.toLowerCase() === currentUserEmail.toLowerCase()) ||
          (currentUserName && st.name.toLowerCase() === currentUserName.toLowerCase())
      ),
    [staff, currentUserEmail, currentUserName]
  );

  const allClassPairs = useMemo(() => {
    const fromClasses = classes.map((c) => formatClassLabel(c.name, c.section, sectionsEnabled));
    const fromStudents = students.map((s) => formatClassLabel(s.className, s.section, sectionsEnabled));
    return Array.from(new Set([...fromClasses, ...fromStudents]))
      .map((x) => x.trim())
      .filter((x) => x.length > 0 && x !== '-')
      .sort();
  }, [classes, students, sectionsEnabled]);

  const teacherClassPairs = useMemo(() => {
    const assigned = (linkedTeacher?.assignedClasses || [])
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => (!sectionsEnabled && x.includes('-') ? x.slice(0, x.lastIndexOf('-')).trim() : x));
    const asClassTeacher = classes
      .filter(
        (c) =>
          (linkedTeacher && c.classTeacherId === linkedTeacher.id) ||
          (currentUserName && c.teacherName.toLowerCase() === currentUserName.toLowerCase())
      )
      .map((c) => formatClassLabel(c.name, c.section, sectionsEnabled));
    const merged = Array.from(new Set([...assigned, ...asClassTeacher])).sort();
    return merged.length > 0 ? merged : allClassPairs;
  }, [allClassPairs, classes, linkedTeacher, currentUserName, sectionsEnabled]);

  const selectablePairs = isTeacherOnly ? teacherClassPairs : allClassPairs;
  const [selectedScope, setSelectedScope] = useState<string>('ALL');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  const effectiveScope = useMemo(() => {
    if (selectedScope === 'ALL') return 'ALL';
    return selectablePairs.includes(selectedScope) ? selectedScope : 'ALL';
  }, [selectedScope, selectablePairs]);

  const scopedStudents = useMemo(() => {
    const active = students.filter((s) => s.status !== 'transferred');
    if (effectiveScope === 'ALL') {
      if (isTeacherOnly && selectablePairs.length > 0) {
        return active.filter((s) => selectablePairs.includes(formatClassLabel(s.className, s.section, sectionsEnabled)));
      }
      return active;
    }
    return active.filter((s) => formatClassLabel(s.className, s.section, sectionsEnabled) === effectiveScope);
  }, [students, effectiveScope, isTeacherOnly, selectablePairs, sectionsEnabled]);

  const scopeLabel =
    effectiveScope === 'ALL'
      ? isTeacherOnly
        ? 'My Assigned Classes'
        : 'Whole School'
      : `Class ${effectiveScope}`;

  const rows: DailyRow[] = useMemo(() => {
    const dayEvents = events.filter(
      (evt) =>
        evt.dateKey === selectedDateKey &&
        evt.eventType !== 'rejected_unknown' &&
        evt.eventType !== 'rejected_blocked' &&
        evt.eventType !== 'duplicate_ignored' &&
        evt.attendanceStatus !== 'REJECTED' &&
        evt.attendanceStatus !== 'DUPLICATE'
    );

    return scopedStudents
      .toSorted((a, b) =>
        `${a.className}-${a.section}-${String(a.rollNo || '').padStart(5, '0')}-${a.name}`.localeCompare(
          `${b.className}-${b.section}-${String(b.rollNo || '').padStart(5, '0')}-${b.name}`
        )
      )
      .map((student) => {
        const stuEvents = dayEvents.filter((evt) => matchesStudentEvent(student, evt));
        const tapIn = stuEvents
          .filter((e) => e.eventType === 'tap_in' || e.eventType === 'manual_correction')
          .sort((a, b) => a.timestampMs - b.timestampMs)[0];
        const tapOut = stuEvents
          .filter((e) => e.eventType === 'tap_out')
          .sort((a, b) => b.timestampMs - a.timestampMs)[0];

        const status: DailyRow['status'] =
          !tapIn && !tapOut
            ? 'ABSENT'
            : tapIn?.attendanceStatus === 'LATE'
            ? 'LATE'
            : 'PRESENT';
        return { student, status, tapInMs: tapIn?.timestampMs, tapOutMs: tapOut?.timestampMs };
      });
  }, [scopedStudents, events, selectedDateKey]);

  const summary = useMemo(() => {
    const total = rows.length;
    const present = rows.filter((r) => r.status === 'PRESENT').length;
    const late = rows.filter((r) => r.status === 'LATE').length;
    const absent = rows.filter((r) => r.status === 'ABSENT').length;
    const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
    return { total, present, late, absent, pct };
  }, [rows]);

  const handleExportExcel = () => {
    const lines = [
      ['School', 'Scope', 'Date', 'Total Students', 'Present', 'Late', 'Absent', 'Attendance %']
        .map(csvCell)
        .join(','),
      [
        schoolName,
        scopeLabel,
        selectedDateKey,
        summary.total,
        summary.present,
        summary.late,
        summary.absent,
        `${summary.pct}%`,
      ]
        .map(csvCell)
        .join(','),
      '',
      ['S.No', 'Student ID', 'Student Name', 'Class', 'Roll No', 'Status', 'Tap-In', 'Tap-Out', 'Guardian Phone']
        .map(csvCell)
        .join(','),
      ...rows.map((r, idx) =>
        [
          idx + 1,
          r.student.loginId,
          r.student.name,
          formatClassLabel(r.student.className, r.student.section, sectionsEnabled),
          r.student.rollNo,
          r.status,
          formatIstClock(r.tapInMs),
          formatIstClock(r.tapOutMs),
          r.student.guardianPhone,
        ]
          .map(csvCell)
          .join(',')
      ),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const safeScope = scopeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Attendance_${safeScope}_${selectedDateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const rowsHtml = rows
      .map(
        (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td style="font-family:monospace">${esc(r.student.loginId)}</td>
        <td><strong>${esc(r.student.name)}</strong></td>
        <td>${esc(formatClassLabel(r.student.className, r.student.section, sectionsEnabled))}</td>
        <td style="font-weight:700;color:${
          r.status === 'PRESENT' ? '#047857' : r.status === 'LATE' ? '#B45309' : '#B91C1C'
        }">${r.status}</td>
        <td style="font-family:monospace">${esc(formatIstClock(r.tapInMs))}</td>
        <td style="font-family:monospace">${esc(formatIstClock(r.tapOutMs))}</td>
      </tr>`
      )
      .join('');
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Attendance Report — ${esc(scopeLabel)} — ${esc(selectedDateKey)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0F172A; margin: 24px; }
    .banner { background: #0F2942; color: #fff; padding: 16px 20px; border-radius: 6px; margin-bottom: 16px; }
    .banner h1 { margin: 0 0 4px; font-size: 20px; }
    .banner p { margin: 2px 0; font-size: 12px; opacity: 0.9; }
    .kpis { display: flex; gap: 12px; margin-bottom: 16px; font-size: 12px; }
    .kpi { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #CBD5E1; padding: 7px 8px; text-align: left; }
    th { background: #F1F5F9; color: #0F2942; }
    @media print { button { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="banner">
    <h1>${esc(schoolName)}</h1>
    <p>Daily Attendance Report · ${esc(scopeLabel)} · ${esc(formatDatePretty(selectedDateKey))}</p>
  </div>
  <div class="kpis">
    <div class="kpi"><strong>Total:</strong> ${summary.total}</div>
    <div class="kpi"><strong>Present:</strong> ${summary.present}</div>
    <div class="kpi"><strong>Late:</strong> ${summary.late}</div>
    <div class="kpi"><strong>Absent:</strong> ${summary.absent}</div>
    <div class="kpi"><strong>Rate:</strong> ${summary.pct}%</div>
  </div>
  <table>
    <thead>
      <tr><th scope="col">#</th><th scope="col">Student ID</th><th scope="col">Student Name</th><th scope="col">Class</th><th scope="col">Status</th><th scope="col">Tap-In</th><th scope="col">Tap-Out</th></tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="7">No students found in this scope.</td></tr>'}</tbody>
  </table>
  <p style="margin-top:16px;font-size:10px;color:#64748B;">Generated by ${esc(schoolName)} ERP · Tap-In confirms Present (Tap-Out optional).</p>
</body>
</html>`;
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor={`${idPrefix}-scope`} className="block text-xs font-medium text-slate-700">
                {isTeacherOnly ? 'Assigned Class' : 'Class / Scope'}
              </label>
              <select
                id={`${idPrefix}-scope`}
                value={effectiveScope}
                onChange={(e) => setSelectedScope(e.target.value)}
                className="mt-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">
                  {isTeacherOnly ? 'All My Assigned Classes' : 'Whole School'}
                </option>
                {selectablePairs.map((pair) => (
                  <option key={pair} value={pair}>
                    Class {pair}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${idPrefix}-date`} className="block text-xs font-medium text-slate-700">Attendance Date</label>
              <div className="mt-1 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedDateKey(shiftDateKey(selectedDateKey, -1))}
                  className="rounded-md border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <PremiumDateInput
                  id={`${idPrefix}-date`}
                  value={selectedDateKey}
                  max={todayKey}
                  onChange={(e) => setSelectedDateKey(e.target.value || todayKey)}
                  className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={selectedDateKey >= todayKey}
                  onClick={() => setSelectedDateKey(shiftDateKey(selectedDateKey, 1))}
                  className="rounded-md border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                {selectedDateKey !== todayKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedDateKey(todayKey)}
                    className="ml-1 rounded-md border border-[#0F2942]/30 bg-slate-50 px-2.5 py-2 text-xs font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                  >
                    Today
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700/30 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel (.csv)
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Total Students</p>
            <p className="font-mono text-xl font-bold text-[#0F2942]">{summary.total}</p>
          </div>
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-[11px] text-emerald-700">Present</p>
            <p className="font-mono text-xl font-bold text-emerald-800">{summary.present}</p>
          </div>
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
            <p className="text-[11px] text-amber-700">Late</p>
            <p className="font-mono text-xl font-bold text-amber-800">{summary.late}</p>
          </div>
          <div className="rounded-md border border-rose-200 bg-rose-50 p-3">
            <p className="text-[11px] text-rose-700">Absent</p>
            <p className="font-mono text-xl font-bold text-rose-800">{summary.absent}</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <p className="text-[11px] text-slate-500">Attendance Rate</p>
            <p className="font-mono text-xl font-bold text-[#0F2942]">{summary.pct}%</p>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {scopeLabel} · {formatDatePretty(selectedDateKey)}
            </h3>
            <p className="text-[11px] text-slate-500">
              Tap-In marks the student Present for the day (Tap-Out is optional).
            </p>
          </div>
        </div>
        <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Student ID</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Class</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Tap-In</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Tap-Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6">
                    <EmptyStateCard
                      compact
                      icon={User}
                      title={`No students found in ${scopeLabel}`}
                      subtitle="Enroll students or switch the class filter above to view the daily attendance register."
                    />
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.student.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="h-9 w-7 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100 flex items-center justify-center">
                          {row.student.photoUrl ? (
                            <img
                              src={row.student.photoUrl}
                              alt={row.student.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <User className="h-3.5 w-3.5 text-slate-400" />
                          )}
                        </div>
                        <span className="font-medium text-slate-900">{row.student.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{row.student.loginId}</td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {formatClassLabel(row.student.className, row.student.section, sectionsEnabled)}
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
                      {formatIstClock(row.tapInMs)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {formatIstClock(row.tapOutMs)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
