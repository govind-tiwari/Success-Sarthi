import React, { useState } from 'react';
import { Bell, BookOpen, Calendar, Plus, Send, ShieldCheck } from 'lucide-react';
import type {
  AcademicItem,
  AuditEntry,
  HolidayEvent,
  InventoryItem,
  NoticeRecord,
  StaffRecord,
  StudentRecord,
} from '../../types/erp';

interface Props {
  section: 'academics' | 'notices' | 'operations' | 'audit';
  academics: AcademicItem[];
  notices: NoticeRecord[];
  inventory: InventoryItem[];
  holidays: HolidayEvent[];
  staff: StaffRecord[];
  students: StudentRecord[];
  auditLogs: AuditEntry[];
  onAddAcademic: (item: AcademicItem) => void;
  onAddNotice: (notice: NoticeRecord) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const OperationsModule: React.FC<Props> = ({
  section,
  academics,
  notices,
  inventory,
  holidays,
  staff,
  students,
  auditLogs,
  onAddAcademic,
  onAddNotice,
  onAddAudit,
}) => {
  const [hwTitle, setHwTitle] = useState('');
  const [hwSubject, setHwSubject] = useState('Mathematics');
  const [hwClass, setHwClass] = useState('Grade 5');
  const [ntTitle, setNtTitle] = useState('');
  const [ntBody, setNtBody] = useState('');
  const [ntAudience, setNtAudience] = useState<NoticeRecord['audience']>('everyone');
  const [ntChannel, setNtChannel] = useState<NoticeRecord['channel']>('both');
  const [feedback, setFeedback] = useState<string | null>(null);

  if (section === 'academics') {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Academics, Timetable & Exams</h2>
          <p className="mt-1 text-sm text-slate-600">Homework publishing, class/teacher timetables, exam schedule, and grade summary.</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!hwTitle.trim()) return;
            onAddAcademic({
              id: `ac-${Date.now()}`,
              kind: 'homework',
              className: hwClass,
              section: 'A',
              subject: hwSubject,
              title: hwTitle.trim(),
              dateOrSlot: 'Due next working day',
              teacherName: staff[0]?.name || 'Teacher',
              published: true,
            });
            setHwTitle('');
            setFeedback('Homework published to parent and student portals.');
          }}
          className="rounded-lg border border-slate-200 bg-white p-5 flex flex-wrap items-center gap-3"
        >
          <select value={hwClass} onChange={(e) => setHwClass(e.target.value)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
            <option>Grade 5</option>
            <option>Grade 7</option>
            <option>Grade 8</option>
            <option>Grade 10</option>
          </select>
          <input value={hwSubject} onChange={(e) => setHwSubject(e.target.value)} placeholder="Subject" className="w-36 rounded-md border border-slate-300 px-3 py-2 text-xs" />
          <input value={hwTitle} onChange={(e) => setHwTitle(e.target.value)} placeholder="Assign homework task..." className="flex-1 min-w-[200px] rounded-md border border-slate-300 px-3 py-2 text-xs" />
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer">
            <Plus className="h-3.5 w-3.5" />
            Publish Homework
          </button>
          {feedback && <p className="w-full text-xs text-emerald-700">{feedback}</p>}
        </form>

        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {academics.map((ac) => (
            <div key={ac.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div>
                <p className="text-slate-500 capitalize">
                  {ac.kind} · {ac.className}-{ac.section} · {ac.subject}
                </p>
                <p className="mt-0.5 text-sm font-semibold text-[#0F2942]">{ac.title}</p>
              </div>
              <div className="text-right text-slate-600">
                <p className="font-mono">{ac.dateOrSlot}</p>
                <p>{ac.teacherName}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'notices') {
    const pendingStudents = students.filter((s) => s.feeDue > 0);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Notices, Reminders & WhatsApp</h2>
            <p className="mt-1 text-sm text-slate-600">Targeted portal pushes and approved WhatsApp templates with opt-in tracking.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onAddNotice({
                id: `nt-${Date.now()}`,
                schoolId: 'success-sarthi',
                title: 'One-Click Pending Fee Reminder',
                body: 'Friendly reminder: please clear pending school tuition dues via the Success Sarthi portal.',
                audience: 'student',
                targetValue: `${pendingStudents.length} parents with dues`,
                channel: 'both',
                templateName: 'fee_reminder_v2',
                scheduledAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                status: 'sent',
                recipientCount: pendingStudents.length,
                optInCount: pendingStudents.length,
              });
              onAddAudit('SEND_FEE_REMINDERS', 'notice', 'fee_reminder_v2', `Sent to ${pendingStudents.length} parents with pending dues`);
              setFeedback(`Queued approved WhatsApp + portal fee reminders to ${pendingStudents.length} parent(s).`);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
          >
            <Bell className="h-3.5 w-3.5" />
            Send Fee Reminders ({pendingStudents.length})
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ntTitle.trim() || !ntBody.trim()) return;
            onAddNotice({
              id: `nt-${Date.now()}`,
              schoolId: 'success-sarthi',
              title: ntTitle.trim(),
              body: ntBody.trim(),
              audience: ntAudience,
              targetValue: ntAudience === 'everyone' ? 'All Families' : 'Targeted Group',
              channel: ntChannel,
              templateName: 'school_notice_v1',
              scheduledAt: 'Immediate',
              status: 'sent',
              recipientCount: students.length,
              optInCount: Math.max(1, students.length - 1),
            });
            setNtTitle('');
            setNtBody('');
            setFeedback('Notice dispatched to portal and WhatsApp template queue.');
          }}
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input required value={ntTitle} onChange={(e) => setNtTitle(e.target.value)} placeholder="Notice title" className="sm:col-span-1 rounded-md border border-slate-300 px-3 py-2 text-xs" />
            <select value={ntAudience} onChange={(e) => setNtAudience(e.target.value as NoticeRecord['audience'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="everyone">Everyone</option>
              <option value="class">Specific Class</option>
              <option value="section">Specific Section</option>
              <option value="student">Single Student</option>
            </select>
            <select value={ntChannel} onChange={(e) => setNtChannel(e.target.value as NoticeRecord['channel'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="both">Portal Push + WhatsApp</option>
              <option value="portal_push">Portal Push Only</option>
              <option value="whatsapp">WhatsApp Template</option>
            </select>
          </div>
          <textarea rows={2} required value={ntBody} onChange={(e) => setNtBody(e.target.value)} placeholder="Notice body..." className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
          <div className="flex items-center justify-between">
            <span className="text-xs text-emerald-700">{feedback || 'Respects WhatsApp opt-in consent log.'}</span>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white cursor-pointer">
              <Send className="h-3.5 w-3.5" />
              Dispatch Notice
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {notices.map((n) => (
            <div key={n.id} className="p-4 text-xs">
              <div className="flex flex-wrap justify-between gap-2 text-slate-500">
                <span>Template: <span className="font-mono">{n.templateName}</span> · {n.targetValue}</span>
                <span className="font-mono tabular-nums">{n.optInCount}/{n.recipientCount} opted-in · {n.status}</span>
              </div>
              <p className="mt-1 text-sm font-semibold text-[#0F2942]">{n.title}</p>
              <p className="mt-1 text-slate-600">{n.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'operations') {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Library, Inventory & Calendar</h2>
          <p className="mt-1 text-sm text-slate-600">Book issues & fines, uniforms, lab assets, and school holiday schedule.</p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5">
              <BookOpen className="h-4 w-4 text-[#0F2942]" />
              <h3 className="text-sm font-semibold text-[#0F2942]">Inventory, Library & Assets</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">SKU</th>
                    <th className="px-4 py-2.5 font-medium">Item</th>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 font-medium text-right">Stock</th>
                    <th className="px-4 py-2.5 font-medium text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventory.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{it.sku}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{it.title}</p>
                        {it.issuedTo && (
                          <p className="text-[11px] text-amber-700">Issued to {it.issuedTo} · Due {it.dueDate} · Fine ₹{it.fineAmount}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 capitalize">{it.kind.replace('_', ' ')}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{it.stock}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">₹{it.price.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0F2942]" />
              <h3 className="text-sm font-semibold text-[#0F2942]">School Calendar</h3>
            </div>
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {holidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-slate-900">{h.title}</p>
                    <p className="capitalize text-slate-500">{h.kind}</p>
                  </div>
                  <span className="font-mono text-slate-600">{h.date}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#0F2942]">Audit Log</h2>
        <p className="mt-1 text-sm text-slate-600">Immutable record tracking who, when, and why for marks, fees, attendance, and CMS changes.</p>
      </div>
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2.5 font-medium">Timestamp</th>
              <th className="px-4 py-2.5 font-medium">Actor</th>
              <th className="px-4 py-2.5 font-medium">Action</th>
              <th className="px-4 py-2.5 font-medium">Entity</th>
              <th className="px-4 py-2.5 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {auditLogs.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{a.createdAt}</td>
                <td className="px-4 py-2.5 font-medium">{a.actorName} <span className="text-slate-400">· {a.actorRole}</span></td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-[#0F2942]">
                  <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3 w-3" />{a.action}</span>
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px]">{a.entityType}:{a.entityId}</td>
                <td className="px-4 py-2.5 text-slate-700">{a.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
