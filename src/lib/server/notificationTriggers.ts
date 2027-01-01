import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatClassLabel } from '@/lib/erpHelpers';
import {
  ADMIN_CHANGE_COLLECTIONS,
  fingerprintAdminChange,
  planAdminChangeNotifications,
  type AdminChangeDispatch,
} from '@/lib/notifications/adminChanges';
import {
  getActiveStaffProfilesByRoles,
  resolveClassTeacherRecipients,
  resolveStaffProfileRecipient,
  type NotificationEventType,
  type NotificationRecipient,
} from '@/lib/notifications/eventMatrix';
import type {
  AdmissionRecord,
  AttendanceEvent,
  NoticeRecord,
  StudentRecord,
} from '@/types/erp';
import {
  dispatchBusinessNotification,
  getActiveAdminEmails,
  loadNotificationDirectory,
} from './notifications';
import { dispatchNotice } from './noticeDispatch';
import {
  dispatchResendEmail,
  getAuthorizedAdminEmail,
  renderAdmissionEnquiryAdminEmail,
  renderRoleOrStatusAdminAuditEmail,
  renderRoleOrStatusUserEmail,
} from './policy';

function formatIstTime(timestampMs: number): string {
  const ist = new Date(timestampMs + 5.5 * 60 * 60 * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

export async function notifyNfcAttendanceEvent(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    event: AttendanceEvent;
    student?: { id: string; loginId?: string; name: string; className: string; section?: string };
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const { schoolId, event, student, actorId, actorName } = params;
  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) return;

  const clock = formatIstTime(event.timestampMs);

  if (event.eventType === 'rejected_blocked') {
    await dispatchBusinessNotification(supabase, {
      schoolId,
      eventType: 'attendance.reader_unauthorized',
      entityId: event.id,
      title: 'Unauthorized Reader Attempt',
      body: event.reason || `An unapproved device (${event.readerId}) attempted an NFC attendance scan.`,
      recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
      actorId,
      actorName,
      data: { readerId: event.readerId, dateKey: event.dateKey },
    });
    return;
  }

  if (event.eventType === 'rejected_unknown') {
    const isRevoked = /revoked/i.test(event.reason || '');
    const recipients: NotificationRecipient[] = isRevoked
      ? getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff'])
      : getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']);
    if (isRevoked && event.personId && event.personType === 'student') {
      recipients.push({
        recipientType: 'student',
        recipientId: event.personId,
        recipientRole: 'student',
        displayName: event.personName,
      });
    }
    await dispatchBusinessNotification(supabase, {
      schoolId,
      eventType: isRevoked ? 'attendance.card_revoked_tap' : 'attendance.unknown_card_tap',
      entityId: event.id,
      title: isRevoked ? 'Revoked NFC Card Scanned' : 'Unknown NFC Card Scanned',
      body: event.reason || `Card scan rejected at ${clock}.`,
      recipients,
      actorId,
      actorName,
      data: {
        personId: event.personId || '',
        dateKey: event.dateKey,
        readerId: event.readerId,
      },
    });
    return;
  }

  if (event.eventType !== 'tap_in' && event.eventType !== 'tap_out') return;

  const isLate = event.attendanceStatus === 'LATE';
  const isTapOut = event.eventType === 'tap_out';
  const eventType: NotificationEventType = isTapOut
    ? 'attendance.tap_out'
    : isLate
      ? 'attendance.tap_in_late'
      : 'attendance.tap_in_present';

  const statusLabel = isTapOut ? 'Tapped Out' : isLate ? 'Marked Late' : 'Marked Present';
  const recipients: NotificationRecipient[] = [];

  if (event.personType === 'student' && event.personId) {
    // 1. Target student / parent login
    recipients.push({
      recipientType: 'student',
      recipientId: event.personId,
      recipientRole: 'student',
      displayName: event.personName,
    });
    // 2. Assigned Class Teacher (if class/section match)
    const fullStudent = dir.students.find((s) => s.id === event.personId);
    const clsName = student?.className?.includes('-')
      ? student.className.split('-')[0]
      : fullStudent?.className || student?.className || '';
    const secName = student?.section || fullStudent?.section || (student?.className?.includes('-') ? student.className.split('-')[1] : '');
    if (clsName) {
      recipients.push(
        ...resolveClassTeacherRecipients({
          className: clsName,
          section: secName,
          classes: dir.classes,
          staff: dir.staff,
          profiles: dir.profiles,
        })
      );
    }
    // 3. Alert Owner/Executive on late arrival
    if (isLate) {
      recipients.push(...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']));
    }
  } else if (event.personType === 'teacher' && event.personId) {
    const matchedStaff = dir.staff.find((t) => t.id === event.personId);
    recipients.push(
      ...resolveStaffProfileRecipient({ staffRecord: matchedStaff, profiles: dir.profiles }),
      ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive'])
    );
  }

  await dispatchBusinessNotification(supabase, {
    schoolId,
    eventType,
    entityId: event.id,
    bucket: event.dateKey,
    title: `${event.personName} — ${statusLabel}`,
    body: `${event.personName} (${student?.className || event.personType}) was ${statusLabel.toLowerCase()} at ${clock} on ${event.dateKey}.`,
    recipients,
    actorId,
    actorName,
    actionRoute: 'attendance',
    data: {
      personId: event.personId,
      personType: event.personType,
      attendanceStatus: event.attendanceStatus || statusLabel.toUpperCase(),
      dateKey: event.dateKey,
      eventType: event.eventType,
    },
  });
}

export async function notifyMarksPublished(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    examName: string;
    subject: string;
    className: string;
    section: string;
    teacherActorId: string;
    teacherActorName: string;
    sendToStudent: boolean;
    sendToClassTeacher: boolean;
    studentResults: { student: StudentRecord; score: number; maxScore: number; grade: string }[];
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;

  const bucket = new Date().toISOString().slice(0, 10);

  if (params.sendToStudent) {
    await Promise.all(
      params.studentResults.map((item) =>
        dispatchBusinessNotification(supabase, {
          schoolId: params.schoolId,
          eventType: 'marks.published_student',
          entityId: `${params.examName}:${params.subject}:${item.student.id}`,
          bucket,
          title: `${params.subject} Marks Published`,
          body: `${item.student.name}: ${item.score}/${item.maxScore} (Grade ${item.grade}) in ${params.examName}. Shared by ${params.teacherActorName}.`,
          recipients: [
            {
              recipientType: 'student',
              recipientId: item.student.id,
              recipientRole: 'student',
              displayName: item.student.name,
            },
          ],
          actorId: params.teacherActorId,
          actorName: params.teacherActorName,
          actionRoute: 'marks',
          data: {
            studentId: item.student.id,
            examName: params.examName,
            subject: params.subject,
            grade: item.grade,
          },
        })
      )
    );
  }

  if (params.sendToClassTeacher && params.className) {
    const classTeachers = resolveClassTeacherRecipients({
      className: params.className,
      section: params.section,
      classes: dir.classes,
      staff: dir.staff,
      profiles: dir.profiles,
    });
    const recipients = [
      ...classTeachers,
      ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    ];
    const classLabel = formatClassLabel(params.className, params.section, Boolean(params.section));
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'marks.published_class_teacher',
      entityId: `${params.examName}:${classLabel}:${params.subject}`,
      bucket,
      title: `Marks Submitted: ${params.subject} (${classLabel})`,
      body: `${params.teacherActorName} submitted ${params.examName} marks for ${params.studentResults.length} student(s) in ${classLabel}.`,
      recipients,
      actorId: params.teacherActorId,
      actorName: params.teacherActorName,
      actionRoute: 'academics',
      data: {
        examName: params.examName,
        subject: params.subject,
        className: params.className,
        section: params.section,
        studentCount: params.studentResults.length,
      },
    });
  }
}

