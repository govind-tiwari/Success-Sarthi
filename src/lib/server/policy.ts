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

function scrubVendorNames(value: string): string {
  return value.replace(/\b(cloudflare|firebase|amplify|vercel)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
}

function formatEmailAuthProvider(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  if (!normalized || normalized === 'firebase') return 'Email Sign-In';
  if (normalized.includes('google')) return 'Google';
  if (normalized.includes('password') || normalized.includes('email')) return 'Email & Password';
  if (normalized.includes('phone') || normalized.includes('sms')) return 'Phone OTP';
  return scrubVendorNames(provider) || 'Portal Sign-In';
}

function formatRoleLabel(role: string): string {
  const normalized = role.trim().toLowerCase();
  if (normalized === 'owner') return 'Owner';
  if (normalized === 'executive') return 'Executive';
  if (normalized === 'staff' || normalized === 'office_staff') return 'Staff';
  if (normalized === 'teacher') return 'Teacher';
  if (normalized === 'parent' || normalized === 'student_parent') return 'Parent';
  if (normalized === 'super_admin') return 'Platform Super Admin';
  if (normalized === 'visitor') return 'Visitor';
  return scrubVendorNames(role) || role;
}

function formatStatusLabel(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'approved') return 'Approved';
  if (normalized === 'pending_review') return 'Pending Review';
  if (normalized === 'suspended') return 'Suspended';
  return scrubVendorNames(status.replaceAll('_', ' ')) || status;
}

function redactEmailForLog(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '[invalid-email]';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local[0]}***@${domain}`;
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

  const cleanName = scrubVendorNames(payload.userName || 'Unknown') || 'Unknown';
  const cleanEmail = payload.userEmail || 'Unavailable';
  const cleanProvider = formatEmailAuthProvider(payload.authProvider);
  const cleanRole = scrubVendorNames(payload.role || 'Pending') || 'Pending';

  const safeName = escapeHtml(cleanName);
  const safeEmail = escapeHtml(cleanEmail);
  const safeProvider = escapeHtml(cleanProvider);
  const safeRole = escapeHtml(cleanRole);
  const safeTs = escapeHtml(payload.timestampIso);
  const safeUrl = /^https?:\/\//i.test(payload.adminPortalUrl)
    ? escapeHtml(payload.adminPortalUrl)
    : '#';

  const subject = scrubVendorNames(`[Success Sarthi] ${label}: ${cleanEmail || cleanName}`);

  const textLines = [
    `${label} — Success Sarthi`,
    `User Name: ${cleanName}`,
    `User Email: ${cleanEmail}`,
    `Auth Method: ${cleanProvider}`,
    `Role: ${cleanRole}`,
    `Event: ${scrubVendorNames(payload.eventType)}`,
    `Timestamp: ${payload.timestampIso}`,
  ];
  if (safeUrl !== '#') {
    textLines.push(`Manage Users: ${payload.adminPortalUrl}`);
  }

  const buttonHtml = `<p style="margin:20px 0 0"><a href="${safeUrl}" style="display:inline-block;background:#0f2942;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:13px">Open Admin User Management</a></p>`;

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
      ${buttonHtml}
    </div>
  `.trim();

  return { subject, html, text: textLines.join('\n') };
}

