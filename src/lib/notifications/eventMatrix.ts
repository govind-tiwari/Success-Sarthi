import type { ApprovalStatus, SchoolClass, StaffRecord, StudentRecord } from '../../types/erp';
import { normalizeRole, type AssignableRole } from '../auth/permissions';

export type NotificationCategory =
  | 'attendance'
  | 'academics'
  | 'marks'
  | 'notices'
  | 'admissions'
  | 'billing'
  | 'users'
  | 'staff'
  | 'holidays'
  | 'settings'
  | 'security'
  | 'system';

export type NotificationPriority = 'normal' | 'high';
export type NotificationChannel = 'in_app' | 'push' | 'both';
export type RecipientType = 'staff' | 'student';

export type NotificationEventType =
  | 'auth.user_first_login'
  | 'auth.user_login'
  | 'auth.role_changed'
  | 'auth.access_status_changed'
  | 'auth.student_password_reset'
  | 'auth.student_password_changed'
  | 'admissions.enquiry_submitted'
  | 'admissions.status_updated'
  | 'students.enrolled'
  | 'students.card_revoked'
  | 'staff.profile_updated'
  | 'classes.teacher_assigned'
  | 'attendance.tap_in_present'
  | 'attendance.tap_in_late'
  | 'attendance.tap_out'
  | 'attendance.manual_correction'
  | 'attendance.card_revoked_tap'
  | 'attendance.unknown_card_tap'
  | 'attendance.reader_unauthorized'
  | 'marks.published_student'
  | 'marks.published_class_teacher'
  | 'notices.published'
  | 'academics.published'
  | 'billing.bill_created'
  | 'billing.bill_paid'
  | 'billing.bill_status_updated'
  | 'billing.monthly_invoice_generated'
  | 'billing.payment_reminder'
  | 'billing.payment_submitted'
  | 'billing.payment_verified'
  | 'billing.payment_rejected'
  | 'billing.advance_received'
  | 'billing.offer_available'
  | 'inventory.item_issued'
  | 'holidays.published'
  | 'settings.updated'
  | 'content.updated'
  | 'content.published'
  | 'content.unpublished'
  | 'content.deleted'
  | 'website.published'
  | 'notices.updated'
  | 'notices.unpublished'
  | 'notices.deleted'
  | 'academics.updated'
  | 'academics.unpublished'
  | 'academics.deleted'
  | 'holidays.updated'
  | 'holidays.deleted'
  | 'billing.bill_deleted'
  | 'billing.offer_updated'
  | 'billing.fee_changed'
  | 'admin.record_created'
  | 'admin.record_updated'
  | 'admin.record_deleted'
  | 'admin.record_published'
  | 'admin.record_unpublished';

export interface NotificationEventSpec {
  eventType: NotificationEventType;
  category: NotificationCategory;
  androidChannelId: string;
  priority: NotificationPriority;
  deliveryChannel: NotificationChannel;
  defaultActionRoute: string;
  allowSelf?: boolean;
  description: string;
}

/**
 * Single source of truth: every business event that produces notifications across
 * Android, Web, and the persistent in-app notification centre.
 */
