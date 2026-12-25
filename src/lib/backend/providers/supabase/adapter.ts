'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import {
  getFirebaseCurrentUser,
  onFirebaseAuthChange,
  signInWithFirebaseGoogle,
  signOutFromFirebase,
} from '../firebase/auth';
import { getSupabaseBrowserClient } from './client';
import type { AppUser, AuditLogInput, BackendAdapter, SaveAdmissionResult } from '../../types';
import type { AdmissionRecord, PublicContentItem, SchoolSettings } from '@/types/erp';

function mapSupabaseRole(raw?: string): AppUser['role'] {
  const value = (raw ?? '').toLowerCase();
  if (value === 'admin') return 'admin';
  if (value === 'office_staff') return 'office_staff';
  if (value === 'teacher') return 'teacher';
  if (value === 'student_parent') return 'student_parent';
  return 'visitor';
}

export class SupabaseBackendAdapter implements BackendAdapter {
  readonly kind = 'supabase' as const;
  readonly displayName = 'Supabase (PostgreSQL + Auth + Storage — UAT)';

  private get schoolId() {
    return getPublicEnvironment().schoolId;
  }

  private get useFirebaseAuth() {
    const env = getPublicEnvironment();
    return env.appEnv !== 'production' && env.authProvider === 'firebase';
  }

  async getCurrentUser(): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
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
      role: mapSupabaseRole((u.app_metadata?.role as string) || (u.user_metadata?.role as string)),
      provider: 'supabase',
    };
  }

  onAuthChange(callback: (user: AppUser | null) => void): () => void {
    if (this.useFirebaseAuth) {
      return onFirebaseAuthChange(callback);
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
        role: mapSupabaseRole((u.app_metadata?.role as string) || (u.user_metadata?.role as string)),
        provider: 'supabase',
      });
    });
    return () => data.subscription.unsubscribe();
  }

  async signIn(email?: string, password?: string): Promise<AppUser | null> {
    if (this.useFirebaseAuth) {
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
        role: mapSupabaseRole((u.app_metadata?.role as string) || (u.user_metadata?.role as string)),
        provider: 'supabase',
      };
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) throw new Error(error.message);
    return null;
  }

  async signOut(): Promise<void> {
    if (this.useFirebaseAuth) {
      return signOutFromFirebase();
    }
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut();
  }

  async loadVisiblePublicContent(): Promise<PublicContentItem[]> {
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
    const supabase = getSupabaseBrowserClient();
    const id = `adm_${Date.now()}`;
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
    return { id, storedIn: 'Supabase PostgreSQL (UAT)' };
  }

  async persistSchoolSettings(settings: SchoolSettings): Promise<void> {
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase.from('school_settings').upsert({
      school_id: settings.schoolId,
      school_name: settings.schoolName.trim().slice(0, 120),
      db_provider: settings.dbProvider,
      storage_bucket: settings.r2BucketName.trim().slice(0, 80),
      storage_public_base_url: settings.r2PublicBaseUrl.trim().slice(0, 240),
      cutoff_time: settings.cutoffTime.trim().slice(0, 16),
      school_gstin: settings.schoolGstin.trim().slice(0, 30),
    });
    if (error) throw new Error(error.message);
  }

  async appendAuditLog(entry: AuditLogInput): Promise<void> {
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase.from('audit_logs').insert({
      id: `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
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
  }
}
