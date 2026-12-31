import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatClassLabel } from '@/lib/erpHelpers';
import {
  getActiveStaffProfilesByRoles,
  resolveClassTeacherRecipients,
  resolveNoticeRecipients,
  resolveStaffProfileRecipient,
  type NotificationEventType,
  type NotificationRecipient,
} from '@/lib/notifications/eventMatrix';
import type {
  AcademicItem,
  AdmissionRecord,
  AttendanceEvent,
  FeeBill,
  HolidayEvent,
  InventoryItem,
  NoticeRecord,
  SchoolClass,
  StaffRecord,
  StudentRecord,
} from '@/types/erp';
import {
  dispatchBusinessNotification,
  getActiveAdminEmails,
  loadNotificationDirectory,
} from './notifications';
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
      recipients: [targetRecipient, ...owners],
      actorId: params.actorId,
      actorName: params.actorName,
      actionRoute: 'overview',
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
      body: `Account access status for ${params.targetEmail || params.targetUserId} changed to ${params.nextStatus.replace('_', ' ')}.`,
      recipients: [targetRecipient, ...owners],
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
      ? `Your Student Portal password (${params.loginId}) was reset by school administration. You will be asked to set a new password on next sign-in.`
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
  }
): Promise<void> {
  const dir = await loadNotificationDirectory(supabase, params.schoolId).catch(() => null);
  if (!dir) return;
  await dispatchBusinessNotification(supabase, {
    schoolId: params.schoolId,
    eventType: 'settings.updated',
    entityId: `settings:${params.schoolId}`,
    bucket: new Date().toISOString().slice(0, 16),
    title: 'School Settings Updated',
    body: `${params.actorName} updated settings for ${params.schoolName} (Attendance cutoff: ${params.cutoffTime}).`,
    recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
    actorId: params.actorId,
    actorName: params.actorName,
    actionRoute: 'settings',
    data: { cutoffTime: params.cutoffTime },
  });
}