export async function notifyUserRoleOrStatusChanged(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    actorId: string;
    actorName: string;
    targetUserId: string;
    targetEmail: string | null;
    previousRole: string;
    nextRole: string;
    previousStatus: string;
    nextStatus: string;
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  const owners = dir ? getActiveStaffProfilesByRoles(dir.profiles, ['owner']) : [];
  const targetRecipient: NotificationRecipient = {
    recipientType: 'staff',
    recipientId: params.targetUserId,
    recipientRole: (params.nextRole as NotificationRecipient['recipientRole']) || 'staff',
    displayName: params.targetEmail || params.targetUserId,
  };

  if (params.nextRole !== params.previousRole) {
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'auth.role_changed',
      entityId: `${params.targetUserId}:${params.nextRole}`,
      bucket: new Date().toISOString().slice(0, 16),
      title: 'Your Portal Role Was Updated',
      body: `Your role changed from ${params.previousRole} to ${params.nextRole} by ${params.actorName}.`,
      recipients: [targetRecipient],
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'overview',
      data: {
        targetUserId: params.targetUserId,
        previousRole: params.previousRole,
        nextRole: params.nextRole,
      },
    });
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'auth.role_changed',
      entityId: `${params.targetUserId}:${params.nextRole}`,
      bucket: new Date().toISOString().slice(0, 16),
      title: 'User role updated',
      body: `${params.actorName} changed ${params.targetEmail || params.targetUserId}'s role from ${params.previousRole} to ${params.nextRole}.`,
      recipients: owners,
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'audit',
      data: {
        targetUserId: params.targetUserId,
        previousRole: params.previousRole,
        nextRole: params.nextRole,
      },
    });
  }

  if (params.nextStatus !== params.previousStatus) {
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'auth.access_status_changed',
      entityId: `${params.targetUserId}:${params.nextStatus}`,
      bucket: new Date().toISOString().slice(0, 16),
      title: `Account Status: ${params.nextStatus.replace('_', ' ')}`,
      body: `${params.actorName} changed the account access status for ${params.targetEmail || params.targetUserId} to ${params.nextStatus.replace('_', ' ')}.`,
      recipients: [targetRecipient],
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'overview',
      data: {
        targetUserId: params.targetUserId,
        previousStatus: params.previousStatus,
        nextStatus: params.nextStatus,
      },
    });
  }

  if (params.nextStatus !== params.previousStatus) {
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'auth.access_status_changed',
      entityId: `${params.targetUserId}:${params.nextStatus}`,
      bucket: new Date().toISOString().slice(0, 16),
      title: `Account status updated: ${params.nextStatus.replace('_', ' ')}`,
      body: `${params.actorName} changed the account access status for ${params.targetEmail || params.targetUserId} to ${params.nextStatus.replace('_', ' ')}.`,
      recipients: owners,
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'audit',
      data: {
        targetUserId: params.targetUserId,
        previousStatus: params.previousStatus,
        nextStatus: params.nextStatus,
      },
    });
  }

  const roleChanged = params.nextRole !== params.previousRole;
  const statusChanged = params.nextStatus !== params.previousStatus;
  if (!roleChanged && !statusChanged) return;

  const timestampIso = new Date().toISOString();
  const portalUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const emailTasks: Promise<unknown>[] = [];

  const targetEmail = (params.targetEmail || '').trim().toLowerCase();
  if (targetEmail && targetEmail.includes('@') && !targetEmail.includes(' ')) {
    const userEmail = renderRoleOrStatusUserEmail({
      targetEmail,
      previousRole: params.previousRole,
      nextRole: params.nextRole,
      previousStatus: params.previousStatus,
      nextStatus: params.nextStatus,
      timestampIso,
      portalUrl: portalUrl || undefined,
    });
    emailTasks.push(
      dispatchResendEmail({
        to: targetEmail,
        subject: userEmail.subject,
        html: userEmail.html,
        text: userEmail.text,
      })
    );
  }

  const adminEmails = getActiveAdminEmails(dir, getAuthorizedAdminEmail());

  if (adminEmails.length > 0) {
    const adminEmail = renderRoleOrStatusAdminAuditEmail({
      targetUserId: params.targetUserId,
      targetEmail: targetEmail || null,
      actorName: params.actorName,
      previousRole: params.previousRole,
      nextRole: params.nextRole,
      previousStatus: params.previousStatus,
      nextStatus: params.nextStatus,
      timestampIso,
      portalUrl: portalUrl || undefined,
    });
    for (const recipient of adminEmails) {
      emailTasks.push(
        dispatchResendEmail({
          to: recipient,
          subject: adminEmail.subject,
          html: adminEmail.html,
          text: adminEmail.text,
        })
      );
    }
  }

  if (emailTasks.length > 0) {
    await Promise.allSettled(emailTasks);
  }
}

