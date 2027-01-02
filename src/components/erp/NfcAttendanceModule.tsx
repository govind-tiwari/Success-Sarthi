'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Nfc,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  User,
  Usb,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { AttendanceReportPanel } from './AttendanceReportPanel';
import { SafeImage } from '../SafeImage';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { ModalDialog } from '../ui/ModalDialog';
import { AdminPageHeader } from '../ui/AdminPrimitives';
import { SlidingTabPill } from '../ui/motion';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import {
  attachUsbKeyboardWedgeListener,
  detectReaderCapabilities,
  probeAlreadyAuthorizedReaders,
  requestLaptopUsbReader,
  type ConnectedReaderInfo,
} from '../../lib/attendance/webCardReader';
import { announceAttendanceEvent } from '../../lib/attendance/webVoiceAlert';
import {
  buildAttendanceClassOptions,
  studentsForAttendanceClass,
} from '../../lib/attendance/classGroups';
import { getFirebaseAuthHeaders } from '../../lib/backend/providers/firebase/auth';
import { formatClassLabel, normalizeNfcUid, toIstDateKey, newRecordId } from '../../lib/erpHelpers';
import type { AttendanceEvent, CardReaderDevice, SchoolClass, StaffRecord, StudentRecord } from '../../types/erp';

interface Props {
  schoolId?: string;
  schoolName?: string;
  sectionsEnabled?: boolean;
  backendKind?: 'local' | 'supabase' | 'aws';
  classes?: SchoolClass[];
  students: StudentRecord[];
  staff: StaffRecord[];
  readers: CardReaderDevice[];
  events: AttendanceEvent[];
  cutoffTime: string;
  currentUserRole?: string;
  currentUserName?: string;
  currentUserEmail?: string;
  onAddReader: (reader: CardReaderDevice) => void;
  onUpdateReader: (reader: CardReaderDevice) => void;
  onDeleteReader: (readerId: string) => void;
  onRecordEvent: (event: AttendanceEvent) => void;
  onServerAttendanceEvent?: (event: AttendanceEvent) => void;
  onUpdateEvent: (event: AttendanceEvent) => void;
  onDeleteEvent: (eventId: string) => void;
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
}

interface TapApiResponse {
  success: boolean;
  status:
    | 'MARKED'
    | 'ALREADY_MARKED'
    | 'UNKNOWN_CARD'
    | 'INVALID_CARD'
    | 'READER_UNAUTHORIZED'
    | 'CARD_REVOKED'
    | 'UNSUPPORTED_CARD'
    | 'SERVER_ERROR';
  message: string;
  student?: {
    id: string;
    loginId?: string;
    name: string;
    className: string;
    personType: 'student' | 'teacher';
  };
  attendance?: {
    id: string;
    status: 'PRESENT' | 'LATE' | 'TAP_OUT' | 'DUPLICATE' | 'REJECTED';
    eventType: AttendanceEvent['eventType'];
    dateKey: string;
    timestampMs: number;
  };
  idempotentReplay?: boolean;
  credentialType?: string;
  technology?: string;
  clientEventId?: string;
  error?: string;
}

interface TapResultBanner {
  tone: 'ok' | 'warn' | 'err';
  badge: string;
  title: string;
  message: string;
  studentName?: string;
  studentLoginId?: string;
  studentPhotoUrl?: string;
  className?: string;
  dateKey?: string;
  timestampMs?: number;
  serverConfirmed: boolean;
  timingMs?: number;
  isIdentityCard?: boolean;
}

interface QueuedTapRecord extends AttendanceEvent {
  rawCredential?: string;
  queueCredentialType?: 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID';
}