export async function notifyErpCollectionMutation(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    collection: string;
    records: Record<string, unknown>[];
    previousById: Map<string, Record<string, unknown>>;
    actorId: string;
    actorName: string;
  }
): Promise<void> {
  const { schoolId, collection, records, previousById, actorId, actorName } = params;
  if (records.length === 0) return;

  const supported = new Set([
    'students',
    'admissions',
    'staff',
    'classes',
    'attendance',
    'bills',
    'notices',
    'academics',
    'inventory',
    'holidays',
    'content',
  ]);
  if (!supported.has(collection)) return;

  const dir = await loadNotificationDirectory(supabase, schoolId).catch(() => null);
  if (!dir) return;

  const nowBucket = new Date().toISOString().slice(0, 16);

  for (const raw of records.slice(0, 25)) {
    const id = String(raw.id || '');
    const prev = previousById.get(id);

    if (collection === 'notices') {
      const notice = raw as unknown as NoticeRecord;
      if (prev && prev.status === 'sent' && notice.status === 'sent') continue;
      if (notice.status !== 'sent') continue;
      const recipients = resolveNoticeRecipients({
        audience: notice.audience,
        targetValue: notice.targetValue,
        students: dir.students,
        classes: dir.classes,
        staff: dir.staff,
        profiles: dir.profiles,
      });
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'notices.published',
        entityId: notice.id,
        title: notice.title,
        body: notice.body,
        recipients,
        actorId,
        actorName: notice.senderName || actorName,
        actionRoute: 'notices',
        data: {
          noticeId: notice.id,
          audience: notice.audience,
          targetValue: notice.targetValue,
        },
      });
    } else if (collection === 'academics') {
      const item = raw as unknown as AcademicItem;
      if (!item.published) continue;
      if (prev && prev.published === true && prev.title === item.title && prev.dateOrSlot === item.dateOrSlot) {
        continue;
      }
      const clsLower = item.className.trim().toLowerCase();
      const secLower = item.section.trim().toLowerCase();
      const targetStudents = dir.students.filter(
        (s) =>
          s.status !== 'transferred' &&
          s.className.trim().toLowerCase() === clsLower &&
          (!secLower || s.section.trim().toLowerCase() === secLower)
      );
      const recipients: NotificationRecipient[] = targetStudents.map((s) => ({
        recipientType: 'student',
        recipientId: s.id,
        recipientRole: 'student',
        displayName: s.name,
      }));
      recipients.push(
        ...resolveClassTeacherRecipients({
          className: item.className,
          section: item.section,
          classes: dir.classes,
          staff: dir.staff,
          profiles: dir.profiles,
        })
      );
      const kindLabel = item.kind === 'homework' ? 'Homework' : item.kind === 'exam' ? 'Exam Schedule' : 'Timetable';
      const itemClassLabel = formatClassLabel(item.className, item.section, Boolean(item.section));
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'academics.published',
        entityId: item.id,
        bucket: prev ? nowBucket : undefined,
        title: `New ${kindLabel}: ${item.subject}`,
        body: `${item.title} (${itemClassLabel}) — ${item.dateOrSlot}.`,
        recipients,
        actorId,
        actorName: item.teacherName || actorName,
        actionRoute: 'academics',
        data: {
          academicId: item.id,
          kind: item.kind,
          className: item.className,
          section: item.section,
        },
      });
    } else if (collection === 'bills') {
      const bill = raw as unknown as FeeBill;
      const isNew = !prev;
      const statusChanged = prev && prev.status !== bill.status;
      if (!isNew && !statusChanged) continue;

      const recipients: NotificationRecipient[] = [];
      if (bill.studentId) {
        recipients.push({
          recipientType: 'student',
          recipientId: bill.studentId,
          recipientRole: 'student',
          displayName: bill.studentName,
        });
      }
      recipients.push(...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']));

      const eventType: NotificationEventType =
        bill.status === 'paid'
          ? 'billing.bill_paid'
          : isNew
            ? 'billing.bill_created'
            : 'billing.bill_status_updated';
      const title =
        bill.status === 'paid'
          ? `Fee Payment Confirmed (${bill.billNumber})`
          : isNew
            ? `New Fee Invoice (${bill.billNumber})`
            : `Invoice Updated: ${bill.status.toUpperCase()}`;
      const body = `${bill.studentName} (${bill.className}) — ₹${bill.total} via ${bill.paymentMode.toUpperCase()}. Status: ${bill.status}.`;
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType,
        entityId: `${bill.id}:${bill.status}`,
        title,
        body,
        recipients,
        actorId,
        actorName,
        actionRoute: 'fees',
        data: {
          billId: bill.id,
          billNumber: bill.billNumber,
          status: bill.status,
          total: bill.total,
        },
      });
    } else if (collection === 'students') {
      const student = raw as unknown as StudentRecord;
      if (!prev) {
        const recipients: NotificationRecipient[] = [
          ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
          ...resolveClassTeacherRecipients({
            className: student.className,
            section: student.section,
            classes: dir.classes,
            staff: dir.staff,
            profiles: dir.profiles,
          }),
        ];
        const studentClassLabel = formatClassLabel(student.className, student.section, Boolean(student.section));
        await dispatchBusinessNotification(supabase, {
          schoolId,
          eventType: 'students.enrolled',
          entityId: student.id,
          title: `Student Enrolled: ${student.name}`,
          body: `${student.name} (${student.loginId || student.id}) joined Class ${studentClassLabel}.`,
          recipients,
          actorId,
          actorName,
          actionRoute: 'people',
          data: { studentId: student.id, className: studentClassLabel },
        });
      } else if (prev.cardStatus !== 'revoked' && student.cardStatus === 'revoked') {
        const recipients: NotificationRecipient[] = [
          { recipientType: 'student', recipientId: student.id, recipientRole: 'student', displayName: student.name },
          ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
        ];
        await dispatchBusinessNotification(supabase, {
          schoolId,
          eventType: 'students.card_revoked',
          entityId: `${student.id}:revoked`,
          bucket: nowBucket,
          title: 'NFC Card Revoked',
          body: `The NFC attendance card for ${student.name} (${student.loginId || student.id}) has been revoked by administration.`,
          recipients,
          actorId,
          actorName,
          actionRoute: 'attendance',
          data: { studentId: student.id },
        });
      }
    } else if (collection === 'admissions') {
      const adm = raw as unknown as AdmissionRecord;
      if (!prev) {
        await notifyAdmissionSubmitted(supabase, {
          schoolId,
          admissionId: adm.id,
          applicantName: adm.applicantName,
          targetClass: adm.targetClass,
          guardianName: adm.guardianName,
        });
      } else if (prev.status !== adm.status) {
        await dispatchBusinessNotification(supabase, {
          schoolId,
          eventType: 'admissions.status_updated',
          entityId: `${adm.id}:${adm.status}`,
          title: `Admission ${adm.status.toUpperCase()}: ${adm.applicantName}`,
          body: `${adm.applicantName}'s enquiry for ${adm.targetClass} moved from ${String(prev.status)} to ${adm.status}.`,
          recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']),
          actorId,
          actorName,
          actionRoute: 'people',
          data: { admissionId: adm.id, status: adm.status },
        });
      }
    } else if (collection === 'classes') {
      const cls = raw as unknown as SchoolClass;
      if (prev && prev.teacherName === cls.teacherName && prev.classTeacherId === cls.classTeacherId) continue;
      if (!cls.teacherName && !cls.classTeacherId) continue;
      const teacherRecipients = resolveClassTeacherRecipients({
        className: cls.name,
        section: cls.section,
        classes: [cls],
        staff: dir.staff,
        profiles: dir.profiles,
      });
      const clsLabel = formatClassLabel(cls.name, cls.section, Boolean(cls.section));
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'classes.teacher_assigned',
        entityId: `${cls.id}:${cls.classTeacherId || cls.teacherName}`,
        title: `Class Teacher Assigned: ${clsLabel}`,
        body: `${cls.teacherName} is assigned as Class Teacher for ${clsLabel}.`,
        recipients: [...teacherRecipients, ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive'])],
        actorId,
        actorName,
        actionRoute: 'attendance',
        data: { classId: cls.id, className: clsLabel },
      });
    } else if (collection === 'staff') {
      const st = raw as unknown as StaffRecord;
      const matched = resolveStaffProfileRecipient({ staffRecord: st, profiles: dir.profiles });
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'staff.profile_updated',
        entityId: `${st.id}:${prev ? 'upd' : 'new'}`,
        bucket: nowBucket,
        title: prev ? 'Your Assignments Were Updated' : `Welcome to ${schoolId}`,
        body: `Profile updated for ${st.name}. Classes: ${(st.assignedClasses ?? []).join(', ') || 'None'}. Subjects: ${(st.assignedSubjects ?? []).join(', ') || 'General'}.`,
        recipients: matched,
        actorId,
        actorName,
        actionRoute: 'overview',
        data: { staffId: st.id },
      });
    } else if (collection === 'attendance') {
      const evt = raw as unknown as AttendanceEvent;
      if (evt.eventType !== 'manual_correction' || prev) continue;
      const recipients: NotificationRecipient[] = [
        ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive']),
      ];
      if (evt.personType === 'student' && evt.personId) {
        recipients.push({
          recipientType: 'student',
          recipientId: evt.personId,
          recipientRole: 'student',
          displayName: evt.personName,
        });
      }
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'attendance.manual_correction',
        entityId: evt.id,
        title: `Attendance Corrected: ${evt.personName}`,
        body: `${evt.personName}'s attendance on ${evt.dateKey} was manually updated by ${actorName}.`,
        recipients,
        actorId,
        actorName,
        actionRoute: 'attendance',
        data: { personId: evt.personId, dateKey: evt.dateKey },
      });
    } else if (collection === 'inventory') {
      const item = raw as unknown as InventoryItem;
      const issuedChanged = (prev?.issuedTo || '') !== (item.issuedTo || '') && Boolean(item.issuedTo);
      if (!issuedChanged) continue;
      const studentMatch = dir.students.find(
        (s) =>
          s.id === item.issuedTo ||
          s.loginId === item.issuedTo ||
          s.name.trim().toLowerCase() === String(item.issuedTo || '').trim().toLowerCase()
      );
      const recipients: NotificationRecipient[] = studentMatch
        ? [{ recipientType: 'student', recipientId: studentMatch.id, recipientRole: 'student', displayName: studentMatch.name }]
        : getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff']);
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'inventory.item_issued',
        entityId: `${item.id}:${item.issuedTo}`,
        bucket: nowBucket,
        title: `Item Issued: ${item.title}`,
        body: `${item.title} was issued to ${item.issuedTo}.${item.dueDate ? ` Due date: ${item.dueDate}.` : ''}`,
        recipients,
        actorId,
        actorName,
        actionRoute: 'operations',
        data: { inventoryId: item.id },
      });
    } else if (collection === 'holidays') {
      const hol = raw as unknown as HolidayEvent;
      if (prev) continue;
      const recipients: NotificationRecipient[] = [
        ...dir.students
          .filter((s) => s.status !== 'transferred')
          .map((s) => ({ recipientType: 'student' as const, recipientId: s.id, recipientRole: 'student' as const, displayName: s.name })),
        ...getActiveStaffProfilesByRoles(dir.profiles, ['owner', 'executive', 'staff', 'teacher']),
      ];
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'holidays.published',
        entityId: hol.id,
        title: `${hol.kind === 'holiday' ? 'Holiday' : hol.kind === 'exam' ? 'Exam' : 'School Event'}: ${hol.title}`,
        body: `Scheduled on ${hol.date}. Check your school calendar for details.`,
        recipients,
        actorId,
        actorName,
        actionRoute: 'notices',
        data: { holidayId: hol.id, date: hol.date, kind: hol.kind },
      });
    } else if (collection === 'content') {
      await dispatchBusinessNotification(supabase, {
        schoolId,
        eventType: 'content.updated',
        entityId: id,
        bucket: nowBucket,
        title: 'Website Content Updated',
        body: `${actorName} updated public website content (${String(raw.title || id)}).`,
        recipients: getActiveStaffProfilesByRoles(dir.profiles, ['owner']),
        actorId,
        actorName,
        actionRoute: 'cms',
        data: { contentId: id },
      });
    }
  }
}

// =============================================================================
// Billing & Fee Management Notification Triggers (additive)
// =============================================================================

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
      body: `₹${amountRupees} via ${params.paymentMode.toUpperCase()}${params.referenceUtr ? ` (Ref: ${params.referenceUtr})` : ''} for ${params.className || 'Student'}. Pending verification.`,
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
    body: `Your payment of ₹${amountRupees} has been verified. Receipt ${params.receiptNumber} is ready to download.`,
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
    body: `Your submitted payment was rejected. Reason: ${params.reason}. Please review and resubmit with valid proof.`,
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
