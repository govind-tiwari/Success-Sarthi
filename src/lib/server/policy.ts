import type { ApprovalStatus, UserRole } from '../../types/erp';

export const DEFAULT_ADMIN_EMAIL = 'govindtiwari1998@gmail.com';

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

export function isProtectedAdminEmail(email: string | null | undefined, emailVerified: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === getAuthorizedAdminEmail();
}

/**
 * Pure policy helper: determines role strictly server-side.
 * Never allows client-submitted roles to grant admin privileges.
 */
export function resolveServerRole(params: {
  email: string | null;
  emailVerified: boolean;
  existingRole?: string | null;
  existingProtected?: boolean;
}): { role: UserRole; isProtectedAdmin: boolean } {
  if (params.existingProtected || isProtectedAdminEmail(params.email, params.emailVerified)) {
    return { role: 'admin', isProtectedAdmin: true };
  }
  const existing = (params.existingRole || '').toLowerCase();
  if (
    existing === 'admin' ||
    existing === 'staff' ||
    existing === 'office_staff' ||
    existing === 'teacher' ||
    existing === 'student_parent' ||
    existing === 'visitor'
  ) {
    return { role: existing as UserRole, isProtectedAdmin: false };
  }
  // Every new non-admin user defaults strictly to 'staff'
  return { role: 'staff', isProtectedAdmin: false };
}

export function getNewStaffInitialApprovalStatus(): ApprovalStatus {
  const policy = (process.env.NEW_STAFF_ACCESS_POLICY || 'immediate').trim().toLowerCase();
  return policy === 'pending_review' ? 'pending_review' : 'approved';
}

export function getAdminNotificationPolicy(): 'first_login' | 'every_login' {
  const policy = (process.env.NOTIFICATION_LOGIN_POLICY || 'first_login').trim().toLowerCase();
  return policy === 'every_login' ? 'every_login' : 'first_login';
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