export async function notifyStudentPasswordEvent(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    loginId: string;
    kind: 'reset_by_admin' | 'changed_by_student';
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const isReset = params.kind === 'reset_by_admin';
  const dir = isReset ? await loadNotificationDirectory(supabase, params.schoolId).catch(() => null) : null;
  const recipients: NotificationRecipient[] = [
    { recipientType: 'student', recipientId: params.studentId, recipientRole: 'student', displayName: params.loginId },
  ];
  if (isReset && dir) {
    recipients.push(...getActiveStaffProfilesByRoles(dir.profiles, ['owner']));
  }

  // Strictly NEVER include password values in notification title/body/data
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: isReset ? 'auth.student_password_reset' : 'auth.student_password_changed',
    entityId: `${params.studentId}:${params.kind}`,
    bucket: new Date().toISOString().slice(0, 16),
    title: isReset ? 'Portal Password Reset' : 'Password Updated Successfully',
    body: isReset
      ? `Your Student Portal password (${params.loginId}) was reset by ${params.actorName}. You will be asked to set a new password on next sign-in.`
      : `Your Student Portal password (${params.loginId}) was updated. Contact the school office if you did not make this change.`,
    recipients,
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'overview',
    data: { studentId: params.studentId },
  });
}

export async function notifyAdmissionSubmitted(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    admissionId: string;
    applicantName: string;
    targetClass: string;
    guardianName: string;
    phone?: string;
    email?: string;
    notes?: string;
    documentName?: string;
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  const tasks: Promise<unknown>[] = [];

  if (dir) {
    tasks.push(
      dispatchBusinessNotification(supabase, {
        schoolId: params.schoolId,
        eventType: 'admissions.enquiry_submitted',
        entityId: params.admissionId,
        title: `New Admission Enquiry: ${params.applicantName}`,
        body: `${params.applicantName} applied for ${params.targetClass}. Guardian: ${params.guardianName}.`,
        recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']),
        actionRoute: 'people',
        data: {
          admissionId: params.admissionId,
          targetClass: params.targetClass,
        },
      }).catch(() => {})
    );
  }

  // Send Resend email to primary admin and all active owner/admin emails (deduplicated)
  const adminEmails = getActiveAdminEmails(dir, getAuthorizedAdminEmail());

  if (adminEmails.length > 0) {
    const portalBase = (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      ''
    )
      .trim()
      .replace(/\/$/, '');
    const emailContent = renderAdmissionEnquiryAdminEmail({
      schoolId: params.schoolId,
      admissionId: params.admissionId,
      applicantName: params.applicantName,
      targetClass: params.targetClass,
      guardianName: params.guardianName,
      phone: params.phone,
      email: params.email,
      notes: params.notes,
      documentName: params.documentName,
      timestampIso: new Date().toISOString(),
      adminPortalUrl: portalBase || undefined,
    });
    for (const to of adminEmails) {
      tasks.push(
        dispatchResendEmail({
          to,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
        })
      );
    }
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

export async function notifySettingsUpdated(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    schoolName: string;
    cutoffTime: string;
    actorId: string;
    actorName: string;
    /** Labels of fields that actually changed; empty array = no-op, skip. */
    changedLabels?: string[];
    mutationAt?: string;
  }
): Promise<void> {
  if (params.changedLabels && params.changedLabels.length === 0) return;
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;
  const minute = (params.mutationAt || new Date().toISOString()).slice(0, 16);
  const labels = (params.changedLabels ?? []).slice(0, 8);
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'settings.updated',
    entityId: `settings:${params.schoolId}`,
    bucket: `${fingerprintAdminChange(['settings', labels, params.cutoffTime])}:${minute}`,
    title: 'School settings updated',
    body:
      `${params.actorName} updated school settings for ${params.schoolName}` +
      (labels.length > 0 ? ` (${labels.join(', ')})` : '') +
      `. Attendance cutoff: ${params.cutoffTime}.`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'audit',
    data: {
      cutoffTime: params.cutoffTime,
      ...(labels.length > 0 ? { changedFields: labels.join(', ') } : {}),
    },
  });
}