function makeClientEventId(): string {
  return `web_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatIstClock(timestampMs: number): string {
  const ist = new Date(timestampMs + 5.5 * 60 * 60 * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

export const NfcAttendanceModule: React.FC<Props> = ({
  schoolId = 'success-sarthi',
  schoolName = 'Success Sarthi',
  sectionsEnabled = true,
  backendKind = 'local',
  classes = [],
  students,
  staff,
  readers,
  events,
  cutoffTime,
  currentUserRole,
  currentUserName,
  currentUserEmail,
  onAddReader,
  onUpdateReader,
  onDeleteReader,
  onRecordEvent,
  onServerAttendanceEvent,
  onUpdateEvent,
  onDeleteEvent,
  onAddAudit,
}) => {
  const [viewMode, setViewMode] = useState<'report' | 'scanner'>('report');
  const [popupFeedback, setPopupFeedback] = useState<TapResultBanner | null>(null);
  const isOnline = useOnlineStatus();
  const [selectedReaderId, setSelectedReaderId] = useState(
    readers.find((r) => r.approved)?.id || readers[0]?.id || ''
  );
  const [cardInput, setCardInput] = useState('');
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedTapRecord[]>([]);
  const [lastFeedback, setLastFeedback] = useState<TapResultBanner | null>(null);
  const [isProcessingTap, setIsProcessingTap] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isScannerActive, setIsScannerActive] = useState(false);
  const [isSavingReader, setIsSavingReader] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem('sarthi_voice_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [connectedReaders, setConnectedReaders] = useState<ConnectedReaderInfo[]>([]);
  const [readerStatusMsg, setReaderStatusMsg] = useState<string | null>(null);
  const [lastUsbTapCode, setLastUsbTapCode] = useState<string | null>(null);
  const nfcAbortRef = useRef<AbortController | null>(null);
  const isAutoSyncingRef = useRef(false);
  const prevOnlineStateRef = useRef<{ isOnline: boolean; simulateOffline: boolean } | null>(null);
  const handleSyncRef = useRef<() => Promise<void>>(async () => {});
  const processTapRef = useRef<
    (
      rawCode: string,
      options?: { credentialType?: 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID'; technology?: string }
    ) => Promise<void>
  >(async () => {});

  // Manual correction and Quick Tap are class-first on both website and APK.
  const attendanceClassOptions = useMemo(
    () => buildAttendanceClassOptions(students, classes, sectionsEnabled),
    [students, classes, sectionsEnabled],
  );
  const [manualClassKey, setManualClassKey] = useState('');
  const [quickTapClassKey, setQuickTapClassKey] = useState('');
  const [manualStudentId, setManualStudentId] = useState('');
  const [manualReason, setManualReason] = useState('');
  const manualClassStudents = useMemo(
    () => studentsForAttendanceClass(students, manualClassKey, sectionsEnabled),
    [students, manualClassKey, sectionsEnabled],
  );
  const quickTapClassStudents = useMemo(
    () => studentsForAttendanceClass(students, quickTapClassKey, sectionsEnabled),
    [students, quickTapClassKey, sectionsEnabled],
  );

  // Reader CRUD state
  const [editingReaderId, setEditingReaderId] = useState<string | null>(null);
  const [rdrName, setRdrName] = useState('');
  const [rdrCode, setRdrCode] = useState('');
  const [rdrGate, setRdrGate] = useState('');
  const [rdrKind, setRdrKind] = useState<CardReaderDevice['kind']>('nfc-reader');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Edit Attendance event modal
  const [editingEvent, setEditingEvent] = useState<AttendanceEvent | null>(null);

  // Selections must follow the authoritative lists: a deleted reader or
  // student must not keep receiving taps/corrections after a snapshot.
  useEffect(() => {
    if (readers.length === 0) {
      if (selectedReaderId) setSelectedReaderId('');
    } else if (!readers.some((r) => r.id === selectedReaderId)) {
      setSelectedReaderId(readers.find((r) => r.approved)?.id || readers[0].id);
    }
  }, [readers, selectedReaderId]);

  useEffect(() => {
    if (!attendanceClassOptions.some((option) => option.key === manualClassKey)) {
      setManualClassKey(attendanceClassOptions[0]?.key || '');
    }
    if (!attendanceClassOptions.some((option) => option.key === quickTapClassKey)) {
      setQuickTapClassKey(attendanceClassOptions[0]?.key || '');
    }
  }, [attendanceClassOptions, manualClassKey, quickTapClassKey]);

  useEffect(() => {
    if (!manualClassStudents.some((student) => student.id === manualStudentId)) {
      setManualStudentId(manualClassStudents[0]?.id || '');
    }
  }, [manualClassStudents, manualStudentId]);

  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem('sarthi_offline_taps') || '[]');
      if (Array.isArray(parsed)) {
        setOfflineQueue(parsed as QueuedTapRecord[]);
      }
    } catch {
      // ignore corrupted storage
    }
  }, []);

  useEffect(() => {
    return () => {
      nfcAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('sarthi_voice_enabled', voiceEnabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }, [voiceEnabled]);

  useEffect(() => {
    let active = true;
    probeAlreadyAuthorizedReaders()
      .then((found) => {
        if (active && found.length > 0) setConnectedReaders(found);
      })
      .catch(() => {});
    const detach = attachUsbKeyboardWedgeListener({
      enabled: true,
      onCardRead: (code) => {
        setLastUsbTapCode(code);
        setReaderStatusMsg(`USB reader captured card ${code}`);
        void processTapRef.current(code, {
          credentialType: 'RAW_UID',
          technology: 'USB_HID_READER',
        });
      },
    });
    return () => {
      active = false;
      detach();
    };
  }, []);

  const handleConnectUsbReader = async () => {
    const caps = detectReaderCapabilities();
    if (!caps.webUsb && !caps.webHid && !caps.webSerial) {
      setReaderStatusMsg(
        'USB HID keyboard-wedge auto-capture is active. Tap any card on your plugged-in laptop reader directly.'
      );
      return;
    }
    try {
      const info = await requestLaptopUsbReader();
      setConnectedReaders((prev) =>
        prev.some((r) => r.name === info.name && r.transport === info.transport) ? prev : [info, ...prev]
      );
      setReaderStatusMsg(`Recognized reader: ${info.name} (${info.transport.toUpperCase()})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reader selection canceled.';
      if (!/cancel|no device/i.test(msg)) {
        setReaderStatusMsg(msg);
      }
    }
  };

  const handleTestVoiceAlert = () => {
    const sampleName = students[0]?.name || currentUserName || 'Student';
    announceAttendanceEvent(
      {
        status: 'MARKED',
        attendanceStatus: 'PRESENT',
        personName: sampleName,
        timestampMs: Date.now(),
      },
      { enabled: true }
    );
  };

  const appendOfflineTap = (record: QueuedTapRecord) => {
    setOfflineQueue((prev) => {
      const next = [record, ...prev];
      if (typeof window !== 'undefined') {
        localStorage.setItem('sarthi_offline_taps', JSON.stringify(next));
      }
      return next;
    });
  };

  const resetReaderForm = () => {
    setEditingReaderId(null);
    setRdrName('');
    setRdrCode('');
    setRdrGate('');
    setRdrKind('nfc-reader');
  };

  // Close/reset edit forms for records another session deleted, and drop
  // pending delete confirmations for records that are already gone.
  useEffect(() => {
    if (editingEvent && !events.some((evt) => evt.id === editingEvent.id)) {
      setEditingEvent(null);
      setReaderStatusMsg('That attendance event was removed in another session, so the edit dialog was closed.');
    }
    if (editingReaderId && !readers.some((r) => r.id === editingReaderId)) {
      resetReaderForm();
      setReaderStatusMsg('That reader was removed in another session, so the edit form was reset.');
    }
    if (confirmDeleteKey) {
      const [entity, id] = confirmDeleteKey.split(/:(.+)/);
      const exists =
        entity === 'rdr'
          ? readers.some((r) => r.id === id)
          : entity === 'att'
            ? events.some((evt) => evt.id === id)
            : true;
      if (!exists) setConfirmDeleteKey(null);
    }
    // resetReaderForm only clears local form state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, readers, editingEvent, editingReaderId, confirmDeleteKey]);

  const handleSaveReader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rdrName.trim() || !rdrCode.trim() || isSavingReader) return;
    setIsSavingReader(true);
    try {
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
          id: newRecordId('rdr'),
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
    } finally {
      setIsSavingReader(false);
    }
  };

  const handleRegisterThisDeviceAsReader = () => {
    if (isSavingReader) return;
    setIsSavingReader(true);
    try {
      const storageKey = 'sarthi_web_reader_code';
      let deviceCode = '';
      if (typeof window !== 'undefined') {
        try {
          deviceCode = localStorage.getItem(storageKey) || '';
          if (!deviceCode) {
            deviceCode = `PHN-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
            localStorage.setItem(storageKey, deviceCode);
          }
        } catch {
          deviceCode = `PHN-${Date.now().toString(36).slice(-6).toUpperCase()}`;
        }
      } else {
        deviceCode = `PHN-${Date.now().toString(36).slice(-6).toUpperCase()}`;
      }
      const existing = readers.find((r) => r.deviceCode.toUpperCase() === deviceCode.toUpperCase());
      if (existing) {
        const updated: CardReaderDevice = { ...existing, approved: true, lastSeen: 'Active now' };
        onUpdateReader(updated);
        setSelectedReaderId(updated.id);
        onAddAudit('UPDATE_READER', 'reader', updated.deviceCode, `Approved current device ${updated.name}`);
      } else {
        const isMobile = typeof navigator !== 'undefined' && /android|iphone|ipad|mobile/i.test(navigator.userAgent);
        const created: CardReaderDevice = {
          id: `rdr-dev-${deviceCode.toLowerCase()}`,
          name: isMobile ? 'Phone Scanner' : 'Web Counter Scanner',
          deviceCode,
          gate: 'Main Gate',
          kind: isMobile ? 'android-phone' : 'nfc-reader',
          approved: true,
          lastSeen: 'Just added',
        };
        onAddReader(created);
        setSelectedReaderId(created.id);
        onAddAudit('ADD_READER', 'reader', created.deviceCode, `Registered current device as reader (${created.name})`);
      }
    } finally {
      setIsSavingReader(false);
    }
  };

  const matchLocalPerson = (rawUpper: string, compactUid: string) => {
    const stu = students.find((s) => {
      if (s.cardUid && compactUid.length >= 4 && normalizeNfcUid(s.cardUid) === compactUid) return true;
      if (s.cardCode && s.cardCode.trim().toUpperCase() === rawUpper) return true;
      if (s.cardCode && compactUid.length >= 4 && normalizeNfcUid(s.cardCode) === compactUid) return true;
      return false;
    });
    const tch = stu
      ? undefined
      : staff.find((t) => {
          if (t.cardUid && compactUid.length >= 4 && normalizeNfcUid(t.cardUid) === compactUid) return true;
          if (t.cardCode && t.cardCode.trim().toUpperCase() === rawUpper) return true;
          if (t.cardCode && compactUid.length >= 4 && normalizeNfcUid(t.cardCode) === compactUid) return true;
          return false;
        });
    return { stu, tch };
  };

  const emitServerConfirmedEvent = (evt: AttendanceEvent) => {
    if (onServerAttendanceEvent) {
      onServerAttendanceEvent(evt);
    } else {
      onRecordEvent(evt);
    }
  };

  const processTap = async (
    rawCode: string,
    options?: { credentialType?: 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID'; technology?: string }
  ) => {
    const trimmed = rawCode.trim();
    if (!trimmed || isProcessingTap) return;

    const rawUpper = trimmed.toUpperCase();
    const compactUid = normalizeNfcUid(trimmed);
    if (compactUid.length < 4) {
      announceAttendanceEvent({ status: 'INVALID_CARD', timestampMs: Date.now() }, { enabled: voiceEnabled });
      setLastFeedback({
        tone: 'err',
        badge: 'INVALID CARD',
        title: 'Invalid NFC Identifier',
        message: 'Card identifier is too short. Please tap or enter a valid NFC card UID or code.',
        serverConfirmed: false,
      });
      return;
    }

    const now = Date.now();
    const todayIst = toIstDateKey(now);
    const reader = readers.find((r) => r.id === selectedReaderId);
    const inferredType: 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID' =
      options?.credentialType ??
      (/^[0-9A-F:\-\s]{8,}$/.test(rawUpper) ? 'RAW_UID' : 'NDEF');
    const credentialToSend = inferredType === 'RAW_UID' ? compactUid : rawUpper;
    const clientEventId = makeClientEventId();

    // Offline queueing path (never claim PRESENT before backend confirmation)
    if (!isOnline || simulateOffline) {
      const queuedEvt: QueuedTapRecord = {
        id: `att_${clientEventId}`,
        schoolId,
        cardCode: credentialToSend,
        rawCredential: credentialToSend,
        queueCredentialType: inferredType,
        readerId: reader?.id || selectedReaderId || 'unknown',
        personId: '',
        personName: 'Pending Sync',
        personType: 'unknown',
        eventType: 'tap_in',
        timestampMs: now,
        dateKey: todayIst,
        reason: 'Queued offline — awaiting backend verification.',
        offlineSynced: false,
        credentialType: inferredType,
        technology: options?.technology || inferredType,
        clientEventId,
      };
      appendOfflineTap(queuedEvt);
      setLastFeedback({
        tone: 'warn',
        badge: 'QUEUED OFFLINE',
        title: 'Saved to Offline Queue',
        message: `Card ${credentialToSend} queued locally (${todayIst}). Attendance will be confirmed after syncing to the server.`,
        dateKey: todayIst,
        timestampMs: now,
        serverConfirmed: false,
      });
      return;
    }

    // Backend source-of-truth path (Supabase UAT & AWS Amplify Gen 3 PostgreSQL)
    if (backendKind !== 'local') {
      setIsProcessingTap(true);
      const reqStart = performance.now();
      try {
        const headers = await getFirebaseAuthHeaders();
        const res = await fetch('/api/attendance/nfc/tap', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            schoolId,
            readerId: selectedReaderId || reader?.deviceCode || '',
            credentialType: inferredType,
            credential: credentialToSend,
            technology: options?.technology || inferredType,
            sessionId: `morning-gate-${todayIst}`,
            clientEventId,
            timestamp: new Date(now).toISOString(),
          }),
        });
        const timingMs = Math.round(performance.now() - reqStart);
        const data = (await res.json().catch(() => null)) as TapApiResponse | null;

        if (!data) {
          setLastFeedback({
            tone: 'err',
            badge: 'ERROR',
            title: 'Invalid Server Response',
            message: `HTTP ${res.status}. Please retry the tap.`,
            serverConfirmed: false,
            timingMs,
          });
          return;
        }

        if (data.status === 'MARKED' && data.attendance) {
          const confirmedEvent: AttendanceEvent = {
            id: data.attendance.id,
            schoolId,
            cardCode: credentialToSend,
            readerId: selectedReaderId || reader?.id || 'unknown',
            personId: data.student?.id || '',
            personName: data.student?.name || 'Student',
            personType: data.student?.personType || 'student',
            eventType: data.attendance.eventType,
            timestampMs: data.attendance.timestampMs,
            dateKey: data.attendance.dateKey,
            reason: data.message,
            offlineSynced: false,
            parentAlertSent: data.student?.personType === 'student',
            credentialType: data.credentialType || inferredType,
            technology: data.technology || inferredType,
            clientEventId: data.clientEventId || clientEventId,
            attendanceStatus: data.attendance.status,
          };
          emitServerConfirmedEvent(confirmedEvent);
          setCardInput('');
          const matchedStu = students.find(
            (s) =>
              (data.student?.id && s.id === data.student.id) ||
              (data.student?.loginId && s.loginId === data.student.loginId)
          );
          const feedback: TapResultBanner = {
            tone: 'ok',
            badge: data.attendance.status === 'LATE' ? 'ATTENDANCE DONE · LATE' : 'ATTENDANCE DONE',
            title: 'Attendance Done',
            message: data.message,
            studentName: data.student?.name || matchedStu?.name,
            studentLoginId: data.student?.loginId || matchedStu?.loginId || data.student?.id,
            studentPhotoUrl: matchedStu?.photoUrl,
            className:
              data.student?.className ||
              (matchedStu ? formatClassLabel(matchedStu.className, matchedStu.section, sectionsEnabled) : undefined),
            dateKey: data.attendance.dateKey,
            timestampMs: data.attendance.timestampMs,
            serverConfirmed: true,
            timingMs,
            isIdentityCard: true,
          };
          announceAttendanceEvent(
            {
              status: 'MARKED',
              attendanceStatus: data.attendance.status,
              personName: data.student?.name || matchedStu?.name,
              timestampMs: data.attendance.timestampMs,
            },
            { enabled: voiceEnabled }
          );
          setLastFeedback(feedback);
          setPopupFeedback(feedback);
          return;
        }

        if (data.status === 'ALREADY_MARKED') {
          const matchedStu = students.find(
            (s) =>
              (data.student?.id && s.id === data.student.id) ||
              (data.student?.loginId && s.loginId === data.student.loginId)
          );
          const feedback: TapResultBanner = {
            tone: 'warn',
            badge: 'ALREADY TAPPED IN',
            title: 'Already Tapped In',
            message: data.message,
            studentName: data.student?.name || matchedStu?.name,
            studentLoginId: data.student?.loginId || matchedStu?.loginId || data.student?.id,
            studentPhotoUrl: matchedStu?.photoUrl,
            className:
              data.student?.className ||
              (matchedStu ? formatClassLabel(matchedStu.className, matchedStu.section, sectionsEnabled) : undefined),
            dateKey: data.attendance?.dateKey || todayIst,
            timestampMs: data.attendance?.timestampMs,
            serverConfirmed: true,
            timingMs,
            isIdentityCard: true,
          };
          announceAttendanceEvent(
            {
              status: 'ALREADY_MARKED',
              attendanceStatus: 'DUPLICATE',
              personName: data.student?.name || matchedStu?.name,
              timestampMs: data.attendance?.timestampMs || now,
            },
            { enabled: voiceEnabled }
          );
          setLastFeedback(feedback);
          setPopupFeedback(feedback);
          return;
        }

        // Log server-rejected events into recent list without duplicating
        if (data.attendance && (data.status === 'UNKNOWN_CARD' || data.status === 'READER_UNAUTHORIZED')) {
          emitServerConfirmedEvent({
            id: data.attendance.id,
            schoolId,
            cardCode: credentialToSend,
            readerId: selectedReaderId || 'unknown',
            personId: data.student?.id || '',
            personName:
              data.student?.name ||
              (data.status === 'READER_UNAUTHORIZED' ? 'Unregistered Device' : 'Unknown Card'),
            personType: data.student?.personType || 'unknown',
            eventType: data.attendance.eventType,
            timestampMs: data.attendance.timestampMs,
            dateKey: data.attendance.dateKey,
            reason: data.message,
            offlineSynced: false,
            attendanceStatus: 'REJECTED',
          });
        }

        announceAttendanceEvent(
          {
            status: data.status,
            attendanceStatus: 'REJECTED',
            personName: data.student?.name,
            timestampMs: now,
          },
          { enabled: voiceEnabled }
        );
        setLastFeedback({
          tone: 'err',
          badge: data.status.replace(/_/g, ' '),
          title:
            data.status === 'UNKNOWN_CARD'
              ? 'Unregistered NFC Card'
              : data.status === 'READER_UNAUTHORIZED'
              ? 'Reader Unauthorized'
              : data.status === 'CARD_REVOKED'
              ? 'Card Revoked'
              : 'Attendance Rejected',
          message: data.message || data.error || `Server rejected tap (HTTP ${res.status}).`,
          studentName: data.student?.name,
          studentLoginId: data.student?.loginId,
          dateKey: data.attendance?.dateKey || todayIst,
          serverConfirmed: true,
          timingMs,
        });
      } catch (err) {
        setLastFeedback({
          tone: 'err',
          badge: 'NETWORK ERROR',
          title: 'Could Not Reach Attendance Server',
          message:
            err instanceof Error
              ? `${err.message}. Your card input was kept so you can safely retry.`
              : 'Network error processing tap. Please retry.',
          serverConfirmed: false,
        });
      } finally {
        setIsProcessingTap(false);
      }
      return;
    }

    // Local preview mode (uses identical normalization, IST date, personId dedupe & revocation checks)
    setIsProcessingTap(true);
    try {
      if (!reader || !reader.approved) {
        const evt: AttendanceEvent = {
          id: `att_${clientEventId}`,
          schoolId,
          cardCode: credentialToSend,
          readerId: selectedReaderId || 'unknown',
          personId: '',
          personName: 'Unregistered Device',
          personType: 'unknown',
          eventType: 'rejected_blocked',
          timestampMs: now,
          dateKey: todayIst,
          reason: 'Tap rejected: reader/phone is not approved by Admin.',
          offlineSynced: false,
          attendanceStatus: 'REJECTED',
        };
        onRecordEvent(evt);
        announceAttendanceEvent({ status: 'READER_UNAUTHORIZED', timestampMs: now }, { enabled: voiceEnabled });
        setLastFeedback({
          tone: 'err',
          badge: 'READER UNAUTHORIZED',
          title: 'Reader Unauthorized',
          message: `Rejected: reader "${reader?.name || selectedReaderId}" is not approved.`,
          dateKey: todayIst,
          serverConfirmed: false,
        });
        return;
      }

      const { stu, tch } = matchLocalPerson(rawUpper, compactUid);
      if (!stu && !tch) {
        const evt: AttendanceEvent = {
          id: `att_${clientEventId}`,
          schoolId,
          cardCode: credentialToSend,
          readerId: reader.id,
          personId: '',
          personName: 'Unknown Card',
          personType: 'unknown',
          eventType: 'rejected_unknown',
          timestampMs: now,
          dateKey: todayIst,
          reason: `Card (${credentialToSend}) not linked to any enrolled student or staff member.`,
          offlineSynced: false,
          attendanceStatus: 'REJECTED',
        };
        onRecordEvent(evt);
        announceAttendanceEvent({ status: 'UNKNOWN_CARD', timestampMs: now }, { enabled: voiceEnabled });
        setLastFeedback({
          tone: 'err',
          badge: 'UNKNOWN CARD',
          title: 'Unregistered NFC Card',
          message: `Unknown card ${credentialToSend} rejected and logged.`,
          dateKey: todayIst,
          serverConfirmed: false,
        });
        return;
      }

      if (stu?.cardStatus === 'revoked') {
        announceAttendanceEvent(
          { status: 'CARD_REVOKED', personName: stu.name, timestampMs: now },
          { enabled: voiceEnabled }
        );
        setLastFeedback({
          tone: 'err',
          badge: 'CARD REVOKED',
          title: 'Card Revoked',
          message: `Card revoked for ${stu.name}. Contact school admin for reissue.`,
          studentName: stu.name,
          studentLoginId: stu.loginId,
          dateKey: todayIst,
          serverConfirmed: false,
        });
        return;
      }

      const personId = stu ? stu.id : tch!.id;
      const personLoginId = stu ? stu.loginId : tch!.loginId;
      const personName = stu ? stu.name : tch!.name;
      const personType: 'student' | 'teacher' = stu ? 'student' : 'teacher';
      const personClass = stu
        ? formatClassLabel(stu.className, stu.section, sectionsEnabled)
        : tch!.department;

      const recentSame = events.find(
        (e) =>
          e.personId === personId &&
          e.dateKey === todayIst &&
          (e.eventType === 'tap_in' || e.eventType === 'manual_correction')
      );

      if (recentSame) {
        announceAttendanceEvent(
          { status: 'ALREADY_MARKED', personName, timestampMs: now },
          { enabled: voiceEnabled }
        );
        const dupFeedback: TapResultBanner = {
          tone: 'warn',
          badge: 'ALREADY PRESENT TODAY',
          title: 'ALREADY PRESENT TODAY',
          message: `${personName} (${personLoginId}) was already marked ${recentSame.attendanceStatus || 'PRESENT'} at ${formatIstClock(recentSame.timestampMs)}. No duplicate record created.`,
          studentName: personName,
          studentLoginId: personLoginId,
          studentPhotoUrl: stu?.photoUrl,
          className: personClass,
          dateKey: recentSame.dateKey,
          timestampMs: recentSame.timestampMs,
          serverConfirmed: false,
          isIdentityCard: true,
        };
        setLastFeedback(dupFeedback);
        setPopupFeedback(dupFeedback);
        return;
      }

      const eventType: AttendanceEvent['eventType'] = 'tap_in';
      const attendanceStatus: 'PRESENT' = 'PRESENT';

      const newEvent: AttendanceEvent = {
        id: `att_${clientEventId}`,
        schoolId,
        cardCode: stu?.cardCode || credentialToSend,
        readerId: reader.id,
        personId,
        personName,
        personType,
        eventType,
        timestampMs: now,
        dateKey: todayIst,
        offlineSynced: false,
        parentAlertSent: personType === 'student',
        credentialType: inferredType,
        clientEventId,
        attendanceStatus,
      };
      onRecordEvent(newEvent);
      setCardInput('');
      announceAttendanceEvent(
        { status: 'MARKED', attendanceStatus, personName, timestampMs: now },
        { enabled: voiceEnabled }
      );
      const okFeedback: TapResultBanner = {
        tone: 'ok',
        badge: 'ATTENDANCE DONE',
        title: 'Attendance Done',
        message: `Attendance Done — ${personName} (${personLoginId}) marked ${attendanceStatus}.`,
        studentName: personName,
        studentLoginId: personLoginId,
        studentPhotoUrl: stu?.photoUrl,
        className: personClass,
        dateKey: todayIst,
        timestampMs: now,
        serverConfirmed: false,
        isIdentityCard: true,
      };
      setLastFeedback(okFeedback);
      setPopupFeedback(okFeedback);
    } finally {
      setIsProcessingTap(false);
    }
  };
  processTapRef.current = processTap;

  const handleSyncOfflineQueue = async () => {
    const queueSnapshot = [...offlineQueue];
    if (queueSnapshot.length === 0 || isSyncing) return;
    setIsSyncing(true);
    try {
      if (backendKind !== 'local') {
        const headers = await getFirebaseAuthHeaders();
        const res = await fetch('/api/attendance/nfc/sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            schoolId,
            events: queueSnapshot.map((q) => ({
              readerId: q.readerId,
              credentialType: q.queueCredentialType || q.credentialType || 'NDEF',
              credential: q.rawCredential || q.cardCode,
              technology: q.technology || q.queueCredentialType || 'NDEF',
              sessionId: q.sessionId || `morning-gate-${q.dateKey}`,
              clientEventId: q.clientEventId || q.id.replace(/^att_/, ''),
              timestamp: new Date(q.timestampMs).toISOString(),
            })),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          syncedCount?: number;
          results?: TapApiResponse[];
          error?: string;
        } | null;
        if (!res.ok || !data?.ok || !Array.isArray(data.results)) {
          setLastFeedback({
            tone: 'err',
            badge: 'SYNC FAILED',
            title: 'Offline Sync Failed',
            message: data?.error || `HTTP ${res.status}. Queued items were preserved safely for retry.`,
            serverConfirmed: false,
          });
          return;
        }
        const syncedIds = new Set<string>();
        let markedCount = 0;
        let failedCount = 0;
        queueSnapshot.forEach((q, idx) => {
          const outcome = data.results?.[idx];
          if (!outcome || outcome.status === 'SERVER_ERROR') {
            failedCount += 1;
            return;
          }
          syncedIds.add(q.clientEventId || q.id);
          if (outcome.status === 'MARKED' && outcome.attendance) {
            markedCount += 1;
            emitServerConfirmedEvent({
              id: outcome.attendance.id,
              schoolId,
              cardCode: q.rawCredential || q.cardCode,
              readerId: q.readerId,
              personId: outcome.student?.id || '',
              personName: outcome.student?.name || 'Student',
              personType: outcome.student?.personType || 'student',
              eventType: outcome.attendance.eventType,
              timestampMs: outcome.attendance.timestampMs,
              dateKey: outcome.attendance.dateKey,
              reason: outcome.message,
              offlineSynced: true,
              attendanceStatus: outcome.attendance.status,
            });
          }
        });
        setOfflineQueue((prev) => {
          const next = prev.filter((t) => !syncedIds.has(t.clientEventId || t.id));
          if (typeof window !== 'undefined') {
            localStorage.setItem('sarthi_offline_taps', JSON.stringify(next));
          }
          return next;
        });
        setLastFeedback({
          tone: failedCount > 0 ? 'warn' : 'ok',
          badge: failedCount > 0 ? 'PARTIAL SYNC' : 'SYNC COMPLETE',
          title: `Synced ${markedCount} Record(s)`,
          message:
            failedCount > 0
              ? `${failedCount} event(s) kept in queue due to transient errors.`
              : `All queued offline events processed by server without duplicates.`,
          serverConfirmed: true,
        });
        return;
      }

      // Local demo sync (preserve any taps queued while syncing)
      const sentIds = new Set(queueSnapshot.map((t) => t.clientEventId || t.id));
      let synced = 0;
      queueSnapshot.forEach((evt) => {
        const exists = events.some((e) => e.id === evt.id || (evt.clientEventId && e.clientEventId === evt.clientEventId));
        if (!exists) {
          onRecordEvent({ ...evt, offlineSynced: true });
          synced += 1;
        }
      });
      setOfflineQueue((prev) => {
        const next = prev.filter((t) => !sentIds.has(t.clientEventId || t.id));
        if (typeof window !== 'undefined') {
          localStorage.setItem('sarthi_offline_taps', JSON.stringify(next));
        }
        return next;
      });
      setLastFeedback({
        tone: 'ok',
        badge: 'SYNC COMPLETE',
        title: `Synced ${synced} Offline Record(s)`,
        message: 'Local demo queue cleared without duplicates.',
        serverConfirmed: false,
      });
    } catch (err) {
      setLastFeedback({
        tone: 'err',
        badge: 'SYNC ERROR',
        title: 'Offline Sync Interrupted',
        message: err instanceof Error ? err.message : 'Unable to reach server. Queue preserved.',
        serverConfirmed: false,
      });
    } finally {
      setIsSyncing(false);
    }
  };
  handleSyncRef.current = handleSyncOfflineQueue;

  useEffect(() => {
    const prev = prevOnlineStateRef.current;
    prevOnlineStateRef.current = { isOnline, simulateOffline };
    const effectiveOnline = isOnline && !simulateOffline;
    const transitionedOnline =
      prev === null ? effectiveOnline : (!prev.isOnline || prev.simulateOffline) && effectiveOnline;

    if (!transitionedOnline || offlineQueue.length === 0) return;
    if (isAutoSyncingRef.current || isSyncing) return;

    isAutoSyncingRef.current = true;
    void handleSyncRef.current().finally(() => {
      isAutoSyncingRef.current = false;
    });
  }, [isOnline, simulateOffline, offlineQueue.length, isSyncing]);

  const handleTogglePhoneNfc = async () => {
    if (isScannerActive) {
      nfcAbortRef.current?.abort();
      nfcAbortRef.current = null;
      setIsScannerActive(false);
      return;
    }
    const win = window as unknown as {
      NDEFReader?: new () => {
        scan: (opts?: { signal?: AbortSignal }) => Promise<void>;
        onreading: ((e: { serialNumber?: string }) => void) | null;
      };
    };
    if (!win.NDEFReader) {
      setLastFeedback({
        tone: 'warn',
        badge: 'UNSUPPORTED',
        title: 'Web NFC Not Available',
        message:
          'Web NFC works on NFC-enabled Android Chrome handsets (NTAG213 / 13.56 MHz). Use the tap input or quick-tap buttons on desktop.',
        serverConfirmed: false,
      });
      return;
    }
    try {
      const controller = new AbortController();
      nfcAbortRef.current = controller;
      const ndef = new win.NDEFReader();
      await ndef.scan({ signal: controller.signal });
      setIsScannerActive(true);
      ndef.onreading = (reading) => {
        if (reading.serialNumber) {
          const normalized = normalizeNfcUid(reading.serialNumber);
          void processTap(normalized, { credentialType: 'RAW_UID', technology: 'WEB_NFC' });
        }
      };
      setLastFeedback({
        tone: 'ok',
        badge: 'SCANNER ACTIVE',
        title: 'Android Phone Scan Mode Active',
        message: 'Tap an NTAG213 card against the back of the device. Tap "Stop Scanner" when done.',
        serverConfirmed: false,
      });
    } catch (err) {
      nfcAbortRef.current = null;
      setIsScannerActive(false);
      setLastFeedback({
        tone: 'err',
        badge: 'SCANNER ERROR',
        title: 'Unable to Start NFC Scanner',
        message: err instanceof Error ? err.message : 'Unable to start NFC scan mode.',
        serverConfirmed: false,
      });
    }
  };

  const handleManualCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingManual) return;
    const stu = students.find((s) => s.id === manualStudentId);
    if (!stu || manualReason.trim().length < 5) {
      setLastFeedback({
        tone: 'err',
        badge: 'VALIDATION',
        title: 'Reason Required',
        message: 'Manual corrections require a student selection and a clear reason (min 5 characters).',
        serverConfirmed: false,
      });
      return;
    }
    const todayIst = toIstDateKey(Date.now());
    const alreadyMarkedManual = events.some((event) =>
      event.personId === stu.id && event.dateKey === todayIst &&
      (event.eventType === 'tap_in' || event.eventType === 'manual_correction' || event.eventType === 'tap_out'));
    if (alreadyMarkedManual) {
      setLastFeedback({
        tone: 'warn',
        badge: 'ALREADY MARKED',
        title: 'Already Marked',
        message: `${stu.name} is already marked present today. No duplicate correction was created.`,
        studentName: stu.name,
        studentLoginId: stu.loginId,
        dateKey: todayIst,
        serverConfirmed: false,
      });
      return;
    }
    setIsSavingManual(true);
    try {
      const now = Date.now();
      onRecordEvent({
        id: `att-man-${now}`,
        schoolId,
        cardCode: stu.cardUid || stu.cardCode || 'MANUAL',
        readerId: 'admin-override',
        personId: stu.id,
        personName: stu.name,
        personType: 'student',
        eventType: 'manual_correction',
        timestampMs: now,
        dateKey: todayIst,
        reason: manualReason.trim(),
        offlineSynced: false,
        attendanceStatus: 'PRESENT',
      });
      onAddAudit('MANUAL_ATTENDANCE_CORRECTION', 'student', stu.loginId || stu.name, manualReason.trim());
      setManualReason('');
      setLastFeedback({
        tone: 'ok',
        badge: 'RECORDED',
        title: 'Manual Correction Saved',
        message: `Manual correction recorded for ${stu.name} (${stu.loginId}) on ${todayIst} and logged in Audit Log.`,
        studentName: stu.name,
        studentLoginId: stu.loginId,
        dateKey: todayIst,
        timestampMs: now,
        serverConfirmed: false,
      });
    } finally {
      setIsSavingManual(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Nfc}
        title="Attendance & Reports"
        subtitle={
          <>
            Daily class register, Excel/PDF exports &amp; 13.56 MHz RFID/NFC scanner · Cut-off{' '}
            <span className="font-mono text-xs text-slate-700">{cutoffTime} IST</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SlidingTabPill<'report' | 'scanner'>
              items={[
                { value: 'report', label: 'Daily Report' },
                { value: 'scanner', label: 'NFC Scanner & Logs' },
              ]}
              value={viewMode}
              onChange={setViewMode}
              ariaLabel="Attendance view mode"
              size="sm"
              className="border border-slate-200/90 bg-slate-100/90"
              activeTabClassName="text-white"
              inactiveTabClassName="text-slate-600 hover:text-[#0F2942]"
              pillClassName="bg-[#0F2942] shadow-sm"
            />
            {viewMode === 'scanner' && (
              <>
                <button
                  type="button"
                  onClick={() => setSimulateOffline((v) => !v)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    simulateOffline
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  {simulateOffline ? 'Offline Queue On' : 'Simulate Offline'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePhoneNfc()}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer ${
                    isScannerActive ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-[#0F2942] hover:bg-[#173A5C]'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  {isScannerActive ? 'Stop Scanner' : 'Phone Scanner Mode'}
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Laptop USB NFC/RFID Card Reader & Voice Announcement Bar (active on both tabs) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-700">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
            <Usb className="h-3.5 w-3.5" />
            USB HID Reader Ready
          </span>
          {connectedReaders.length > 0 ? (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 font-medium text-sky-900">
              {connectedReaders.map((r) => r.name).join(', ')}
            </span>
          ) : (
            <span className="text-slate-500">
              Plug in any laptop USB NFC/RFID reader and tap directly
            </span>
          )}
          {lastUsbTapCode && (
            <span className="font-mono text-[11px] text-slate-500">Last USB: {lastUsbTapCode}</span>
          )}
          {readerStatusMsg && (
            <span role="status" aria-live="polite" className="text-[11px] font-medium text-[#0F2942]">{readerStatusMsg}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleConnectUsbReader()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Usb className="h-3.5 w-3.5" />
            Connect USB Reader
          </button>
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium cursor-pointer ${
              voiceEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-white text-slate-600'
            }`}
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {voiceEnabled ? 'Voice On' : 'Voice Muted'}
          </button>
          <button
            type="button"
            onClick={handleTestVoiceAlert}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#0F2942]/30 bg-white px-2.5 py-1.5 font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Test Voice
          </button>
        </div>
      </div>

      {viewMode === 'report' && (
        <AttendanceReportPanel
          schoolName={schoolName}
          sectionsEnabled={sectionsEnabled}
          classes={classes}
          students={students}
          staff={staff}
          events={events}
          currentUserRole={currentUserRole}
          currentUserName={currentUserName}
          currentUserEmail={currentUserEmail}
        />
      )}

      {viewMode === 'scanner' && (
      <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <label htmlFor="nfc-active-reader" className="block text-xs font-medium text-slate-700">Active Reader / Phone</label>
              <select
                id="nfc-active-reader"
                value={selectedReaderId}
                onChange={(e) => setSelectedReaderId(e.target.value)}
                disabled={isProcessingTap || readers.length === 0}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60"
              >
                {readers.length === 0 && (
                  <option value="">No readers registered — add below</option>
                )}
                {readers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.gate}) — {r.approved ? 'Approved' : 'Blocked'}
                  </option>
                ))}
              </select>
              {readers.length === 0 && (
                <button
                  type="button"
                  disabled={isSavingReader}
                  onClick={handleRegisterThisDeviceAsReader}
                  className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  Use This Phone / Device as Reader
                </button>
              )}
            </div>
            <div className="flex-1">
              <label htmlFor="nfc-card-input" className="block text-xs font-medium text-slate-700">Tap / Enter Card UID or Code</label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void processTap(cardInput);
                }}
                className="mt-1 flex gap-2"
              >
                <input
                  id="nfc-card-input"
                  type="text"
                  data-rfid-capture="true"
                  value={cardInput}
                  onChange={(e) => setCardInput(e.target.value)}
                  disabled={isProcessingTap}
                  placeholder="04A28811 or NTAG-04A2"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs focus:border-[#0F2942] focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isProcessingTap || !cardInput.trim()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {isProcessingTap ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Nfc className="h-3.5 w-3.5" aria-hidden="true" />}
                  {isProcessingTap ? 'Processing...' : 'Tap'}
                </button>
              </form>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-700">Quick Tap Link Cards</p>
                <p className="text-[11px] text-slate-500">Select a class, then tap a student card. Attendance Done appears only after success.</p>
              </div>
              <label className="min-w-[12rem] flex-1 sm:max-w-xs">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">Class</span>
                <select
                  aria-label="Select class for Quick Tap"
                  value={quickTapClassKey}
                  onChange={(e) => setQuickTapClassKey(e.target.value)}
                  disabled={isProcessingTap || attendanceClassOptions.length === 0}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                >
                  {attendanceClassOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label} ({option.studentCount})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {quickTapClassStudents.map((s) => {
                const tapToken = s.cardUid ? normalizeNfcUid(s.cardUid) : s.cardCode;
                const linked = Boolean(tapToken?.trim());
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={isProcessingTap || !linked}
                    title={linked ? `Tap attendance for ${s.name}` : 'No linked card for this student'}
                    onClick={() =>
                      void processTap(tapToken, {
                        credentialType: s.cardUid ? 'RAW_UID' : 'NDEF',
                        technology: 'QUICK_TAP',
                      })
                    }
                    className="min-h-11 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs text-slate-800 hover:border-[#0F2942] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="block font-semibold">{s.name}</span>
                    <span className="block font-mono text-[11px] text-slate-500">{linked ? tapToken : 'No linked card'}</span>
                  </button>
                );
              })}
              {quickTapClassStudents.length === 0 && (
                <p className="text-xs text-slate-500">No students in this class yet.</p>
              )}
              {staff.filter((member) => member.cardUid || member.cardCode).map((member) => (
                <button
                  key={member.id}
                  type="button"
                  disabled={isProcessingTap}
                  onClick={() =>
                    void processTap(member.cardUid ? normalizeNfcUid(member.cardUid) : member.cardCode, {
                      credentialType: member.cardUid ? 'RAW_UID' : 'NDEF',
                      technology: 'QUICK_TAP',
                    })
                  }
                  className="min-h-11 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-800 hover:border-[#0F2942] disabled:opacity-50"
                >
                  <span className="block font-semibold">{member.name} (Teacher)</span>
                  <span className="block font-mono text-[11px] text-slate-500">
                    {member.cardUid ? normalizeNfcUid(member.cardUid) : member.cardCode}
                  </span>
                </button>
              ))}
              <button
                type="button"
                disabled={isProcessingTap}
                onClick={() => void processTap('UNKNOWN-9999', { credentialType: 'NDEF', technology: 'QUICK_TAP' })}
                className="min-h-11 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                Test Unknown Card
              </button>
            </div>
          </div>

          {lastFeedback && (
            <div
              role={lastFeedback.tone === 'err' ? 'alert' : 'status'}
              aria-live="polite"
              className={`rounded-md border p-4 text-xs space-y-1.5 ${
                lastFeedback.tone === 'ok'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : lastFeedback.tone === 'warn'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-rose-300 bg-rose-50 text-rose-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  {lastFeedback.tone === 'ok' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  ) : (
                    <ShieldAlert
                      className={`h-4 w-4 shrink-0 ${
                        lastFeedback.tone === 'warn' ? 'text-amber-700' : 'text-rose-700'
                      }`}
                    />
                  )}
                  <span>{lastFeedback.title}</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                    lastFeedback.tone === 'ok'
                      ? 'bg-emerald-700 text-white'
                      : lastFeedback.tone === 'warn'
                      ? 'bg-amber-700 text-white'
                      : 'bg-rose-700 text-white'
                  }`}
                >
                  {lastFeedback.badge}
                </span>
              </div>
              {(lastFeedback.studentName || lastFeedback.studentLoginId || lastFeedback.dateKey) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1 text-[11px] font-mono opacity-90">
                  {lastFeedback.studentName && (
                    <div>
                      <span className="opacity-70">Name:</span> <strong>{lastFeedback.studentName}</strong>
                    </div>
                  )}
                  {lastFeedback.studentLoginId && (
                    <div>
                      <span className="opacity-70">ID:</span> <strong>{lastFeedback.studentLoginId}</strong>
                    </div>
                  )}
                  {lastFeedback.dateKey && (
                    <div>
                      <span className="opacity-70">Date:</span> <strong>{lastFeedback.dateKey}</strong>
                      {lastFeedback.timestampMs ? ` · ${formatIstClock(lastFeedback.timestampMs)}` : ''}
                    </div>
                  )}
                </div>
              )}
              <p className="opacity-90">{lastFeedback.message}</p>
              {lastFeedback.timingMs !== undefined && (
                <p className="text-[10px] font-mono opacity-70">
                  {lastFeedback.serverConfirmed ? 'Backend verified' : 'Local'} · {lastFeedback.timingMs} ms
                </p>
              )}
            </div>
          )}

          {offlineQueue.length > 0 && (
            <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <span>{offlineQueue.length} tap event(s) buffered offline.</span>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void handleSyncOfflineQueue()}
                className="inline-flex items-center gap-1 rounded bg-amber-900 px-3 py-1 text-white hover:bg-amber-800 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Syncing...' : 'Sync Now'}
              </button>
            </div>
          )}

          <form onSubmit={(e) => void handleManualCorrection(e)} className="border-t border-slate-200 pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0F2942]">Manual Attendance Correction</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="min-w-0">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">Class</span>
                <select
                  aria-label="Select class for manual correction"
                  value={manualClassKey}
                  onChange={(e) => setManualClassKey(e.target.value)}
                  disabled={isSavingManual || attendanceClassOptions.length === 0}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                >
                  {attendanceClassOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label} ({option.studentCount})
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">Student</span>
                <select
                  aria-label="Select student for manual correction"
                  value={manualStudentId}
                  onChange={(e) => setManualStudentId(e.target.value)}
                  disabled={isSavingManual || manualClassStudents.length === 0}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                >
                  {manualClassStudents.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name} ({student.loginId})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {manualClassStudents.length === 0 && (
              <p className="text-xs text-slate-500">No students in this class yet. Select another class.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Reason for manual attendance correction"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                disabled={isSavingManual}
                placeholder="Reason (required for audit log)..."
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <button
                type="submit"
                disabled={isSavingManual || manualClassStudents.length === 0}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#0F2942] bg-white px-3 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-60"
              >
                {isSavingManual && <Loader2 className="h-3 w-3 animate-spin" />}
                {isSavingManual ? 'Saving...' : 'Record Correction'}
              </button>
            </div>
          </form>
        </div>

        {/* Readers CRUD */}
        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0F2942]">Approved Readers & Phones</h3>
            <button
              type="button"
              disabled={isSavingReader}
              onClick={handleRegisterThisDeviceAsReader}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#0F2942] bg-white px-2.5 py-1 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Use This Device
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {readers.length === 0 && (
              <EmptyStateCard
                compact
                icon={Smartphone}
                title="No readers registered yet"
                subtitle="Register this device or add an NFC/RFID gate reader below to start scanning cards."
                actionLabel="Use This Device"
                onAction={handleRegisterThisDeviceAsReader}
                className="my-2"
              />
            )}
            {readers.map((r) => {
              const delKey = `rdr:${r.id}`;
              const isRowBusy = busyKey === delKey || busyKey === `tog:${r.id}`;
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
                      disabled={isRowBusy}
                      onClick={() => {
                        setBusyKey(`tog:${r.id}`);
                        try {
                          const next = { ...r, approved: !r.approved };
                          onUpdateReader(next);
                          onAddAudit(
                            'TOGGLE_READER_APPROVAL',
                            'reader',
                            r.deviceCode,
                            `Approved set to ${next.approved}`
                          );
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium disabled:opacity-50 cursor-pointer ${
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
                      className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      aria-label={`Edit ${r.name}`}
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    {confirmDeleteKey === delKey ? (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => {
                            setBusyKey(delKey);
                            try {
                              onDeleteReader(r.id);
                              onAddAudit('DELETE_READER', 'reader', r.deviceCode, `Removed reader ${r.name}`);
                              setConfirmDeleteKey(null);
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                          className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white disabled:opacity-50 cursor-pointer"
                        >
                          Del
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="text-[10px] text-slate-500 cursor-pointer"
                        >
                          No
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(delKey)}
                        className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        aria-label={`Delete ${r.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={(e) => void handleSaveReader(e)} className="border-t border-slate-200 pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-[#0F2942]">
                {editingReaderId ? 'Edit Reader' : 'Register New Reader / Phone'}
              </p>
              {editingReaderId && (
                <button type="button" onClick={resetReaderForm} className="text-slate-500 hover:underline cursor-pointer">
                  Cancel
                </button>
              )}
            </div>
            <input
              required
              aria-label="Reader name"
              disabled={isSavingReader}
              value={rdrName}
              onChange={(e) => setRdrName(e.target.value)}
              placeholder="Reader name"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                aria-label="Device code"
                disabled={isSavingReader}
                value={rdrCode}
                onChange={(e) => setRdrCode(e.target.value)}
                placeholder="Device code"
                className="rounded border border-slate-300 px-2.5 py-1.5 font-mono"
              />
              <input
                aria-label="Gate location"
                disabled={isSavingReader}
                value={rdrGate}
                onChange={(e) => setRdrGate(e.target.value)}
                placeholder="Gate location"
                className="rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="flex gap-2">
              <select
                aria-label="Reader type"
                disabled={isSavingReader}
                value={rdrKind}
                onChange={(e) => setRdrKind(e.target.value as CardReaderDevice['kind'])}
                className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="nfc-reader">NFC Hardware Reader</option>
                <option value="android-phone">Android Phone Scanner</option>
              </select>
              <button
                type="submit"
                disabled={isSavingReader}
                className="inline-flex min-h-[40px] items-center gap-1 rounded bg-[#0F2942] px-3.5 py-2 text-white disabled:opacity-60 cursor-pointer"
              >
                {isSavingReader ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                {isSavingReader ? 'Saving...' : editingReaderId ? 'Save' : 'Add'}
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
        <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Date / Time</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Person</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Card Code</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Outcome</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Notes / Alert</th>
                <th scope="col" className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((evt) => {
                const delKey = `att:${evt.id}`;
                return (
                  <tr key={evt.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {evt.dateKey} · {formatIstClock(evt.timestampMs)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {evt.personName} <span className="text-slate-400">· {evt.personType}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{evt.cardCode}</td>
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                      {evt.eventType === 'tap_in' && (
                        <span className="text-emerald-700">
                          {evt.attendanceStatus === 'LATE' ? 'Tap-In (Late)' : 'Tap-In (Present)'}
                        </span>
                      )}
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
                          className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          aria-label={`Edit attendance entry for ${evt.personName}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {confirmDeleteKey === delKey ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteEvent(evt.id);
                                onAddAudit(
                                  'DELETE_ATTENDANCE_EVENT',
                                  'attendance',
                                  evt.id,
                                  `Removed log for ${evt.personName}`
                                );
                                setConfirmDeleteKey(null);
                              }}
                              className="rounded bg-rose-700 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                            >
                              Del
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="text-[10px] text-slate-500 cursor-pointer"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(delKey)}
                            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label={`Delete attendance entry for ${evt.personName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {events.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-4">
                    <EmptyStateCard
                      compact
                      icon={Nfc}
                      title="No attendance taps yet"
                      subtitle="Tap a student or staff card on your reader to see live check-in and check-out logs here."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalDialog
        open={Boolean(editingEvent)}
        onClose={() => setEditingEvent(null)}
        title="Edit Attendance Entry"
        showCloseButton
        closeButtonLabel="Close dialog"
        maxWidthClass="max-w-md"
        panelClassName="w-full rounded-xl bg-white p-6 shadow-xl space-y-4"
      >
        {editingEvent && (
          <>
            <div className="space-y-3 text-xs">
              <p className="font-medium text-slate-700">
                {editingEvent.personName} · {editingEvent.cardCode}
              </p>
              <div>
                <label htmlFor="edit-att-outcome" className="block font-medium text-slate-600">Outcome</label>
                <select
                  id="edit-att-outcome"
                  value={editingEvent.eventType}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      eventType: e.target.value as AttendanceEvent['eventType'],
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="tap_in">Tap-In (Present)</option>
                  <option value="manual_correction">Manual Correction</option>
                  <option value="duplicate_ignored">Duplicate Ignored</option>
                  <option value="rejected_unknown">Rejected Unknown</option>
                  <option value="rejected_blocked">Rejected Device</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-att-reason" className="block font-medium text-slate-600">Admin Note / Reason</label>
                <textarea
                  id="edit-att-reason"
                  rows={2}
                  value={editingEvent.reason || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, reason: e.target.value })}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => {
                  setIsSavingEdit(true);
                  try {
                    onUpdateEvent(editingEvent);
                    onAddAudit(
                      'UPDATE_ATTENDANCE_EVENT',
                      'attendance',
                      editingEvent.id,
                      editingEvent.reason || 'Admin updated log outcome'
                    );
                    setEditingEvent(null);
                  } finally {
                    setIsSavingEdit(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded bg-[#0F2942] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-60 cursor-pointer"
              >
                {isSavingEdit && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                {isSavingEdit ? 'Saving...' : 'Save Entry'}
              </button>
            </div>
          </>
        )}
      </ModalDialog>
      </div>
      )}

      {/* ID-Card Style Confirmation Popup for NFC Taps */}
      <ModalDialog
        open={Boolean(popupFeedback)}
        onClose={() => setPopupFeedback(null)}
        titleId="tap-popup-title"
        maxWidthClass="max-w-sm"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        panelClassName="w-full overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200"
      >
        {popupFeedback && (
          <>
            <div
              id="tap-popup-title"
              className={`px-5 py-3 text-center text-sm font-extrabold tracking-wide text-white ${
                popupFeedback.tone === 'ok'
                  ? popupFeedback.badge === 'TAPPED OUT'
                    ? 'bg-sky-700'
                    : 'bg-emerald-700'
                  : popupFeedback.tone === 'warn'
                  ? 'bg-amber-600'
                  : 'bg-rose-700'
              }`}
            >
              {popupFeedback.badge}
            </div>
            <div className="p-5 flex items-center gap-4">
              <div className="h-28 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-300 bg-slate-100 flex flex-col items-center justify-center">
                {popupFeedback.studentPhotoUrl ? (
                  <SafeImage
                    src={popupFeedback.studentPhotoUrl}
                    alt={popupFeedback.studentName || 'Student'}
                    fallbackLabel={popupFeedback.studentName || 'Student'}
                    schoolName={schoolName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <>
                    <User className="h-8 w-8 text-slate-400" aria-hidden="true" />
                    <span className="mt-1 text-[10px] text-slate-400">No Photo</span>
                  </>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-lg font-bold text-[#0F2942] leading-tight truncate">
                  {popupFeedback.studentName || 'Student'}
                </p>
                {popupFeedback.studentLoginId && (
                  <p className="font-mono text-xs font-semibold text-slate-600">
                    ID: {popupFeedback.studentLoginId}
                  </p>
                )}
                {popupFeedback.className && (
                  <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-[#0F2942]">
                    Class {popupFeedback.className}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
              <div>
                <p className="text-[10px] uppercase text-slate-500">Date</p>
                <p className="font-mono font-bold text-[#0F2942]">{popupFeedback.dateKey || toIstDateKey()}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase text-slate-500">
                  {popupFeedback.tone === 'warn' ? 'Tapped In At' : 'Time'}
                </p>
                <p className="font-mono font-bold text-[#0F2942]">
                  {popupFeedback.timestampMs ? formatIstClock(popupFeedback.timestampMs) : '—'}
                </p>
              </div>
            </div>
            <div className="flex gap-2 p-4 pt-3">
              <button
                type="button"
                onClick={() => {
                  setViewMode('report');
                  setPopupFeedback(null);
                }}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-50 cursor-pointer"
              >
                View Report
              </button>
              <button
                type="button"
                onClick={() => setPopupFeedback(null)}
                className="flex-1 rounded-lg bg-[#0F2942] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                OK
              </button>
            </div>
          </>
        )}
      </ModalDialog>
    </div>
  );
};
