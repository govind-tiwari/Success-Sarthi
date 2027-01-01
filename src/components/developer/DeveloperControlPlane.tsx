'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Database,
  Download,
  ExternalLink,
  Eye,
  Gauge,
  GitBranch,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { getFirebaseAuthHeaders } from '../../lib/backend/providers/firebase/auth';
import { ModalDialog } from '../ui/ModalDialog';
import type { ImpersonationSessionRecord } from '../../types/erp';
import { PremiumNumberInput } from '@/components/ui/FormControls';

type DevTab =
  | 'health'
  | 'config'
  | 'database'
  | 'environments'
  | 'errors'
  | 'impersonate'
  | 'audit'
  | 'performance';

interface PageInfo {
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
}

const DEFAULT_PAGE: PageInfo = {
  limit: 25,
  offset: 0,
  hasMore: false,
  nextOffset: null,
};

interface ApiLatencyEntry {
  id: number;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  ok: boolean;
  at: string;
}

interface DbHealthSnapshot {
  rttMs: number;
  checkedAt: string;
  raw: Record<string, unknown>;
}

type ConfigEnv = 'uat' | 'production' | 'shared';
type IntegrationKey = 'supabase' | 'r2' | 'fcm' | 'resend' | 'gemini' | 'vercel' | 'firebase';
type DbSubTab = 'tables' | 'records' | 'checks' | 'query';

interface StepUpState {
  token: string;
  method: 'totp' | 'recent_auth';
  expiresAt: string;
}

interface HealthService {
  id: string;
  label: string;
  status: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  latencyMs: number | null;
  detail: string;
}

interface HealthResponse {
  overall: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  environment: 'uat' | 'production' | 'development';
  appVersion: string;
  checkedAt: string;
  unresolvedCriticalErrors: number;
  unresolvedTotalErrors: number;
  mfaConfigured: boolean;
  services: HealthService[];
}

interface ConfigEntry {
  key?: string;
  configKey?: string;
  environment: ConfigEnv;
  category: string;
  isSecret: boolean;
  maskedPreview: string;
  source: 'encrypted_store' | 'env' | 'missing' | 'database' | 'env_only' | 'unset';
  requiresRestart: boolean;
  isEnabled: boolean;
  version: number;
  description: string;
  inDatabase?: boolean;
  inProcessEnv?: boolean;
  envPreview?: string | null;
  isKnown?: boolean;
  updatedByUid?: string | null;
  updatedByEmail?: string | null;
  updatedAt: string | null;
}

function getConfigKey(entry: ConfigEntry): string {
  return entry.configKey || entry.key || '';
}

interface ConfigResponse {
  environment: ConfigEnv;
  masterKeyPersistent: boolean;
  masterKeySource: string;
  entries: ConfigEntry[];
}

interface IntegrationTestResult {
  ok: boolean;
  status: string;
  latencyMs: number | null;
  message: string;
  testedAt: string;
}

interface DbTableSummary {
  tableName: string;
  estimatedRows: number;
  totalBytes: number;
  columnCount: number;
  rlsEnabled: boolean;
}

interface DbSchemaColumn {
  columnName?: string;
  column_name?: string;
  name?: string;
  dataType?: string;
  data_type?: string;
  type?: string;
  udtName?: string;
  isNullable?: string | boolean;
  is_nullable?: string | boolean;
  nullable?: boolean;
  columnDefault?: string | null;
  column_default?: string | null;
  default?: string | null;
  ordinalPosition?: number;
}

interface DbSchemaResponse {
  table: string;
  columns: DbSchemaColumn[];
  primaryKeys: string[];
  foreignKeys: Record<string, unknown>[];
  indexes: Record<string, unknown>[];
  constraints: Record<string, unknown>[];
}

interface DbRecordsResponse {
  rows: Record<string, unknown>[];
  primaryKeys: string[];
  allowWrite?: boolean;
  page: PageInfo;
}

interface DbOrphanCheck {
  label?: string;
  name?: string;
  sourceTable?: string;
  targetTable?: string;
  count?: number;
  orphanCount?: number;
  status?: string;
  detail?: string;
  note?: string;
}

interface DbMigration {
  version: string;
  name: string;
}

interface DbQueryResponse {
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  durationMs: number;
}

interface DeploymentItem {
  id: string;
  url: string;
  state: string;
  target: string;
  createdAt: string;
  commitMessage: string;
}

interface EnvironmentsResponse {
  currentEnvironment: string;
  appVersion: string;
  nodeVersion: string;
  nextVersion: string;
  vercelConfigured: boolean;
  vercelError?: string | null;
  deployments: DeploymentItem[];
}

interface DevErrorEntry {
  id: string;
  correlationId: string;
  environment: string;
  severity: string;
  errorType: string;
  message: string;
  component: string;
  route: string;
  stackTrace: string;
  contextJson: Record<string, unknown> | string | null;
  occurrences: number;
  affectedRequests: number;
  status: 'open' | 'resolved' | 'ignored' | string;
  firstSeenAt: string;
  lastSeenAt: string;
}

interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  environment: string;
  correlationId: string;
  outcome: string;
  metadataJson: Record<string, unknown> | string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface PickerUserItem {
  id: string;
  schoolId: string;
  email: string | null;
  displayName: string;
  role: string;
  approvalStatus: string;
  isSuperAdmin?: boolean;
}

interface PickerStudentItem {
  id: string;
  schoolId: string;
  loginId: string;
  name: string;
  className: string;
  section: string;
  rollNo: string;
}

interface ImpersonationTarget {
  targetUserId: string;
  targetUserType: 'staff' | 'student';
  schoolId: string;
  targetName: string;
  targetRole: string;
}

export interface DeveloperControlPlaneProps {
  schoolId: string;
  currentUserEmail?: string | null;
  activeImpersonation?: ImpersonationSessionRecord | null;
  onStartImpersonation: (target: ImpersonationTarget, reason: string) => Promise<void>;
  onExitImpersonation: () => Promise<void>;
  onSwitchSchool?: (schoolId: string) => void;
  onBackToWebsite?: () => void;
  onSignOut?: () => void;
  user?: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
}

const INTEGRATIONS: { key: IntegrationKey; label: string }[] = [
  { key: 'supabase', label: 'Supabase' },
  { key: 'r2', label: 'Cloud Storage' },
  { key: 'firebase', label: 'Google Sign-In' },
  { key: 'fcm', label: 'FCM Push' },
  { key: 'resend', label: 'Resend Email' },
  { key: 'gemini', label: 'Gemini AI' },
  { key: 'vercel', label: 'Hosting Platform' },
];

const DEV_TABS: { key: DevTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'health', label: 'Overview & Health', shortLabel: 'Health', icon: Activity },
  { key: 'config', label: 'Config & Secrets', shortLabel: 'Config', icon: KeyRound },
  { key: 'database', label: 'Database', shortLabel: 'Database', icon: Database },
  { key: 'environments', label: 'Environments & Deploys', shortLabel: 'Envs', icon: Layers },
  { key: 'errors', label: 'Errors', shortLabel: 'Errors', icon: AlertOctagon },
  { key: 'impersonate', label: 'Impersonate & Users', shortLabel: 'Users', icon: UserCheck },
  { key: 'audit', label: 'Audit & Logs', shortLabel: 'Audit', icon: ScrollText },
  { key: 'performance', label: 'Performance & Diagnostics', shortLabel: 'Perf', icon: Gauge },
];

const PAGE_SIZE_OPTIONS = [15, 25, 50] as const;

function normalizePageInfo(raw: unknown, fallbackLimit: number, fallbackOffset: number, rowCount: number): PageInfo {
  if (raw && typeof raw === 'object') {
    const obj = raw as Partial<PageInfo>;
    const limit = typeof obj.limit === 'number' && obj.limit > 0 ? obj.limit : fallbackLimit;
    const offset = typeof obj.offset === 'number' && obj.offset >= 0 ? obj.offset : fallbackOffset;
    const hasMore = Boolean(obj.hasMore);
    const nextOffset =
      typeof obj.nextOffset === 'number'
        ? obj.nextOffset
        : hasMore
          ? offset + limit
          : null;
    return { limit, offset, hasMore, nextOffset };
  }
  return {
    limit: fallbackLimit,
    offset: fallbackOffset,
    hasMore: rowCount >= fallbackLimit,
    nextOffset: rowCount >= fallbackLimit ? fallbackOffset + fallbackLimit : null,
  };
}

function extractRowPk(row: Record<string, unknown>, pkCols: string[]): Record<string, unknown> {
  const cols = pkCols.length > 0 ? pkCols : ['id'];
  const pk: Record<string, unknown> = {};
  for (const col of cols) {
    if (row[col] !== undefined) {
      pk[col] = row[col];
    }
  }
  if (Object.keys(pk).length === 0) {
    if (row.id !== undefined) pk.id = row.id;
    else if (row.user_id !== undefined) pk.user_id = row.user_id;
    else if (row.key !== undefined) pk.key = row.key;
  }
  return pk;
}

function formatPkSummary(pk: Record<string, unknown>): string {
  const entries = Object.entries(pk);
  if (entries.length === 0) return '—';
  if (entries.length === 1) return `${entries[0][0]}=${String(entries[0][1])}`;
  return entries.map(([k, v]) => `${k}=${String(v)}`).join(' · ');
}

function computePercentile(values: number[], percentile: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return sorted[idx];
}

interface PaginationBarProps {
  page: PageInfo;
  rowCount: number;
  loading?: boolean;
  label?: string;
  onLimitChange: (nextLimit: number) => void;
  onPrev: () => void;
  onNext: () => void;
}