export async function notifyWebsitePublished(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    version: number;
    rolledBack?: boolean;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'website.published',
    entityId: `website:${params.schoolId}:v${params.version}`,
    title: params.rolledBack
      ? `Website rolled back (v${params.version})`
      : `Website published (v${params.version})`,
    body: `${params.actorName} ${params.rolledBack ? 'rolled back the website configuration, published as' : 'published website version'} v${params.version}.`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'audit',
    data: { version: params.version, rolledBack: Boolean(params.rolledBack) },
  });
}

async function executeAdminChangeDispatches(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    collection: string;
    record: Record<string, unknown>;
    dispatches: AdminChangeDispatch[];
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  for (const dispatch of params.dispatches) {
    if (dispatch.via === 'notice_dispatch') {
      const channel = String(params.record.channel || 'portal_push').toLowerCase();
      if (channel === 'whatsapp' || channel === 'both') {
        // Channel-aware publish incl. WhatsApp outbox (dedupes by notice id).
        await dispatchNotice(supabase, {
          schoolId: params.schoolId,
          notice: params.record as unknown as NoticeRecord,
          actorId: params.actorId,
          actorName: params.actorName,
        });
        continue;
      }
      // Portal-push publish goes through the planner dispatch so the
      // fingerprint+minute bucket lets a re-publish after unpublish notify
      // again, while a retried dispatch of the same publish dedupes.
    }
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: dispatch.eventType,
      entityId: dispatch.entityId,
      bucket: dispatch.bucket,
      title: dispatch.title,
      body: dispatch.body,
      recipients: dispatch.recipients,
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: dispatch.actionRoute,
      data: dispatch.data,
    });
  }
}

