import React, { useState } from 'react';
import { Check, Printer, Upload, UserPlus } from 'lucide-react';
import type { AdmissionRecord, SchoolClass, StaffRecord, StudentRecord } from '../../types/erp';

interface Props {
  classes: SchoolClass[];
  students: StudentRecord[];
  staff: StaffRecord[];
  admissions: AdmissionRecord[];
  onAddClass: (cls: SchoolClass) => void;
  onAddStudents: (records: StudentRecord[]) => void;
  onUpdateStudentConsent: (id: string, consent: boolean) => void;
  onConvertAdmission: (adm: AdmissionRecord) => void;
  onUpdateAdmissionStatus: (id: string, status: AdmissionRecord['status']) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const PeopleClassesModule: React.FC<Props> = ({
  classes,
  students,
  staff,
  admissions,
  onAddClass,
  onAddStudents,
  onUpdateStudentConsent,
  onConvertAdmission,
  onUpdateAdmissionStatus,
  onAddAudit,
}) => {
  const [subTab, setSubTab] = useState<'students' | 'admissions' | 'classes' | 'staff'>('students');
  const [selectedStudent, setSelectedStudent] = useState<StudentRecord | null>(null);
  const [docType, setDocType] = useState<'id' | 'bonafide' | 'transfer' | 'character'>('id');

  // New student form
  const [stuName, setStuName] = useState('');
  const [stuClass, setStuClass] = useState('Grade 5');
  const [stuSection, setStuSection] = useState('A');
  const [stuCard, setStuCard] = useState('');
  const [stuGuardian, setStuGuardian] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  // New class form
  const [clsName, setClsName] = useState('');
  const [clsSection, setClsSection] = useState('A');
  const [clsCap, setClsCap] = useState('');
  const [clsFee, setClsFee] = useState('3000');
  const [clsTeacher, setClsTeacher] = useState(staff[0]?.name || '');

  const handleAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stuName.trim() || !stuGuardian.trim()) return;
    const nextNum = 101 + students.length;
    const rec: StudentRecord = {
      id: `stu-${Date.now()}`,
      schoolId: 'success-sarthi',
      loginId: `SS-2026-${nextNum}`,
      name: stuName.trim(),
      className: stuClass,
      section: stuSection,
      rollNo: String(nextNum - 90).padStart(2, '0'),
      cardCode: stuCard.trim().toUpperCase() || `NTAG-${nextNum}-${Math.floor(1000 + Math.random() * 8999)}`,
      guardianName: stuGuardian.trim(),
      guardianPhone: stuPhone.trim() || '+91 98000 00000',
      parentalConsent: false,
      status: 'active',
      feeDue: 3000,
      attendancePct: 100,
      lastRemarks: 'New enrolment record created.',
      achievements: [],
      marks: [
        { subject: 'Mathematics', score: 0, maxScore: 100, grade: '-' },
        { subject: 'Science', score: 0, maxScore: 100, grade: '-' },
      ],
    };
    onAddStudents([rec]);
    onAddAudit('ADD_STUDENT', 'student', rec.loginId, `Enrolled ${rec.name} in ${rec.className}-${rec.section}`);
    setStuName('');
    setStuCard('');
    setStuGuardian('');
    setStuPhone('');
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed: StudentRecord[] = [];
    lines.forEach((line, idx) => {
      if (idx === 0 && line.toLowerCase().includes('name')) return;
      const [name, className = 'Grade 5', section = 'A', guardianName = 'Parent', phone = '+91 98000 00000', cardCode = ''] =
        line.split(',').map((c) => c.trim());
      if (!name) return;
      const n = 200 + students.length + idx;
      parsed.push({
        id: `stu-imp-${Date.now()}-${idx}`,
        schoolId: 'success-sarthi',
        loginId: `SS-2026-${n}`,
        name,
        className,
        section,
        rollNo: String(idx + 1).padStart(2, '0'),
        cardCode: cardCode || `NTAG-IMP-${n}`,
        guardianName,
        guardianPhone: phone,
        parentalConsent: false,
        status: 'active',
        feeDue: 3000,
        attendancePct: 100,
        lastRemarks: 'Imported from CSV/Excel sheet.',
        achievements: [],
        marks: [],
      });
    });
    if (parsed.length > 0) {
      onAddStudents(parsed);
      onAddAudit('BULK_IMPORT_STUDENTS', 'student', 'csv', `Imported ${parsed.length} student records`);
      setCsvFeedback(`Imported ${parsed.length} student(s) from ${file.name}.`);
    } else {
      setCsvFeedback('No valid rows found. Expected columns: Name, Class, Section, Guardian, Phone, CardCode');
    }
    e.target.value = '';
  };

  const handleAddClass = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsName.trim()) return;
    const rec: SchoolClass = {
      id: `cls-${Date.now()}`,
      schoolId: 'success-sarthi',
      name: clsName.trim(),
      section: clsSection.trim() || 'A',
      capacity: clsCap.trim() ? Number(clsCap) : null,
      teacherName: clsTeacher,
      monthlyFee: Number(clsFee || 0),
      studentCount: 0,
    };
    onAddClass(rec);
    setClsName('');
    setClsCap('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 no-print">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">People, Admissions & Classes</h2>
          <p className="mt-1 text-sm text-slate-600">
            Student profiles, Excel/CSV import, optional class capacity, admissions conversion, and printable PDF certificates.
          </p>
        </div>
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {(['students', 'admissions', 'classes', 'staff'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSubTab(t)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                subTab === t ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'students' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-5 no-print">
            <form onSubmit={handleAddStudent} className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F2942]">Enrol Student or Import CSV/Excel</h3>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1 text-xs text-slate-700 hover:border-[#0F2942]">
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                  <input type="file" accept=".csv,.txt" className="sr-only" onChange={handleCsvImport} />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <input
                  required
                  value={stuName}
                  onChange={(e) => setStuName(e.target.value)}
                  placeholder="Student Name"
                  className="col-span-2 sm:col-span-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  value={stuClass}
                  onChange={(e) => setStuClass(e.target.value)}
                  placeholder="Grade 5"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  value={stuSection}
                  onChange={(e) => setStuSection(e.target.value)}
                  placeholder="Section A"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  required
                  value={stuGuardian}
                  onChange={(e) => setStuGuardian(e.target.value)}
                  placeholder="Parent Name"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  value={stuPhone}
                  onChange={(e) => setStuPhone(e.target.value)}
                  placeholder="Mobile"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <input
                  value={stuCard}
                  onChange={(e) => setStuCard(e.target.value)}
                  placeholder="NFC Card (optional)"
                  className="rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-emerald-700">{csvFeedback || 'Card code is stored separately from login ID.'}</span>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Student
                </button>
              </div>
            </form>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Student / Login ID</th>
                      <th className="px-4 py-2.5 font-medium">Class</th>
                      <th className="px-4 py-2.5 font-medium">NFC Card</th>
                      <th className="px-4 py-2.5 font-medium">Public Consent</th>
                      <th className="px-4 py-2.5 font-medium text-right">Records</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{s.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{s.loginId}</p>
                        </td>
                        <td className="px-4 py-2.5">{s.className}-{s.section}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{s.cardCode}</td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onUpdateStudentConsent(s.id, !s.parentalConsent)}
                            className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                              s.parentalConsent
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-300'
                            }`}
                          >
                            {s.parentalConsent ? 'Granted' : 'Private'}
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedStudent(s)}
                            className="font-medium text-[#0F2942] hover:underline cursor-pointer"
                          >
                            Profile & PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Printable Profile & Certificate Generator */}
          <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <h3 className="text-sm font-semibold text-[#0F2942]">ID Card & Certificate PDF</h3>
              {selectedStudent && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
              )}
            </div>

            {selectedStudent ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-1 rounded bg-slate-100 p-1 no-print">
                  {(['id', 'bonafide', 'transfer', 'character'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDocType(k)}
                      className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize cursor-pointer ${
                        docType === k ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {k === 'id' ? 'ID Card' : k}
                    </button>
                  ))}
                </div>

                <div className="print-only-area rounded-lg border border-slate-300 p-5 text-xs">
                  <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                    <div>
                      <p className="font-display text-lg font-semibold text-[#0F2942]">Success Sarthi</p>
                      <p className="text-[11px] text-slate-500">
                        {docType === 'id' && 'Student Identity Card · Session 2026–27'}
                        {docType === 'bonafide' && 'Bonafide Student Certificate'}
                        {docType === 'transfer' && 'Transfer Certificate (TC)'}
                        {docType === 'character' && 'Character & Conduct Certificate'}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">{selectedStudent.loginId}</span>
                  </div>

                  {docType === 'id' ? (
                    <div className="mt-4 space-y-1.5">
                      <p className="text-base font-semibold text-slate-900">{selectedStudent.name}</p>
                      <p>Class: <strong>{selectedStudent.className}-{selectedStudent.section}</strong> · Roll: {selectedStudent.rollNo}</p>
                      <p>Guardian: {selectedStudent.guardianName} ({selectedStudent.guardianPhone})</p>
                      <p className="font-mono text-[11px] text-slate-600">NFC Card: {selectedStudent.cardCode}</p>
                    </div>
                  ) : (
                    <p className="mt-4 leading-relaxed text-slate-700">
                      This certifies that <strong>{selectedStudent.name}</strong> (Login ID: <span className="font-mono">{selectedStudent.loginId}</span>),
                      ward of <strong>{selectedStudent.guardianName}</strong>, is enrolled in{' '}
                      <strong>{selectedStudent.className}-{selectedStudent.section}</strong> at Success Sarthi during the academic session 2026–27.
                      Attendance stands at <strong>{selectedStudent.attendancePct}%</strong>. Conduct observed by faculty is satisfactory.
                    </p>
                  )}

                  <div className="mt-6 flex justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                    <span>Issued: {new Date().toISOString().slice(0, 10)}</span>
                    <span>Principal Signature</span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-6 text-xs text-slate-500">Select any student row to view their unified profile and generate printable ID cards or certificates.</p>
            )}
          </div>
        </div>
      )}

      {subTab === 'admissions' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Applicant</th>
                  <th className="px-4 py-2.5 font-medium">Class</th>
                  <th className="px-4 py-2.5 font-medium">Guardian</th>
                  <th className="px-4 py-2.5 font-medium">R2 Document</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {admissions.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{a.applicantName}</td>
                    <td className="px-4 py-2.5">{a.targetClass}</td>
                    <td className="px-4 py-2.5">{a.guardianName} · <span className="font-mono text-slate-500">{a.phone}</span></td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{a.documentName || 'None attached'}</td>
                    <td className="px-4 py-2.5 capitalize font-medium text-slate-700">{a.status}</td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      {a.status !== 'converted' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onUpdateAdmissionStatus(a.id, 'approved')}
                            className="text-emerald-700 hover:underline cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => onConvertAdmission(a)}
                            className="inline-flex items-center gap-1 rounded bg-[#0F2942] px-2.5 py-1 text-white hover:bg-[#1A3D5C] cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                            Convert to Student
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'classes' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {classes.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-5">
                <p className="text-xs text-slate-500">Assigned: {c.teacherName}</p>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#0F2942]">
                  {c.name} — {c.section}
                </h3>
                <div className="mt-3 flex justify-between border-t border-slate-100 pt-3 text-xs font-mono tabular-nums">
                  <span>Capacity: {c.capacity ?? 'Unlimited'}</span>
                  <span>Fee: ₹{c.monthlyFee}/mo</span>
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddClass} className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-5 space-y-3 h-fit">
            <h3 className="text-sm font-semibold text-[#0F2942]">Create Class / Section</h3>
            <input required value={clsName} onChange={(e) => setClsName(e.target.value)} placeholder="Grade 9" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <input value={clsSection} onChange={(e) => setClsSection(e.target.value)} placeholder="Section (e.g., A)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <input type="number" value={clsCap} onChange={(e) => setClsCap(e.target.value)} placeholder="Capacity (blank = no limit)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <input type="number" value={clsFee} onChange={(e) => setClsFee(e.target.value)} placeholder="Monthly Fee (₹)" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <input value={clsTeacher} onChange={(e) => setClsTeacher(e.target.value)} placeholder="Class Teacher" className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <button type="submit" className="w-full rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer">
              Add Class
            </button>
          </form>
        </div>
      )}

      {subTab === 'staff' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name / ID</th>
                <th className="px-4 py-2.5 font-medium">Role & Dept</th>
                <th className="px-4 py-2.5 font-medium">NFC Card</th>
                <th className="px-4 py-2.5 font-medium">Granted Modules</th>
                <th className="px-4 py-2.5 font-medium text-right">Monthly Salary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((st) => (
                <tr key={st.id}>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-slate-900">{st.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{st.loginId}</p>
                  </td>
                  <td className="px-4 py-2.5 capitalize">{st.role.replace('_', ' ')} · {st.department}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px]">{st.cardCode}</td>
                  <td className="px-4 py-2.5 text-slate-600">{st.modules.join(', ')}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">₹{st.salary.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