export function renderRoleOrStatusUserEmail(params: {
  targetEmail: string;
  previousRole: string;
  nextRole: string;
  previousStatus: string;
  nextStatus: string;
  timestampIso: string;
  portalUrl?: string;
}): { subject: string; html: string; text: string } {
  const roleChanged = params.nextRole !== params.previousRole;
  const statusChanged = params.nextStatus !== params.previousStatus;
  const nextRoleLabel = formatRoleLabel(params.nextRole);
  const nextStatusLabel = formatStatusLabel(params.nextStatus);
  const safeUrl = params.portalUrl && /^https?:\/\//i.test(params.portalUrl)
    ? escapeHtml(params.portalUrl)
    : '';

  const headline =
    statusChanged && params.nextStatus === 'approved'
      ? 'Your School Portal Access Is Approved'
      : statusChanged && params.nextStatus === 'suspended'
        ? 'Your School Portal Access Was Suspended'
        : roleChanged && statusChanged
          ? 'Your School Portal Role & Status Were Updated'
          : roleChanged
            ? 'Your School Portal Role Was Updated'
            : 'Your School Portal Account Status Was Updated';

  const subject = scrubVendorNames(`[Success Sarthi] ${headline}`);

  const rows: { label: string; value: string }[] = [];
  if (roleChanged) {
    rows.push({ label: 'Updated Role', value: nextRoleLabel });
  } else {
    rows.push({ label: 'Role', value: nextRoleLabel });
  }
  if (statusChanged) {
    rows.push({ label: 'Account Status', value: nextStatusLabel });
  } else {
    rows.push({ label: 'Account Status', value: nextStatusLabel });
  }
  rows.push({ label: 'Updated At', value: params.timestampIso });

  const textLines = [
    `${headline} — Success Sarthi`,
    '',
    'Your account details on the Success Sarthi school portal have been updated:',
    ...rows.map((r) => `${r.label}: ${r.value}`),
  ];
  if (safeUrl) {
    textLines.push('', `Open School Portal: ${params.portalUrl}`);
  }

  const rowsHtml = rows
    .map(
      (r) =>
        `<tr><td style="padding:6px 0;color:#64748b">${escapeHtml(r.label)}</td><td style="padding:6px 0;font-weight:600">${escapeHtml(r.value)}</td></tr>`
    )
    .join('');

  const buttonHtml = safeUrl
    ? `<p style="margin:20px 0 0"><a href="${safeUrl}" style="display:inline-block;background:#0f2942;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-size:13px">Open School Portal</a></p>`
    : '';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a">
      <h2 style="margin:0 0 12px;color:#0f2942;font-size:18px">${escapeHtml(headline)}</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569">Hello, your account access on the Success Sarthi school portal has been updated.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">${rowsHtml}</table>
      ${buttonHtml}
      <p style="margin:20px 0 0;font-size:12px;color:#64748b">If you did not expect this change, please contact your school administrator.</p>
    </div>
  `.trim();

  return { subject, html, text: textLines.join('\n') };
}

export function renderRoleOrStatusAdminAuditEmail(params: {
  targetUserId: string;
  targetEmail: string | null;
  actorName: string;
  previousRole: string;
  nextRole: string;
  previousStatus: string;
  nextStatus: string;
  timestampIso: string;
  portalUrl?: string;
}): { subject: string; html: string; text: string } {
  const roleChanged = params.nextRole !== params.previousRole;
  const statusChanged = params.nextStatus !== params.previousStatus;
  const targetLabel = params.targetEmail || params.targetUserId;
  const cleanActor = scrubVendorNames(params.actorName || 'Administrator') || 'Administrator';
  const safeUrl = params.portalUrl && /^https?:\/\//i.test(params.portalUrl)
    ? escapeHtml(params.portalUrl)
    : '';

  const summaryParts: string[] = [];
  if (roleChanged) {
    summaryParts.push(
      `Role: ${formatRoleLabel(params.previousRole)} → ${formatRoleLabel(params.nextRole)}`
    );
  }
  if (statusChanged) {
    summaryParts.push(
      `Status: ${formatStatusLabel(params.previousStatus)} → ${formatStatusLabel(params.nextStatus)}`
    );
  }
  const changeSummary = summaryParts.join(' | ') || 'Account updated';
  const subject = scrubVendorNames(`[Success Sarthi] Audit: Access Updated for ${targetLabel}`);

  const rows: { label: string; value: string }[] = [
    { label: 'Target User', value: targetLabel },
    { label: 'Change Summary', value: changeSummary },
    { label: 'Performed By', value: cleanActor },
    { label: 'Timestamp', value: params.timestampIso },
  ];

  const textLines = [
    `School Portal Access Audit — Success Sarthi`,
    ...rows.map((r) => `${r.label}: ${r.value}`),
  ];
  if (safeUrl) {
    textLines.push(`Open School Portal: ${params.portalUrl}`);
  }

  const rowsHtml = rows
    .map(
      (r) =>
        `<tr><td style="padding:6px 0;color:#64748b">${escapeHtml(r.label)}</td><td style="padding:6px 0;font-weight:600">${escapeHtml(r.value)}</td></tr>`
    )
    .join('');

  const buttonHtml = safeUrl
    ? `<p style="margin:20px 0 0"><a href="${safeUrl}" style="display:inline-block;background:#0f2942;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:13px">Open School Portal</a></p>`
    : '';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a">
      <h2 style="margin:0 0 12px;color:#0f2942;font-size:18px">User Access Audit Update</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569">An administrator updated user role or account status on the Success Sarthi portal.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">${rowsHtml}</table>
      ${buttonHtml}
    </div>
  `.trim();

  return { subject, html, text: textLines.join('\n') };
}