/**
 * Generic + domain notifications for one committed ERP upsert batch.
 * Planning (recipients, transitions, no-op suppression, dedupe bucket) lives
 * in the pure planner; this function only loads the directory and executes.
 * Admission creation keeps its dedicated email + enquiry flow.
 */
export async function notifyErpCollectionMutation(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    collection: string;
    records: Record<string, unknown>[];
    previousById: Map<string, Record<string, unknown>>;
    actorId: string;
    actorName: string;
    mutationAt?: string;
  }
): Promise<void> {
  const { schoolId, collection, records, previousById, actorId, actorName } = params;
  if (records.length === 0 || !ADMIN_CHANGE_COLLECTIONS[collection]) return;

  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) return;
  const mutationAt = params.mutationAt || new Date().toISOString();

  for (const raw of records.slice(0, 25)) {
    const id = String(raw.id || '');
    if (!id) continue;
    const prev = previousById.get(id) ?? null;

    if (collection === 'admissions' && !prev) {
      const adm = raw as unknown as AdmissionRecord;
      await notifyAdmissionSubmitted(supabase, {
        schoolId,
        admissionId: adm.id,
        applicantName: adm.applicantName,
        targetClass: adm.targetClass,
        guardianName: adm.guardianName,
      });
      continue;
    }

    const dispatches = planAdminChangeNotifications({
      collection,
      record: raw,
      previous: prev,
      actorId,
      actorName,
      directory: dir,
      mutationAt,
    });
    await executeAdminChangeDispatches(supabase, {
      schoolId,
      collection,
      record: raw,
      dispatches,
      actorId,
      actorName,
    });
  }
}

/** Notifications for one committed ERP delete (record = deleted snapshot). */
export async function notifyErpCollectionDeletion(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    collection: string;
    record: Record<string, unknown>;
    actorId: string;
    actorName: string;
    mutationAt?: string;
  }
): Promise<void> {
  const { schoolId, collection, record, actorId, actorName } = params;
  if (!ADMIN_CHANGE_COLLECTIONS[collection]) return;
  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) return;
  const dispatches = planAdminChangeNotifications({
    collection,
    record,
    previous: record,
    deleted: true,
    actorId,
    actorName,
    directory: dir,
    mutationAt: params.mutationAt || new Date().toISOString(),
  });
  await executeAdminChangeDispatches(supabase, {
    schoolId,
    collection,
    record,
    dispatches,
    actorId,
    actorName,
  });
}

export interface FeeOfferNotificationInput {
  id: string;
  code: string;
  title: string;
  description?: string;
  offerType?: string;
  scope: string;
  isPublic?: boolean;
  isActive: boolean;
  targetClassNames: string[];
  targetStudentIds: string[];
  discountPaise?: number;
  discountBps?: number;
  bundleMonths?: number;
  bundleTotalPaise?: number;
  applicablePeriods?: string[];
  minMonths?: number;
  startDate?: string;
  expiryDate: string;
  maxRedemptions?: number | null;
}

/**
 * Fee-offer lifecycle: publish/activate notifies eligible students plus
 * other admins/staff; edit/deactivate/delete notifies other admins/staff
 * only (no student spam for admin bookkeeping).
 */
