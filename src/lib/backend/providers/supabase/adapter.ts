'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import { getSupabaseBrowserClient } from './client';
import type {
  AllocatedStudentId,
  AppUser,
  AuditLogInput,
  BackendAdapter,
  SaveAdmissionResult,
  UserActivityInput,
} from '../../types';
import type {
  AdmissionRecord,
  ErpCollectionKey,
  ErpSnapshot,
  PublicContentItem,
  SchoolSettings,
} from '@/types/erp';
import { INITIAL_SETTINGS } from '@/lib/seedData';
import { formatEnrollmentStudentId } from '@/lib/erpHelpers';
import { mirrorActivityToServer, mirrorUserProfileToServer } from '@/lib/db/sync';

const BOOTSTRAPPED_ADMIN_EMAIL = 'Govindtiwari1998@gmail.com';

function mapSupabaseRole(raw?: string, email?: string | null, emailVerified?: boolean): AppUser['role'] {
  const value = (raw ?? '').toLowerCase();
  if (value === 'owner') return 'owner';
  if (value === 'admin') return 'admin';
  if (value === 'executive') return 'executive';
  if (value === 'staff') return 'staff';
  if (value === 'office_staff') return 'office_staff';
  if (value === 'teacher') return 'teacher';
  if (value === 'parent') return 'parent';
  if (value === 'student_parent') return 'student_parent';
  if (value === 'visitor') return 'visitor';
  if (email && emailVerified && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return 'owner';
  }
  return 'visitor';
}

export class SupabaseBackendAdapter implements BackendAdapter {
  private activeSchoolId?: string;

  private get usePostgresApi() {
    return Boolean(getPublicEnvironment().usePostgresApi);
  }

  get kind() {
    return this.usePostgresApi ? ('aws' as const) : ('supabase' as const);
  }

  get displayName() {
    return this.usePostgresApi
      ? 'AWS PostgreSQL + Firebase Auth (Production)'
      : 'Supabase (PostgreSQL + Auth + Storage — UAT)';
  }

  private get backendLabel() {
    return this.usePostgresApi ? 'PostgreSQL' : 'Supabase';
  }

  setActiveSchoolId(schoolId: string): void {
    const next = schoolId.trim() || undefined;
    if (next !== this.activeSchoolId) {
      this.activeSchoolId = next;
      this.invalidateSnapshotCache();
    }
  }

  invalidateSnapshotCache(): void {
    this.snapshotEtag = null;
    this.snapshotCache = null;
  }

  private get schoolId() {
    return this.activeSchoolId || getPublicEnvironment().schoolId;
  }

  private get useFirebaseAuth() {
    const env = getPublicEnvironment();
    return Boolean(env.usePostgresApi) || (env.appEnv !== 'production' && env.authProvider !== 'supabase');
  }

