import type { SchoolClass, StaffRecord, StudentRecord } from '../../types/erp';
import {
  dedupeAndFilterRecipients,
  getActiveStaffProfilesByRoles,
  resolveClassTeacherRecipients,
  resolveNoticeRecipients,
  resolveStaffProfileRecipient,
  type DirectoryUserProfile,
  type NotificationEventType,
  type NotificationRecipient,
} from './eventMatrix';

/**
 * Pure planner for admin-change notifications (Form UX overhaul, backend).
 *
 * Given one committed ERP mutation (create / update / delete, including
 * publish/unpublish transitions) plus the notification directory, it returns
 * the exact dispatches to perform. It performs no I/O, so recipient,
 * actor-exclusion, dedupe-bucket and transition logic are unit-testable
 * without a database.
 *
 * Rules encoded here:
 * - The actor is never a recipient.
 * - No-op saves (no meaningful field changed) produce no dispatch.
 * - Bodies name the actor and the record, and list changed-field *labels*
 *   only. Sensitive values (phone, email, salary, address, card codes, bank
 *   details, notes) are never copied into title/body/data.
 * - Owner/executive copies route to 'audit'; staff/teacher/student copies
 *   route to the module they can actually open.
 * - Audience-facing domain events (notice/academic/holiday/bill) are kept
 *   separate from the admin copy, and the admin copy is suppressed when the
 *   admins already receive the audience copy (no duplicates).
 * - Dedupe bucket = fingerprint(previous meaningful fields + next meaningful
 *   fields + action) + mutation minute. A retried dispatch of the same
 *   mutation dedupes; a later repeat transition (publish -> unpublish ->
 *   publish) still notifies; concurrent duplicate saves inside one minute
 *   dedupe, and a client retry after commit is a no-op diff anyway.
 */

export type AdminChangeAction =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'published'
  | 'unpublished';

export interface AdminChangeDispatch {
  eventType: NotificationEventType;
  title: string;
  body: string;
  recipients: NotificationRecipient[];
  actionRoute: string;
  entityId: string;
  bucket: string;
  data: Record<string, unknown>;
  /** 'notice_dispatch' = run through dispatchNotice (channel/WhatsApp aware). */
  via?: 'notice_dispatch';
}

export interface AdminChangeDirectory {
  profiles: DirectoryUserProfile[];
  students: StudentRecord[];
  staff: StaffRecord[];
  classes: SchoolClass[];
}

type Rec = Record<string, unknown>;

interface CollectionConfig {
  label: string;
  /** Module route for staff/teacher/student copies. */
  domainRoute: string;
  /** field -> human label; only these fields count as meaningful changes. */
  fields: Record<string, string>;
}