export async function notifyFeeOfferMutation(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    action: 'created' | 'updated' | 'deleted';
    offer: FeeOfferNotificationInput;
    previous?: FeeOfferNotificationInput | null;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const { schoolId, action, offer, actorId, actorName } = params;
  const previous = params.previous ?? null;
  const activated =
    offer.isActive && (action === 'created' || (previous !== null && !previous.isActive));
  const deactivated = action === 'updated' && previous?.isActive === true && !offer.isActive;
  if (action === 'updated' && previous) {
    const fingerprint = (o: FeeOfferNotificationInput) =>
      fingerprintAdminChange([
        o.code, o.title, o.description ?? '', o.offerType ?? '', o.scope,
        o.isPublic ?? false, o.isActive,
        [...o.targetClassNames].sort(), [...o.targetStudentIds].sort(),
        o.discountPaise ?? 0, o.discountBps ?? 0, o.bundleMonths ?? 0,
        o.bundleTotalPaise ?? 0, [...(o.applicablePeriods ?? [])].sort(),
        o.minMonths ?? 0, o.startDate ?? '', o.expiryDate,
        o.maxRedemptions ?? null,
      ]);
    if (fingerprint(offer) === fingerprint(previous)) return; // no-op edit
  }

  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) return;
  const minute = new Date().toISOString().slice(0, 16);
  const bucket = `${fingerprintAdminChange([
    'fee_offer', action, previous, offer,
  ])}:${minute}`;
  const verb = activated
    ? 'published'
    : deactivated
      ? 'deactivated'
      : action === 'deleted'
        ? 'deleted'
        : action;

  if (activated) {
    const eligible = dir.students.filter((s) => {
      if (s.status === 'transferred') return false;
      if (offer.scope === 'global') return true;
      if (offer.scope === 'class') {
        return offer.targetClassNames.some(
          (c) => c.trim().toLowerCase() === s.className.trim().toLowerCase()
        );
      }
      if (offer.scope === 'student') return offer.targetStudentIds.includes(s.id);
      return false;
    });
    await dispatchBusinessNotification(supabase, {
      schoolId,
      eventType: 'billing.offer_available',
      entityId: offer.id,
      bucket,
      title: `Fee offer available: ${offer.title}`,
      body: `${actorName} published the fee offer "${offer.title}" (${offer.code})${offer.expiryDate ? `, valid until ${offer.expiryDate}` : ''}.`,
      recipients: eligible.map((s) => ({
        recipientType: 'student' as const,
        recipientId: s.id,
        recipientRole: 'student' as const,
        displayName: s.name,
      })),
      actorId,
      actorName,
      actionRoute: 'fees',
      data: { offerId: offer.id, code: offer.code, scope: offer.scope },
    });
  }

  await dispatchBusinessNotification(supabase, {
    schoolId,
    eventType: activated ? 'admin.record_published' : 'billing.offer_updated',
    entityId: offer.id,
    bucket,
    title: `Fee offer ${verb}: ${offer.title}`,
    body: `${actorName} ${verb} the fee offer "${offer.title}" (${offer.code}).`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId,
    actorName,
    actionRoute: 'audit',
    data: { offerId: offer.id, code: offer.code, scope: offer.scope, action },
  });
  await dispatchBusinessNotification(supabase, {
    schoolId,
    eventType: activated ? 'admin.record_published' : 'billing.offer_updated',
    entityId: offer.id,
    bucket,
    title: `Fee offer ${verb}: ${offer.title}`,
    body: `${actorName} ${verb} the fee offer "${offer.title}" (${offer.code}).`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['staff']),
    actorId,
    actorName,
    actionRoute: 'fees',
    data: { offerId: offer.id, code: offer.code, scope: offer.scope, action },
  });
}

/**
 * Billing-settings change: other owner/executive admins only, changed-field
 * labels only (bank/UPI values never leave the settings record).
 */
export async function notifyBillingSettingsUpdated(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    changedLabels: string[];
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  if (params.changedLabels.length === 0) return;
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;
  const labels = [...new Set(params.changedLabels)].slice(0, 8);
  const minute = new Date().toISOString().slice(0, 16);
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'settings.updated',
    entityId: `billing-settings:${params.schoolId}`,
    bucket: `${fingerprintAdminChange(['billing-settings', labels])}:${minute}`,
    title: 'Billing settings updated',
    body: `${params.actorName} updated billing settings (${labels.join(', ')}).`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'audit',
    data: { changedFields: labels.join(', ') },
  });
}

// =============================================================================
// Billing & Fee Management Notification Triggers (additive)
// =============================================================================

/**
 * Fee change (historical/current/future month, special fee, or class fee):
 * other owner/executive admins only, never the actor. Amounts and periods
 * are included because this is an admin audit copy, not a student message.
 */
