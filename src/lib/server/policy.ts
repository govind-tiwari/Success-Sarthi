import type { ApprovalStatus, UserRole } from '../../types/erp';

export const DEFAULT_ADMIN_EMAIL = 'govindtiwari1998@gmail.com';
export const DEFAULT_SUPER_ADMIN_EMAIL = 'govindtiwari1998@gmail.com';

export interface AdminUserEventEmailPayload {
  schoolId: string;
  eventType: 'user_created' | 'first_authenticated' | 'login_succeeded' | 'role_changed';
  userName: string;
  userEmail: string;
  authProvider: string;
  role: string;
  timestampIso: string;
  adminPortalUrl: string;
}

export function getAuthorizedAdminEmail(): string {
  return (process.env.ADMIN_NOTIFICATION_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
}

export function getSuperAdminEmail(): string {
  return (
    process.env.SUPER_ADMIN_EMAIL ||
    process.env.ADMIN_NOTIFICATION_EMAIL ||
    DEFAULT_SUPER_ADMIN_EMAIL
  )
    .trim()
    .toLowerCase();
}

export function isSuperAdminEmail(email: string | null | undefined, emailVerified: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === getSuperAdminEmail();
}

export function isProtectedAdminEmail(email: string | null | undefined, emailVerified: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === getAuthorizedAdminEmail();
}

export const DEFAULT_STUDENT_PASSWORD = 'password';

/**
 * Pure policy helper: determines role strictly server-side.
 * Never allows client-submitted roles to grant privileges.
 * Verified Super Admin email always resolves to 'super_admin' (protected).
 */
export function resolveServerRole(params: {
  email: string | null;
  emailVerified: boolean;
  existingRole?: string | null;
  existingProtected?: boolean;
}): { role: UserRole; isProtectedAdmin: boolean } {
  const existing = (params.existingRole || '').trim().toLowerCase();
  if (isSuperAdminEmail(params.email, params.emailVerified)) {
    return { role: 'super_admin', isProtectedAdmin: true };
  }
  // Single Super Admin invariant: only the verified primary Super Admin email may hold 'super_admin'.
  if (params.existingProtected) {
    return {
      role: 'owner',
      isProtectedAdmin: true,
    };
  }
  if (isProtectedAdminEmail(params.email, params.emailVerified)) {
    return { role: 'owner', isProtectedAdmin: true };
  }
  // Never allow 'super_admin' from ordinary DB tampering without existingProtected or verified Super Admin email
  if (existing === 'super_admin') {
    return { role: 'visitor', isProtectedAdmin: false };
  }
  if (
    existing === 'owner' ||
    existing === 'admin' ||
    existing === 'executive' ||
    existing === 'staff' ||
    existing === 'office_staff' ||
    existing === 'teacher' ||
    existing === 'parent' ||
    existing === 'student_parent' ||
    existing === 'visitor'
  ) {
    return { role: existing as UserRole, isProtectedAdmin: false };
  }
  // Unassigned new non-owner user stays unprivileged until Owner assigns one of the 5 roles
  return { role: 'visitor', isProtectedAdmin: false };
}

/**
 * New non-owner users default strictly to 'pending_review' so they stay on the
 * public school home page until Owner/Admin assigns one of the 5 roles.
 */
export function getNewStaffInitialApprovalStatus(): ApprovalStatus {
  const policy = (process.env.NEW_STAFF_ACCESS_POLICY || 'pending_review').trim().toLowerCase();
  return policy === 'immediate' ? 'approved' : 'pending_review';
}

export function getAdminNotificationPolicy(): 'first_login' | 'every_login' {
  const policy = (process.env.NOTIFICATION_LOGIN_POLICY || 'first_login').trim().toLowerCase();
  return policy === 'every_login' ? 'every_login' : 'first_login';
}

/**
 * Pure password validation helper for mandatory first-login student password reset.
 */
export function validateNewStudentPassword(newPassword: string, loginId: string): string | null {
  const pw = typeof newPassword === 'string' ? newPassword : '';
  if (pw.length < 8) return 'New password must be at least 8 characters long.';
  if (pw.length > 128) return 'New password cannot exceed 128 characters.';
  if (pw.trim().toLowerCase() === DEFAULT_STUDENT_PASSWORD) {
    return 'You must choose a new password different from the default password.';
  }
  if (loginId && pw.trim().toLowerCase() === loginId.trim().toLowerCase()) {
    return 'New password cannot be the same as your Student ID.';
  }
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildNotificationDedupeKey(params: {
  schoolId: string;
  channel: 'email_resend' | 'push_fcm';
  eventType: string;
  targetUid: string;
  bucket?: string;
}): string {
  const suffix = params.bucket ? `:${params.bucket}` : '';
  return `${params.schoolId}:${params.channel}:${params.eventType}:${params.targetUid}${suffix}`;
}

export function renderAdminUserEventEmail(payload: AdminUserEventEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const label =
    payload.eventType === 'user_created' || payload.eventType === 'first_authenticated'
      ? 'New User Sign-In'
      : payload.eventType === 'role_changed'
        ? 'User Role Updated'
        : 'User Sign-In Activity';

  const safeName = escapeHtml(payload.userName || 'Unknown');
  const safeEmail = escapeHtml(payload.userEmail || 'Unavailable');
  const safeProvider = escapeHtml(payload.authProvider);
  const safeRole = escapeHtml(payload.role);
  const safeTs = escapeHtml(payload.timestampIso);
  const safeUrl = /^https?:\/\//i.test(payload.adminPortalUrl)
    ? escapeHtml(payload.adminPortalUrl)
    : '#';

  const subject = `[Success Sarthi] ${label}: ${payload.userEmail || payload.userName}`;

  const text = [
    `${label} — Success Sarthi`,
    `User Name: ${payload.userName || 'Unknown'}`,
    `User Email: ${payload.userEmail || 'Unavailable'}`,
    `Auth Method: ${payload.authProvider}`,
    `Role: ${payload.role}`,
    `Event: ${payload.eventType}`,
    `Timestamp: ${payload.timestampIso}`,
    `Manage Users: ${/^https?:\/\//i.test(payload.adminPortalUrl) ? payload.adminPortalUrl : ''}`,
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a">
      <h2 style="margin:0 0 12px;color:#0f2942;font-size:18px">${escapeHtml(label)}</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569">Success Sarthi Portal notification</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:6px 0;color:#64748b">User Name</td><td style="padding:6px 0;font-weight:600">${safeName}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Email</td><td style="padding:6px 0">${safeEmail}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Auth Method</td><td style="padding:6px 0">${safeProvider}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Role</td><td style="padding:6px 0">${safeRole}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Timestamp</td><td style="padding:6px 0">${safeTs}</td></tr>
      </table>
      <p style="margin:20px 0 0">
        <a href="${safeUrl}" style="display:inline-block;background:#0f2942;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:13px">Open Admin User Management</a>
      </p>
    </div>
  `.trim();

  return { subject, html, text };
}

export async function dispatchResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ status: 'sent' | 'failed' | 'skipped_unconfigured'; messageId?: string; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !fromEmail) {
    return {
      status: 'skipped_unconfigured',
      error: 'RESEND_API_KEY or RESEND_FROM_EMAIL is not configured.',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      return {
        status: 'failed',
        error: data?.message || `Resend HTTP ${res.status}`,
      };
    }
    return { status: 'sent', messageId: data?.id };
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Resend network error',
    };
  }
}