export const ADMIN_CHANGE_COLLECTIONS: Record<string, CollectionConfig> = {
  students: {
    label: 'Student',
    domainRoute: 'people',
    fields: {
      name: 'name', className: 'class', section: 'section', rollNo: 'roll number',
      status: 'status', loginId: 'login ID', guardianName: 'guardian name',
      guardianPhone: 'contact details', guardianPhones: 'contact details',
      guardianEmail: 'contact details', address: 'contact details',
      dateOfBirth: 'personal details', cardStatus: 'attendance card status',
      parentalConsent: 'parental consent', photoUrl: 'photo',
      enrollmentType: 'enrollment type', admissionType: 'admission type',
      joiningDate: 'joining date', pendingFromMonth: 'fee start month',
      openingBalancePaise: 'opening balance', achievements: 'achievements',
    },
  },
  staff: {
    label: 'Staff record',
    domainRoute: 'people',
    fields: {
      name: 'name', role: 'role', department: 'department',
      email: 'contact details', phone: 'contact details', salary: 'pay details',
      leaveBalance: 'leave balance', assignedClasses: 'assigned classes',
      assignedSubjects: 'assigned subjects', modules: 'module access',
      loginId: 'login ID', photoUrl: 'photo', cardCode: 'attendance card',
      leaveRequests: 'leave requests',
    },
  },
  classes: {
    label: 'Class',
    domainRoute: 'people',
    fields: {
      name: 'name', section: 'section', capacity: 'capacity',
      classTeacherId: 'class teacher', teacherName: 'class teacher',
      coTeachers: 'co-teachers', monthlyFee: 'monthly fee',
    },
  },
  admissions: {
    label: 'Admission enquiry',
    domainRoute: 'people',
    fields: {
      applicantName: 'applicant name', targetClass: 'target class',
      guardianName: 'guardian name', status: 'status',
      phone: 'contact details', email: 'contact details',
      documentName: 'document', notes: 'notes',
    },
  },
  bills: {
    label: 'Fee invoice',
    domainRoute: 'fees',
    fields: {
      billNumber: 'invoice number', studentId: 'student', studentName: 'student',
      className: 'class', items: 'items', subtotal: 'subtotal',
      discount: 'discount', lateFee: 'late fee', total: 'total',
      paymentMode: 'payment mode', status: 'status', reason: 'reason',
      dateKey: 'date',
    },
  },
  notices: {
    label: 'Notice',
    domainRoute: 'notices',
    fields: {
      title: 'title', body: 'message', audience: 'audience',
      targetValue: 'target', channel: 'channel', scheduledAt: 'schedule',
      status: 'status', templateName: 'template',
    },
  },
  academics: {
    label: 'Academic item',
    domainRoute: 'academics',
    fields: {
      kind: 'type', className: 'class', section: 'section', subject: 'subject',
      title: 'title', dateOrSlot: 'date/time', teacherName: 'teacher',
      published: 'published state', description: 'description',
      dueDate: 'due date', attachments: 'attachments',
      tableColumns: 'table', tableRows: 'table',
    },
  },
  inventory: {
    label: 'Inventory item',
    domainRoute: 'operations',
    fields: {
      kind: 'type', sku: 'SKU', title: 'title', classTag: 'class',
      price: 'price', stock: 'stock', issuedTo: 'issued to',
      dueDate: 'due date', fineAmount: 'fine',
    },
  },
  holidays: {
    label: 'Calendar entry',
    domainRoute: 'notices',
    fields: { title: 'title', date: 'date', kind: 'type' },
  },
  content: {
    label: 'Website content',
    domainRoute: 'cms',
    fields: {
      section: 'section', title: 'title', subtitle: 'subtitle',
      category: 'category', mediaUrl: 'media', visible: 'visibility',
      sortOrder: 'order', consentVerified: 'consent',
    },
  },
  readers: {
    label: 'Attendance reader',
    domainRoute: 'attendance',
    fields: {
      name: 'name', gate: 'gate', kind: 'type', approved: 'approval',
      deviceCode: 'device code',
    },
  },
  attendance: {
    label: 'Attendance record',
    domainRoute: 'attendance',
    fields: {
      personId: 'person', personName: 'person', personType: 'person type',
      eventType: 'event type', dateKey: 'date',
      attendanceStatus: 'attendance status', reason: 'reason',
      timestampMs: 'time',
    },
  },
};

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Rec)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${k}:${stableStringify(v)}`).join(',')}}`;
  }
  return String(value);
}