const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  rowCount,
  loading = false,
  label = 'rows',
  onLimitChange,
  onPrev,
  onNext,
}) => {
  const selectId = useId();
  const start = rowCount === 0 ? 0 : page.offset + 1;
  const end = rowCount === 0 ? 0 : page.offset + rowCount;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-[11px] tabular-nums text-slate-600">
          {rowCount === 0
            ? `No ${label} on this page`
            : `Showing ${start}–${end} ${label}${page.hasMore ? ' (more available)' : ''}`}
        </span>
        <div className="flex items-center gap-1.5">
          <label htmlFor={selectId} className="text-[11px] text-slate-500">
            Per page
          </label>
          <select
            id={selectId}
            value={page.limit}
            disabled={loading}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 disabled:opacity-60"
          >
            {PAGE_SIZE_OPTIONS.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={loading || page.offset <= 0}
          onClick={onPrev}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Previous
        </button>
        <button
          type="button"
          disabled={loading || !page.hasMore}
          onClick={onNext}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

function formatDateTime(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function envBadgeClasses(env?: string | null): string {
  const normalized = String(env || '').toLowerCase();
  if (normalized === 'production' || normalized === 'prod') {
    return 'border-rose-300 bg-rose-100 text-rose-900';
  }
  if (normalized === 'uat' || normalized === 'staging') {
    return 'border-amber-300 bg-amber-100 text-amber-950';
  }
  if (normalized === 'shared') {
    return 'border-sky-200 bg-sky-50 text-sky-900';
  }
  return 'border-slate-300 bg-slate-100 text-slate-800';
}

function envLabel(env?: string | null): string {
  const normalized = String(env || '').toLowerCase();
  if (normalized === 'production' || normalized === 'prod') return 'PRODUCTION';
  if (normalized === 'uat' || normalized === 'staging') return 'UAT';
  if (normalized === 'shared') return 'SHARED';
  if (normalized === 'development' || normalized === 'dev') return 'DEVELOPMENT';
  return normalized ? normalized.toUpperCase() : 'UNKNOWN';
}

function statusPillClasses(status?: string | null): string {
  const s = String(status || '').toLowerCase();
  if (
    s === 'healthy' ||
    s === 'ok' ||
    s === 'ready' ||
    s === 'success' ||
    s === 'resolved' ||
    s === 'active'
  ) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (
    s === 'degraded' ||
    s === 'warning' ||
    s === 'building' ||
    s === 'queued' ||
    s === 'open' ||
    s === 'partial'
  ) {
    return 'border-amber-200 bg-amber-50 text-amber-950';
  }
  if (
    s === 'unavailable' ||
    s === 'error' ||
    s === 'critical' ||
    s === 'failure' ||
    s === 'failed' ||
    s === 'denied' ||
    s === 'revoked'
  ) {
    return 'border-rose-200 bg-rose-50 text-rose-900';
  }
  return 'border-slate-200 bg-slate-100 text-slate-700';
}

function renderCellPreview(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') {
    try {
      const s = JSON.stringify(value);
      return s.length > 80 ? `${s.slice(0, 77)}...` : s;
    } catch {
      return '[Object]';
    }
  }
  const str = String(value);
  return str.length > 80 ? `${str.slice(0, 77)}...` : str;
}

function formatJsonBlock(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export const DeveloperControlPlane: React.FC<DeveloperControlPlaneProps> = ({
  schoolId,
  currentUserEmail,
  activeImpersonation,
  onStartImpersonation,
  onExitImpersonation,
  onBackToWebsite,
  onSignOut,
  user,
}) => {
  const uid = useId();
  const operatorEmail = currentUserEmail || user?.email || null;
  const [activeTab, setActiveTab] = useState<DevTab>('health');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Real session API latency recorder (in-memory only)
  const latencySeqRef = useRef(0);
  const [apiLatencies, setApiLatencies] = useState<ApiLatencyEntry[]>([]);
  const [dbPingSnapshot, setDbPingSnapshot] = useState<DbHealthSnapshot | null>(null);
  const [dbPingBusy, setDbPingBusy] = useState(false);

  // Step-Up Auth (React state / memory ONLY — never localStorage/sessionStorage!)
  const [stepUp, setStepUp] = useState<StepUpState | null>(null);
  const [stepUpModalOpen, setStepUpModalOpen] = useState(false);
  const [stepUpMethod, setStepUpMethod] = useState<'totp' | 'recent_auth'>('recent_auth');
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const pendingRetryRef = useRef<(() => Promise<void>) | null>(null);

  // Health tab
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  // Config tab
  const [configEnv, setConfigEnv] = useState<ConfigEnv>('uat');
  const [configData, setConfigData] = useState<ConfigResponse | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);
  const [configEditorOpen, setConfigEditorOpen] = useState(false);
  const [configEditorMode, setConfigEditorMode] = useState<'add' | 'rotate'>('add');
  const [cfgKey, setCfgKey] = useState('');
  const [cfgValue, setCfgValue] = useState('');
  const [cfgCategory, setCfgCategory] = useState('general');
  const [cfgIsSecret, setCfgIsSecret] = useState(true);
  const [cfgDescription, setCfgDescription] = useState('');
  const [cfgRequiresRestart, setCfgRequiresRestart] = useState(false);
  const [rollbackEntry, setRollbackEntry] = useState<ConfigEntry | null>(null);
  const [rollbackVersion, setRollbackVersion] = useState('1');
  const [deleteConfigEntry, setDeleteConfigEntry] = useState<ConfigEntry | null>(null);
  const [integrationResults, setIntegrationResults] = useState<
    Partial<Record<IntegrationKey, IntegrationTestResult>>
  >({});
  const [testingIntegration, setTestingIntegration] = useState<IntegrationKey | 'all' | null>(null);

  // Database tab
  const [dbSubTab, setDbSubTab] = useState<DbSubTab>('tables');
  const [dbTables, setDbTables] = useState<DbTableSummary[]>([]);
  const [dbTablesLoading, setDbTablesLoading] = useState(false);
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [dbSchema, setDbSchema] = useState<DbSchemaResponse | null>(null);
  const [dbSchemaLoading, setDbSchemaLoading] = useState(false);
  const [dbRecords, setDbRecords] = useState<DbRecordsResponse>({
    rows: [],
    primaryKeys: ['id'],
    allowWrite: true,
    page: DEFAULT_PAGE,
  });
  const [dbRecordsLoading, setDbRecordsLoading] = useState(false);
  const [dbSearch, setDbSearch] = useState('');
  const [dbLimit, setDbLimit] = useState(25);
  const [dbOffset, setDbOffset] = useState(0);
  const [dbOrphans, setDbOrphans] = useState<DbOrphanCheck[] | null>(null);
  const [dbMigrations, setDbMigrations] = useState<DbMigration[] | null>(null);
  const [dbChecksLoading, setDbChecksLoading] = useState(false);
  const [dbBackupBusy, setDbBackupBusy] = useState(false);
  const [dbRecordModalOpen, setDbRecordModalOpen] = useState(false);
  const [dbRecordMode, setDbRecordMode] = useState<'insert' | 'update'>('insert');
  const [dbRecordPk, setDbRecordPk] = useState<Record<string, unknown>>({});
  const [dbRecordJson, setDbRecordJson] = useState('{}');
  const [dbRecordBusy, setDbRecordBusy] = useState(false);
  const [dbDeleteTarget, setDbDeleteTarget] = useState<{
    table: string;
    pk: Record<string, unknown>;
    label: string;
  } | null>(null);
  const [dbSql, setDbSql] = useState('SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = \'public\' ORDER BY table_name LIMIT 50');
  const [dbQueryResult, setDbQueryResult] = useState<DbQueryResponse | null>(null);
  const [dbQueryLoading, setDbQueryLoading] = useState(false);

  // Environments tab
  const [envData, setEnvData] = useState<EnvironmentsResponse | null>(null);
  const [envLoading, setEnvLoading] = useState(false);

  // Errors tab
  const [errors, setErrors] = useState<DevErrorEntry[]>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const [errStatusFilter, setErrStatusFilter] = useState<'open' | 'resolved' | 'ignored' | 'all'>('open');
  const [errSeverityFilter, setErrSeverityFilter] = useState('');
  const [errEnvFilter, setErrEnvFilter] = useState('');
  const [errSearchFilter, setErrSearchFilter] = useState('');
  const [errLimit, setErrLimit] = useState(25);
  const [errOffset, setErrOffset] = useState(0);
  const [errPage, setErrPage] = useState<PageInfo>(DEFAULT_PAGE);
  const [selectedError, setSelectedError] = useState<DevErrorEntry | null>(null);
  const [testErrorBusy, setTestErrorBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Impersonate tab
  const [impSearch, setImpSearch] = useState('');
  const [impDebouncedSearch, setImpDebouncedSearch] = useState('');
  const [impLimit, setImpLimit] = useState(25);
  const [impOffset, setImpOffset] = useState(0);
  const [impPage, setImpPage] = useState<PageInfo>(DEFAULT_PAGE);
  const [impUsers, setImpUsers] = useState<PickerUserItem[]>([]);
  const [impStudents, setImpStudents] = useState<PickerStudentItem[]>([]);
  const [impSessions, setImpSessions] = useState<ImpersonationSessionRecord[]>([]);
  const [impShowEnded, setImpShowEnded] = useState(false);
  const [impLoading, setImpLoading] = useState(false);
  const [impSessionsLoading, setImpSessionsLoading] = useState(false);
  const [impTarget, setImpTarget] = useState<ImpersonationTarget | null>(null);
  const [impReason, setImpReason] = useState('');
  const [impBusy, setImpBusy] = useState(false);

  // Audit tab
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditEnvFilter, setAuditEnvFilter] = useState('');
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditSearchFilter, setAuditSearchFilter] = useState('');
  const [auditLimit, setAuditLimit] = useState(25);
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditPage, setAuditPage] = useState<PageInfo>(DEFAULT_PAGE);
  const [selectedAudit, setSelectedAudit] = useState<AuditLogEntry | null>(null);

  const isStepUpValid = useMemo(() => {
    if (!stepUp) return false;
    const exp = Date.parse(stepUp.expiresAt);
    return Number.isNaN(exp) ? true : exp > Date.now();
  }, [stepUp]);

  useEffect(() => {
    if (!stepUp) return;
    const exp = Date.parse(stepUp.expiresAt);
    if (Number.isNaN(exp)) return;
    const msLeft = exp - Date.now();
    if (msLeft <= 0) {
      setStepUp(null);
      return;
    }
    const timer = window.setTimeout(() => setStepUp(null), Math.min(msLeft, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [stepUp]);

  const buildHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
    if (stepUp && (!stepUp.expiresAt || Date.parse(stepUp.expiresAt) > Date.now())) {
      headers['x-dev-stepup-token'] = stepUp.token;
    }
    return headers;
  }, [stepUp]);

  const devFetch = useCallback(
    async (
      input: string,
      init: RequestInit = {},
      onRetryAfterStepUp?: () => Promise<void>
    ): Promise<Response> => {
      const baseHeaders = await buildHeaders();
      const mergedHeaders: Record<string, string> = {
        ...baseHeaders,
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      };
      const method = (init.method || 'GET').toUpperCase();
      const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const res = await fetch(input, {
        ...init,
        headers: mergedHeaders,
        cache: 'no-store',
      });
      const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const durationMs = Math.max(0, Math.round(endMs - startMs));
      const cleanPath = input.split('?')[0];
      latencySeqRef.current += 1;
      const entry: ApiLatencyEntry = {
        id: latencySeqRef.current,
        method,
        path: cleanPath,
        status: res.status,
        durationMs,
        ok: res.ok,
        at: new Date().toISOString(),
      };
      setApiLatencies((prev) => [entry, ...prev].slice(0, 50));

      if (res.status === 428) {
        if (onRetryAfterStepUp) {
          pendingRetryRef.current = onRetryAfterStepUp;
        }
        setStepUpMethod(health?.mfaConfigured ? 'totp' : 'recent_auth');
        setStepUpError('Step-up verification is required for this developer action.');
        setStepUpModalOpen(true);
      }
      return res;
    },
    [buildHeaders, health?.mfaConfigured]
  );

  const runDbPing = useCallback(async () => {
    setDbPingBusy(true);
    setErrorMsg(null);
    try {
      const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const res = await devFetch('/api/developer/database?action=health');
      const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) {
        throw new Error(
          typeof data?.error === 'string' ? data.error : `DB health ping failed (${res.status}).`
        );
      }
      setDbPingSnapshot({
        rttMs: Math.max(0, Math.round(endMs - startMs)),
        checkedAt: new Date().toISOString(),
        raw: data ?? {},
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Database ping failed.');
    } finally {
      setDbPingBusy(false);
    }
  }, [devFetch]);

  const openStepUpDialog = () => {
    pendingRetryRef.current = null;
    setStepUpMethod(health?.mfaConfigured ? 'totp' : 'recent_auth');
    setStepUpCode('');
    setStepUpError(null);
    setStepUpModalOpen(true);
  };

  const handleStepUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStepUpBusy(true);
    setStepUpError(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const effectiveMethod: 'totp' | 'recent_auth' = health?.mfaConfigured
        ? stepUpMethod
        : 'recent_auth';
      const res = await fetch('/api/developer/security/step-up', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          method: effectiveMethod,
          ...(effectiveMethod === 'totp' ? { code: stepUpCode.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        token?: string;
        method?: 'totp' | 'recent_auth';
        expiresAt?: string;
        mfaConfigured?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.token) {
        throw new Error(data?.error || `Step-up verification failed (${res.status}).`);
      }
      setStepUp({
        token: data.token,
        method: data.method || stepUpMethod,
        expiresAt: data.expiresAt || new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      if (typeof data.mfaConfigured === 'boolean') {
        setHealth((prev) => (prev ? { ...prev, mfaConfigured: data.mfaConfigured! } : prev));
      }
      setStepUpCode('');
      setStepUpModalOpen(false);
      setStatusMsg('Step-up authentication unlocked in memory for this session.');
      const retryFn = pendingRetryRef.current;
      pendingRetryRef.current = null;
      if (retryFn) {
        // Defer one microtask so React commits state before manual re-invocation if needed
        setTimeout(() => {
          void retryFn();
        }, 0);
      }
    } catch (err) {
      setStepUpError(err instanceof Error ? err.message : 'Unable to complete step-up verification.');
    } finally {
      setStepUpBusy(false);
    }
  };

  // --- Data Loaders ---

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/health');
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as (HealthResponse & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load platform health (${res.status}).`);
      }
      setHealth(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load health telemetry.');
    } finally {
      setHealthLoading(false);
    }
  }, [devFetch]);

  const loadConfig = useCallback(
    async (targetEnv: ConfigEnv = configEnv) => {
      setConfigLoading(true);
      setErrorMsg(null);
      try {
        const res = await devFetch(`/api/developer/config?env=${encodeURIComponent(targetEnv)}`);
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as (ConfigResponse & { error?: string }) | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Failed to load config (${res.status}).`);
        }
        setConfigData(data);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load configuration entries.');
      } finally {
        setConfigLoading(false);
      }
    },
    [configEnv, devFetch]
  );

  const loadDbTables = useCallback(async () => {
    setDbTablesLoading(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/database?action=tables');
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as {
        tables?: DbTableSummary[];
        error?: string;
      } | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to list database tables (${res.status}).`);
      }
      const list = Array.isArray(data.tables) ? data.tables : [];
      setDbTables(list);
      if (list.length > 0 && !selectedTable) {
        setSelectedTable(list[0].tableName);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch database tables.');
    } finally {
      setDbTablesLoading(false);
    }
  }, [devFetch, selectedTable]);

  const loadDbSchema = useCallback(
    async (table: string) => {
      if (!table) return;
      setDbSchemaLoading(true);
      setErrorMsg(null);
      try {
        const res = await devFetch(
          `/api/developer/database?action=schema&table=${encodeURIComponent(table)}`
        );
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as (DbSchemaResponse & { error?: string }) | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Failed to load schema for ${table} (${res.status}).`);
        }
        setDbSchema(data);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load table schema.');
      } finally {
        setDbSchemaLoading(false);
      }
    },
    [devFetch]
  );

  const loadDbRecords = useCallback(
    async (
      table: string,
      search = dbSearch,
      limit = dbLimit,
      offset = dbOffset
    ) => {
      if (!table) return;
      setDbRecordsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          action: 'records',
          table,
          limit: String(limit),
          offset: String(offset),
        });
        if (search.trim()) params.set('search', search.trim());
        const res = await devFetch(`/api/developer/database?${params.toString()}`);
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as {
          rows?: Record<string, unknown>[];
          primaryKey?: string[];
          primaryKeys?: string[];
          allowWrite?: boolean;
          page?: PageInfo;
          error?: string;
        } | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Failed to load records (${res.status}).`);
        }
        const rows = Array.isArray(data.rows) ? data.rows : [];
        const pkCols = Array.isArray(data.primaryKey)
          ? data.primaryKey
          : Array.isArray(data.primaryKeys)
            ? data.primaryKeys
            : ['id'];
        setDbRecords({
          rows,
          primaryKeys: pkCols,
          allowWrite: data.allowWrite !== false,
          page: normalizePageInfo(data.page, limit, offset, rows.length),
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load table records.');
      } finally {
        setDbRecordsLoading(false);
      }
    },
    [dbLimit, dbOffset, dbSearch, devFetch]
  );

  const loadDbChecks = useCallback(async () => {
    setDbChecksLoading(true);
    setErrorMsg(null);
    try {
      const [orphRes, migRes] = await Promise.all([
        devFetch('/api/developer/database?action=orphans'),
        devFetch('/api/developer/database?action=migrations'),
      ]);
      if (orphRes.status === 428 || migRes.status === 428) return;
      const orphData = (await orphRes.json().catch(() => null)) as {
        checks?: DbOrphanCheck[];
        error?: string;
      } | null;
      const migData = (await migRes.json().catch(() => null)) as {
        migrations?: DbMigration[];
        error?: string;
      } | null;
      if (!orphRes.ok) {
        throw new Error(orphData?.error || `Orphan check failed (${orphRes.status}).`);
      }
      if (!migRes.ok) {
        throw new Error(migData?.error || `Migrations check failed (${migRes.status}).`);
      }
      setDbOrphans(Array.isArray(orphData?.checks) ? orphData.checks : []);
      setDbMigrations(Array.isArray(migData?.migrations) ? migData.migrations : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to run database diagnostics.');
    } finally {
      setDbChecksLoading(false);
    }
  }, [devFetch]);

  const loadEnvironments = useCallback(async () => {
    setEnvLoading(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/environments');
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as (EnvironmentsResponse & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load environment info (${res.status}).`);
      }
      setEnvData(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load environment metadata.');
    } finally {
      setEnvLoading(false);
    }
  }, [devFetch]);

  const loadErrors = useCallback(
    async (limit = errLimit, offset = errOffset, search = errSearchFilter) => {
      setErrorsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          limit: String(limit),
          offset: String(offset),
        });
        if (errStatusFilter !== 'all') params.set('status', errStatusFilter);
        if (errSeverityFilter) params.set('severity', errSeverityFilter);
        if (errEnvFilter) params.set('env', errEnvFilter);
        if (search.trim()) params.set('search', search.trim());
        const res = await devFetch(`/api/developer/errors?${params.toString()}`);
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as {
          errors?: DevErrorEntry[];
          page?: PageInfo;
          error?: string;
        } | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Failed to load errors (${res.status}).`);
        }
        const list = Array.isArray(data.errors) ? data.errors : [];
        setErrors(list);
        setErrPage(normalizePageInfo(data.page, limit, offset, list.length));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load error inbox.');
      } finally {
        setErrorsLoading(false);
      }
    },
    [devFetch, errEnvFilter, errLimit, errOffset, errSearchFilter, errSeverityFilter, errStatusFilter]
  );

  const loadImpersonationUsers = useCallback(
    async (query = impDebouncedSearch, limit = impLimit, offset = impOffset) => {
      setImpLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          limit: String(limit),
          offset: String(offset),
        });
        if (query.trim()) params.set('q', query.trim());
        const usersRes = await devFetch(`/api/super-admin/users?${params.toString()}`);
        if (usersRes.status === 428) return;
        const usersData = (await usersRes.json().catch(() => null)) as {
          users?: PickerUserItem[];
          students?: PickerStudentItem[];
          page?: PageInfo;
          error?: string;
        } | null;
        if (!usersRes.ok) {
          throw new Error(usersData?.error || `Failed to search users (${usersRes.status}).`);
        }
        const uList = Array.isArray(usersData?.users) ? usersData.users : [];
        const sList = Array.isArray(usersData?.students) ? usersData.students : [];
        setImpUsers(uList);
        setImpStudents(sList);
        setImpPage(normalizePageInfo(usersData?.page, limit, offset, Math.max(uList.length, sList.length)));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load user directory.');
      } finally {
        setImpLoading(false);
      }
    },
    [devFetch, impDebouncedSearch, impLimit, impOffset]
  );

  const loadImpersonationSessions = useCallback(async () => {
    setImpSessionsLoading(true);
    try {
      const sessRes = await devFetch('/api/super-admin/impersonate?limit=20&offset=0');
      if (sessRes.status === 428) return;
      const sessData = (await sessRes.json().catch(() => null)) as {
        sessions?: ImpersonationSessionRecord[];
        error?: string;
      } | null;
      if (!sessRes.ok) {
        throw new Error(sessData?.error || `Failed to load impersonation sessions (${sessRes.status}).`);
      }
      setImpSessions(Array.isArray(sessData?.sessions) ? sessData.sessions : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load impersonation sessions.');
    } finally {
      setImpSessionsLoading(false);
    }
  }, [devFetch]);

  const loadAudit = useCallback(
    async (
      limit = auditLimit,
      offset = auditOffset,
      action = auditActionFilter,
      search = auditSearchFilter
    ) => {
      setAuditLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          limit: String(limit),
          offset: String(offset),
        });
        if (auditEnvFilter) params.set('env', auditEnvFilter);
        if (auditOutcomeFilter) params.set('outcome', auditOutcomeFilter);
        if (action.trim()) params.set('action', action.trim());
        if (search.trim()) params.set('search', search.trim());
        const res = await devFetch(`/api/developer/audit?${params.toString()}`);
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as {
          logs?: AuditLogEntry[];
          page?: PageInfo;
          error?: string;
        } | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Failed to load audit log (${res.status}).`);
        }
        const list = Array.isArray(data.logs) ? data.logs : [];
        setAuditLogs(list);
        setAuditPage(normalizePageInfo(data.page, limit, offset, list.length));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load developer audit log.');
      } finally {
        setAuditLoading(false);
      }
    },
    [auditActionFilter, auditEnvFilter, auditLimit, auditOffset, auditOutcomeFilter, auditSearchFilter, devFetch]
  );

  // Debounce Impersonation user picker search (300ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setImpDebouncedSearch(impSearch);
      setImpOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [impSearch]);

  // Initial and tab-switch loads
  useEffect(() => {
    void loadHealth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === 'health') void loadHealth();
    else if (activeTab === 'config') void loadConfig(configEnv);
    else if (activeTab === 'database') void loadDbTables();
    else if (activeTab === 'environments') void loadEnvironments();
    else if (activeTab === 'errors') void loadErrors(errLimit, errOffset, errSearchFilter);
    else if (activeTab === 'impersonate') {
      void Promise.all([
        loadImpersonationUsers(impDebouncedSearch, impLimit, impOffset),
        loadImpersonationSessions(),
      ]);
    } else if (activeTab === 'audit') {
      void loadAudit(auditLimit, auditOffset, auditActionFilter, auditSearchFilter);
    } else if (activeTab === 'performance' && !dbPingSnapshot) {
      void runDbPing();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'config') void loadConfig(configEnv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configEnv]);

  useEffect(() => {
    if (activeTab === 'database' && selectedTable) {
      void loadDbSchema(selectedTable);
      if (dbSubTab === 'records') {
        void loadDbRecords(selectedTable, dbSearch, dbLimit, dbOffset);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedTable, dbSubTab, dbLimit, dbOffset]);

  useEffect(() => {
    if (activeTab === 'database' && dbSubTab === 'checks' && !dbOrphans && !dbMigrations) {
      void loadDbChecks();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, dbSubTab]);

  useEffect(() => {
    if (activeTab === 'errors') void loadErrors(errLimit, errOffset, errSearchFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errStatusFilter, errSeverityFilter, errEnvFilter, errLimit, errOffset]);

  useEffect(() => {
    if (activeTab === 'impersonate') {
      void loadImpersonationUsers(impDebouncedSearch, impLimit, impOffset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [impDebouncedSearch, impLimit, impOffset]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAudit(auditLimit, auditOffset, auditActionFilter, auditSearchFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditEnvFilter, auditOutcomeFilter, auditLimit, auditOffset]);

  // --- Config Actions ---

  const openAddConfig = () => {
    setConfigEditorMode('add');
    setCfgKey('');
    setCfgValue('');
    setCfgCategory('general');
    setCfgIsSecret(true);
    setCfgDescription('');
    setCfgRequiresRestart(false);
    setConfigEditorOpen(true);
  };

  const openRotateConfig = (entry: ConfigEntry) => {
    setConfigEditorMode('rotate');
    setCfgKey(getConfigKey(entry));
    setCfgValue('');
    setCfgCategory(entry.category || 'general');
    setCfgIsSecret(entry.isSecret);
    setCfgDescription(entry.description || '');
    setCfgRequiresRestart(entry.requiresRestart);
    setConfigEditorOpen(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgKey.trim() || !cfgValue.trim()) {
      setErrorMsg('Both config key and value are required.');
      return;
    }
    setConfigBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch(
        '/api/developer/config',
        {
          method: 'POST',
          body: JSON.stringify({
            key: cfgKey.trim(),
            environment: configEnv,
            value: cfgValue,
            category: cfgCategory.trim() || 'general',
            isSecret: cfgIsSecret,
            description: cfgDescription.trim(),
            requiresRestart: cfgRequiresRestart,
          }),
        },
        async () => {
          setErrorMsg('Step-up unlocked. Click Save Config again to apply your change.');
        }
      );
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok) {
        throw new Error(data?.error || `Failed to save config (${res.status}).`);
      }
      setConfigEditorOpen(false);
      setCfgValue('');
      setStatusMsg(`Saved ${cfgKey.trim()} in ${envLabel(configEnv)}.`);
      await loadConfig(configEnv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save config entry.');
    } finally {
      setConfigBusy(false);
    }
  };

  const handleToggleConfig = async (entry: ConfigEntry) => {
    const entryKey = getConfigKey(entry);
    setConfigBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch(
        '/api/developer/config',
        {
          method: 'PATCH',
          body: JSON.stringify({
            key: entryKey,
            environment: entry.environment,
            action: 'toggle',
            isEnabled: !entry.isEnabled,
          }),
        },
        () => handleToggleConfig(entry)
      );
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Toggle failed (${res.status}).`);
      setStatusMsg(`${entryKey} ${!entry.isEnabled ? 'enabled' : 'disabled'}.`);
      await loadConfig(configEnv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle config entry.');
    } finally {
      setConfigBusy(false);
    }
  };

  const handleRollbackConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rollbackEntry) return;
    const entryKey = getConfigKey(rollbackEntry);
    const targetVer = Number(rollbackVersion);
    if (!Number.isInteger(targetVer) || targetVer < 1) {
      setErrorMsg('Target version must be a positive integer.');
      return;
    }
    setConfigBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/config', {
        method: 'PATCH',
        body: JSON.stringify({
          key: entryKey,
          environment: rollbackEntry.environment,
          action: 'rollback',
          targetVersion: targetVer,
        }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Rollback failed (${res.status}).`);
      setStatusMsg(`Rolled back ${entryKey} to version v${targetVer}.`);
      setRollbackEntry(null);
      await loadConfig(configEnv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rollback config entry.');
    } finally {
      setConfigBusy(false);
    }
  };

  const handleDeleteConfig = async () => {
    if (!deleteConfigEntry) return;
    const entryKey = getConfigKey(deleteConfigEntry);
    setConfigBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch(
        `/api/developer/config?key=${encodeURIComponent(entryKey)}&env=${encodeURIComponent(deleteConfigEntry.environment)}`,
        { method: 'DELETE' }
      );
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Delete failed (${res.status}).`);
      setStatusMsg(`Deleted ${entryKey} from ${envLabel(deleteConfigEntry.environment)}.`);
      setDeleteConfigEntry(null);
      await loadConfig(configEnv);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete config entry.');
    } finally {
      setConfigBusy(false);
    }
  };

  const testIntegration = async (integration: IntegrationKey) => {
    setTestingIntegration(integration);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/config/test', {
        method: 'POST',
        body: JSON.stringify({ integration }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        status?: string;
        latencyMs?: number | null;
        message?: string;
        error?: string;
      } | null;
      setIntegrationResults((prev) => ({
        ...prev,
        [integration]: {
          ok: Boolean(res.ok && data?.ok),
          status: data?.status || (res.ok ? 'ok' : `http_${res.status}`),
          latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : null,
          message: data?.message || data?.error || (res.ok ? 'Connected' : 'Connection test failed'),
          testedAt: new Date().toISOString(),
        },
      }));
    } catch (err) {
      setIntegrationResults((prev) => ({
        ...prev,
        [integration]: {
          ok: false,
          status: 'error',
          latencyMs: null,
          message: err instanceof Error ? err.message : 'Network error',
          testedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setTestingIntegration(null);
    }
  };

  const testAllIntegrations = async () => {
    setTestingIntegration('all');
    for (const item of INTEGRATIONS) {
      try {
        const res = await devFetch('/api/developer/config/test', {
          method: 'POST',
          body: JSON.stringify({ integration: item.key }),
        });
        if (res.status === 428) break;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          status?: string;
          latencyMs?: number | null;
          message?: string;
          error?: string;
        } | null;
        setIntegrationResults((prev) => ({
          ...prev,
          [item.key]: {
            ok: Boolean(res.ok && data?.ok),
            status: data?.status || (res.ok ? 'ok' : `http_${res.status}`),
            latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : null,
            message: data?.message || data?.error || (res.ok ? 'Connected' : 'Failed'),
            testedAt: new Date().toISOString(),
          },
        }));
      } catch (err) {
        setIntegrationResults((prev) => ({
          ...prev,
          [item.key]: {
            ok: false,
            status: 'error',
            latencyMs: null,
            message: err instanceof Error ? err.message : 'Network error',
            testedAt: new Date().toISOString(),
          },
        }));
      }
    }
    setTestingIntegration(null);
  };

  // --- Database Actions ---

  const handleBackupDownload = async (table: string) => {
    if (!table) return;
    setDbBackupBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch(
        `/api/developer/database?action=backup&table=${encodeURIComponent(table)}`
      );
      if (res.status === 428) return;
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errData?.error || `Backup failed (${res.status}).`);
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${table}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg(`Downloaded JSON snapshot for ${table}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setDbBackupBusy(false);
    }
  };

  const openInsertRecord = () => {
    setDbRecordMode('insert');
    setDbRecordPk({});
    setDbRecordJson('{\n  \n}');
    setDbRecordModalOpen(true);
  };

  const openEditRecord = (row: Record<string, unknown>) => {
    const pk = extractRowPk(row, dbRecords.primaryKeys);
    setDbRecordMode('update');
    setDbRecordPk(pk);
    setDbRecordJson(JSON.stringify(row, null, 2));
    setDbRecordModalOpen(true);
  };

  const handleSaveDbRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable) return;
    let parsed: Record<string, unknown>;
    try {
      const val = JSON.parse(dbRecordJson);
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        throw new Error('Record payload must be a JSON object.');
      }
      parsed = val as Record<string, unknown>;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid JSON payload.');
      return;
    }
    setDbRecordBusy(true);
    setErrorMsg(null);
    try {
      const pkEntries = Object.entries(dbRecordPk);
      const singleId = pkEntries.length === 1 ? pkEntries[0][1] : undefined;
      const res = await devFetch('/api/developer/database', {
        method: 'POST',
        body: JSON.stringify({
          action: dbRecordMode,
          table: selectedTable,
          ...(dbRecordMode === 'update'
            ? { pk: dbRecordPk, ...(singleId !== undefined ? { id: singleId } : {}) }
            : {}),
          record: parsed,
        }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Record ${dbRecordMode} failed (${res.status}).`);
      setDbRecordModalOpen(false);
      setStatusMsg(`Record ${dbRecordMode === 'insert' ? 'inserted into' : 'updated in'} ${selectedTable}.`);
      await loadDbRecords(selectedTable, dbSearch, dbLimit, dbOffset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save database record.');
    } finally {
      setDbRecordBusy(false);
    }
  };

  const handleDeleteDbRecord = async () => {
    if (!dbDeleteTarget) return;
    setDbRecordBusy(true);
    setErrorMsg(null);
    try {
      const pkEntries = Object.entries(dbDeleteTarget.pk);
      const singleId = pkEntries.length === 1 ? pkEntries[0][1] : undefined;
      const res = await devFetch('/api/developer/database', {
        method: 'POST',
        body: JSON.stringify({
          action: 'delete',
          table: dbDeleteTarget.table,
          pk: dbDeleteTarget.pk,
          ...(singleId !== undefined ? { id: singleId } : {}),
        }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Delete failed (${res.status}).`);
      setStatusMsg(`Deleted record ${dbDeleteTarget.label} from ${dbDeleteTarget.table}.`);
      setDbDeleteTarget(null);
      await loadDbRecords(dbDeleteTarget.table, dbSearch, dbLimit, dbOffset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setDbRecordBusy(false);
    }
  };

  const handleRunSql = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbSql.trim()) return;
    setDbQueryLoading(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/database/query', {
        method: 'POST',
        body: JSON.stringify({ sql: dbSql.trim(), limit: 50 }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as (DbQueryResponse & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Query execution failed (${res.status}).`);
      }
      setDbQueryResult({
        rows: Array.isArray(data.rows) ? data.rows : [],
        rowCount: Number(data.rowCount ?? 0),
        truncated: Boolean(data.truncated),
        durationMs: Number(data.durationMs ?? 0),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'SQL diagnostics query failed.');
    } finally {
      setDbQueryLoading(false);
    }
  };

  // --- Errors Actions ---

  const handleUpdateErrorStatus = async (id: string, nextStatus: 'resolved' | 'open' | 'ignored') => {
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/errors', {
        method: 'PATCH',
        body: JSON.stringify({ id, status: nextStatus }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Failed to update error status (${res.status}).`);
      setStatusMsg(`Marked error as ${nextStatus}.`);
      setSelectedError((prev) => (prev && prev.id === id ? { ...prev, status: nextStatus } : prev));
      await Promise.all([loadErrors(), loadHealth()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update error entry.');
    }
  };

  const handleLogTestError = async () => {
    setTestErrorBusy(true);
    setErrorMsg(null);
    try {
      const res = await devFetch('/api/developer/errors', {
        method: 'POST',
        body: JSON.stringify({
          action: 'test_error',
          message: `Developer Control Plane synthetic test error at ${new Date().toISOString()}`,
        }),
      });
      if (res.status === 428) return;
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error || `Test error logging failed (${res.status}).`);
      setStatusMsg('Synthetic test error logged to observability inbox.');
      await Promise.all([loadErrors(), loadHealth()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log test error.');
    } finally {
      setTestErrorBusy(false);
    }
  };

  // --- Impersonation Actions ---

  const handleConfirmImpersonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impTarget) return;
    if (impReason.trim().length < 3) {
      setErrorMsg('Please enter a short audit reason (at least 3 characters).');
      return;
    }
    setImpBusy(true);
    setErrorMsg(null);
    try {
      await onStartImpersonation(impTarget, impReason.trim());
      setImpTarget(null);
      setImpReason('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start impersonation session.');
    } finally {
      setImpBusy(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setImpBusy(true);
    setErrorMsg(null);
    try {
      if (activeImpersonation?.id === sessionId) {
        await onExitImpersonation();
      } else {
        const res = await devFetch('/api/super-admin/impersonate', {
          method: 'POST',
          body: JSON.stringify({ action: 'revoke', sessionId }),
        });
        if (res.status === 428) return;
        const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Failed to revoke session (${res.status}).`);
        }
      }
      setStatusMsg(`Revoked impersonation session ${sessionId}.`);
      await loadImpersonationSessions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke session.');
    } finally {
      setImpBusy(false);
    }
  };

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(label);
      window.setTimeout(() => setCopiedId((prev) => (prev === label ? null : prev)), 1500);
    } catch {
      setErrorMsg('Clipboard access unavailable in this browser context.');
    }
  };

  const recordColumns = useMemo(() => {
    const keys = new Set<string>();
    for (const row of dbRecords.rows.slice(0, 10)) {
      Object.keys(row).forEach((k) => keys.add(k));
    }
    return Array.from(keys);
  }, [dbRecords.rows]);

  const queryColumns = useMemo(() => {
    const rows = dbQueryResult?.rows ?? [];
    const keys = new Set<string>();
    for (const row of rows.slice(0, 10)) {
      Object.keys(row).forEach((k) => keys.add(k));
    }
    return Array.from(keys);
  }, [dbQueryResult]);

  const visibleImpSessions = useMemo(() => {
    if (impShowEnded) return impSessions;
    return impSessions.filter((s) => s.status === 'active');
  }, [impSessions, impShowEnded]);

  const perfSummary = useMemo(() => {
    const durations = apiLatencies.map((a) => a.durationMs);
    const total = apiLatencies.length;
    const avgMs = total > 0 ? Math.round(durations.reduce((s, v) => s + v, 0) / total) : null;
    const p95Ms = computePercentile(durations, 95);
    const slowest = apiLatencies.reduce<ApiLatencyEntry | null>(
      (best, item) => (!best || item.durationMs > best.durationMs ? item : best),
      null
    );
    const non428 = apiLatencies.filter((a) => a.status !== 428);
    const errorCount = non428.filter((a) => !a.ok).length;
    const errorRatePct = non428.length > 0 ? Math.round((errorCount / non428.length) * 100) : 0;
    return { total, avgMs, p95Ms, slowest, errorCount, errorRatePct };
  }, [apiLatencies]);

  const navTimings = useMemo(() => {
    if (typeof window === 'undefined' || typeof performance === 'undefined') return null;
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    if (!nav && !mem) return null;
    return {
      ttfbMs: nav ? Math.max(0, Math.round(nav.responseStart - nav.requestStart)) : null,
      domInteractiveMs: nav ? Math.max(0, Math.round(nav.domInteractive)) : null,
      domContentLoadedMs: nav ? Math.max(0, Math.round(nav.domContentLoadedEventEnd)) : null,
      loadCompleteMs: nav && nav.loadEventEnd > 0 ? Math.max(0, Math.round(nav.loadEventEnd)) : null,
      usedHeapBytes: mem ? mem.usedJSHeapSize : null,
      heapLimitBytes: mem ? mem.jsHeapSizeLimit : null,
    };
  }, [activeTab]);

  return (
    <div className="space-y-4">
      {/* Control Plane Header */}
      <header className="rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F2942] text-white shrink-0">
                <Terminal className="h-4 w-4" aria-hidden="true" />
              </div>
              <h1 className="font-display text-xl font-semibold text-[#0F2942] sm:text-2xl">
                Developer Control Plane
              </h1>
              {health?.environment && (
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider ${envBadgeClasses(health.environment)}`}
                >
                  {envLabel(health.environment)}
                </span>
              )}
              {health?.appVersion && (
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                  v{health.appVersion}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Dedicated engineering plane: runtime health, encrypted config, database, deploys, errors, impersonation, audit &amp; diagnostics
              {operatorEmail ? ` · Operator: ${operatorEmail}` : ''}
              {schoolId ? ` · Context: ${schoolId}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isStepUpValid && stepUp ? (
              <div className="flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900">
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Step-Up Unlocked ({stepUp.method === 'totp' ? 'MFA' : 'Recent Auth'}) · expires{' '}
                  {new Date(stepUp.expiresAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStepUp(null);
                    setStatusMsg('Step-up token cleared from session memory.');
                  }}
                  className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900 underline underline-offset-2 hover:bg-emerald-100 cursor-pointer"
                >
                  Lock
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={openStepUpDialog}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#0F2942] bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {health?.mfaConfigured ? 'Unlock MFA Step-Up' : 'Step-Up Verify'}
              </button>
            )}
            {onBackToWebsite && (
              <button
                type="button"
                onClick={onBackToWebsite}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                Website
              </button>
            )}
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </button>
            )}
          </div>
        </div>

        {/* Mobile Horizontal Tabs */}
        <div
          role="tablist"
          aria-label="Developer control plane sections"
          className="mt-4 flex gap-1 overflow-x-auto border-t border-slate-200 pt-3 lg:hidden"
        >
          {DEV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            const criticalBadge =
              tab.key === 'errors' && (health?.unresolvedCriticalErrors ?? 0) > 0;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`${uid}-mtab-${tab.key}`}
                aria-selected={active}
                aria-controls={`${uid}-panel-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0F2942] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F2942]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tab.shortLabel}
                {criticalBadge && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold ${
                      active ? 'bg-rose-400 text-[#0F2942]' : 'bg-rose-600 text-white'
                    }`}
                  >
                    {health?.unresolvedCriticalErrors}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Desktop Crisp Developer Sidebar */}
        <aside className="hidden lg:block lg:w-60 shrink-0 rounded-xl border border-slate-200 bg-white p-2.5 sticky top-4">
          <p className="px-2.5 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Developer Sections
          </p>
          <nav role="tablist" aria-label="Developer control plane navigation" aria-orientation="vertical" className="space-y-1">
            {DEV_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              const criticalBadge =
                tab.key === 'errors' && (health?.unresolvedCriticalErrors ?? 0) > 0;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`${uid}-tab-${tab.key}`}
                  aria-selected={active}
                  aria-controls={`${uid}-panel-${tab.key}`}
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F2942] text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F2942]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {criticalBadge && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        active ? 'bg-rose-400 text-[#0F2942]' : 'bg-rose-600 text-white'
                      }`}
                    >
                      {health?.unresolvedCriticalErrors}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {perfSummary.total > 0 && (
            <div className="mt-4 border-t border-slate-200 px-2.5 pt-3 text-[11px] text-slate-600">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Session API Telemetry
              </p>
              <div className="mt-1.5 flex items-center justify-between">
                <span>Avg / p95</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F2942]">
                  {perfSummary.avgMs ?? '—'} / {perfSummary.p95Ms ?? '—'} ms
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span>Calls</span>
                <span className="font-mono tabular-nums">{perfSummary.total}</span>
              </div>
            </div>
          )}
        </aside>

        <div className="min-w-0 flex-1 space-y-5">

      {/* Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <div className="flex items-start gap-2">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 hover:bg-rose-100 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Dismiss notice"
            className="rounded p-0.5 hover:bg-emerald-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: HEALTH ==================== */}
      {activeTab === 'health' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-health`}
          aria-labelledby={`${uid}-tab-health`}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Platform Health &amp; Telemetry</h2>
              <p className="text-xs text-slate-500">
                Live probe status across runtime dependencies
                {health?.checkedAt ? ` · Last checked ${formatDateTime(health.checkedAt)}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadHealth()}
              disabled={healthLoading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh Health
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Overall Status</p>
              <div className="mt-2 flex items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-bold uppercase ${statusPillClasses(health?.overall)}`}
                >
                  {health?.overall || (healthLoading ? 'Checking...' : 'Unknown')}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Env:{' '}
                <span
                  className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${envBadgeClasses(health?.environment)}`}
                >
                  {envLabel(health?.environment)}
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setErrStatusFilter('open');
                setErrSeverityFilter('critical');
                setActiveTab('errors');
              }}
              className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                (health?.unresolvedCriticalErrors ?? 0) > 0
                  ? 'border-rose-300 bg-rose-50 hover:border-rose-400'
                  : 'border-slate-200 bg-white hover:border-[#0F2942]'
              }`}
            >
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Unresolved Critical Errors
              </p>
              <p
                className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                  (health?.unresolvedCriticalErrors ?? 0) > 0 ? 'text-rose-800' : 'text-[#0F2942]'
                }`}
              >
                {health ? health.unresolvedCriticalErrors : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {health ? `${health.unresolvedTotalErrors} total unresolved` : 'Click to inspect inbox'}
              </p>
            </button>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Unresolved Total Errors
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0F2942]">
                {health ? health.unresolvedTotalErrors : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-500">Open observability events</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                MFA / Step-Up Security
              </p>
              <p className="mt-1.5 text-sm font-semibold text-[#0F2942]">
                {health?.mfaConfigured ? 'TOTP MFA Configured' : 'Recent-Auth Mode'}
              </p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span
                  className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                    isStepUpValid
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  {isStepUpValid ? 'UNLOCKED' : 'LOCKED'}
                </span>
                {!isStepUpValid && (
                  <button
                    type="button"
                    onClick={openStepUpDialog}
                    className="text-xs font-semibold text-[#0F2942] underline underline-offset-2 cursor-pointer"
                  >
                    Verify
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {healthLoading && !health && (
              <div className="col-span-full flex items-center justify-center rounded-lg border border-slate-200 bg-white p-8 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                Probing platform services...
              </div>
            )}
            {(health?.services ?? []).map((svc) => (
              <div
                key={svc.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Server className="h-4 w-4 shrink-0 text-[#0F2942]" aria-hidden="true" />
                    <h3 className="truncate text-sm font-semibold text-[#0F2942]">{svc.label}</h3>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(svc.status)}`}
                  >
                    {svc.status}
                  </span>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{svc.detail || '—'}</p>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                  <span className="font-mono">{svc.id}</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-700">
                    {typeof svc.latencyMs === 'number' ? `${svc.latencyMs} ms` : '—'}
                  </span>
                </div>
              </div>
            ))}
            {!healthLoading && health && health.services.length === 0 && (
              <div className="col-span-full rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                No service probes returned by <code>/api/developer/health</code>.
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 2: CONFIG ==================== */}
      {activeTab === 'config' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-config`}
          aria-labelledby={`${uid}-tab-config`}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['uat', 'production', 'shared'] as ConfigEnv[]).map((env) => {
                const active = configEnv === env;
                return (
                  <button
                    key={env}
                    type="button"
                    onClick={() => setConfigEnv(env)}
                    className={`inline-flex min-h-[34px] items-center rounded-md border px-3 py-1 text-xs font-bold uppercase tracking-wide cursor-pointer ${
                      active
                        ? env === 'production'
                          ? 'border-rose-700 bg-rose-700 text-white'
                          : env === 'uat'
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-[#0F2942] bg-[#0F2942] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {env}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadConfig(configEnv)}
                disabled={configLoading}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${configLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
              <button
                type="button"
                onClick={openAddConfig}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Config Key
              </button>
            </div>
          </div>

          {configData && configData.masterKeyPersistent === false && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-bold">Non-persistent Encryption Master Key Detected</p>
                <p className="mt-0.5">
                  Source: <span className="font-mono font-semibold">{configData.masterKeySource || 'ephemeral'}</span>.
                  Encrypted secrets written now may become unreadable after a restart or redeploy until a persistent master key environment variable is configured.
                </p>
              </div>
            </div>
          )}

          {/* Entries Table */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F2942]">
                  Encrypted Configuration Store · {envLabel(configEnv)}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Raw secret values are never transmitted to or rendered in the browser.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500">
                {configData?.entries.length ?? 0} keys
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Key &amp; Description</th>
                    <th scope="col" className="px-4 py-2.5">Source</th>
                    <th scope="col" className="px-4 py-2.5">Masked Preview</th>
                    <th scope="col" className="px-4 py-2.5">Flags</th>
                    <th scope="col" className="px-4 py-2.5">Status</th>
                    <th scope="col" className="px-4 py-2.5">Updated</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {configLoading && !configData && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading config store...
                      </td>
                    </tr>
                  )}
                  {(configData?.entries ?? []).map((entry) => {
                    const entryKey = getConfigKey(entry);
                    const isDbSource = entry.source === 'encrypted_store' || entry.source === 'database';
                    const isEnvSource = entry.source === 'env' || entry.source === 'env_only';
                    return (
                    <tr key={`${entry.environment}-${entryKey}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono font-semibold text-[#0F2942]">{entryKey}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {entry.category}
                          {entry.description ? ` · ${entry.description}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            isDbSource
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : isEnvSource
                                ? 'border-sky-200 bg-sky-50 text-sky-900'
                                : 'border-rose-200 bg-rose-50 text-rose-800'
                          }`}
                        >
                          {entry.source}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] text-slate-700">
                        {entry.maskedPreview || entry.envPreview || '—'}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap gap-1">
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                            v{entry.version}
                          </span>
                          {entry.isSecret && (
                            <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                              secret
                            </span>
                          )}
                          {entry.requiresRestart && (
                            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              restart
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            entry.isEnabled
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {entry.isEnabled ? 'enabled' : 'disabled'}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(entry.updatedAt)}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={configBusy}
                            onClick={() => openRotateConfig(entry)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Rotate
                          </button>
                          <button
                            type="button"
                            disabled={configBusy}
                            onClick={() => void handleToggleConfig(entry)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {entry.isEnabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            disabled={configBusy || entry.version <= 1}
                            onClick={() => {
                              setRollbackEntry(entry);
                              setRollbackVersion(String(Math.max(1, entry.version - 1)));
                            }}
                            title="Rollback version"
                            aria-label={`Rollback ${entryKey}`}
                            className="inline-flex items-center rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={configBusy}
                            onClick={() => setDeleteConfigEntry(entry)}
                            title="Delete key"
                            aria-label={`Delete ${entryKey}`}
                            className="inline-flex items-center rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100 disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                  })}
                  {!configLoading && (configData?.entries ?? []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No configuration keys stored for {envLabel(configEnv)}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Integration Connection Tester */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2942]">Live Integration Connection Tester</h3>
                <p className="text-[11px] text-slate-500">
                  Verifies server-side credentials and connectivity without exposing secret values.
                </p>
              </div>
              <button
                type="button"
                disabled={testingIntegration !== null}
                onClick={() => void testAllIntegrations()}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {testingIntegration === 'all' ? 'Testing All...' : 'Test All'}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {INTEGRATIONS.map((item) => {
                const res = integrationResults[item.key];
                const busy = testingIntegration === item.key || testingIntegration === 'all';
                return (
                  <div key={item.key} className="rounded-lg border border-slate-200 bg-[#F8F9FA] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F2942]">{item.label}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void testIntegration(item.key)}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                      >
                        {testingIntegration === item.key ? 'Testing...' : 'Test'}
                      </button>
                    </div>
                    {res ? (
                      <div className="mt-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              res.ok
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-rose-200 bg-rose-50 text-rose-800'
                            }`}
                          >
                            {res.ok ? 'OK' : res.status}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-slate-600">
                            {typeof res.latencyMs === 'number' ? `${res.latencyMs} ms` : '—'}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-slate-600">{res.message}</p>
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] text-slate-400">Not tested yet</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 3: DATABASE ==================== */}
      {activeTab === 'database' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-database`}
          aria-labelledby={`${uid}-tab-database`}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'tables', label: 'Tables & Schema' },
                  { key: 'records', label: 'Record Browser' },
                  { key: 'checks', label: 'Orphans & Migrations' },
                  { key: 'query', label: 'Read-Only SQL Console' },
                ] as { key: DbSubTab; label: string }[]
              ).map((sub) => (
                <button
                  key={sub.key}
                  type="button"
                  onClick={() => setDbSubTab(sub.key)}
                  className={`min-h-[32px] rounded-md border px-3 py-1 text-xs font-semibold cursor-pointer ${
                    dbSubTab === sub.key
                      ? 'border-[#0F2942] bg-[#0F2942] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadDbTables()}
              disabled={dbTablesLoading}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${dbTablesLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh Tables
            </button>
          </div>

          {dbSubTab === 'tables' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-5 overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-[#0F2942]">
                  Public Tables ({dbTables.length})
                </div>
                <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
                  {dbTablesLoading && dbTables.length === 0 && (
                    <p className="p-4 text-xs text-slate-500">Loading tables...</p>
                  )}
                  {dbTables.map((t) => {
                    const selected = selectedTable === t.tableName;
                    return (
                      <button
                        key={t.tableName}
                        type="button"
                        onClick={() => setSelectedTable(t.tableName)}
                        className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                          selected ? 'bg-[#0F2942] text-white' : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono font-semibold">{t.tableName}</p>
                          <p className={`text-[10px] ${selected ? 'text-slate-200' : 'text-slate-500'}`}>
                            ~{t.estimatedRows.toLocaleString('en-IN')} rows · {formatBytes(t.totalBytes)} · {t.columnCount} cols
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            t.rlsEnabled
                              ? selected
                                ? 'border-emerald-300 bg-emerald-400/20 text-emerald-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : selected
                                ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                                : 'border-amber-200 bg-amber-50 text-amber-900'
                          }`}
                        >
                          {t.rlsEnabled ? 'RLS ON' : 'RLS OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="font-mono text-sm font-semibold text-[#0F2942]">
                        {selectedTable || 'Select a table'}
                      </h3>
                      <p className="text-[11px] text-slate-500">Schema columns, keys, indexes &amp; constraints</p>
                    </div>
                    {selectedTable && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDbSubTab('records')}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Browse Rows
                        </button>
                        <button
                          type="button"
                          disabled={dbBackupBusy}
                          onClick={() => void handleBackupDownload(selectedTable)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#0F2942] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          {dbBackupBusy ? 'Exporting...' : 'Backup JSON'}
                        </button>
                      </div>
                    )}
                  </div>

                  {dbSchemaLoading && (
                    <p className="py-6 text-center text-xs text-slate-500">
                      <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
                      Inspecting schema...
                    </p>
                  )}

                  {!dbSchemaLoading && dbSchema && (
                    <div className="mt-3 space-y-4">
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Columns ({dbSchema.columns?.length ?? 0})
                        </p>
                        <div className="overflow-x-auto rounded border border-slate-200">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-slate-50 text-slate-600">
                              <tr>
                                <th scope="col" className="px-3 py-2">Column</th>
                                <th scope="col" className="px-3 py-2">Type</th>
                                <th scope="col" className="px-3 py-2">Nullable</th>
                                <th scope="col" className="px-3 py-2">Default</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {(dbSchema.columns ?? []).map((col, idx) => {
                                const name =
                                  col.columnName || col.column_name || col.name || `col_${idx}`;
                                const dataType =
                                  col.dataType || col.data_type || col.type || col.udtName || '—';
                                const isNullable =
                                  col.isNullable ?? col.is_nullable ?? col.nullable ?? '—';
                                const colDefault =
                                  col.columnDefault ?? col.column_default ?? col.default ?? '—';
                                const isPk = (dbSchema.primaryKeys ?? []).includes(name);
                                return (
                                  <tr key={name}>
                                    <td className="px-3 py-1.5 font-mono font-semibold text-[#0F2942]">
                                      {name}{' '}
                                      {isPk && (
                                        <span className="ml-1 rounded bg-sky-100 px-1 text-[10px] font-bold text-sky-900">
                                          PK
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-slate-700">
                                      {dataType}
                                    </td>
                                    <td className="px-3 py-1.5 text-slate-600">
                                      {String(isNullable)}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-slate-500">
                                      {colDefault}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded border border-slate-200 bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                            Primary Keys ({dbSchema.primaryKeys?.length ?? 0})
                          </p>
                          <p className="mt-1 font-mono text-xs text-[#0F2942]">
                            {(dbSchema.primaryKeys ?? []).join(', ') || 'None'}
                          </p>
                        </div>
                        <div className="rounded border border-slate-200 bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                            Foreign Keys ({dbSchema.foreignKeys?.length ?? 0})
                          </p>
                          <pre className="mt-1 max-h-28 overflow-auto font-mono text-[10px] text-slate-700">
                            {(dbSchema.foreignKeys ?? []).length > 0
                              ? formatJsonBlock(dbSchema.foreignKeys)
                              : 'None'}
                          </pre>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded border border-slate-200 bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                            Indexes ({dbSchema.indexes?.length ?? 0})
                          </p>
                          <pre className="mt-1 max-h-36 overflow-auto font-mono text-[10px] text-slate-700">
                            {(dbSchema.indexes ?? []).length > 0
                              ? formatJsonBlock(dbSchema.indexes)
                              : 'None'}
                          </pre>
                        </div>
                        <div className="rounded border border-slate-200 bg-slate-50 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                            Constraints ({dbSchema.constraints?.length ?? 0})
                          </p>
                          <pre className="mt-1 max-h-36 overflow-auto font-mono text-[10px] text-slate-700">
                            {(dbSchema.constraints ?? []).length > 0
                              ? formatJsonBlock(dbSchema.constraints)
                              : 'None'}
                          </pre>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {dbSubTab === 'records' && (
            <div className="rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`${uid}-db-table`} className="sr-only">
                    Select table
                  </label>
                  <select
                    id={`${uid}-db-table`}
                    value={selectedTable}
                    onChange={(e) => {
                      setSelectedTable(e.target.value);
                      setDbOffset(0);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  >
                    {dbTables.map((t) => (
                      <option key={t.tableName} value={t.tableName}>
                        {t.tableName}
                      </option>
                    ))}
                  </select>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setDbOffset(0);
                      void loadDbRecords(selectedTable, dbSearch, dbLimit, 0);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <label htmlFor={`${uid}-db-search`} className="sr-only">
                      Search table records
                    </label>
                    <input
                      id={`${uid}-db-search`}
                      type="text"
                      value={dbSearch}
                      onChange={(e) => setDbSearch(e.target.value)}
                      placeholder="Filter rows..."
                      className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      Search
                    </button>
                  </form>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-500">
                    PK: {dbRecords.primaryKeys.join(', ') || 'id'}
                  </span>
                  <button
                    type="button"
                    disabled={!selectedTable || dbRecords.allowWrite === false}
                    title={
                      dbRecords.allowWrite === false
                        ? 'This table is read-only from the Developer Control Plane'
                        : undefined
                    }
                    onClick={openInsertRecord}
                    className="inline-flex items-center gap-1 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Insert Row
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-2 sticky left-0 bg-slate-50">Actions</th>
                      {recordColumns.map((col) => (
                        <th key={col} scope="col" className="px-3 py-2 font-mono whitespace-nowrap">
                          {col}
                          {dbRecords.primaryKeys.includes(col) && (
                            <span className="ml-1 rounded bg-sky-100 px-1 text-[10px] font-bold text-sky-900">
                              PK
                            </span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dbRecordsLoading && (
                      <tr>
                        <td colSpan={recordColumns.length + 1} className="px-4 py-6 text-center text-slate-500">
                          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
                          Loading records...
                        </td>
                      </tr>
                    )}
                    {!dbRecordsLoading &&
                      dbRecords.rows.map((row, idx) => {
                        const rowPk = extractRowPk(row, dbRecords.primaryKeys);
                        const rowKey = Object.keys(rowPk).length > 0 ? JSON.stringify(rowPk) : String(idx);
                        const rowLabel = formatPkSummary(rowPk);
                        return (
                          <tr key={rowKey} className="hover:bg-slate-50">
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  disabled={dbRecords.allowWrite === false}
                                  title={
                                    dbRecords.allowWrite === false
                                      ? 'This table is read-only'
                                      : undefined
                                  }
                                  onClick={() => openEditRecord(row)}
                                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={dbRecords.allowWrite === false}
                                  title={
                                    dbRecords.allowWrite === false
                                      ? 'This table is read-only'
                                      : undefined
                                  }
                                  onClick={() =>
                                    setDbDeleteTarget({ table: selectedTable, pk: rowPk, label: rowLabel })
                                  }
                                  className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                            {recordColumns.map((col) => (
                              <td
                                key={col}
                                className="max-w-[240px] truncate px-3 py-1.5 font-mono text-slate-700"
                                title={typeof row[col] === 'object' ? formatJsonBlock(row[col]) : String(row[col] ?? '')}
                              >
                                {renderCellPreview(row[col])}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    {!dbRecordsLoading && dbRecords.rows.length === 0 && (
                      <tr>
                        <td colSpan={recordColumns.length + 1} className="px-4 py-8 text-center text-slate-500">
                          No matching records found in {selectedTable || 'selected table'}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={dbRecords.page}
                rowCount={dbRecords.rows.length}
                loading={dbRecordsLoading}
                label="records"
                onLimitChange={(nextLimit) => {
                  setDbLimit(nextLimit);
                  setDbOffset(0);
                }}
                onPrev={() => setDbOffset((prev) => Math.max(0, prev - dbLimit))}
                onNext={() =>
                  setDbOffset(dbRecords.page.nextOffset ?? dbOffset + dbLimit)
                }
              />
            </div>
          )}

          {dbSubTab === 'checks' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="text-sm font-semibold text-[#0F2942]">Orphan &amp; Consistency Checks</h3>
                  <button
                    type="button"
                    disabled={dbChecksLoading}
                    onClick={() => void loadDbChecks()}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${dbChecksLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Re-run Checks
                  </button>
                </div>
                <div className="mt-3 divide-y divide-slate-100">
                  {(dbOrphans ?? []).map((chk, idx) => {
                    const label = chk.label || chk.name || `Check #${idx + 1}`;
                    const count = Number(chk.orphanCount ?? chk.count ?? 0);
                    const detail =
                      chk.detail ||
                      chk.note ||
                      (chk.sourceTable && chk.targetTable
                        ? `${chk.sourceTable} → ${chk.targetTable}`
                        : chk.status || '—');
                    return (
                    <div key={label} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-[#0F2942]">{label}</p>
                        <p className="text-[11px] text-slate-500">{detail}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                          count > 0
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {count}
                      </span>
                    </div>
                  );
                  })}
                  {!dbChecksLoading && (dbOrphans ?? []).length === 0 && (
                    <p className="py-6 text-center text-xs text-slate-500">No consistency check results yet.</p>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="text-sm font-semibold text-[#0F2942]">Applied Migrations</h3>
                  <span className="font-mono text-xs text-slate-500">{dbMigrations?.length ?? 0} total</span>
                </div>
                <div className="mt-3 max-h-[420px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                      <tr>
                        <th scope="col" className="px-3 py-2">Version</th>
                        <th scope="col" className="px-3 py-2">Migration Name</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(dbMigrations ?? []).map((mig) => (
                        <tr key={mig.version}>
                          <td className="px-3 py-2 font-mono text-[11px] font-semibold text-[#0F2942]">
                            {mig.version}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{mig.name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!dbChecksLoading && (dbMigrations ?? []).length === 0 && (
                    <p className="py-6 text-center text-xs text-slate-500">No migration records returned.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {dbSubTab === 'query' && (
            <div className="space-y-4">
              <form onSubmit={handleRunSql} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label htmlFor={`${uid}-sql-input`} className="text-sm font-semibold text-[#0F2942]">
                      Read-Only SQL / EXPLAIN Diagnostics Console
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Server-enforced read-only SELECT / EXPLAIN queries only (max 50 rows returned).
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={dbQueryLoading}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {dbQueryLoading ? 'Running...' : 'Run Query'}
                  </button>
                </div>
                <textarea
                  id={`${uid}-sql-input`}
                  rows={5}
                  value={dbSql}
                  onChange={(e) => setDbSql(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/30"
                  spellCheck={false}
                />
              </form>

              {dbQueryResult && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 text-xs">
                    <span className="font-semibold text-[#0F2942]">
                      {dbQueryResult.rowCount} row{dbQueryResult.rowCount === 1 ? '' : 's'} returned
                      {dbQueryResult.truncated && (
                        <span className="ml-2 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          TRUNCATED
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-600">
                      {dbQueryResult.durationMs} ms
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-[420px]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 sticky top-0">
                        <tr>
                          {queryColumns.map((col) => (
                            <th key={col} scope="col" className="px-3 py-2 font-mono whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dbQueryResult.rows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            {queryColumns.map((col) => (
                              <td key={col} className="px-3 py-1.5 font-mono text-slate-800 whitespace-nowrap">
                                {renderCellPreview(row[col])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 4: ENVIRONMENTS ==================== */}
      {activeTab === 'environments' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-environments`}
          aria-labelledby={`${uid}-tab-environments`}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Environments &amp; Deployments</h2>
              <p className="text-xs text-slate-500">Strict separation between UAT and Production runtimes</p>
            </div>
            <button
              type="button"
              onClick={() => void loadEnvironments()}
              disabled={envLoading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${envLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div
              className={`rounded-lg border-2 p-5 ${
                String(envData?.currentEnvironment || '').toLowerCase() === 'uat'
                  ? 'border-amber-500 bg-amber-50'
                  : 'border-amber-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex rounded-md border border-amber-300 bg-amber-100 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-950">
                  UAT
                </span>
                {String(envData?.currentEnvironment || '').toLowerCase() === 'uat' && (
                  <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                    Active Runtime
                  </span>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-700">
                Pre-production verification environment. Isolated encrypted config scope, safe for synthetic error tests and diagnostics.
              </p>
            </div>

            <div
              className={`rounded-lg border-2 p-5 ${
                String(envData?.currentEnvironment || '').toLowerCase() === 'production'
                  ? 'border-rose-600 bg-rose-50'
                  : 'border-rose-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex rounded-md border border-rose-300 bg-rose-100 px-2.5 py-0.5 font-mono text-xs font-bold text-rose-900">
                  PRODUCTION
                </span>
                {String(envData?.currentEnvironment || '').toLowerCase() === 'production' && (
                  <span className="rounded-full bg-rose-700 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                    Active Runtime
                  </span>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-700">
                Live customer environment. Step-up verification and append-only auditing are strictly enforced for mutating operations.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-500">Current Environment</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#0F2942]">
                {envData ? envLabel(envData.currentEnvironment) : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-500">App Version</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#0F2942]">
                {envData?.appVersion || '—'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-500">Node.js Runtime</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#0F2942]">
                {envData?.nodeVersion || '—'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] text-slate-500">Next.js Version</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#0F2942]">
                {envData?.nextVersion || '—'}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#0F2942]">Deployment History</h3>
              </div>
              {envData && (
                <span
                  className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                    envData.vercelConfigured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  {envData.vercelConfigured ? 'API Connected' : 'Not Configured'}
                </span>
              )}
            </div>

            {envData?.vercelError && (
              <div
                role="alert"
                className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>{envData.vercelError}</span>
              </div>
            )}

            {envData && !envData.vercelConfigured ? (
              <div className="p-6 text-center text-xs text-slate-600">
                Hosting platform token not configured — add a deployment token in the Config tab to inspect deployment history.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">State</th>
                      <th scope="col" className="px-4 py-2.5">Target</th>
                      <th scope="col" className="px-4 py-2.5">Commit Message</th>
                      <th scope="col" className="px-4 py-2.5">Created</th>
                      <th scope="col" className="px-4 py-2.5">Deployment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(envData?.deployments ?? []).map((dep) => (
                      <tr key={dep.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusPillClasses(dep.state)}`}
                          >
                            {dep.state}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{dep.target || 'preview'}</td>
                        <td className="max-w-md truncate px-4 py-2.5 text-slate-700">
                          {dep.commitMessage || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                          {formatDateTime(dep.createdAt)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {dep.url ? (
                            <a
                              href={dep.url.startsWith('http') ? dep.url : `https://${dep.url}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#0F2942] underline underline-offset-2 hover:text-[#1A3D5C]"
                            >
                              {dep.id.slice(0, 10)}
                            </a>
                          ) : (
                            dep.id
                          )}
                        </td>
                      </tr>
                    ))}
                    {!envLoading && (envData?.deployments ?? []).length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          No deployments returned.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 5: ERRORS ==================== */}
      {activeTab === 'errors' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-errors`}
          aria-labelledby={`${uid}-tab-errors`}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor={`${uid}-err-status`} className="block text-[11px] font-medium text-slate-600">
                  Status
                </label>
                <select
                  id={`${uid}-err-status`}
                  value={errStatusFilter}
                  onChange={(e) => {
                    setErrStatusFilter(e.target.value as 'open' | 'resolved' | 'ignored' | 'all');
                    setErrOffset(0);
                  }}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="open">Open</option>
                  <option value="resolved">Resolved</option>
                  <option value="ignored">Ignored</option>
                  <option value="all">All</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-err-severity`} className="block text-[11px] font-medium text-slate-600">
                  Severity
                </label>
                <select
                  id={`${uid}-err-severity`}
                  value={errSeverityFilter}
                  onChange={(e) => {
                    setErrSeverityFilter(e.target.value);
                    setErrOffset(0);
                  }}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All severities</option>
                  <option value="critical">Critical</option>
                  <option value="error">Error</option>
                  <option value="warning">Warning</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-err-env`} className="block text-[11px] font-medium text-slate-600">
                  Environment
                </label>
                <select
                  id={`${uid}-err-env`}
                  value={errEnvFilter}
                  onChange={(e) => {
                    setErrEnvFilter(e.target.value);
                    setErrOffset(0);
                  }}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All environments</option>
                  <option value="uat">UAT</option>
                  <option value="production">Production</option>
                  <option value="development">Development</option>
                </select>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setErrOffset(0);
                  void loadErrors(errLimit, 0, errSearchFilter);
                }}
                className="flex items-end gap-1.5"
              >
                <div>
                  <label htmlFor={`${uid}-err-search`} className="block text-[11px] font-medium text-slate-600">
                    Search
                  </label>
                  <input
                    id={`${uid}-err-search`}
                    type="text"
                    value={errSearchFilter}
                    onChange={(e) => setErrSearchFilter(e.target.value)}
                    placeholder="Message, route, ID..."
                    className="mt-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-[34px] items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Apply
                </button>
              </form>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadErrors(errLimit, errOffset, errSearchFilter)}
                disabled={errorsLoading}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${errorsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
              <button
                type="button"
                disabled={testErrorBusy}
                onClick={() => void handleLogTestError()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                {testErrorBusy ? 'Logging...' : 'Log Test Error'}
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Severity</th>
                    <th scope="col" className="px-4 py-2.5">Error &amp; Message</th>
                    <th scope="col" className="px-4 py-2.5">Env</th>
                    <th scope="col" className="px-4 py-2.5">Source</th>
                    <th scope="col" className="px-4 py-2.5">Count</th>
                    <th scope="col" className="px-4 py-2.5">Last Seen</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {errorsLoading && errors.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading error inbox...
                      </td>
                    </tr>
                  )}
                  {errors.map((err) => (
                    <tr key={err.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(err.severity)}`}
                        >
                          {err.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top max-w-sm">
                        <p className="font-mono font-semibold text-[#0F2942]">{err.errorType}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{err.message}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${envBadgeClasses(err.environment)}`}
                        >
                          {envLabel(err.environment)}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-[11px] text-slate-600">
                        <p className="font-medium">{err.component || '—'}</p>
                        <p className="font-mono text-[10px] text-slate-500">{err.route || '—'}</p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] tabular-nums text-slate-700">
                        {err.occurrences}x
                        <p className="text-[10px] text-slate-500">{err.affectedRequests} req</p>
                      </td>
                      <td className="px-4 py-3 align-top text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(err.lastSeenAt)}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedError(err)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            Inspect
                          </button>
                          {err.status !== 'resolved' ? (
                            <button
                              type="button"
                              onClick={() => void handleUpdateErrorStatus(err.id, 'resolved')}
                              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                            >
                              Resolve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleUpdateErrorStatus(err.id, 'open')}
                              className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              Reopen
                            </button>
                          )}
                          {err.status !== 'ignored' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateErrorStatus(err.id, 'ignored')}
                              className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              Ignore
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!errorsLoading && errors.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No error records match the active filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={errPage}
              rowCount={errors.length}
              loading={errorsLoading}
              label="errors"
              onLimitChange={(nextLimit) => {
                setErrLimit(nextLimit);
                setErrOffset(0);
              }}
              onPrev={() => setErrOffset((prev) => Math.max(0, prev - errLimit))}
              onNext={() => setErrOffset(errPage.nextOffset ?? errOffset + errLimit)}
            />
          </div>
        </section>
      )}

      {/* ==================== TAB 6: IMPERSONATE ==================== */}
      {activeTab === 'impersonate' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-impersonate`}
          aria-labelledby={`${uid}-tab-impersonate`}
          className="space-y-5"
        >
          {activeImpersonation && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <p className="font-bold">Active Impersonation Session</p>
                <p className="mt-0.5">
                  Viewing as <strong>{activeImpersonation.targetUserName}</strong> ({activeImpersonation.targetUserRole}) · School{' '}
                  <span className="font-mono">{activeImpersonation.schoolId}</span>
                </p>
              </div>
              <button
                type="button"
                disabled={impBusy}
                onClick={() => void handleRevokeSession(activeImpersonation.id)}
                className="rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                Exit Active Session
              </button>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setImpDebouncedSearch(impSearch);
                setImpOffset(0);
                void loadImpersonationUsers(impSearch, impLimit, 0);
              }}
              className="flex flex-wrap items-end gap-2.5"
            >
              <div className="flex-1 min-w-[220px]">
                <label htmlFor={`${uid}-imp-search`} className="block text-[11px] font-medium text-slate-600">
                  Search User or Student to Impersonate
                </label>
                <input
                  id={`${uid}-imp-search`}
                  type="text"
                  value={impSearch}
                  onChange={(e) => setImpSearch(e.target.value)}
                  placeholder="Name, email, login ID, school ID..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={impLoading}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                {impLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-md border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase text-slate-600">
                  Staff / Portal Users ({impUsers.filter((u) => !u.isSuperAdmin).length})
                </div>
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                  {impUsers
                    .filter((u) => !u.isSuperAdmin)
                    .map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#0F2942]">{u.displayName}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {u.email || u.id} · <span className="font-mono">{u.role}</span> · {u.schoolId}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setImpTarget({
                              targetUserId: u.id,
                              targetUserType: 'staff',
                              schoolId: u.schoolId,
                              targetName: u.displayName,
                              targetRole: u.role,
                            });
                            setImpReason('');
                          }}
                          className="shrink-0 rounded border border-[#0F2942] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                        >
                          Impersonate
                        </button>
                      </div>
                    ))}
                  {!impLoading && impUsers.filter((u) => !u.isSuperAdmin).length === 0 && (
                    <p className="p-4 text-center text-xs text-slate-500">No matching staff accounts.</p>
                  )}
                </div>
              </div>

              <div className="overflow-hidden rounded-md border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase text-slate-600">
                  Students ({impStudents.length})
                </div>
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                  {impStudents.map((s) => (
                    <div key={`${s.schoolId}-${s.id}`} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#0F2942]">{s.name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          <span className="font-mono">{s.loginId}</span> · Class {s.className}
                          {s.section ? `-${s.section}` : ''} · {s.schoolId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setImpTarget({
                            targetUserId: s.id,
                            targetUserType: 'student',
                            schoolId: s.schoolId,
                            targetName: s.name,
                            targetRole: 'student',
                          });
                          setImpReason('');
                        }}
                        className="shrink-0 rounded border border-[#0F2942] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                      >
                        Impersonate
                      </button>
                    </div>
                  ))}
                  {!impLoading && impStudents.length === 0 && (
                    <p className="p-4 text-center text-xs text-slate-500">No matching student accounts.</p>
                  )}
                </div>
              </div>
            </div>
            <div className="overflow-hidden rounded-md border border-slate-200">
              <PaginationBar
                page={impPage}
                rowCount={Math.max(impUsers.length, impStudents.length)}
                loading={impLoading}
                label="accounts"
                onLimitChange={(nextLimit) => {
                  setImpLimit(nextLimit);
                  setImpOffset(0);
                }}
                onPrev={() => setImpOffset((prev) => Math.max(0, prev - impLimit))}
                onNext={() => setImpOffset(impPage.nextOffset ?? impOffset + impLimit)}
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-[#0F2942]">
                {impShowEnded ? 'All Recent Sessions' : 'Active Impersonation Sessions'} ({visibleImpSessions.length})
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={impSessionsLoading}
                  onClick={() => void loadImpersonationSessions()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${impSessionsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={impShowEnded}
                    onChange={(e) => setImpShowEnded(e.target.checked)}
                  />
                  Show ended/revoked
                </label>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Target</th>
                    <th scope="col" className="px-4 py-2.5">School</th>
                    <th scope="col" className="px-4 py-2.5">Reason</th>
                    <th scope="col" className="px-4 py-2.5">Status</th>
                    <th scope="col" className="px-4 py-2.5">Expires</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleImpSessions.map((sess) => (
                    <tr key={sess.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-[#0F2942]">{sess.targetUserName}</p>
                        <p className="font-mono text-[10px] text-slate-500">{sess.targetUserRole}</p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{sess.schoolId}</td>
                      <td className="max-w-xs truncate px-4 py-2.5 text-slate-600">{sess.reason}</td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(sess.status)}`}>
                          {sess.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(sess.expiresAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {sess.status === 'active' ? (
                          <button
                            type="button"
                            disabled={impBusy}
                            onClick={() => void handleRevokeSession(sess.id)}
                            className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {visibleImpSessions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No {impShowEnded ? '' : 'active '}impersonation sessions.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 7: AUDIT ==================== */}
      {activeTab === 'audit' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-audit`}
          aria-labelledby={`${uid}-tab-audit`}
          className="space-y-4"
        >
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F2942]" aria-hidden="true" />
            <span>
              Tamper-resistant append-only developer audit log — entries are immutable and cannot be edited or deleted.
            </span>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor={`${uid}-audit-env`} className="block text-[11px] font-medium text-slate-600">
                  Environment
                </label>
                <select
                  id={`${uid}-audit-env`}
                  value={auditEnvFilter}
                  onChange={(e) => {
                    setAuditEnvFilter(e.target.value);
                    setAuditOffset(0);
                  }}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All</option>
                  <option value="uat">UAT</option>
                  <option value="production">Production</option>
                  <option value="shared">Shared</option>
                  <option value="development">Development</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-audit-outcome`} className="block text-[11px] font-medium text-slate-600">
                  Outcome
                </label>
                <select
                  id={`${uid}-audit-outcome`}
                  value={auditOutcomeFilter}
                  onChange={(e) => {
                    setAuditOutcomeFilter(e.target.value);
                    setAuditOffset(0);
                  }}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All</option>
                  <option value="success">Success</option>
                  <option value="failure">Failure</option>
                  <option value="denied">Denied</option>
                </select>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAuditOffset(0);
                  void loadAudit(auditLimit, 0, auditActionFilter, auditSearchFilter);
                }}
                className="flex flex-wrap items-end gap-2"
              >
                <div>
                  <label htmlFor={`${uid}-audit-action`} className="block text-[11px] font-medium text-slate-600">
                    Action Filter
                  </label>
                  <input
                    id={`${uid}-audit-action`}
                    type="text"
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    placeholder="config.update, db.query..."
                    className="mt-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-audit-search`} className="block text-[11px] font-medium text-slate-600">
                    Search
                  </label>
                  <input
                    id={`${uid}-audit-search`}
                    type="text"
                    value={auditSearchFilter}
                    onChange={(e) => setAuditSearchFilter(e.target.value)}
                    placeholder="Actor, target, correlation..."
                    className="mt-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-[34px] items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Apply
                </button>
              </form>
            </div>
            <button
              type="button"
              onClick={() => void loadAudit(auditLimit, auditOffset, auditActionFilter, auditSearchFilter)}
              disabled={auditLoading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Timestamp</th>
                    <th scope="col" className="px-4 py-2.5">Actor</th>
                    <th scope="col" className="px-4 py-2.5">Action</th>
                    <th scope="col" className="px-4 py-2.5">Target</th>
                    <th scope="col" className="px-4 py-2.5">Env</th>
                    <th scope="col" className="px-4 py-2.5">Outcome</th>
                    <th scope="col" className="px-4 py-2.5">Correlation / IP</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Meta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLoading && auditLogs.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading audit entries...
                      </td>
                    </tr>
                  )}
                  {auditLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-800">
                        {entry.actorEmail || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-[#0F2942]">
                        {entry.action}
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-700">
                        <span className="text-slate-500">{entry.targetType}:</span>{' '}
                        <span className="font-mono">{entry.targetId || '—'}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${envBadgeClasses(entry.environment)}`}>
                          {envLabel(entry.environment)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(entry.outcome)}`}>
                          {entry.outcome}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[10px] text-slate-500">
                        <p>{entry.correlationId || '—'}</p>
                        <p>{entry.ipAddress || '—'}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedAudit(entry)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!auditLoading && auditLogs.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No audit entries match the active filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={auditPage}
              rowCount={auditLogs.length}
              loading={auditLoading}
              label="audit logs"
              onLimitChange={(nextLimit) => {
                setAuditLimit(nextLimit);
                setAuditOffset(0);
              }}
              onPrev={() => setAuditOffset((prev) => Math.max(0, prev - auditLimit))}
              onNext={() => setAuditOffset(auditPage.nextOffset ?? auditOffset + auditLimit)}
            />
          </div>
        </section>
      )}

      {/* ==================== TAB 8: PERFORMANCE & DIAGNOSTICS ==================== */}
      {activeTab === 'performance' && (
        <section
          role="tabpanel"
          id={`${uid}-panel-performance`}
          aria-labelledby={`${uid}-tab-performance`}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Performance &amp; Diagnostics</h2>
              <p className="text-xs text-slate-500">
                Real measured timings captured in this browser session — no synthetic charts or placeholders.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={dbPingBusy}
                onClick={() => void runDbPing()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <Activity className={`h-3.5 w-3.5 ${dbPingBusy ? 'animate-pulse' : ''}`} aria-hidden="true" />
                {dbPingBusy ? 'Pinging DB...' : 'Run DB Ping'}
              </button>
              <a
                href="https://web.dev/articles/vitals"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Web Vitals Docs
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Live Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                API Latency (Avg / p95)
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2942]">
                {perfSummary.avgMs !== null ? `${perfSummary.avgMs} ms` : '—'}
                <span className="ml-1.5 text-sm font-normal text-slate-500">
                  / {perfSummary.p95Ms !== null ? `${perfSummary.p95Ms} ms` : '—'}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {perfSummary.total} recorded request{perfSummary.total === 1 ? '' : 's'} · {perfSummary.errorRatePct}% error rate
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Database Ping RTT
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2942]">
                {dbPingSnapshot ? `${dbPingSnapshot.rttMs} ms` : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {dbPingSnapshot
                  ? `Checked ${formatDateTime(dbPingSnapshot.checkedAt)}`
                  : 'Click Run DB Ping to measure'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setErrStatusFilter('open');
                setErrOffset(0);
                setActiveTab('errors');
              }}
              className="rounded-lg border border-slate-200 bg-white p-4 text-left hover:border-[#0F2942] cursor-pointer"
            >
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Unresolved Errors
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2942]">
                {health ? `${health.unresolvedTotalErrors}` : '—'}
                {health && health.unresolvedCriticalErrors > 0 && (
                  <span className="ml-2 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                    {health.unresolvedCriticalErrors} critical
                  </span>
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Open inbox snapshot</p>
            </button>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Slowest Endpoint (Session)
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2942]">
                {perfSummary.slowest ? `${perfSummary.slowest.durationMs} ms` : '—'}
              </p>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
                {perfSummary.slowest ? `${perfSummary.slowest.method} ${perfSummary.slowest.path}` : 'No calls yet'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Browser Navigation Timing */}
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-[#0F2942]">Browser Navigation Timings</h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Values reported directly by <code className="font-mono">performance.getEntriesByType(&apos;navigation&apos;)</code>.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] uppercase text-slate-500">TTFB</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                    {navTimings?.ttfbMs !== null && navTimings?.ttfbMs !== undefined ? `${navTimings.ttfbMs} ms` : '—'}
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] uppercase text-slate-500">DOM Interactive</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                    {navTimings?.domInteractiveMs !== null && navTimings?.domInteractiveMs !== undefined ? `${navTimings.domInteractiveMs} ms` : '—'}
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] uppercase text-slate-500">DOM Content Loaded</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                    {navTimings?.domContentLoadedMs !== null && navTimings?.domContentLoadedMs !== undefined ? `${navTimings.domContentLoadedMs} ms` : '—'}
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] uppercase text-slate-500">JS Heap Used</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2942]">
                    {navTimings?.usedHeapBytes !== null && navTimings?.usedHeapBytes !== undefined
                      ? formatBytes(navTimings.usedHeapBytes)
                      : 'Unavailable'}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-[11px]">
                <a
                  href="https://pagespeed.web.dev/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0F2942] underline underline-offset-2"
                >
                  Open PageSpeed Insights
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <a
                  href="https://web.dev/articles/lcp"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0F2942] underline underline-offset-2"
                >
                  LCP / INP / CLS Guide
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* DB Health Raw Snapshot */}
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-[#0F2942]">Database Health Probe Payload</h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Output from <code className="font-mono">GET /api/developer/database?action=health</code>.
              </p>
              <pre className="mt-3 max-h-48 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {dbPingSnapshot ? formatJsonBlock(dbPingSnapshot.raw) : 'No DB ping executed yet.'}
              </pre>
            </div>
          </div>

          {/* Live Recorded API Calls Table */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2942]">
                  Recent Measured API Requests ({apiLatencies.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Last 50 real fetch calls executed through this Developer Control Plane session.
                </p>
              </div>
              <button
                type="button"
                disabled={apiLatencies.length === 0}
                onClick={() => setApiLatencies([])}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Clear Log
              </button>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600 sticky top-0">
                  <tr>
                    <th scope="col" className="px-4 py-2">Time</th>
                    <th scope="col" className="px-4 py-2">Method</th>
                    <th scope="col" className="px-4 py-2">Endpoint</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                    <th scope="col" className="px-4 py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {apiLatencies.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2 text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(item.at).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] font-semibold text-[#0F2942]">
                        {item.method}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-700">
                        {item.path}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            item.ok
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : item.status === 428
                                ? 'border-amber-200 bg-amber-50 text-amber-900'
                                : 'border-rose-200 bg-rose-50 text-rose-800'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-800">
                        {item.durationMs} ms
                      </td>
                    </tr>
                  ))}
                  {apiLatencies.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        No API calls recorded yet in this session.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
        </div>
      </div>

      {/* ==================== MODALS ==================== */}

      {/* Step-Up Auth Dialog */}
      <ModalDialog
        open={stepUpModalOpen}
        onClose={() => setStepUpModalOpen(false)}
        title="Developer Step-Up Authentication"
        showCloseButton
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleStepUpSubmit} className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            Sensitive developer operations require a short-lived step-up token stored strictly in session memory (never persisted to browser storage).
          </p>
          {stepUpError && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
              {stepUpError}
            </div>
          )}
          <div className="space-y-2">
            <label htmlFor={`${uid}-stepup-method`} className="block text-xs font-semibold text-[#0F2942]">
              Verification Method
            </label>
            <select
              id={`${uid}-stepup-method`}
              value={health?.mfaConfigured ? stepUpMethod : 'recent_auth'}
              onChange={(e) => setStepUpMethod(e.target.value as 'totp' | 'recent_auth')}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {health?.mfaConfigured && (
                <option value="totp">Authenticator TOTP Code (MFA)</option>
              )}
              <option value="recent_auth">Recent Authenticated Session</option>
            </select>
            {!health?.mfaConfigured && (
              <p className="text-[11px] text-slate-500">
                TOTP MFA is not configured on this server; using recent authenticated session verification.
              </p>
            )}
          </div>
          {health?.mfaConfigured && stepUpMethod === 'totp' && (
            <div>
              <label htmlFor={`${uid}-stepup-code`} className="block text-xs font-semibold text-[#0F2942]">
                6-Digit TOTP Code
              </label>
              <input
                id={`${uid}-stepup-code`}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={stepUpCode}
                onChange={(e) => setStepUpCode(e.target.value)}
                placeholder="123456"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStepUpModalOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={stepUpBusy}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
              {stepUpBusy ? 'Verifying...' : 'Verify & Unlock'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Add / Rotate Config Modal */}
      <ModalDialog
        open={configEditorOpen}
        onClose={() => setConfigEditorOpen(false)}
        title={configEditorMode === 'add' ? `Add Config Key (${envLabel(configEnv)})` : `Rotate ${cfgKey}`}
        showCloseButton
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveConfig} className="space-y-3.5">
          <div>
            <label htmlFor={`${uid}-cfg-key`} className="block text-xs font-semibold text-[#0F2942]">
              Key Name
            </label>
            <input
              id={`${uid}-cfg-key`}
              type="text"
              required
              readOnly={configEditorMode === 'rotate'}
              value={cfgKey}
              onChange={(e) => setCfgKey(e.target.value)}
              placeholder="RESEND_API_KEY"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs read-only:bg-slate-100"
            />
          </div>
          <div>
            <label htmlFor={`${uid}-cfg-val`} className="block text-xs font-semibold text-[#0F2942]">
              {configEditorMode === 'rotate' ? 'New Secret / Value' : 'Value'}
            </label>
            <input
              id={`${uid}-cfg-val`}
              type={cfgIsSecret ? 'password' : 'text'}
              required
              autoComplete="new-password"
              value={cfgValue}
              onChange={(e) => setCfgValue(e.target.value)}
              placeholder="Enter new value (encrypted server-side)"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-cfg-cat`} className="block text-xs font-semibold text-[#0F2942]">
                Category
              </label>
              <input
                id={`${uid}-cfg-cat`}
                type="text"
                value={cfgCategory}
                onChange={(e) => setCfgCategory(e.target.value)}
                placeholder="email, storage, auth..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-cfg-desc`} className="block text-xs font-semibold text-[#0F2942]">
                Description
              </label>
              <input
                id={`${uid}-cfg-desc`}
                type="text"
                value={cfgDescription}
                onChange={(e) => setCfgDescription(e.target.value)}
                placeholder="Optional engineering note"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgIsSecret}
                onChange={(e) => setCfgIsSecret(e.target.checked)}
              />
              Mark as secret (mask preview)
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgRequiresRestart}
                onChange={(e) => setCfgRequiresRestart(e.target.checked)}
              />
              Requires restart
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfigEditorOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={configBusy}
              className="rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              {configBusy ? 'Saving...' : 'Save Config'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Rollback Config Modal */}
      <ModalDialog
        open={Boolean(rollbackEntry)}
        onClose={() => setRollbackEntry(null)}
        title={`Rollback ${rollbackEntry ? getConfigKey(rollbackEntry) : ''}`}
        showCloseButton
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleRollbackConfig} className="space-y-4">
          <p className="text-xs text-slate-600">
            Current version: <strong className="font-mono">v{rollbackEntry?.version}</strong>. Enter an earlier version number to restore.
          </p>
          <div>
            <label htmlFor={`${uid}-rollback-ver`} className="block text-xs font-semibold text-[#0F2942]">
              Target Version
            </label>
            <PremiumNumberInput
              id={`${uid}-rollback-ver`}
              min={1}
              max={Math.max(1, (rollbackEntry?.version ?? 2) - 1)}
              required
              value={rollbackVersion}
              onChange={(e) => setRollbackVersion(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRollbackEntry(null)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={configBusy}
              className="rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              {configBusy ? 'Rolling back...' : 'Rollback'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Config Confirm Modal */}
      <ModalDialog
        open={Boolean(deleteConfigEntry)}
        onClose={() => setDeleteConfigEntry(null)}
        title="Confirm Config Deletion"
        showCloseButton
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-700">
            Delete config key <strong className="font-mono text-[#0F2942]">{deleteConfigEntry ? getConfigKey(deleteConfigEntry) : ''}</strong> from{' '}
            <strong>{envLabel(deleteConfigEntry?.environment)}</strong>? This action is recorded in the developer audit log.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteConfigEntry(null)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={configBusy}
              onClick={() => void handleDeleteConfig()}
              className="rounded-md bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
            >
              {configBusy ? 'Deleting...' : 'Delete Key'}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* DB Insert / Edit Modal */}
      <ModalDialog
        open={dbRecordModalOpen}
        onClose={() => setDbRecordModalOpen(false)}
        title={`${dbRecordMode === 'insert' ? 'Insert' : 'Update'} Record · ${selectedTable}`}
        showCloseButton
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveDbRecord} className="space-y-3.5">
          {dbRecordMode === 'update' && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[11px] font-semibold text-[#0F2942]">
                Primary Key ({dbRecords.primaryKeys.join(', ')})
              </p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-slate-700">
                {formatPkSummary(dbRecordPk)}
              </p>
            </div>
          )}
          <div>
            <label htmlFor={`${uid}-db-rec-json`} className="block text-xs font-semibold text-[#0F2942]">
              JSON Record Payload
            </label>
            <textarea
              id={`${uid}-db-rec-json`}
              rows={12}
              required
              value={dbRecordJson}
              onChange={(e) => setDbRecordJson(e.target.value)}
              spellCheck={false}
              className="mt-1 w-full rounded-md border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDbRecordModalOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={dbRecordBusy}
              className="rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              {dbRecordBusy ? 'Saving...' : dbRecordMode === 'insert' ? 'Insert Record' : 'Save Update'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* DB Delete Confirmation Modal */}
      <ModalDialog
        open={Boolean(dbDeleteTarget)}
        onClose={() => setDbDeleteTarget(null)}
        title="Confirm Record Deletion"
        showCloseButton
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-700">
            Permanently delete record <strong className="break-all font-mono text-rose-800">{dbDeleteTarget?.label}</strong> from table{' '}
            <strong className="font-mono text-[#0F2942]">{dbDeleteTarget?.table}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDbDeleteTarget(null)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={dbRecordBusy}
              onClick={() => void handleDeleteDbRecord()}
              className="rounded-md bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
            >
              {dbRecordBusy ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Error Detail Drawer / Modal */}
      <ModalDialog
        open={Boolean(selectedError)}
        onClose={() => setSelectedError(null)}
        title={selectedError?.errorType || 'Error Detail'}
        showCloseButton
        maxWidthClass="max-w-2xl"
      >
        {selectedError && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(selectedError.severity)}`}>
                {selectedError.severity}
              </span>
              <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${envBadgeClasses(selectedError.environment)}`}>
                {envLabel(selectedError.environment)}
              </span>
              <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(selectedError.status)}`}>
                {selectedError.status}
              </span>
              <span className="font-mono text-[11px] text-slate-600">
                {selectedError.occurrences} occurrences · {selectedError.affectedRequests} affected req
              </span>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <p className="font-medium text-slate-900">{selectedError.message}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                <span>Component: <strong className="font-mono">{selectedError.component || '—'}</strong></span>
                <span>Route: <strong className="font-mono">{selectedError.route || '—'}</strong></span>
                <span>First: {formatDateTime(selectedError.firstSeenAt)}</span>
                <span>Last: {formatDateTime(selectedError.lastSeenAt)}</span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-[11px] text-slate-500">Correlation ID:</span>
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#0F2942] border border-slate-200">
                  {selectedError.correlationId || '—'}
                </code>
                {selectedError.correlationId && (
                  <button
                    type="button"
                    onClick={() => void copyText('corr', selectedError.correlationId)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedId === 'corr' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Stack Trace
              </p>
              <pre className="max-h-52 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                {selectedError.stackTrace || 'No stack trace captured.'}
              </pre>
            </div>

            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Redacted Context
              </p>
              <pre className="max-h-40 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
                {formatJsonBlock(selectedError.contextJson) || '{}'}
              </pre>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
              {selectedError.status !== 'resolved' ? (
                <button
                  type="button"
                  onClick={() => void handleUpdateErrorStatus(selectedError.id, 'resolved')}
                  className="rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Mark Resolved
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleUpdateErrorStatus(selectedError.id, 'open')}
                  className="rounded-md bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  Reopen
                </button>
              )}
              {selectedError.status !== 'ignored' && (
                <button
                  type="button"
                  onClick={() => void handleUpdateErrorStatus(selectedError.id, 'ignored')}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Ignore
                </button>
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Start Impersonation Modal */}
      <ModalDialog
        open={Boolean(impTarget)}
        onClose={() => setImpTarget(null)}
        title="Start Audited Impersonation Session"
        showCloseButton
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmImpersonation} className="space-y-4 text-xs">
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950">
            <p>
              Target: <strong>{impTarget?.targetName}</strong> ({impTarget?.targetRole})
            </p>
            <p className="mt-0.5 font-mono text-[11px]">
              {impTarget?.targetUserType} · {impTarget?.schoolId} · {impTarget?.targetUserId}
            </p>
          </div>
          <div>
            <label htmlFor={`${uid}-imp-reason`} className="block text-xs font-semibold text-[#0F2942]">
              Required Audit Reason
            </label>
            <textarea
              id={`${uid}-imp-reason`}
              rows={3}
              required
              minLength={3}
              value={impReason}
              onChange={(e) => setImpReason(e.target.value)}
              placeholder="e.g. Investigating reported fee receipt rendering bug (ticket #142)"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImpTarget(null)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={impBusy}
              className="rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              {impBusy ? 'Starting...' : 'Start Impersonation'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Audit Metadata Modal */}
      <ModalDialog
        open={Boolean(selectedAudit)}
        onClose={() => setSelectedAudit(null)}
        title={`Audit Entry · ${selectedAudit?.action ?? ''}`}
        showCloseButton
        maxWidthClass="max-w-lg"
      >
        {selectedAudit && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-[11px]">
              <div><span className="text-slate-500">Actor:</span> <strong className="font-mono">{selectedAudit.actorEmail}</strong></div>
              <div><span className="text-slate-500">Outcome:</span> <strong>{selectedAudit.outcome}</strong></div>
              <div><span className="text-slate-500">Target:</span> <strong className="font-mono">{selectedAudit.targetType}:{selectedAudit.targetId}</strong></div>
              <div><span className="text-slate-500">IP:</span> <strong className="font-mono">{selectedAudit.ipAddress || '—'}</strong></div>
              <div className="col-span-2"><span className="text-slate-500">Correlation ID:</span> <strong className="font-mono">{selectedAudit.correlationId || '—'}</strong></div>
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Metadata JSON
              </p>
              <pre className="max-h-60 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {formatJsonBlock(selectedAudit.metadataJson) || '{}'}
              </pre>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