export const NOTIFICATION_EVENT_MATRIX: Record<NotificationEventType, NotificationEventSpec> = {
  'auth.user_first_login': {
    eventType: 'auth.user_first_login',
    category: 'users',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'audit',
    description: 'New Google user signed in and awaits role assignment.',
  },
  'auth.user_login': {
    eventType: 'auth.user_login',
    category: 'security',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'audit',
    description: 'Subsequent user sign-in event (when login notification policy requires it).',
  },
  'auth.role_changed': {
    eventType: 'auth.role_changed',
    category: 'users',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'overview',
    description: 'Owner assigned or updated a user role.',
  },
  'auth.access_status_changed': {
    eventType: 'auth.access_status_changed',
    category: 'security',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'overview',
    description: 'Account approval status changed (approved / suspended / pending_review).',
  },
  'auth.student_password_reset': {
    eventType: 'auth.student_password_reset',
    category: 'security',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'overview',
    description: 'School staff reset a student login password to default (never includes password).',
  },
  'auth.student_password_changed': {
    eventType: 'auth.student_password_changed',
    category: 'security',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'overview',
    allowSelf: true,
    description: 'Student/parent successfully changed their account password.',
  },
  'admissions.enquiry_submitted': {
    eventType: 'admissions.enquiry_submitted',
    category: 'admissions',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'people',
    description: 'New admission enquiry submitted from the public site or app.',
  },
  'admissions.status_updated': {
    eventType: 'admissions.status_updated',
    category: 'admissions',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'people',
    description: 'Admission enquiry status updated (reviewed / approved / converted / rejected).',
  },
  'students.enrolled': {
    eventType: 'students.enrolled',
    category: 'staff',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'people',
    description: 'New student enrolled into a class.',
  },
  'students.card_revoked': {
    eventType: 'students.card_revoked',
    category: 'security',
    androidChannelId: 'sarthi_attendance',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Student NFC attendance card was revoked by school administration.',
  },
  'staff.profile_updated': {
    eventType: 'staff.profile_updated',
    category: 'staff',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'overview',
    description: 'Teacher or staff profile, class, or subject assignments updated.',
  },
  'classes.teacher_assigned': {
    eventType: 'classes.teacher_assigned',
    category: 'academics',
    androidChannelId: 'sarthi_academics',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Teacher assigned as Class Teacher for a class/section.',
  },
  'attendance.tap_in_present': {
    eventType: 'attendance.tap_in_present',
    category: 'attendance',
    androidChannelId: 'sarthi_attendance',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Student or staff marked Present via NFC tap-in.',
  },
  'attendance.tap_in_late': {
    eventType: 'attendance.tap_in_late',
    category: 'attendance',
    androidChannelId: 'sarthi_attendance',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Student or staff marked Late via NFC tap-in after cutoff.',
  },
  'attendance.tap_out': {
    eventType: 'attendance.tap_out',
    category: 'attendance',
    androidChannelId: 'sarthi_attendance',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Student or staff tapped out at dismissal.',
  },
  'attendance.manual_correction': {
    eventType: 'attendance.manual_correction',
    category: 'attendance',
    androidChannelId: 'sarthi_attendance',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Attendance record manually corrected by authorized staff.',
  },
  'attendance.card_revoked_tap': {
    eventType: 'attendance.card_revoked_tap',
    category: 'security',
    androidChannelId: 'sarthi_attendance',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Attempted attendance scan using a revoked NFC card.',
  },
  'attendance.unknown_card_tap': {
    eventType: 'attendance.unknown_card_tap',
    category: 'security',
    androidChannelId: 'sarthi_attendance',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'attendance',
    description: 'Unregistered NFC card tapped at an authorized reader.',
  },
  'attendance.reader_unauthorized': {
    eventType: 'attendance.reader_unauthorized',
    category: 'security',
    androidChannelId: 'sarthi_admin',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'attendance',
    description: 'Attendance scan attempted from an unauthorized reader handset.',
  },
  'marks.published_student': {
    eventType: 'marks.published_student',
    category: 'marks',
    androidChannelId: 'sarthi_academics',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'marks',
    description: 'Exam subject marks published for a student.',
  },
  'marks.published_class_teacher': {
    eventType: 'marks.published_class_teacher',
    category: 'marks',
    androidChannelId: 'sarthi_academics',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'academics',
    description: 'Subject teacher shared exam marks copy with the Class Teacher.',
  },
  'notices.published': {
    eventType: 'notices.published',
    category: 'notices',
    androidChannelId: 'sarthi_notices',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'notices',
    description: 'Notice published to everyone, class, section, or specific student.',
  },
  'academics.published': {
    eventType: 'academics.published',
    category: 'academics',
    androidChannelId: 'sarthi_academics',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'academics',
    description: 'Homework, timetable, or exam schedule published for a class/section.',
  },
  'billing.bill_created': {
    eventType: 'billing.bill_created',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'New fee invoice generated for a student.',
  },
  'billing.bill_paid': {
    eventType: 'billing.bill_paid',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Fee payment recorded / verified.',
  },
  'billing.bill_status_updated': {
    eventType: 'billing.bill_status_updated',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Invoice status changed (returned / cancelled / pending).',
  },
  'billing.monthly_invoice_generated': {
    eventType: 'billing.monthly_invoice_generated',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Monthly fee invoice generated for a student.',
  },
  'billing.payment_reminder': {
    eventType: 'billing.payment_reminder',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Reminder sent for unpaid or overdue fee invoices.',
  },
  'billing.payment_submitted': {
    eventType: 'billing.payment_submitted',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Parent or student submitted a fee payment proof for verification.',
  },
  'billing.payment_verified': {
    eventType: 'billing.payment_verified',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'School verified a submitted fee payment and issued a receipt.',
  },
  'billing.payment_rejected': {
    eventType: 'billing.payment_rejected',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'high',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'School rejected a submitted fee payment with a reason.',
  },
  'billing.advance_received': {
    eventType: 'billing.advance_received',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'Overpayment recorded as advance fee credit for future periods.',
  },
  'billing.offer_available': {
    eventType: 'billing.offer_available',
    category: 'billing',
    androidChannelId: 'sarthi_billing',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'fees',
    description: 'New fee discount, bundle, or advance payment offer published.',
  },
  'inventory.item_issued': {
    eventType: 'inventory.item_issued',
    category: 'staff',
    androidChannelId: 'sarthi_notices',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'operations',
    description: 'Library book or inventory item issued or fine updated.',
  },
  'holidays.published': {
    eventType: 'holidays.published',
    category: 'holidays',
    androidChannelId: 'sarthi_notices',
    priority: 'normal',
    deliveryChannel: 'both',
    defaultActionRoute: 'notices',
    description: 'School holiday, exam date, or event added to calendar.',
  },
  'settings.updated': {
    eventType: 'settings.updated',
    category: 'settings',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'audit',
    description: 'School configuration or attendance cutoff updated by an admin.',
  },
  'content.updated': {
    eventType: 'content.updated',
    category: 'system',
    androidChannelId: 'sarthi_admin',
    priority: 'normal',
    deliveryChannel: 'in_app',
    defaultActionRoute: 'audit',
    description: 'Public website CMS banner/gallery/catalog updated by an admin.',
  },
  // Admin-change events. Category stays within the in_app_notifications DB
  // CHECK list (no 'admin_changes' category exists in migrations), so these
  // map to 'system'; the audit action route is what surfaces them to admins.
  'content.published': {
    eventType: 'content.published', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'Website content item made visible by an admin.',
  },
  'content.unpublished': {
    eventType: 'content.unpublished', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'Website content item hidden by an admin.',
  },
  'content.deleted': {
    eventType: 'content.deleted', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'audit',
    description: 'Website content item deleted by an admin.',
  },
  'website.published': {
    eventType: 'website.published', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'Website configuration published or rolled back by an admin.',
  },
  'notices.updated': {
    eventType: 'notices.updated', category: 'notices', androidChannelId: 'sarthi_notices',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'notices',
    description: 'A published notice was edited by an admin.',
  },
  'notices.unpublished': {
    eventType: 'notices.unpublished', category: 'notices', androidChannelId: 'sarthi_notices',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'notices',
    description: 'A published notice was withdrawn (moved back to scheduled/draft).',
  },
  'notices.deleted': {
    eventType: 'notices.deleted', category: 'notices', androidChannelId: 'sarthi_notices',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'notices',
    description: 'A published notice was deleted by an admin.',
  },
  'academics.updated': {
    eventType: 'academics.updated', category: 'academics', androidChannelId: 'sarthi_academics',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'academics',
    description: 'Published homework/timetable/exam item was edited.',
  },
  'academics.unpublished': {
    eventType: 'academics.unpublished', category: 'academics', androidChannelId: 'sarthi_academics',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'academics',
    description: 'Published homework/timetable/exam item was unpublished.',
  },
  'academics.deleted': {
    eventType: 'academics.deleted', category: 'academics', androidChannelId: 'sarthi_academics',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'academics',
    description: 'Published homework/timetable/exam item was deleted.',
  },
  'holidays.updated': {
    eventType: 'holidays.updated', category: 'holidays', androidChannelId: 'sarthi_notices',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'notices',
    description: 'Holiday/exam/event calendar entry was edited.',
  },
  'holidays.deleted': {
    eventType: 'holidays.deleted', category: 'holidays', androidChannelId: 'sarthi_notices',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'notices',
    description: 'Holiday/exam/event calendar entry was deleted.',
  },
  'billing.bill_deleted': {
    eventType: 'billing.bill_deleted', category: 'billing', androidChannelId: 'sarthi_billing',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'fees',
    description: 'Fee invoice deleted by an admin.',
  },
  'billing.offer_updated': {
    eventType: 'billing.offer_updated', category: 'billing', androidChannelId: 'sarthi_billing',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'Fee offer edited, deactivated, or deleted by an admin (admin copy).',
  },
  'billing.fee_changed': {
    eventType: 'billing.fee_changed', category: 'billing', androidChannelId: 'sarthi_billing',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'Student/class fee changed by an admin for specific month(s); other admins are notified.',
  },
  'admin.record_created': {
    eventType: 'admin.record_created', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'An admin created a record; sent to other admins/relevant staff, never the actor.',
  },
  'admin.record_updated': {
    eventType: 'admin.record_updated', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'An admin updated a record; sent to other admins/relevant staff, never the actor.',
  },
  'admin.record_deleted': {
    eventType: 'admin.record_deleted', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'both', defaultActionRoute: 'audit',
    description: 'An admin deleted a record; sent to other admins/relevant staff, never the actor.',
  },
  'admin.record_published': {
    eventType: 'admin.record_published', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'An admin published a record; admin copy for other admins.',
  },
  'admin.record_unpublished': {
    eventType: 'admin.record_unpublished', category: 'system', androidChannelId: 'sarthi_admin',
    priority: 'normal', deliveryChannel: 'in_app', defaultActionRoute: 'audit',
    description: 'An admin unpublished a record; admin copy for other admins.',
  },
};