/** Non-cryptographic fingerprint; only used for dedupe buckets. */
export function fingerprintAdminChange(parts: unknown[]): string {
  const text = parts.map(stableStringify).join('|');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + code, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function meaningfulSubset(collection: string, record: Rec | null | undefined): Rec {
  const config = ADMIN_CHANGE_COLLECTIONS[collection];
  const out: Rec = {};
  if (!config || !record) return out;
  for (const field of Object.keys(config.fields)) {
    if (record[field] !== undefined) out[field] = record[field];
  }
  return out;
}

/** Changed meaningful field keys between previous and next (labels via config). */
export function changedMeaningfulFields(
  collection: string,
  previous: Rec | null | undefined,
  next: Rec | null | undefined
): string[] {
  const config = ADMIN_CHANGE_COLLECTIONS[collection];
  if (!config) return [];
  const changed: string[] = [];
  for (const field of Object.keys(config.fields)) {
    if (stableStringify(previous?.[field]) !== stableStringify(next?.[field])) {
      changed.push(field);
    }
  }
  return changed;
}

export function changedFieldLabels(collection: string, fields: string[]): string[] {
  const config = ADMIN_CHANGE_COLLECTIONS[collection];
  const labels: string[] = [];
  for (const field of fields) {
    const label = config?.fields[field] ?? field;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

function str(record: Rec | null | undefined, field: string): string {
  const value = record?.[field];
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value);
}

/** Short, non-sensitive display name for a record. */
export function adminChangeRecordName(collection: string, record: Rec): string {
  const name =
    str(record, 'name') ||
    str(record, 'title') ||
    str(record, 'applicantName') ||
    str(record, 'studentName') ||
    str(record, 'personName') ||
    str(record, 'billNumber');
  if (collection === 'classes') {
    const label = [str(record, 'name'), str(record, 'section')].filter(Boolean).join('-');
    return label || str(record, 'id');
  }
  if (collection === 'bills' && str(record, 'billNumber')) {
    return str(record, 'studentName')
      ? `${str(record, 'billNumber')} (${str(record, 'studentName')})`
      : str(record, 'billNumber');
  }
  return name || str(record, 'id') || 'record';
}

const ACTION_VERB: Record<AdminChangeAction, string> = {
  created: 'created',
  updated: 'updated',
  deleted: 'deleted',
  published: 'published',
  unpublished: 'unpublished',
};

const ADMIN_EVENT: Record<AdminChangeAction, NotificationEventType> = {
  created: 'admin.record_created',
  updated: 'admin.record_updated',
  deleted: 'admin.record_deleted',
  published: 'admin.record_published',
  unpublished: 'admin.record_unpublished',
};

export interface PlanAdminChangeInput {
  collection: string;
  /** Next record for create/update; the deleted record for delete. */
  record: Rec;
  previous?: Rec | null;
  deleted?: boolean;
  actorId: string;
  actorName: string;
  directory: AdminChangeDirectory;
  /** ISO timestamp of the committed mutation; minute part joins the bucket. */
  mutationAt?: string;
}

export function planAdminChangeNotifications(
  input: PlanAdminChangeInput
): AdminChangeDispatch[] {
  const { collection, record, actorId, directory } = input;
  const config = ADMIN_CHANGE_COLLECTIONS[collection];
  if (!config) return [];
  const previous = input.previous ?? null;
  const actorName = (input.actorName || 'An admin').trim() || 'An admin';
  const entityId = str(record, 'id');
  if (!entityId) return [];

  const isDelete = Boolean(input.deleted);
  const isCreate = !isDelete && !previous;
  const changed = isCreate || isDelete
    ? []
    : changedMeaningfulFields(collection, previous, record);
  // No-op save: nothing meaningful changed, notify nobody.
  if (!isCreate && !isDelete && changed.length === 0) return [];

  // Attendance tap events already notify through the NFC path; only manual
  // corrections made through ERP forms are admin changes.
  if (collection === 'attendance') {
    const kind = str(record, 'eventType') || str(previous, 'eventType');
    if (kind !== 'manual_correction') return [];
  }

  const action: AdminChangeAction = isDelete
    ? 'deleted'
    : isCreate
      ? publishActionFor(collection, null, record) ?? 'created'
      : publishActionFor(collection, previous, record) ?? 'updated';

  const minute = (input.mutationAt || new Date().toISOString()).slice(0, 16);
  const bucket = `${fingerprintAdminChange([
    collection,
    action,
    meaningfulSubset(collection, previous),
    isDelete ? null : meaningfulSubset(collection, record),
  ])}:${minute}`;

  const recordName = adminChangeRecordName(collection, isDelete ? record : record);
  const labels = changedFieldLabels(collection, changed);
  const changedSuffix =
    action === 'updated' && labels.length > 0
      ? ` Changed: ${labels.slice(0, 6).join(', ')}.`
      : '';
  const baseData: Record<string, unknown> = {
    collection,
    entityId,
    action,
    ...(labels.length > 0 ? { changedFields: labels.slice(0, 8).join(', ') } : {}),
  };

  const admins = getActiveStaffProfilesByRoles(directory.profiles, ['owner', 'executive']);
  const officeStaff = getActiveStaffProfilesByRoles(directory.profiles, ['staff']);

  const dispatches: AdminChangeDispatch[] = [];
  const push = (
    dispatch: Omit<AdminChangeDispatch, 'entityId' | 'bucket' | 'data'> & {
      data?: Record<string, unknown>;
    }
  ) => {
    const recipients = dedupeAndFilterRecipients(dispatch.recipients, actorId, false);
    if (recipients.length === 0) return;
    dispatches.push({
      ...dispatch,
      recipients,
      entityId,
      bucket,
      data: { ...baseData, ...(dispatch.data ?? {}) },
    });
  };

  const adminCopy = (title: string, body: string, recipients = admins) =>
    push({
      eventType: ADMIN_EVENT[action],
      title,
      body,
      recipients,
      actionRoute: 'audit',
    });

  const title = `${config.label} ${ACTION_VERB[action]}: ${recordName}`;
  const body = `${actorName} ${ACTION_VERB[action]} ${config.label.toLowerCase()} "${recordName}".${changedSuffix}`;

  switch (collection) {
    case 'notices': {
      const wasSent = str(previous, 'status') === 'sent';
      const isSent = !isDelete && str(record, 'status') === 'sent';
      const audienceOf = (rec: Rec) =>
        resolveNoticeRecipients({
          audience: (str(rec, 'audience') || 'everyone') as
            | 'everyone' | 'class' | 'section' | 'student',
          targetValue: str(rec, 'targetValue'),
          students: directory.students,
          classes: directory.classes,
          staff: directory.staff,
          profiles: directory.profiles,
        });
      if (isSent && !wasSent) {
        // Publish: audience copy via notice dispatch (channel aware).
        push({
          eventType: 'notices.published',
          title: str(record, 'title') || title,
          body: str(record, 'body') || body,
          recipients: audienceOf(record),
          actionRoute: 'notices',
          via: 'notice_dispatch',
          data: {
            noticeId: entityId,
            audience: str(record, 'audience'),
            targetValue: str(record, 'targetValue'),
            channel: str(record, 'channel') || 'portal_push',
          },
        });
        // Admin copy only when admins are not already in the audience.
        if (str(record, 'audience') !== 'everyone') adminCopy(title, body);
      } else if (wasSent && (isDelete || !isSent)) {
        const audience = audienceOf(previous as Rec);
        push({
          eventType: isDelete ? 'notices.deleted' : 'notices.unpublished',
          title: `Notice ${isDelete ? 'deleted' : 'withdrawn'}: ${recordName}`,
          body: `${actorName} ${isDelete ? 'deleted' : 'withdrew'} the notice "${recordName}".`,
          recipients: audience,
          actionRoute: 'notices',
        });
        if (str(previous, 'audience') !== 'everyone') adminCopy(title, body);
      } else if (wasSent && isSent) {
        // Edit of a live notice: tell the (union of old/new) audience.
        push({
          eventType: 'notices.updated',
          title: `Notice updated: ${recordName}`,
          body: `${actorName} updated the notice "${recordName}".${changedSuffix}`,
          recipients: [...audienceOf(previous as Rec), ...audienceOf(record)],
          actionRoute: 'notices',
        });
        if (str(record, 'audience') !== 'everyone' && str(previous, 'audience') !== 'everyone') {
          adminCopy(title, body);
        }
      } else {
        // Draft/scheduled notice: other admins only, audience not spammed.
        adminCopy(title, body);
      }
      return dispatches;
    }

    case 'academics': {
      const wasPublished = previous?.published === true;
      const isPublished = !isDelete && record.published === true;
      const audienceOf = (rec: Rec): NotificationRecipient[] => {
        const cls = str(rec, 'className').toLowerCase();
        const sec = str(rec, 'section').toLowerCase();
        const students = directory.students
          .filter(
            (s) =>
              s.status !== 'transferred' &&
              s.className.trim().toLowerCase() === cls &&
              (!sec || s.section.trim().toLowerCase() === sec)
          )
          .map((s) => ({
            recipientType: 'student' as const,
            recipientId: s.id,
            recipientRole: 'student' as const,
            displayName: s.name,
          }));
        return [
          ...students,
          ...resolveClassTeacherRecipients({
            className: str(rec, 'className'),
            section: str(rec, 'section'),
            classes: directory.classes,
            staff: directory.staff,
            profiles: directory.profiles,
          }),
        ];
      };
      if (isPublished && !wasPublished) {
        push({
          eventType: 'academics.published',
          title: `Published: ${recordName}`,
          body: `${actorName} published "${recordName}" for ${str(record, 'className')}${str(record, 'section') ? `-${str(record, 'section')}` : ''}.`,
          recipients: audienceOf(record),
          actionRoute: 'academics',
        });
        adminCopy(title, body);
      } else if (wasPublished && (isDelete || !isPublished)) {
        push({
          eventType: isDelete ? 'academics.deleted' : 'academics.unpublished',
          title: `${config.label} ${isDelete ? 'deleted' : 'unpublished'}: ${recordName}`,
          body: `${actorName} ${isDelete ? 'deleted' : 'unpublished'} "${recordName}".`,
          recipients: audienceOf(previous as Rec),
          actionRoute: 'academics',
        });
        adminCopy(title, body);
      } else if (wasPublished && isPublished) {
        push({
          eventType: 'academics.updated',
          title: `Updated: ${recordName}`,
          body: `${actorName} updated "${recordName}".${changedSuffix}`,
          recipients: [...audienceOf(previous as Rec), ...audienceOf(record)],
          actionRoute: 'academics',
        });
        adminCopy(title, body);
      } else {
        // Draft: other admins + the relevant class teacher.
        adminCopy(title, body);
        push({
          eventType: ADMIN_EVENT[action],
          title,
          body,
          recipients: resolveClassTeacherRecipients({
            className: str(record, 'className') || str(previous, 'className'),
            section: str(record, 'section') || str(previous, 'section'),
            classes: directory.classes,
            staff: directory.staff,
            profiles: directory.profiles,
          }),
          actionRoute: 'academics',
        });
      }
      return dispatches;
    }

    case 'content': {
      const eventType: NotificationEventType =
        action === 'published'
          ? 'content.published'
          : action === 'unpublished'
            ? 'content.unpublished'
            : action === 'deleted'
              ? 'content.deleted'
              : 'content.updated';
      push({ eventType, title, body, recipients: admins, actionRoute: 'audit' });
      return dispatches;
    }

    case 'holidays': {
      const everyone: NotificationRecipient[] = [
        ...directory.students
          .filter((s) => s.status !== 'transferred')
          .map((s) => ({
            recipientType: 'student' as const,
            recipientId: s.id,
            recipientRole: 'student' as const,
            displayName: s.name,
          })),
        ...getActiveStaffProfilesByRoles(directory.profiles, [
          'owner', 'executive', 'staff', 'teacher',
        ]),
      ];
      push({
        eventType:
          action === 'created'
            ? 'holidays.published'
            : action === 'deleted'
              ? 'holidays.deleted'
              : 'holidays.updated',
        title,
        body: `${body} Date: ${str(record, 'date') || str(previous, 'date')}.`,
        recipients: everyone,
        actionRoute: 'notices',
      });
      return dispatches;
    }

    case 'bills': {
      const studentId = str(record, 'studentId') || str(previous, 'studentId');
      const studentCopy: NotificationRecipient[] = studentId
        ? [{
            recipientType: 'student',
            recipientId: studentId,
            recipientRole: 'student',
            displayName: str(record, 'studentName') || str(previous, 'studentName'),
          }]
        : [];
      const status = str(record, 'status');
      const eventType: NotificationEventType = isDelete
        ? 'billing.bill_deleted'
        : isCreate
          ? status === 'paid'
            ? 'billing.bill_paid'
            : 'billing.bill_created'
          : status === 'paid' && str(previous, 'status') !== 'paid'
            ? 'billing.bill_paid'
            : 'billing.bill_status_updated';
      push({
        eventType,
        title,
        body,
        recipients: studentCopy,
        actionRoute: 'fees',
        data: { billId: entityId, status: status || str(previous, 'status') },
      });
      adminCopy(title, body);
      push({
        eventType: ADMIN_EVENT[action],
        title,
        body,
        recipients: officeStaff,
        actionRoute: 'fees',
      });
      return dispatches;
    }

    case 'students': {
      const teacherRecipients = [
        ...resolveClassTeacherRecipients({
          className: str(record, 'className') || str(previous, 'className'),
          section: str(record, 'section') || str(previous, 'section'),
          classes: directory.classes,
          staff: directory.staff,
          profiles: directory.profiles,
        }),
        ...(previous && str(previous, 'className') !== str(record, 'className')
          ? resolveClassTeacherRecipients({
              className: str(previous, 'className'),
              section: str(previous, 'section'),
              classes: directory.classes,
              staff: directory.staff,
              profiles: directory.profiles,
            })
          : []),
      ];
      if (isCreate) {
        push({
          eventType: 'students.enrolled',
          title: `Student enrolled: ${recordName}`,
          body: `${actorName} enrolled ${recordName} in ${str(record, 'className')}${str(record, 'section') ? `-${str(record, 'section')}` : ''}.`,
          recipients: teacherRecipients,
          actionRoute: 'attendance',
        });
        push({
          eventType: 'students.enrolled',
          title: `Student enrolled: ${recordName}`,
          body: `${actorName} enrolled ${recordName} in ${str(record, 'className')}${str(record, 'section') ? `-${str(record, 'section')}` : ''}.`,
          recipients: admins,
          actionRoute: 'audit',
        });
        return dispatches;
      }
      if (!isDelete && str(previous, 'cardStatus') !== 'revoked' && str(record, 'cardStatus') === 'revoked') {
        push({
          eventType: 'students.card_revoked',
          title: 'NFC card revoked',
          body: `${actorName} revoked the NFC attendance card for ${recordName}.`,
          recipients: [{
            recipientType: 'student', recipientId: entityId,
            recipientRole: 'student', displayName: recordName,
          }],
          actionRoute: 'attendance',
        });
      } else if (
        !isDelete &&
        (changed.includes('className') || changed.includes('section') || changed.includes('status'))
      ) {
        push({
          eventType: 'admin.record_updated',
          title: 'Your school record was updated',
          body: `${actorName} updated your record (${labels.join(', ')}). Contact the school office if this looks wrong.`,
          recipients: [{
            recipientType: 'student', recipientId: entityId,
            recipientRole: 'student', displayName: recordName,
          }],
          actionRoute: 'overview',
        });
      }
      adminCopy(title, body);
      push({
        eventType: ADMIN_EVENT[action],
        title,
        body,
        recipients: teacherRecipients,
        actionRoute: 'attendance',
      });
      return dispatches;
    }

    case 'staff': {
      adminCopy(title, body);
      if (!isDelete) {
        // The staff member themselves (actor-excluded if they edited their
        // own record). Labels only; no salary/contact values.
        push({
          eventType: 'staff.profile_updated',
          title: isCreate ? 'Your staff record was created' : 'Your staff record was updated',
          body: `${actorName} ${ACTION_VERB[action]} your staff record.${changedSuffix}`,
          recipients: resolveStaffProfileRecipient({
            staffRecord: record as unknown as StaffRecord,
            profiles: directory.profiles,
          }),
          actionRoute: 'overview',
        });
      }
      return dispatches;
    }

    case 'classes': {
      adminCopy(title, body);
      const teacherOf = (rec: Rec | null) =>
        rec
          ? resolveClassTeacherRecipients({
              className: str(rec, 'name'),
              section: str(rec, 'section'),
              classes: [rec as unknown as SchoolClass],
              staff: directory.staff,
              profiles: directory.profiles,
            })
          : [];
      push({
        eventType:
          changed.includes('teacherName') || changed.includes('classTeacherId') || isCreate
            ? 'classes.teacher_assigned'
            : ADMIN_EVENT[action],
        title,
        body,
        recipients: [...teacherOf(isDelete ? record : record), ...teacherOf(previous)],
        actionRoute: 'attendance',
      });
      return dispatches;
    }

    case 'admissions': {
      const statusChanged = !isCreate && !isDelete && changed.includes('status');
      if (statusChanged) {
        // Existing specific event for the office team; admins get audit copy.
        push({
          eventType: 'admissions.status_updated',
          title: `Admission ${str(record, 'status')}: ${recordName}`,
          body: `${actorName} moved ${recordName}'s enquiry for ${str(record, 'targetClass')} from ${str(previous, 'status')} to ${str(record, 'status')}.`,
          recipients: officeStaff,
          actionRoute: 'people',
        });
        adminCopy(title, body);
      } else {
        adminCopy(title, body);
        push({
          eventType: ADMIN_EVENT[action],
          title,
          body,
          recipients: officeStaff,
          actionRoute: 'people',
        });
      }
      return dispatches;
    }

    case 'inventory': {
      const issuedChanged =
        !isDelete &&
        str(previous, 'issuedTo') !== str(record, 'issuedTo') &&
        Boolean(str(record, 'issuedTo'));
      if (issuedChanged) {
        const issuedTo = str(record, 'issuedTo');
        const studentMatch = directory.students.find(
          (s) =>
            s.id === issuedTo ||
            s.loginId === issuedTo ||
            s.name.trim().toLowerCase() === issuedTo.toLowerCase()
        );
        if (studentMatch) {
          push({
            eventType: 'inventory.item_issued',
            title: `Item issued: ${recordName}`,
            body: `${actorName} issued "${recordName}" to you.${str(record, 'dueDate') ? ` Due date: ${str(record, 'dueDate')}.` : ''}`,
            recipients: [{
              recipientType: 'student', recipientId: studentMatch.id,
              recipientRole: 'student', displayName: studentMatch.name,
            }],
            actionRoute: 'overview',
          });
        }
      }
      adminCopy(title, body);
      push({
        eventType: ADMIN_EVENT[action],
        title,
        body,
        recipients: officeStaff,
        actionRoute: 'operations',
      });
      return dispatches;
    }

    case 'attendance': {
      adminCopy(title, body);
      const personId = str(record, 'personId') || str(previous, 'personId');
      if (!isDelete && str(record, 'personType') === 'student' && personId) {
        push({
          eventType: 'attendance.manual_correction',
          title: 'Attendance corrected',
          body: `${actorName} corrected your attendance for ${str(record, 'dateKey')}.`,
          recipients: [{
            recipientType: 'student', recipientId: personId,
            recipientRole: 'student', displayName: str(record, 'personName'),
          }],
          actionRoute: 'attendance',
        });
      }
      return dispatches;
    }

    case 'readers':
    default: {
      // Security-relevant devices and any future collection: admins only.
      adminCopy(title, body);
      return dispatches;
    }
  }
}

function publishActionFor(
  collection: string,
  previous: Rec | null,
  record: Rec
): AdminChangeAction | null {
  if (collection === 'notices') {
    const was = str(previous, 'status') === 'sent';
    const is = str(record, 'status') === 'sent';
    if (is && !was) return 'published';
    if (!is && was) return 'unpublished';
  }
  if (collection === 'academics') {
    const was = previous?.published === true;
    const is = record.published === true;
    if (is && !was) return 'published';
    if (!is && was) return 'unpublished';
  }
  if (collection === 'content') {
    const was = previous?.visible === true;
    const is = record.visible === true;
    if (is && !was) return 'published';
    if (!is && was) return 'unpublished';
  }
  return null;
}

/**
 * Labels of settings fields that actually changed (values never returned).
 * Volatile website-config timestamps are ignored so a re-save of identical
 * settings is a no-op and produces no notification.
 */
export function changedSettingsLabels(
  previous: Rec | null | undefined,
  next: Rec,
  labels: Record<string, string>
): string[] {
  const normalize = (value: unknown): string => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const { updatedAt: _u, updatedBy: _b, ...rest } = value as Rec;
      void _u;
      void _b;
      return stableStringify(rest);
    }
    return stableStringify(value);
  };
  const out: string[] = [];
  for (const [field, label] of Object.entries(labels)) {
    if (normalize(previous?.[field]) !== normalize(next[field]) && !out.includes(label)) {
      out.push(label);
    }
  }
  return out;
}
