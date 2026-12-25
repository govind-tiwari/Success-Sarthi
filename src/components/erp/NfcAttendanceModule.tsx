'use client';

import React, { useState } from 'react';
import { CheckCircle2, Edit3, Nfc, Plus, RefreshCw, ShieldAlert, Smartphone, Trash2, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import type { AttendanceEvent, CardReaderDevice, StaffRecord, StudentRecord } from '../../types/erp';

interface Props {
  students: StudentRecord[];
  staff: StaffRecord[];
  readers: CardReaderDevice[];
  events: AttendanceEvent[];
  cutoffTime: string;
  onAddReader: (reader: CardReaderDevice) => void;
  onUpdateReader: (reader: CardReaderDevice) => void;
  onDeleteReader: (readerId: string) => void;
  onRecordEvent: (event: AttendanceEvent) => void;
  onUpdateEvent: (event: AttendanceEvent) => void;
  onDeleteEvent: (eventId: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const NfcAttendanceModule: React.FC<Props> = ({
  students,
  staff,
  readers,
  events,
  cutoffTime,
  onAddReader,
  onUpdateReader,
  onDeleteReader,
  onRecordEvent,
  onUpdateEvent,
  onDeleteEvent,
  onAddAudit,
}) => {
  const isOnline = useOnlineStatus();
  const [selectedReaderId, setSelectedReaderId] = useState(readers[0]?.id || '');
  const [cardInput, setCardInput] = useState('');
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<AttendanceEvent[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      return JSON.parse(localStorage.getItem('sarthi_offline_taps') || '[]');
    } catch {
      return [];
    }
  });
  const [lastFeedback, setLastFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Manual correction form
  const [manualName, setManualName] = useState(students[0]?.name || '');
  const [manualReason, setManualReason] = useState('');

  // Reader CRUD state
  const [editingReaderId, setEditingReaderId] = useState<string | null>(null);
  const [rdrName, setRdrName] = useState('');
  const [rdrCode, setRdrCode] = useState('');
  const [rdrGate, setRdrGate] = useState('');
  const [rdrKind, setRdrKind] = useState<CardReaderDevice['kind']>('nfc-reader');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Edit Attendance event modal
  const [editingEvent, setEditingEvent] = useState<AttendanceEvent | null>(null);

  const persistOffline = (next: AttendanceEvent[]) => {
    setOfflineQueue(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sarthi_offline_taps', JSON.stringify(next));
    }
  };

  const resetReaderForm = () => {
    setEditingReaderId(null);
    setRdrName('');
    setRdrCode('');
    setRdrGate('');
    setRdrKind('nfc-reader');
  };

  const handleSaveReader = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rdrName.trim() || !rdrCode.trim()) return;
    if (editingReaderId) {
      const existing = readers.find((r) => r.id === editingReaderId);
      if (!existing) return;
      const updated: CardReaderDevice = {
        ...existing,
        name: rdrName.trim(),
        deviceCode: rdrCode.trim().toUpperCase(),
        gate: rdrGate.trim() || 'Main Gate',
        kind: rdrKind,
      };
      onUpdateReader(updated);
      onAddAudit('UPDATE_READER', 'reader', updated.deviceCode, `Updated reader ${updated.name}`);
    } else {
      const created: CardReaderDevice = {
        id: `rdr-${Date.now()}`,
        name: rdrName.trim(),
        deviceCode: rdrCode.trim().toUpperCase(),
        gate: rdrGate.trim() || 'Main Gate',
        kind: rdrKind,
        approved: true,
        lastSeen: 'Just added',
      };
      onAddReader(created);
      onAddAudit('ADD_READER', 'reader', created.deviceCode, `Registered reader ${created.name}`);
    }
    resetReaderForm();
  };

  const processTap = (rawCode: string, fromOfflineSync = false) => {
    const cardCode = rawCode.trim().toUpperCase();
    if (!cardCode) return;

    const reader = readers.find((r) => r.id === selectedReaderId);
    const today = new Date().toISOString().slice(0, 10);
    const now = Date.now();

    if (!reader || !reader.approved) {
      const evt: AttendanceEvent = {
        id: `att-${now}`,
        schoolId: 'success-sarthi',
        cardCode,
        readerId: selectedReaderId || 'unknown',
        personId: '',
        personName: 'Unregistered Device',
        personType: 'unknown',
        eventType: 'rejected_blocked',
        timestampMs: now,
        dateKey: today,
        reason: 'Tap rejected: reader/phone is not approved by Admin.',
        offlineSynced: fromOfflineSync,
      };
      onRecordEvent(evt);
      setLastFeedback({ tone: 'err', text: `Rejected: reader "${reader?.name || selectedReaderId}" is not approved.` });
      return;
    }

    const stu = students.find((s) => s.cardCode.toUpperCase() === cardCode);
    const tch = staff.find((t) => t.cardCode.toUpperCase() === cardCode);

    if (!stu && !tch) {
      const evt: AttendanceEvent = {
        id: `att-${now}`,
        schoolId: 'success-sarthi',
        cardCode,
        readerId: reader.id,
        personId: '',
        personName: 'Unknown Card',
        personType: 'unknown',
        eventType: 'rejected_unknown',
        timestampMs: now,
        dateKey: today,
        reason: 'Card code not linked to any enrolled student or staff member.',
        offlineSynced: fromOfflineSync,
      };
      onRecordEvent(evt);
      setLastFeedback({ tone: 'err', text: `Unknown card ${cardCode} rejected and logged.` });
      return;
    }

    const personId = stu ? stu.id : tch!.id;
    const personName = stu ? stu.name : tch!.name;
    const personType = stu ? 'student' : 'teacher';

    const recentSame = events.find(
      (e) =>
        e.cardCode.toUpperCase() === cardCode &&
        e.dateKey === today &&
        (e.eventType === 'tap_in' || e.eventType === 'tap_out') &&
        now - e.timestampMs < 2 * 60 * 1000
    );

    if (recentSame) {
      const evt: AttendanceEvent = {
        id: `att-${now}`,
        schoolId: 'success-sarthi',
        cardCode,
        readerId: reader.id,
        personId,
        personName,
        personType,
        eventType: 'duplicate_ignored',
        timestampMs: now,
        dateKey: today,
        reason: 'Repeat tap within 2 minutes ignored per attendance policy.',
        offlineSynced: fromOfflineSync,
      };
      onRecordEvent(evt);
      setLastFeedback({ tone: 'warn', text: `Ignored duplicate tap for ${personName} (within 2 minutes).` });
      return;
    }

    const hasTapInToday = events.some(
      (e) => e.cardCode.toUpperCase() === cardCode && e.dateKey === today && e.eventType === 'tap_in'
    );
    const eventType: AttendanceEvent['eventType'] = hasTapInToday ? 'tap_out' : 'tap_in';

    const newEvent: AttendanceEvent = {
      id: `att-${now}-${Math.floor(Math.random() * 100)}`,
      schoolId: 'success-sarthi',
      cardCode,
      readerId: reader.id,
      personId,
      personName,
      personType,
      eventType,
      timestampMs: now,
      dateKey: today,
      offlineSynced: fromOfflineSync,
      parentAlertSent: personType === 'student',
    };

    if ((!isOnline || simulateOffline) && !fromOfflineSync) {
      persistOffline([newEvent, ...offlineQueue]);
      setLastFeedback({
        tone: 'warn',
        text: `Saved offline for ${personName} (${eventType === 'tap_in' ? 'Tap-In' : 'Tap-Out'}). Queue ready to sync.`,
      });
      return;
    }

    onRecordEvent(newEvent);
    setLastFeedback({
      tone: 'ok',
      text: `${personName} marked ${eventType === 'tap_in' ? 'Tap-In (Present)' : 'Tap-Out'}${
        personType === 'student' ? ' · Parent alert dispatched' : ''
      }.`,
    });
  };

  const handleSyncOfflineQueue = () => {
    let synced = 0;
    offlineQueue.forEach((evt) => {
      const exists = events.some((e) => e.id === evt.id);
      if (!exists) {
        onRecordEvent({ ...evt, offlineSynced: true });
        synced += 1;
      }
    });
    persistOffline([]);
    setLastFeedback({ tone: 'ok', text: `Synced ${synced} offline tap record(s) without duplicates.` });
  };

  const handleStartPhoneNfc = async () => {
    const win = window as unknown as {
      NDEFReader?: new () => { scan: () => Promise<void>; onreading: ((e: { serialNumber?: string }) => void) | null };
    };
    if (!win.NDEFReader) {
      setLastFeedback({
        tone: 'warn',
        text: 'Web NFC is available on NFC-enabled Android Chrome handsets (NTAG213 / 13.56 MHz). Use the tap buttons below to test on desktop.',
      });
      return;
    }
    try {
      const ndef = new win.NDEFReader();
      await ndef.scan();
      ndef.onreading = (reading) => {
        if (reading.serialNumber) processTap(reading.serialNumber);
      };
      setLastFeedback({ tone: 'ok', text: 'Android phone scan mode active. Tap an NTAG213 card against the back of the device.' });
    } catch (err) {
      setLastFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Unable to start NFC scan mode.' });
    }
  };

  const handleManualCorrection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName || manualReason.trim().length < 5) {
      setLastFeedback({ tone: 'err', text: 'Manual corrections require a clear reason (min 5 characters).' });
      return;
    }
    const stu = students.find((s) => s.name === manualName);
    const now = Date.now();
    onRecordEvent({
      id: `att-man-${now}`,
      schoolId: 'success-sarthi',
      cardCode: stu?.cardCode || 'MANUAL',
      readerId: 'admin-override',
      personId: stu?.id || '',
      personName: manualName,
      personType: 'student',
      eventType: 'manual_correction',
      timestampMs: now,
      dateKey: new Date().toISOString().slice(0, 10),
      reason: manualReason.trim(),
      offlineSynced: false,
    });
    onAddAudit('MANUAL_ATTENDANCE_CORRECTION', 'student', stu?.loginId || manualName, manualReason.trim());
    setManualReason('');
    setLastFeedback({ tone: 'ok', text: `Manual correction recorded for ${manualName} and logged in Audit Log.` });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">NFC / RFID Card Attendance</h2>
          <p className="mt-1 text-sm text-slate-600">
            13.56 MHz NTAG213 cards · Cut-off <span className="font-mono">{cutoffTime}</span> · Full reader & log CRUD with audit trail
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulateOffline((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium cursor-pointer ${
              simulateOffline
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <WifiOff className="h-3.5 w-3.5" />
            {simulateOffline ? 'Offline Queue On' : 'Simulate Offline'}
          </button>
          <button
            type="button"
            onClick={handleStartPhoneNfc}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5" />
            Phone Scanner Mode
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-700">Active Reader / Phone</label>
              <select
                value={selectedReaderId}
                onChange={(e) => setSelectedReaderId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {readers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.gate}) — {r.approved ? 'Approved' : 'Blocked'}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-700">Tap / Enter Card Code</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={cardInput}
                  onChange={(e) => setCardInput(e.target.value)}
                  placeholder="NTAG-04A2-8811"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs focus:border-[#0F2942] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => processTap(cardInput)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] whitespace-nowrap cursor-pointer"
                >
                  <Nfc className="h-3.5 w-3.5" />
                  Tap
                </button>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">Quick tap linked cards (separate from login IDs):</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {students.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => processTap(s.cardCode)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 hover:border-[#0F2942] hover:bg-white cursor-pointer"
                >
                  {s.name} · <span className="font-mono text-slate-500">{s.cardCode}</span>
                </button>
              ))}
              {staff[0] && (
                <button
                  type="button"
                  onClick={() => processTap(staff[0].cardCode)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 hover:border-[#0F2942] hover:bg-white cursor-pointer"
                >
                  {staff[0].name} (Teacher) · <span className="font-mono text-slate-500">{staff[0].cardCode}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => processTap('UNKNOWN-9999')}
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 hover:bg-rose-100 cursor-pointer"
              >
                Test Unknown Card
              </button>
            </div>
          </div>

          {lastFeedback && (
            <div
              className={`flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-xs ${
                lastFeedback.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : lastFeedback.tone === 'warn'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {lastFeedback.tone === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <span>{lastFeedback.text}</span>
            </div>
          )}

          {offlineQueue.length > 0 && (
            <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <span>{offlineQueue.length} tap event(s) buffered offline.</span>
              <button
                type="button"
                onClick={handleSyncOfflineQueue}
                className="inline-flex items-center gap-1 rounded bg-amber-900 px-3 py-1 text-white hover:bg-amber-800 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Sync Now
              </button>
            </div>
          )}

          <form onSubmit={handleManualCorrection} className="border-t border-slate-200 pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0F2942]">Manual Attendance Correction</h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name} ({s.className}-{s.section})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Reason (required for audit log)..."
                className="flex-1 min-w-[180px] rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-md border border-[#0F2942] bg-white px-3 py-1.5 text-xs font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
              >
                Record Correction
              </button>
            </div>
          </form>
        </div>

        {/* Readers CRUD */}
        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#0F2942]">Approved Readers & Phones</h3>
          <div className="divide-y divide-slate-100">
            {readers.map((r) => {
              const delKey = `rdr:${r.id}`;
              return (
                <div key={r.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{r.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {r.deviceCode} · {r.gate} · {r.kind}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...r, approved: !r.approved };
                        onUpdateReader(next);
                        onAddAudit('TOGGLE_READER_APPROVAL', 'reader', r.deviceCode, `Approved set to ${next.approved}`);
                      }}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        r.approved
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-300'
                      }`}
                    >
                      {r.approved ? 'Approved' : 'Blocked'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingReaderId(r.id);
                        setRdrName(r.name);
                        setRdrCode(r.deviceCode);
                        setRdrGate(r.gate);
                        setRdrKind(r.kind);
                      }}
                      className="rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteKey === delKey ? (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteReader(r.id);
                            onAddAudit('DELETE_READER', 'reader', r.deviceCode, `Removed reader ${r.name}`);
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
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(delKey)}
                        className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSaveReader} className="border-t border-slate-200 pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-[#0F2942]">{editingReaderId ? 'Edit Reader' : 'Register New Reader / Phone'}</p>
              {editingReaderId && (
                <button type="button" onClick={resetReaderForm} className="text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              )}
            </div>
            <input required value={rdrName} onChange={(e) => setRdrName(e.target.value)} placeholder="Reader name" className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={rdrCode} onChange={(e) => setRdrCode(e.target.value)} placeholder="Device code" className="rounded border border-slate-300 px-2.5 py-1.5 font-mono" />
              <input value={rdrGate} onChange={(e) => setRdrGate(e.target.value)} placeholder="Gate location" className="rounded border border-slate-300 px-2.5 py-1.5" />
            </div>
            <div className="flex gap-2">
              <select value={rdrKind} onChange={(e) => setRdrKind(e.target.value as CardReaderDevice['kind'])} className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5">
                <option value="nfc-reader">NFC Hardware Reader</option>
                <option value="android-phone">Android Phone Scanner</option>
              </select>
              <button type="submit" className="inline-flex items-center gap-1 rounded bg-[#0F2942] px-3 py-1.5 text-white cursor-pointer">
                <Plus className="h-3.5 w-3.5" /> {editingReaderId ? 'Save' : 'Add'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Tap Ledger */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[#0F2942]">Live Attendance Log ({events.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Time</th>
                <th className="px-4 py-2.5 font-medium">Person</th>
                <th className="px-4 py-2.5 font-medium">Card Code</th>
                <th className="px-4 py-2.5 font-medium">Outcome</th>
                <th className="px-4 py-2.5 font-medium">Notes / Alert</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((evt) => {
                const delKey = `att:${evt.id}`;
                return (
                  <tr key={evt.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(evt.timestampMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {evt.personName} <span className="text-slate-400">· {evt.personType}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{evt.cardCode}</td>
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                      {evt.eventType === 'tap_in' && <span className="text-emerald-700">Tap-In (Present)</span>}
                      {evt.eventType === 'tap_out' && <span className="text-sky-700">Tap-Out</span>}
                      {evt.eventType === 'duplicate_ignored' && <span className="text-amber-700">Duplicate Ignored</span>}
                      {evt.eventType === 'rejected_unknown' && <span className="text-rose-700">Rejected Unknown</span>}
                      {evt.eventType === 'rejected_blocked' && <span className="text-rose-700">Rejected Device</span>}
                      {evt.eventType === 'manual_correction' && <span className="text-[#0F2942]">Manual Correction</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {evt.reason || (evt.parentAlertSent ? 'Parent app alert sent' : 'Logged')}
                      {evt.offlineSynced ? ' · Synced offline' : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingEvent({ ...evt })}
                          className="rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteKey === delKey ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteEvent(evt.id);
                                onAddAudit('DELETE_ATTENDANCE_EVENT', 'attendance', evt.id, `Removed log for ${evt.personName}`);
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
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-[#0F2942]">Edit Attendance Entry</h3>
              <button type="button" onClick={() => setEditingEvent(null)} className="rounded p-1 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <p className="font-medium text-slate-700">{editingEvent.personName} · {editingEvent.cardCode}</p>
              <div>
                <label className="block font-medium text-slate-600">Outcome</label>
                <select
                  value={editingEvent.eventType}
                  onChange={(e) =>
                    setEditingEvent({ ...editingEvent, eventType: e.target.value as AttendanceEvent['eventType'] })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="tap_in">Tap-In (Present)</option>
                  <option value="tap_out">Tap-Out</option>
                  <option value="manual_correction">Manual Correction</option>
                  <option value="duplicate_ignored">Duplicate Ignored</option>
                  <option value="rejected_unknown">Rejected Unknown</option>
                  <option value="rejected_blocked">Rejected Device</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600">Admin Note / Reason</label>
                <textarea
                  rows={2}
                  value={editingEvent.reason || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, reason: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingEvent(null)} className="rounded border border-slate-300 px-3 py-1.5 text-xs cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateEvent(editingEvent);
                  onAddAudit('UPDATE_ATTENDANCE_EVENT', 'attendance', editingEvent.id, editingEvent.reason || 'Admin updated log outcome');
                  setEditingEvent(null);
                }}
                className="rounded bg-[#0F2942] px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Save Entry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