export async function notifyStudentFeeChanged(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    studentName: string;
    scope: 'month' | 'special' | 'class';
    periods: string[];
    effectiveFromPeriod?: string;
    monthlyFeePaise: number;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;
  const minute = new Date().toISOString().slice(0, 16);
  const when =
    params.scope === 'month'
      ? `for ${params.periods.join(', ')}`
      : `from ${params.effectiveFromPeriod || params.periods[0] || 'current month'}`;
  const subject =
    params.scope === 'class' ? `class fee (${params.studentName})` : `fee for ${params.studentName}`;
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'billing.fee_changed',
    entityId: params.studentId,
    bucket: `${fingerprintAdminChange([
      'fee_changed', params.scope, params.studentId, params.periods,
      params.effectiveFromPeriod || '', params.monthlyFeePaise,
    ])}:${minute}`,
    title: 'Student fee changed',
    body: `${params.actorName} changed the ${subject} ${when} to ₹${Math.round(params.monthlyFeePaise / 100).toLocaleString('en-IN')} per month.`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'audit',
    data: {
      studentId: params.studentId,
      scope: params.scope,
      periods: params.periods.join(','),
      effectiveFromPeriod: params.effectiveFromPeriod || '',
      monthlyFeePaise: params.monthlyFeePaise,
    },
  });
}

export async function notifyMonthlyInvoiceGenerated(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    period: string;
    createdCount: number;
    totalPaise: number;
    studentIds?: string[];
    actorId?: string;
    actorName?: string;
  }
): Promise<void> {
  if (params.createdCount <= 0) return;
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;

  const totalRupees = Math.round(params.totalPaise / 100);
  const recipients: NotificationRecipient[] = [
    ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']),
  ];

  if (params.studentIds && params.studentIds.length > 0) {
    for (const sid of params.studentIds) {
      const stu = dir.students.find((s) => s.id === sid);
      recipients.push({
        recipientType: 'student',
        recipientId: sid,
        recipientRole: 'student',
        displayName: stu?.name || sid,
      });
    }
  }

  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'billing.monthly_invoice_generated',
    entityId: `monthly:${params.period}`,
    title: `Monthly Fee Invoices Generated (${params.period})`,
    body: `${params.createdCount} invoice(s) generated for ${params.period} (Total: ₹${totalRupees.toLocaleString('en-IN')}).`,
    recipients,
    actorId: params.actorId || 'system:monthly-billing',
    actorName: params.actorName || 'Monthly Billing',
    actionRoute: 'fees',
    data: {
      period: params.period,
      createdCount: params.createdCount,
      totalPaise: params.totalPaise,
    },
  });
}

export async function notifyPaymentReminder(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    studentName: string;
    outstandingPaise: number;
    periods: string[];
    customMessage?: string;
    actorId: string;
    actorName: string;
    dedupeBucket?: string;
  }
): Promise<{ sent: boolean }> {
  const outstandingRupees = Math.round(params.outstandingPaise / 100);
  const bucket = params.dedupeBucket || new Date().toISOString().slice(0, 10); // daily dedupe
  const periodsLabel = params.periods.length > 0 ? params.periods.join(', ') : 'current dues';
  const body =
    params.customMessage?.trim() ||
    `Fee reminder for ${params.studentName}: ₹${outstandingRupees.toLocaleString('en-IN')} pending for ${periodsLabel}. Please pay via the Student Portal.`;

  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'billing.payment_reminder',
    entityId: `remind:${params.studentId}`,
    bucket,
    title: `Fee Payment Reminder — ₹${outstandingRupees.toLocaleString('en-IN')}`,
    body,
    recipients: [
      {
        recipientType: 'student',
        recipientId: params.studentId,
        recipientRole: 'student',
        displayName: params.studentName,
      },
    ],
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'fees',
    data: {
      studentId: params.studentId,
      outstandingPaise: params.outstandingPaise,
    },
  });

  return { sent: true };
}