export interface NotificationRecipient {
  recipientType: RecipientType;
  recipientId: string;
  recipientRole: AssignableRole | 'student';
  displayName?: string;
}

export interface DirectoryUserProfile {
  userId: string;
  email: string | null;
  displayName: string;
  role: string;
  approvalStatus: ApprovalStatus | string;
}

const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|hash|authorization|cookie|private[_-]?key|service[_-]?account|credential)/i;

/**
 * Strips sensitive keys and enforces FCM data payload constraints (string-only values, capped length).
 */
export function sanitizePushData(raw: Record<string, unknown> | undefined | null): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= 25) break;
    if (!key || SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (value === undefined || value === null) continue;
    const str =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : '';
    if (!str) continue;
    clean[key.slice(0, 64)] = str.slice(0, 240);
    count += 1;
  }
  return clean;
}

export function buildNotificationEventDedupeKey(params: {
  schoolId: string;
  eventType: NotificationEventType | string;
  entityId: string;
  recipientType: RecipientType;
  recipientId: string;
  bucket?: string;
}): string {
  const safePart = (v: string) => v.trim().replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 80);
  const parts = [
    safePart(params.schoolId),
    safePart(params.eventType),
    safePart(params.entityId || 'global'),
    params.recipientType,
    safePart(params.recipientId),
  ];
  if (params.bucket) parts.push(safePart(params.bucket));
  return parts.join(':');
}

