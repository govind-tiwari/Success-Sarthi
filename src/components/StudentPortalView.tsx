'use client';

import React, { useState } from 'react';
import { Bell, BookOpen, Calendar, Globe, KeyRound, LogOut, Nfc, Receipt } from 'lucide-react';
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

  const classTag = `${student.className}-${student.section}`.toLowerCase();
  const myAttendance = attendance.filter(
    (a) => a.personId === student.id || a.cardCode === student.cardCode
  );
  const myBills = bills.filter((b) => b.studentId === student.id || b.studentName === student.name);
  const myAcademics = academics.filter(
    (ac) =>
      ac.published !== false &&
      ac.className.toLowerCase() === student.className.toLowerCase() &&
      (!ac.section || ac.section.toLowerCase() === student.section.toLowerCase())
  );
  const myNotices = notices.filter((n) => {
    if (n.audience === 'everyone') return true;
    const t = (n.targetValue || '').toLowerCase();
    if (n.audience === 'class') return t === student.className.toLowerCase();
    if (n.audience === 'section') return t === classTag || t === student.section.toLowerCase();
    if (n.audience === 'student') return t === student.id.toLowerCase() || t === student.loginId.toLowerCase();
    return false;
  });

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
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
        <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#0F2942]">{student.name}</h1>
            <p className="mt-1 text-xs text-slate-600">
              {student.className}-{student.section} · Roll #{student.rollNo} · Login ID{' '}
              <span className="font-mono font-medium">{student.loginId}</span> · Guardian: {student.guardianName} (
              {student.guardianPhone})
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            {([
              ['overview', 'Overview'],
              ['academics', 'Academics'],
              ['attendance', 'Attendance'],
              ['fees', 'Fees & Bills'],
              ['notices', 'Notices & Holidays'],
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
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Pending Fee Due</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                  ₹{student.feeDue.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">NFC Card Linked</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900">{student.cardCode}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Website Photo Consent</p>
                {onToggleConsent ? (
                  <button
                    type="button"
                    onClick={() => onToggleConsent({ ...student, parentalConsent: !student.parentalConsent })}
                    className="mt-1 text-sm font-semibold text-[#0F2942] underline underline-offset-4 cursor-pointer"
                  >
                    {student.parentalConsent ? 'Granted (Revoke)' : 'Private (Grant)'}
                  </button>
                ) : (
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    {student.parentalConsent ? 'Granted' : 'Private'}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-semibold text-[#0F2942]">Published Marks &amp; Teacher Remarks</h2>
                <p className="mt-1 text-xs text-slate-600">{student.lastRemarks || 'No remarks yet.'}</p>
                <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                  {student.marks.length === 0 ? (
                    <p className="py-3 text-slate-500">No marks published yet.</p>
                  ) : (
                    student.marks.map((m) => (
                      <div key={m.subject} className="flex justify-between py-2.5">
                        <span className="font-medium text-slate-800">{m.subject}</span>
                        <span className="font-mono tabular-nums">
                          {m.score}/{m.maxScore} · Grade {m.grade}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-semibold text-[#0F2942]">Achievements &amp; Status</h2>
                <p className="mt-1 text-xs text-slate-600 capitalize">Enrollment status: {student.status}</p>
                <ul className="mt-3 space-y-2 text-xs text-slate-700">
                  {student.achievements.length === 0 ? (
                    <li className="text-slate-500">No achievements recorded yet.</li>
                  ) : (
                    student.achievements.map((ach) => (
                      <li key={ach} className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                        {ach}
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}

        {tab === 'academics' && (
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
                  <div key={item.id} className="flex flex-wrap justify-between gap-2 py-3">
                    <div>
                      <p className="font-semibold text-slate-900">
                        [{item.kind.toUpperCase()}] {item.title}
                      </p>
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

        {tab === 'attendance' && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
              <Nfc className="h-4 w-4" />
              NFC Attendance History
            </h2>
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {myAttendance.length === 0 ? (
                <p className="py-4 text-slate-500">No attendance tap logs found for your ID yet.</p>
              ) : (
                myAttendance.map((evt) => (
                  <div key={evt.id} className="flex flex-wrap justify-between gap-2 py-3">
                    <div>
                      <p className="font-medium text-slate-900 capitalize">
                        {evt.eventType.replace(/_/g, ' ')}
                      </p>
                      <p className="text-slate-500">{evt.reason || `Card ${evt.cardCode}`}</p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">{evt.dateKey}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'fees' && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
              <Receipt className="h-4 w-4" />
              Fee Bills &amp; Receipts
            </h2>
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {myBills.length === 0 ? (
                <p className="py-4 text-slate-500">No billing receipts recorded yet.</p>
              ) : (
                myBills.map((b) => (
                  <div key={b.id} className="flex flex-wrap justify-between gap-2 py-3">
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{b.billNumber}</p>
                      <p className="text-slate-500">
                        {b.dateKey} · {b.paymentMode.toUpperCase()}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-semibold text-[#0F2942]">₹{b.total.toLocaleString('en-IN')}</p>
                      <p className="capitalize text-[11px] text-slate-500">{b.status}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'notices' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Bell className="h-4 w-4" />
                Notices For You
              </h2>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {myNotices.length === 0 ? (
                  <p className="py-4 text-slate-500">No notices right now.</p>
                ) : (
                  myNotices.map((n) => (
                    <div key={n.id} className="py-3">
                      <p className="font-semibold text-slate-900">{n.title}</p>
                      <p className="mt-1 text-slate-600">{n.body}</p>
                      <p className="mt-1 font-mono text-[10px] text-slate-400">{n.scheduledAt}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
                <Calendar className="h-4 w-4" />
                School Holidays &amp; Events
              </h2>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {holidays.length === 0 ? (
                  <p className="py-4 text-slate-500">No holidays scheduled.</p>
                ) : (
                  holidays.map((h) => (
                    <div key={h.id} className="flex justify-between py-2.5">
                      <span className="font-medium text-slate-800">{h.title}</span>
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