export async function notifyPaymentSubmitted(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    submissionId: string;
    studentId: string;
    studentName: string;
    className: string;
    submittedAmountPaise: number;
    paymentMode: string;
    referenceUtr?: string;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;

  const amountRupees = (params.submittedAmountPaise / 100).toLocaleString('en-IN');
  const recipients = getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']);
  const adminEmails = getActiveAdminEmails(dir, getAuthorizedAdminEmail());
  const tasks: Promise<unknown>[] = [
    dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'billing.payment_submitted',
      entityId: params.submissionId,
      title: `Payment Submitted: ${params.studentName}`,
      body: `${params.actorName} submitted ₹${amountRupees} via ${params.paymentMode.toUpperCase()}${params.referenceUtr ? ` (Ref: ${params.referenceUtr})` : ''} for ${params.className || 'Student'}. Pending verification.`,
      recipients,
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'fees',
      data: {
        submissionId: params.submissionId,
        studentId: params.studentId,
        submittedAmountPaise: params.submittedAmountPaise,
        paymentMode: params.paymentMode,
      },
    }).catch(() => {}),
  ];

  if (adminEmails.length > 0) {
    const modeLabel = params.paymentMode.toUpperCase();
    const subject = `[Success Sarthi] Payment submitted: ${params.studentName} (₹${amountRupees})`;
    const refLine = params.referenceUtr ? `Reference / UTR: ${params.referenceUtr}` : 'Reference / UTR: Not provided';
    const text = [
      `A new fee payment submission is pending verification.`,
      `Student: ${params.studentName} (${params.className || 'Student'})`,
      `Amount: ₹${amountRupees}`,
      `Mode: ${modeLabel}`,
      refLine,
      `Submission ID: ${params.submissionId}`,
    ].join('\n');
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;color:#0f172a;">
        <h2 style="margin:0 0 12px;color:#0f172a;">Payment Submitted for Verification</h2>
        <p style="margin:0 0 8px;"><strong>Student:</strong> ${esc(params.studentName)} (${esc(params.className || 'Student')})</p>
        <p style="margin:0 0 8px;"><strong>Amount:</strong> ₹${esc(amountRupees)}</p>
        <p style="margin:0 0 8px;"><strong>Mode:</strong> ${esc(modeLabel)}</p>
        <p style="margin:0 0 8px;"><strong>Reference / UTR:</strong> ${esc(params.referenceUtr || 'Not provided')}</p>
        <p style="margin:0 0 8px;"><strong>Submission ID:</strong> ${esc(params.submissionId)}</p>
      </div>
    `.trim();
    for (const to of adminEmails) {
      tasks.push(dispatchResendEmail({ to, subject, html, text }));
    }
  }

  await Promise.allSettled(tasks);
}

export async function notifyPaymentVerified(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    submissionId: string;
    receiptId: string;
    receiptNumber: string;
    studentId: string;
    studentName: string;
    verifiedAmountPaise: number;
    advanceCreditPaise: number;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const amountRupees = (params.verifiedAmountPaise / 100).toLocaleString('en-IN');
  const recipient: NotificationRecipient = {
    recipientType: 'student',
    recipientId: params.studentId,
    recipientRole: 'student',
    displayName: params.studentName,
  };

  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'billing.payment_verified',
    entityId: params.submissionId,
    title: `Payment Verified (${params.receiptNumber})`,
    body: `${params.actorName} verified your payment of ₹${amountRupees}. Receipt ${params.receiptNumber} is ready to download.`,
    recipients: [recipient],
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'fees',
    data: {
      submissionId: params.submissionId,
      receiptId: params.receiptId,
      receiptNumber: params.receiptNumber,
      verifiedAmountPaise: params.verifiedAmountPaise,
    },
  });

  if (params.advanceCreditPaise > 0) {
    const advanceRupees = (params.advanceCreditPaise / 100).toLocaleString('en-IN');
    await dispatchBusinessNotification(supabase, {
      schoolId: params.schoolId,
      eventType: 'billing.advance_received',
      entityId: `${params.submissionId}:advance`,
      title: `Advance Credit Added: ₹${advanceRupees}`,
      body: `₹${advanceRupees} from receipt ${params.receiptNumber} has been credited as advance fee balance for future months.`,
      recipients: [recipient],
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'fees',
      data: {
        submissionId: params.submissionId,
        receiptNumber: params.receiptNumber,
        advanceCreditPaise: params.advanceCreditPaise,
      },
    });
  }
}

export async function notifyPaymentRejected(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    submissionId: string;
    studentId: string;
    studentName: string;
    reason: string;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'billing.payment_rejected',
    entityId: params.submissionId,
    title: 'Fee Payment Could Not Be Verified',
    body: `${params.actorName} could not verify your submitted payment. Reason: ${params.reason}. Please review and resubmit with valid proof.`,
    recipients: [
      {
        recipientType: 'student',
        recipientId: params.studentId,
        recipientRole: 'student',
        displayName: params.studentName,
      },
    ],
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'fees',
    data: {
      submissionId: params.submissionId,
      reason: params.reason.slice(0, 200),
    },
  });
}