export function dedupeAndFilterRecipients(
  recipients: NotificationRecipient[],
  actorId?: string | null,
  allowSelf = false
): NotificationRecipient[] {
  const seen = new Set<string>();
  const normalizedActor = (actorId || '').trim();
  const out: NotificationRecipient[] = [];
  for (const r of recipients) {
    const id = (r.recipientId || '').trim();
    if (!id) continue;
    if (!allowSelf && normalizedActor && id === normalizedActor) continue;
    const key = `${r.recipientType}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...r, recipientId: id });
  }
  return out;
}

export function getActiveStaffProfilesByRoles(
  profiles: DirectoryUserProfile[],
  allowedRoles: readonly AssignableRole[]
): NotificationRecipient[] {
  const out: NotificationRecipient[] = [];
  for (const p of profiles) {
    if (p.approvalStatus === 'pending_review' || p.approvalStatus === 'suspended') continue;
    const role = normalizeRole(p.role);
    if (!role || !allowedRoles.includes(role)) continue;
    out.push({
      recipientType: 'staff',
      recipientId: p.userId,
      recipientRole: role,
      displayName: p.displayName || p.email || role,
    });
  }
  return out;
}

/**
 * Matches a SchoolClass's teacherName/classTeacherId against StaffRecord and UserProfile
 * so class teacher notifications always target the exact assigned teacher.
 */
export function resolveClassTeacherRecipients(params: {
  className: string;
  section?: string;
  classes: SchoolClass[];
  staff: StaffRecord[];
  profiles: DirectoryUserProfile[];
}): NotificationRecipient[] {
  const targetClass = params.className.trim().toLowerCase();
  const targetSection = (params.section || '').trim().toLowerCase();
  if (!targetClass) return [];

  const matchedClasses = params.classes.filter((c) => {
    const sameClass = c.name.trim().toLowerCase() === targetClass;
    if (!sameClass) return false;
    if (!targetSection) return true;
    return c.section.trim().toLowerCase() === targetSection;
  });

  const teacherIds = new Set<string>();
  const teacherNames = new Set<string>();
  for (const c of matchedClasses) {
    if (c.classTeacherId?.trim()) teacherIds.add(c.classTeacherId.trim().toLowerCase());
    if (c.teacherName?.trim()) teacherNames.add(c.teacherName.trim().toLowerCase());
  }

  const emails = new Set<string>();
  for (const st of params.staff) {
    const matchById = teacherIds.has(st.id.trim().toLowerCase());
    const matchByName = teacherNames.has(st.name.trim().toLowerCase());
    const matchByAssignedClass = (st.assignedClasses ?? []).some((ac) => {
      const val = ac.trim().toLowerCase();
      return (
        val === targetClass ||
        (targetSection && val === `${targetClass}-${targetSection}`)
      );
    });
    if ((matchById || matchByName || (matchedClasses.length === 0 && matchByAssignedClass)) && st.email?.trim()) {
      emails.add(st.email.trim().toLowerCase());
    }
    if (matchById || matchByName) {
      teacherNames.add(st.name.trim().toLowerCase());
    }
  }

  const out: NotificationRecipient[] = [];
  for (const p of params.profiles) {
    if (p.approvalStatus === 'pending_review' || p.approvalStatus === 'suspended') continue;
    const role = normalizeRole(p.role);
    if (!role || role === 'parent') continue;
    const emailMatch = p.email && emails.has(p.email.trim().toLowerCase());
    const nameMatch = p.displayName && teacherNames.has(p.displayName.trim().toLowerCase());
    const idMatch = teacherIds.has(p.userId.trim().toLowerCase());
    if (emailMatch || nameMatch || idMatch) {
      out.push({
        recipientType: 'staff',
        recipientId: p.userId,
        recipientRole: role,
        displayName: p.displayName || p.email || 'Teacher',
      });
    }
  }
  return out;
}

/**
 * Resolves a staff record (by id, email, or name) to its linked user_profile recipient(s).
 */
export function resolveStaffProfileRecipient(params: {
  staffRecord?: Pick<StaffRecord, 'id' | 'name' | 'email'> | null;
  profiles: DirectoryUserProfile[];
}): NotificationRecipient[] {
  if (!params.staffRecord) return [];
  const emailLower = (params.staffRecord.email || '').trim().toLowerCase();
  const nameLower = (params.staffRecord.name || '').trim().toLowerCase();
  const idLower = (params.staffRecord.id || '').trim().toLowerCase();
  const out: NotificationRecipient[] = [];
  for (const p of params.profiles) {
    if (p.approvalStatus === 'pending_review' || p.approvalStatus === 'suspended') continue;
    const role = normalizeRole(p.role);
    if (!role) continue;
    const matches =
      (emailLower && (p.email || '').trim().toLowerCase() === emailLower) ||
      p.userId.trim().toLowerCase() === idLower ||
      (nameLower && (p.displayName || '').trim().toLowerCase() === nameLower);
    if (matches) {
      out.push({
        recipientType: 'staff',
        recipientId: p.userId,
        recipientRole: role,
        displayName: p.displayName || p.email || 'Staff',
      });
    }
  }
  return out;
}

/**
 * Resolves exact audience recipients for notices without accidental cross-class leakage.
 */
export function resolveNoticeRecipients(params: {
  audience: 'everyone' | 'class' | 'section' | 'student';
  targetValue: string;
  students: StudentRecord[];
  classes: SchoolClass[];
  staff: StaffRecord[];
  profiles: DirectoryUserProfile[];
}): NotificationRecipient[] {
  const target = (params.targetValue || '').trim().toLowerCase();
  const recipients: NotificationRecipient[] = [];

  if (params.audience === 'everyone') {
    for (const st of params.students) {
      if (st.status === 'transferred') continue;
      recipients.push({ recipientType: 'student', recipientId: st.id, recipientRole: 'student', displayName: st.name });
    }
    recipients.push(...getActiveStaffProfilesByRoles(params.profiles, ['owner', 'executive', 'staff', 'teacher']));
    return recipients;
  }

  if (params.audience === 'student') {
    const matched = params.students.filter(
      (s) =>
        s.id.trim().toLowerCase() === target ||
        (s.loginId || '').trim().toLowerCase() === target ||
        s.name.trim().toLowerCase() === target
    );
    for (const st of matched) {
      recipients.push({ recipientType: 'student', recipientId: st.id, recipientRole: 'student', displayName: st.name });
    }
    return recipients;
  }

  if (params.audience === 'class') {
    const matched = params.students.filter(
      (s) => s.status !== 'transferred' && s.className.trim().toLowerCase() === target
    );
    for (const st of matched) {
      recipients.push({ recipientType: 'student', recipientId: st.id, recipientRole: 'student', displayName: st.name });
    }
    recipients.push(
      ...resolveClassTeacherRecipients({
        className: params.targetValue,
        classes: params.classes,
        staff: params.staff,
        profiles: params.profiles,
      })
    );
    return recipients;
  }

  // audience === 'section' (supports "Class 10-A", "10-A", "A", or legacy class-only "Class 10")
  const [clsPart, secPart] = target.includes('-') ? target.split('-', 2).map((x) => x.trim()) : ['', target];
  const matched = params.students.filter((s) => {
    if (s.status === 'transferred') return false;
    const sc = s.className.trim().toLowerCase();
    const ss = (s.section || '').trim().toLowerCase();
    if (clsPart && secPart) return sc === clsPart && ss === secPart;
    return (ss && `${sc}-${ss}` === target) || (ss && ss === target) || sc === target;
  });
  for (const st of matched) {
    recipients.push({ recipientType: 'student', recipientId: st.id, recipientRole: 'student', displayName: st.name });
  }
  recipients.push(
    ...resolveClassTeacherRecipients({
      className: clsPart || target,
      section: clsPart ? secPart : undefined,
      classes: params.classes,
      staff: params.staff,
      profiles: params.profiles,
    })
  );
  return recipients;
}

/**
 * Classifies FCM HTTP v1 errors so invalid tokens are cleanly deactivated and
 * only transient failures are queued for retry.
 */
export function classifyFcmError(
  httpStatus: number,
  errorCode?: string | null,
  errorMessage?: string | null
): { retryable: boolean; invalidToken: boolean; reason: string } {
  const code = (errorCode || '').trim().toUpperCase();
  const msg = (errorMessage || '').trim();
  const combined = `${code} ${msg}`.toUpperCase();

  if (
    code === 'UNREGISTERED' ||
    combined.includes('UNREGISTERED') ||
    combined.includes('REGISTRATION_TOKEN_NOT_REGISTERED') ||
    combined.includes('NOT A VALID FCM REGISTRATION TOKEN') ||
    (httpStatus === 404 && combined.includes('ENTITY'))
  ) {
    return { retryable: false, invalidToken: true, reason: msg || 'FCM token is unregistered or expired.' };
  }

  if (httpStatus === 400 && combined.includes('INVALID_ARGUMENT') && combined.includes('TOKEN')) {
    return { retryable: false, invalidToken: true, reason: msg || 'FCM token format is invalid.' };
  }

  if (httpStatus === 429 || httpStatus >= 500 || code === 'UNAVAILABLE' || code === 'INTERNAL' || code === 'QUOTA_EXCEEDED') {
    return { retryable: true, invalidToken: false, reason: msg || `Transient FCM HTTP ${httpStatus}` };
  }

  return { retryable: false, invalidToken: false, reason: msg || `FCM HTTP ${httpStatus}` };
}

export function isNotificationRouteAllowedForRole(
  role: string | null | undefined,
  actionRoute: string
): boolean {
  const route = (actionRoute || 'overview').trim().toLowerCase();
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  if (normalized === 'owner') return true;
  if (normalized === 'parent') {
    return ['overview', 'attendance', 'marks', 'academics', 'notices', 'fees'].includes(route);
  }
  if (normalized === 'teacher') {
    return ['overview', 'attendance', 'marks', 'academics', 'notices'].includes(route);
  }
  if (normalized === 'staff') {
    return ['overview', 'people', 'attendance', 'billing', 'fees', 'notices', 'operations'].includes(route);
  }
  if (normalized === 'executive') {
    return ['overview', 'people', 'attendance', 'billing', 'fees', 'academics', 'marks', 'notices', 'operations', 'audit'].includes(route);
  }
  return false;
}

export const ANDROID_NOTIFICATION_CHANNELS = [
  { id: 'sarthi_attendance', name: 'Attendance & Campus Gate', description: 'Tap-in, tap-out, late arrival, and card alerts' },
  { id: 'sarthi_academics', name: 'Academics & Marks', description: 'Exam marks, homework, timetables, and class updates' },
  { id: 'sarthi_notices', name: 'School Notices & Events', description: 'Direct notices, class circulars, and holidays' },
  { id: 'sarthi_billing', name: 'Fees & Payments', description: 'Invoices, payment confirmations, and billing status' },
  { id: 'sarthi_admin', name: 'Administration & Security', description: 'Role assignments, admissions, and security alerts' },
] as const;
