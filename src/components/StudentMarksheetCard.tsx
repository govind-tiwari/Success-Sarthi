'use client';

import React from 'react';
import { Award, Printer } from 'lucide-react';
import { calculateGrade, formatClassLabel } from '@/lib/erpHelpers';
import type { StudentRecord } from '@/types/erp';

export interface MarksheetSummary {
  totalScore: number;
  totalMax: number;
  percentage: number;
  overallGrade: string;
  passed: boolean;
}

export function summarizeMarksheet(marks: StudentRecord['marks']): MarksheetSummary {
  if (!marks || marks.length === 0) {
    return { totalScore: 0, totalMax: 0, percentage: 0, overallGrade: '-', passed: true };
  }
  const totalScore = marks.reduce((sum, m) => sum + (Number(m.score) || 0), 0);
  const totalMax = marks.reduce((sum, m) => sum + (Number(m.maxScore) || 0), 0);
  const percentage = totalMax > 0 ? Math.round((totalScore / totalMax) * 1000) / 10 : 0;
  const overallGrade = totalMax > 0 ? calculateGrade(totalScore, totalMax) : '-';
  const passed = marks.every((m) => (m.maxScore > 0 ? (m.score / m.maxScore) * 100 >= 33 : true));
  return { totalScore, totalMax, percentage, overallGrade, passed };
}

function gradeBadgeClasses(grade: string): string {
  if (grade.startsWith('A')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (grade.startsWith('B')) return 'bg-sky-50 text-sky-700 border-sky-200';
  if (grade.startsWith('C')) return 'bg-amber-50 text-amber-700 border-amber-200';
  if (grade === 'D') return 'bg-orange-50 text-orange-700 border-orange-200';
  if (grade === 'E') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

interface StudentMarksheetCardProps {
  student: StudentRecord;
  schoolName?: string;
  sectionsEnabled?: boolean;
  showPrintButton?: boolean;
  showAchievements?: boolean;
}

export const StudentMarksheetCard: React.FC<StudentMarksheetCardProps> = ({
  student,
  schoolName,
  sectionsEnabled = true,
  showPrintButton = false,
  showAchievements = true,
}) => {
  const marks = student.marks ?? [];
  const summary = summarizeMarksheet(marks);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#0F2942] px-5 py-4 text-white">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">
              {schoolName ? `${schoolName} · Official Report` : 'Published Marksheet'}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-semibold">{student.name}</h2>
            <p className="text-xs text-slate-200">
              Class {formatClassLabel(student.className, student.section, sectionsEnabled)} · Roll #{student.rollNo} · ID{' '}
              <span className="font-mono">{student.loginId}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            {marks.length > 0 && (
              <div className="text-right">
                <p className="font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {summary.percentage.toFixed(1)}%
                </p>
                <p className="text-[11px] text-slate-200">
                  Grade {summary.overallGrade} · {summary.passed ? 'Pass' : 'Needs Review'}
                </p>
              </div>
            )}
            {showPrintButton && marks.length > 0 && (
              <button
                type="button"
                onClick={() => window.print()}
                className="print:hidden inline-flex items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
            )}
          </div>
        </div>

        <div className="p-5">
          {marks.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No marks published for this student yet.</p>
          ) : (
            <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th scope="col" className="py-2 pr-4 font-semibold">Subject</th>
                    <th scope="col" className="py-2 px-3 font-semibold text-right">Marks</th>
                    <th scope="col" className="py-2 px-3 font-semibold text-right">Max</th>
                    <th scope="col" className="py-2 px-3 font-semibold w-36">Progress</th>
                    <th scope="col" className="py-2 pl-3 font-semibold text-right">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {marks.map((m, idx) => {
                    const pct = m.maxScore > 0 ? Math.min(100, Math.max(0, (m.score / m.maxScore) * 100)) : 0;
                    const grade = m.grade || calculateGrade(m.score, m.maxScore);
                    return (
                      <tr key={`${m.examName || 'exam'}-${m.subject}-${idx}`}>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-900">{m.subject}</div>
                          {m.examName && (
                            <div className="text-[11px] text-slate-500">{m.examName}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#0F2942]">
                          {m.score}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                          {m.maxScore}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  pct >= 75 ? 'bg-emerald-600' : pct >= 45 ? 'bg-amber-500' : 'bg-rose-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono text-[10px] tabular-nums text-slate-500 w-9 text-right">
                              {Math.round(pct)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${gradeBadgeClasses(
                              grade
                            )}`}
                          >
                            {grade}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-[#0F2942]">
                    <td className="py-3 pr-4 pl-2">Total / Overall</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{summary.totalScore}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{summary.totalMax}</td>
                    <td className="py-3 px-3 font-mono text-[11px] tabular-nums">
                      {summary.percentage.toFixed(1)}% · {summary.passed ? 'Pass' : 'Needs Review'}
                    </td>
                    <td className="py-3 pl-3 pr-2 text-right font-mono">{summary.overallGrade}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Teacher Remarks
            </p>
            <p className="mt-1 text-xs text-slate-700">
              {student.lastRemarks || 'No teacher remarks recorded yet.'}
            </p>
          </div>
        </div>
      </div>

      {showAchievements && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0F2942]">
            <Award className="h-4 w-4 text-amber-600" />
            Achievements &amp; Recognition
          </h3>
          {student.achievements.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No achievements recorded yet.</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-slate-700">
              {student.achievements.map((ach) => (
                <li
                  key={ach}
                  className="flex items-start gap-2 rounded-md border border-amber-200/70 bg-amber-50/50 px-3 py-2"
                >
                  <Award className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>{ach}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