export function renderAdmissionEnquiryAdminEmail(params: {
  schoolId: string;
  admissionId: string;
  applicantName: string;
  targetClass: string;
  guardianName: string;
  phone?: string;
  email?: string;
  notes?: string;
  documentName?: string;
  timestampIso: string;
  adminPortalUrl?: string;
}): { subject: string; html: string; text: string } {
  const safeApplicant = escapeHtml(params.applicantName || 'Applicant');
  const safeClass = escapeHtml(params.targetClass || 'Not specified');
  const safeGuardian = escapeHtml(params.guardianName || 'Not specified');
  const safePhone = escapeHtml(params.phone || 'Not provided');
  const safeEmail = escapeHtml(params.email || 'Not provided');
  const safeNotes = escapeHtml(params.notes || 'None');
  const safeDoc = escapeHtml(params.documentName || '');
  const safeId = escapeHtml(params.admissionId);
  const safeTs = escapeHtml(params.timestampIso);
  const rawUrl = (params.adminPortalUrl || '').trim();
  const safeUrl = /^https?:\/\//i.test(rawUrl) ? escapeHtml(rawUrl) : '';

  const subject = `[Success Sarthi] New Admission Enquiry: ${params.applicantName} (${params.targetClass || 'Admission'})`;

  const textLines = [
    `New Admission Enquiry — Success Sarthi`,
    `Enquiry ID: ${params.admissionId}`,
    `Student Name: ${params.applicantName}`,
    `Target Class: ${params.targetClass || 'Not specified'}`,
    `Parent / Guardian: ${params.guardianName || 'Not specified'}`,
    `Phone: ${params.phone || 'Not provided'}`,
    `Email: ${params.email || 'Not provided'}`,
    `Notes: ${params.notes || 'None'}`,
    ...(params.documentName ? [`Attached Document: ${params.documentName}`] : []),
    `Submitted At: ${params.timestampIso}`,
    ...(safeUrl ? [`Review in Dashboard: ${rawUrl}`] : []),
  ];

  const buttonHtml = safeUrl
    ? `<p style="margin:20px 0 0"><a href="${safeUrl}" style="display:inline-block;background:#0f2942;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:13px">Open Admissions Dashboard</a></p>`
    : '';

  const docRow = safeDoc
    ? `<tr><td style="padding:6px 0;color:#64748b">Document</td><td style="padding:6px 0">${safeDoc}</td></tr>`
    : '';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a">
      <h2 style="margin:0 0 8px;color:#0f2942;font-size:18px">New Admission Enquiry</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569">A new enquiry has been submitted on the school website and is now available in your Admissions dashboard.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr><td style="padding:6px 0;color:#64748b;width:140px">Enquiry ID</td><td style="padding:6px 0;font-family:monospace">${safeId}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Student Name</td><td style="padding:6px 0;font-weight:600">${safeApplicant}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Target Class</td><td style="padding:6px 0">${safeClass}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Parent / Guardian</td><td style="padding:6px 0">${safeGuardian}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Phone</td><td style="padding:6px 0">${safePhone}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Email</td><td style="padding:6px 0">${safeEmail}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Notes</td><td style="padding:6px 0">${safeNotes}</td></tr>
        ${docRow}
        <tr><td style="padding:6px 0;color:#64748b">Submitted At</td><td style="padding:6px 0">${safeTs}</td></tr>
      </table>
      ${buttonHtml}
    </div>
  `.trim();

  return { subject, html, text: textLines.join('\n') };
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
        subject: scrubVendorNames(params.subject),
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      const errorMsg = data?.message || `Resend HTTP ${res.status}`;
      console.warn(
        `[resend] Failed to send email to ${redactEmailForLog(params.to)} (HTTP ${res.status}): ${errorMsg.slice(0, 160)}`
      );
      return {
        status: 'failed',
        error: errorMsg,
      };
    }
    return { status: 'sent', messageId: data?.id };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Resend network error';
    console.warn(
      `[resend] Error sending email to ${redactEmailForLog(params.to)}: ${errorMsg.slice(0, 160)}`
    );
    return {
      status: 'failed',
      error: errorMsg,
    };
  }
}