  async getCurrentUser(): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
      const { getFirebaseCurrentUser } = await import('../firebase/auth');
      return getFirebaseCurrentUser();
    }
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const u = data.user;
    return {
      id: u.id,
      email: u.email ?? null,
      displayName: (u.user_metadata?.full_name as string) || u.email || 'UAT User',
      emailVerified: Boolean(u.email_confirmed_at),
      role: mapSupabaseRole(
        (u.app_metadata?.role as string) || (u.user_metadata?.role as string),
        u.email ?? null,
        Boolean(u.email_confirmed_at)
      ),
      provider: 'supabase',
    };
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    if (this.useFirebaseAuth) {
      let active = true;
      let unsubscribe: (() => void) | undefined;
      void import('../firebase/auth').then(({ onFirebaseAuthChange }) => {
        if (!active) return;
        unsubscribe = onFirebaseAuthChange(callback);
      });
      return () => {
        active = false;
        unsubscribe?.();
      };
    }
    const supabase = getSupabaseBrowserClient();
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user;
      if (!u) {
        callback(null);
        return;
      }
      callback({
        id: u.id,
        email: u.email ?? null,
        displayName: (u.user_metadata?.full_name as string) || u.email || 'UAT User',
        emailVerified: Boolean(u.email_confirmed_at),
        role: mapSupabaseRole(
          (u.app_metadata?.role as string) || (u.user_metadata?.role as string),
          u.email ?? null,
          Boolean(u.email_confirmed_at)
        ),
        provider: 'supabase',
      });
    });
    return () => data.subscription.unsubscribe();
  }

  async signIn(email?: string, password?: string): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
      const { signInWithFirebaseGoogle } = await import('../firebase/auth');
      return signInWithFirebaseGoogle();
    }
    const supabase = getSupabaseBrowserClient();
    if (email && password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      const u = data.user;
      return {
        id: u.id,
        email: u.email ?? null,
        displayName: (u.user_metadata?.full_name as string) || u.email || 'UAT User',
        emailVerified: Boolean(u.email_confirmed_at),
        role: mapSupabaseRole(
          (u.app_metadata?.role as string) || (u.user_metadata?.role as string),
          u.email ?? null,
          Boolean(u.email_confirmed_at)
        ),
        provider: 'supabase',
      };
    }

    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        queryParams: { prompt: 'select_account' },
        skipBrowserRedirect: isInIframe,
      },
    });
    if (error) {
      throw new Error(
        `Supabase Google OAuth failed: ${error.message}. Verify Google provider is enabled and this URL is in Supabase Redirect URLs.`
      );
    }
    if (isInIframe && data?.url) {
      const popup = window.open(data.url, 'supabase_google_oauth', 'width=520,height=640,noopener,noreferrer');
      if (!popup) {
        throw new Error('Popup blocked. Allow popups for this site or open the app in a standalone tab to sign in with Google.');
      }
    }
    return null;
  }

  async signOut(): Promise<void> {
    if (this.useFirebaseAuth) {
      const { signOutFromFirebase } = await import('../firebase/auth');
      return signOutFromFirebase();
    }
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
  }

  async loadSchoolSettings(): Promise<SchoolSettings> {
    if (this.useFirebaseAuth) {
      try {
        const { getFirebaseAuthHeaders } = await import('../firebase/auth');
        const headers = await getFirebaseAuthHeaders().catch(
          () => ({ 'Content-Type': 'application/json' }) as Record<string, string>
        );
        const res = await fetch(
          `/api/uat/erp?collection=settings&schoolId=${encodeURIComponent(this.schoolId)}`,
          { headers, cache: 'no-store' }
        );
        if (res.ok) {
          const data = (await res.json()) as { settings?: SchoolSettings };
          if (data.settings) return data.settings;
        }
      } catch {
        // fall through to browser client or default seed
      }
      return { ...INITIAL_SETTINGS, schoolId: this.schoolId };
    }
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase
      .from('school_settings')
      .select('*')
      .eq('school_id', this.schoolId)
      .maybeSingle();

    if (error || !data) {
      return { ...INITIAL_SETTINGS, schoolId: this.schoolId };
    }
    return {
      schoolId: String(data.school_id ?? this.schoolId),
      schoolName: String(data.school_name ?? INITIAL_SETTINGS.schoolName),
      dbProvider: (data.db_provider as SchoolSettings['dbProvider']) || 'postgres-rest',
      r2BucketName: String(data.storage_bucket ?? INITIAL_SETTINGS.r2BucketName),
      r2PublicBaseUrl: String(data.storage_public_base_url ?? INITIAL_SETTINGS.r2PublicBaseUrl),
      cutoffTime: String(data.cutoff_time ?? INITIAL_SETTINGS.cutoffTime),
      schoolGstin: String(data.school_gstin ?? INITIAL_SETTINGS.schoolGstin),
      studentIdPrefix: String(data.student_id_prefix ?? INITIAL_SETTINGS.studentIdPrefix),
      studentIdNextSeq: Number(data.student_id_next_seq ?? INITIAL_SETTINGS.studentIdNextSeq),
      studentIdPadding: Number(data.student_id_padding ?? INITIAL_SETTINGS.studentIdPadding),
      studentIdSuffix: String(data.student_id_suffix ?? INITIAL_SETTINGS.studentIdSuffix),
    };
  }

  private snapshotEtag: string | null = null;
  private snapshotCache: ErpSnapshot | null = null;

  async loadAllErpData(): Promise<ErpSnapshot> {
    if (this.useFirebaseAuth) {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      if (this.snapshotEtag && this.snapshotCache) {
        headers['If-None-Match'] = this.snapshotEtag;
      }
      const res = await fetch(
        `/api/uat/erp?schoolId=${encodeURIComponent(this.schoolId)}`,
        { headers, cache: 'no-store' }
      );
      if (res.status === 304 && this.snapshotCache) {
        return this.snapshotCache;
      }
      if (res.ok) {
        const snapshot = (await res.json()) as ErpSnapshot;
        this.snapshotEtag = res.headers.get('etag');
        this.snapshotCache = snapshot;
        return snapshot;
      }
      const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(
        errBody?.error ||
          `Failed to load ERP data for "${this.schoolId}" from ${this.backendLabel} (HTTP ${res.status}).`
      );
    }

    const supabase = getSupabaseBrowserClient();
    const settings = await this.loadSchoolSettings();
    const { data: rows, error } = await supabase
      .from('erp_records')
      .select('collection, id, data')
      .eq('school_id', this.schoolId);

    if (error) {
      throw new Error(
        `Failed to load ERP records for "${this.schoolId}" from Supabase: ${error.message}`
      );
    }

    const grouped: Record<string, unknown[]> = {};
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const key = String(r.collection);
        if (!grouped[key]) grouped[key] = [];
        const payload =
          r.data && typeof r.data === 'object' && !Array.isArray(r.data)
            ? (r.data as Record<string, unknown>)
            : {};
        grouped[key].push({ ...payload, id: String(r.id) });
      }
    }

    const pick = <T>(key: ErpCollectionKey): T[] => {
      const list = grouped[key];
      return Array.isArray(list) ? (list as T[]) : [];
    };

    return {
      settings,
      content: pick('content'),
      classes: pick('classes'),
      students: pick('students'),
      staff: pick('staff'),
      admissions: pick('admissions'),
      readers: pick('readers'),
      attendance: pick('attendance'),
      inventory: pick('inventory'),
      bills: pick('bills'),
      notices: pick('notices'),
      academics: pick('academics'),
      holidays: pick('holidays'),
      audit_logs: pick('audit_logs'),
      users: pick('users'),
    };
  }

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
    if (this.useFirebaseAuth) {
      const res = await fetch(
        `/api/uat/erp?collection=content&schoolId=${encodeURIComponent(this.schoolId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return [];
      const data = (await res.json().catch(() => null)) as { items?: PublicContentItem[] } | null;
      return Array.isArray(data?.items) ? data.items : [];
    }
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase
      .from('school_content')
      .select('id, school_id, section, title, subtitle, category, media_url, storage_key, visible, sort_order, consent_verified, updated_at')
      .eq('school_id', this.schoolId)
      .eq('visible', true)
      .order('sort_order', { ascending: true })
      .limit(30);

    if (error || !data) return [];
    return data.map((row) => ({
      id: String(row.id),
      schoolId: String(row.school_id),
      section: String(row.section).toLowerCase() as PublicContentItem['section'],
      title: String(row.title ?? ''),
      subtitle: String(row.subtitle ?? ''),
      category: String(row.category ?? ''),
      mediaUrl: String(row.media_url ?? ''),
      r2Key: row.storage_key ? String(row.storage_key) : undefined,
      visible: Boolean(row.visible),
      sortOrder: Number(row.sort_order ?? 0),
      consentVerified: Boolean(row.consent_verified ?? false),
      updatedAt: String(row.updated_at ?? new Date().toISOString()).slice(0, 10),
    }));
  }

  async saveAdmissionEnquiry(
    enquiry: Omit<AdmissionRecord, 'id' | 'schoolId' | 'status' | 'createdAt'>
  ): Promise<SaveAdmissionResult> {
    if (this.useFirebaseAuth) {
      const res = await fetch('/api/uat/erp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submitAdmission',
          schoolId: this.schoolId,
          enquiry,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; storedIn?: string; error?: string };
      if (!res.ok) throw new Error(data.error || `Failed to submit admission enquiry to ${this.backendLabel}.`);
      return {
        id: String(data.id),
        storedIn: data.storedIn || (this.usePostgresApi ? 'AWS PostgreSQL (Production)' : 'Supabase PostgreSQL (UAT)'),
      };
    }
    const supabase = getSupabaseBrowserClient();
    const id = `adm_${Date.now()}`;
    const createdAt = new Date().toISOString().slice(0, 10);
    const { error } = await supabase.from('admission_enquiries').insert({
      id,
      school_id: this.schoolId,
      applicant_name: enquiry.applicantName.trim().slice(0, 120),
      target_class: enquiry.targetClass.trim().slice(0, 40),
      guardian_name: enquiry.guardianName.trim().slice(0, 120),
      phone: enquiry.phone.trim().slice(0, 20),
      email: enquiry.email.trim().slice(0, 160),
      notes: enquiry.notes.trim().slice(0, 600),
      document_key: enquiry.documentKey ? enquiry.documentKey.slice(0, 240) : null,
      status: 'pending',
    });
    if (error) throw new Error(error.message);

    // Best-effort sync to unified ERP collection table
    await supabase
      .from('erp_records')
      .upsert(
        {
          school_id: this.schoolId,
          collection: 'admissions',
          id,
          data: {
            ...enquiry,
            id,
            schoolId: this.schoolId,
            status: 'pending',
            createdAt,
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school_id,collection,id' }
      )
      .then(() => {});

    return { id, storedIn: 'Supabase PostgreSQL (UAT)' };
  }

  async persistSchoolSettings(settings: SchoolSettings): Promise<SchoolSettings | void> {
    const targetSchoolId = settings.schoolId || this.schoolId;
    if (this.useFirebaseAuth) {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/uat/erp', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          schoolId: targetSchoolId,
          collection: 'settings',
          settings: { ...settings, schoolId: targetSchoolId },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        settings?: SchoolSettings;
      };
      if (!res.ok) {
        throw new Error(data.error || `Failed to save settings to ${this.backendLabel}.`);
      }
      this.invalidateSnapshotCache();
      // Immediate authoritative refetch: the saver's tab must show the
      // server-normalized logo URL/key/revision, not its optimistic copy.
      try {
        const refetch = await fetch(
          `/api/uat/erp?collection=settings&schoolId=${encodeURIComponent(targetSchoolId)}`,
          { headers, cache: 'no-store' }
        );
        if (refetch.ok) {
          const fresh = (await refetch.json().catch(() => null)) as {
            settings?: SchoolSettings;
          } | null;
          if (fresh?.settings) return fresh.settings;
        }
      } catch {
        // fall back to the save response below
      }
      return data.settings;
    }
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase.from('school_settings').upsert({
      school_id: settings.schoolId,
      school_name: settings.schoolName.trim().slice(0, 120),
      db_provider: settings.dbProvider,
      storage_bucket: settings.r2BucketName.trim().slice(0, 80),
      storage_public_base_url: settings.r2PublicBaseUrl.trim().slice(0, 240),
      cutoff_time: settings.cutoffTime.trim().slice(0, 16),
      school_gstin: settings.schoolGstin.trim().slice(0, 30),
      student_id_prefix: settings.studentIdPrefix.trim().slice(0, 24),
      student_id_next_seq: Math.max(1, Math.floor(Number(settings.studentIdNextSeq) || 1)),
      student_id_padding: Math.min(8, Math.max(1, Math.floor(Number(settings.studentIdPadding) || 3))),
      student_id_suffix: settings.studentIdSuffix.trim().slice(0, 16),
    });
    if (error) throw new Error(error.message);
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    if (this.useFirebaseAuth) {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/uat/erp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'appendAudit',
          schoolId: this.schoolId,
          audit: entry,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed to append audit log to ${this.backendLabel}.`);
      }
      return;
    }
    const supabase = getSupabaseBrowserClient();
    const id = `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const { error } = await supabase.from('audit_logs').insert({
      id,
      school_id: this.schoolId,
      actor_uid: entry.actorUid.slice(0, 128),
      actor_name: entry.actorName.slice(0, 120),
      actor_role: (entry.actorRole ?? 'staff').slice(0, 40),
      action: entry.action.slice(0, 80),
      entity_type: entry.entityType.slice(0, 60),
      entity_id: entry.entityId.slice(0, 80),
      reason: entry.reason.slice(0, 300),
    });
    if (error) throw new Error(error.message);

    await supabase
      .from('erp_records')
      .upsert(
        {
          school_id: this.schoolId,
          collection: 'audit_logs',
          id,
          data: {
            id,
            actorName: entry.actorName,
            actorRole: entry.actorRole ?? 'staff',
            action: entry.action,
            entityType: entry.entityType,
            entityId: entry.entityId,
            reason: entry.reason,
            createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school_id,collection,id' }
      )
      .then(() => {});
  }

  async syncUserProfile(user: AppUser, isSignIn = true): Promise<string[]> {
    // Always route through authenticated server bridge (/api/sync/user-event) rather than revoked browser RPC
    return mirrorUserProfileToServer(this.schoolId, user, isSignIn);
  }

  async recordActivity(event: UserActivityInput): Promise<string[]> {
    const serverTargets = await mirrorActivityToServer(this.schoolId, event);
    if (serverTargets.length > 0) return serverTargets;

    if (this.useFirebaseAuth) return [];

    const supabase = getSupabaseBrowserClient();
    const id = `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const { error } = await supabase.from('user_activity_logs').insert({
      id,
      school_id: this.schoolId,
      actor_uid: event.actorUid.slice(0, 128),
      actor_email: event.actorEmail ? event.actorEmail.slice(0, 160) : null,
      actor_name: event.actorName.slice(0, 120),
      actor_role: event.actorRole.slice(0, 40),
      auth_provider: event.authProvider.slice(0, 40),
      event_type: event.eventType,
      module_key: event.moduleKey ? event.moduleKey.slice(0, 60) : null,
      action: event.action.slice(0, 80),
      entity_type: event.entityType.slice(0, 60),
      entity_id: event.entityId.slice(0, 80),
      reason: event.reason.slice(0, 300),
    });
    if (!error) return ['supabase'];
    return [];
  }

  async upsertErpRecord<T extends { id: string }>(
    collection: ErpCollectionKey,
    record: T
  ): Promise<void> {
    await this.upsertErpRecords(collection, [record]);
  }

  async upsertErpRecords<T extends { id: string }>(
    collection: ErpCollectionKey,
    records: T[]
  ): Promise<void> {
    if (!records.length) return;
    const explicitSchoolId = (records[0] as { schoolId?: string }).schoolId;
    const targetSchoolId = explicitSchoolId || this.schoolId;
    if (this.useFirebaseAuth) {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const baseRevisions: Record<string, string> = {};
      for (const rec of records) {
        const revision = (rec as { _revision?: unknown })._revision;
        if (typeof revision === 'string' && revision) baseRevisions[rec.id] = revision;
      }
      const res = await fetch('/api/uat/erp', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          schoolId: targetSchoolId,
          collection,
          records,
          ...(Object.keys(baseRevisions).length > 0 ? { baseRevisions } : {}),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed to save ${collection} to ${this.backendLabel}.`);
      }
      this.invalidateSnapshotCache();
      return;
    }
    const supabase = getSupabaseBrowserClient();
    const now = new Date().toISOString();
    const payloadRows = records.map((rec) => ({
      school_id: (rec as { schoolId?: string }).schoolId || targetSchoolId,
      collection,
      id: rec.id,
      data: rec,
      updated_at: now,
    }));
    const { error } = await supabase
      .from('erp_records')
      .upsert(payloadRows, { onConflict: 'school_id,collection,id' });
    if (error) throw new Error(error.message);

    // Sync normalized public content table when editing CMS items
    if (collection === 'content') {
      const cmsRows = (records as unknown as PublicContentItem[]).map((item) => ({
        id: item.id,
        school_id: this.schoolId,
        section: item.section.toLowerCase(),
        title: item.title,
        subtitle: item.subtitle,
        category: item.category,
        media_url: item.mediaUrl,
        storage_key: item.r2Key ?? null,
        visible: item.visible,
        sort_order: item.sortOrder,
        consent_verified: Boolean(item.consentVerified),
        updated_at: now,
      }));
      await supabase.from('school_content').upsert(cmsRows).then(() => {});
    }

    // Sync normalized admission status changes
    if (collection === 'admissions') {
      for (const adm of records as unknown as AdmissionRecord[]) {
        await supabase
          .from('admission_enquiries')
          .upsert({
            id: adm.id,
            school_id: this.schoolId,
            applicant_name: adm.applicantName,
            target_class: adm.targetClass,
            guardian_name: adm.guardianName,
            phone: adm.phone,
            email: adm.email,
            notes: adm.notes,
            document_key: adm.documentKey ?? null,
            status: adm.status,
          })
          .then(() => {});
      }
    }
  }

  async deleteErpRecord(collection: ErpCollectionKey, id: string): Promise<void> {
    if (this.useFirebaseAuth) {
      const { getFirebaseAuthHeaders } = await import('../firebase/auth');
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch(
        `/api/uat/erp?schoolId=${encodeURIComponent(this.schoolId)}&collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`,
        { method: 'DELETE', headers }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed to delete ${collection} record from ${this.backendLabel}.`);
      }
      this.invalidateSnapshotCache();
      return;
    }
    const supabase = getSupabaseBrowserClient();
    const { data: deletedRows, error } = await supabase
      .from('erp_records')
      .delete()
      .eq('school_id', this.schoolId)
      .eq('collection', collection)
      .eq('id', id)
      .select('id');
    if (error) throw new Error(error.message);
    if (!deletedRows || deletedRows.length === 0) {
      const { data: legacyRows, error: legacyErr } = await supabase
        .from('erp_records')
        .delete()
        .eq('school_id', this.schoolId)
        .eq('collection', collection)
        .eq('data->>id', id)
        .select('id');
      if (legacyErr) throw new Error(legacyErr.message);
      if (!legacyRows || legacyRows.length === 0) {
        throw new Error(`Record not found or already deleted (${collection}:${id}).`);
      }
    }

    if (collection === 'content') {
      const { error: syncError } = await supabase
        .from('school_content')
        .delete()
        .eq('school_id', this.schoolId)
        .eq('id', id);
      if (syncError) throw new Error(syncError.message);
    } else if (collection === 'admissions') {
      const { error: syncError } = await supabase
        .from('admission_enquiries')
        .delete()
        .eq('school_id', this.schoolId)
        .eq('id', id);
      if (syncError) throw new Error(syncError.message);
    }
  }

  async allocateNextStudentId(
    currentSettings?: SchoolSettings,
    enrollmentType: 'school' | 'coaching' = 'school'
  ): Promise<AllocatedStudentId> {
    const targetSchoolId = currentSettings?.schoolId || this.schoolId;
    const { getFirebaseAuthHeaders } = await import('../firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/uat/erp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'allocateStudentId',
        schoolId: targetSchoolId,
        currentSettings,
        enrollmentType,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { studentId?: string; nextSeq?: number; error?: string };
    if (res.ok && data.studentId) {
      return { studentId: String(data.studentId), nextSeq: Number(data.nextSeq) };
    }
    if (this.useFirebaseAuth) {
      throw new Error(data.error || `Failed to allocate next student ID from ${this.backendLabel}.`);
    }

    const cfg = currentSettings ?? (await this.loadSchoolSettings());
    const rawSeq = enrollmentType === 'coaching' ? cfg.coachingIdNextSeq : cfg.studentIdNextSeq;
    const seq = Math.max(1, Math.floor(Number(rawSeq) || 1));
    const studentId = formatEnrollmentStudentId(cfg, enrollmentType, seq);
    const nextSeq = seq + 1;
    await this.persistSchoolSettings(
      enrollmentType === 'coaching'
        ? { ...cfg, coachingIdNextSeq: nextSeq }
        : { ...cfg, studentIdNextSeq: nextSeq }
    );
    return { studentId, nextSeq };
  }
}
