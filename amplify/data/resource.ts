import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

/**
 * AWS Amplify Data schema (DynamoDB / AppSync GraphQL) mapping every core table from PRD Section 5.
 * Every model includes `schoolId` so Success Sarthi can scale to multiple schools later.
 * Images, admission documents, ID cards, receipts, and SVG exports are stored as Cloudflare R2 object keys.
 */
const schema = a.schema({
  SchoolContent: a
    .model({
      schoolId: a.string().required(),
      section: a.enum(['BANNER', 'CATALOG', 'GALLERY', 'NOTICE']),
      title: a.string().required(),
      body: a.string(),
      mediaR2Key: a.string(),
      mediaUrl: a.string(),
      category: a.string(),
      visible: a.boolean().default(true),
      sortOrder: a.integer().default(0),
      consentVerified: a.boolean().default(false),
    })
    .authorization((allow) => [
      allow.publicApiKey().to(['read']),
      allow.groups(['ADMIN']).to(['create', 'read', 'update', 'delete']),
    ]),

  SchoolClass: a
    .model({
      schoolId: a.string().required(),
      name: a.string().required(),
      section: a.string().required(),
      capacity: a.integer(), // Optional; null/blank means unlimited
      classTeacherId: a.string(),
      teacherName: a.string(),
      coTeachers: a.string().array(),
      monthlyFee: a.float().required(),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['create', 'update', 'delete']),
    ]),

  Student: a
    .model({
      schoolId: a.string().required(),
      loginId: a.string().required(),
      name: a.string().required(),
      classId: a.string().required(),
      section: a.string().required(),
      rollNo: a.string(),
      cardCode: a.string(), // Separate from login ID (NTAG213 / 13.56 MHz)
      guardianName: a.string().required(),
      guardianPhone: a.string().required(),
      photoR2Key: a.string(),
      parentalConsent: a.boolean().default(false), // Required before showing name/photo on public website
      status: a.enum(['ACTIVE', 'PROMOTED', 'TRANSFERRED']),
      feeDue: a.float().default(0),
      attendancePct: a.float().default(100),
      lastRemarks: a.string(),
      achievements: a.string().array(),
      marksJson: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['create', 'update']),
    ]),

  AdmissionEnquiry: a
    .model({
      schoolId: a.string().required(),
      applicantName: a.string().required(),
      targetClass: a.string().required(),
      guardianName: a.string().required(),
      phone: a.string().required(),
      email: a.string(),
      message: a.string(),
      documentR2Key: a.string(),
      status: a.enum(['PENDING', 'REVIEWED', 'APPROVED', 'CONVERTED', 'REJECTED']),
    })
    .authorization((allow) => [
      allow.publicApiKey().to(['create']),
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['read', 'update', 'delete']),
    ]),

  TapEvent: a
    .model({
      schoolId: a.string().required(),
      cardCode: a.string().required(),
      readerId: a.string().required(),
      personId: a.string(),
      personType: a.enum(['STUDENT', 'TEACHER', 'UNKNOWN']),
      eventType: a.enum(['TAP_IN', 'TAP_OUT', 'DUPLICATE_IGNORED', 'REJECTED_UNKNOWN', 'REJECTED_BLOCKED']),
      tappedAt: a.datetime().required(),
      offlineSynced: a.boolean().default(false),
      idempotencyKey: a.string().required(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['create', 'read']),
    ]),

  FeeBill: a
    .model({
      schoolId: a.string().required(),
      billNumber: a.string().required(),
      studentId: a.string().required(),
      studentName: a.string().required(),
      paymentMode: a.enum(['RAZORPAY', 'CASHFREE', 'UPI', 'CASH', 'CHEQUE']),
      gatewayOrderId: a.string(),
      gatewayEventId: a.string(), // Idempotency guard so duplicate webhooks never double-record
      subtotal: a.float().required(),
      discount: a.float().default(0),
      lateFee: a.float().default(0),
      total: a.float().required(),
      status: a.enum(['PAID', 'PENDING', 'RETURNED', 'CANCELLED']),
      reason: a.string(),
      receiptR2Key: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['create', 'read', 'update']),
    ]),

  AuditLog: a
    .model({
      schoolId: a.string().required(),
      actorName: a.string().required(),
      actorRole: a.string().required(),
      action: a.string().required(),
      entityType: a.string().required(),
      entityId: a.string().required(),
      reason: a.string().required(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN']).to(['read']),
      allow.authenticated().to(['create']),
    ]),

  SchoolSettings: a
    .model({
      schoolId: a.string().required(),
      schoolName: a.string().required(),
      dbProvider: a.string(),
      r2BucketName: a.string(),
      r2PublicBaseUrl: a.string(),
      cutoffTime: a.string(),
      schoolGstin: a.string(),
      studentIdPrefix: a.string().default('SS-2026-'),
      studentIdNextSeq: a.integer().default(101),
      studentIdPadding: a.integer().default(3),
      studentIdSuffix: a.string().default(''),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN']).to(['create', 'update', 'delete']),
    ]),

  Staff: a
    .model({
      schoolId: a.string().required(),
      loginId: a.string().required(),
      name: a.string().required(),
      role: a.enum(['TEACHER', 'OFFICE_STAFF']),
      department: a.string(),
      cardCode: a.string(),
      phone: a.string(),
      salary: a.float().default(0),
      leaveBalance: a.integer().default(0),
      assignedClasses: a.string().array(),
      modules: a.string().array(),
      leaveRequestsJson: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['read']),
      allow.groups(['ADMIN']).to(['create', 'update', 'delete']),
    ]),

  CardReader: a
    .model({
      schoolId: a.string().required(),
      name: a.string().required(),
      deviceCode: a.string().required(),
      gate: a.string(),
      kind: a.enum(['NFC_READER', 'ANDROID_PHONE']),
      approved: a.boolean().default(false),
      lastSeen: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['read']),
      allow.groups(['ADMIN']).to(['create', 'update', 'delete']),
    ]),

  InventoryItem: a
    .model({
      schoolId: a.string().required(),
      kind: a.enum(['BOOK_SET', 'BOOK', 'STATIONERY', 'UNIFORM', 'LIBRARY_BOOK', 'ASSET']),
      sku: a.string().required(),
      title: a.string().required(),
      classTag: a.string(),
      price: a.float().default(0),
      stock: a.integer().default(0),
      issuedTo: a.string(),
      dueDate: a.string(),
      fineAmount: a.float().default(0),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['create', 'update', 'delete']),
    ]),

  Notice: a
    .model({
      schoolId: a.string().required(),
      title: a.string().required(),
      body: a.string().required(),
      audience: a.enum(['EVERYONE', 'CLASS', 'SECTION', 'STUDENT']),
      targetValue: a.string(),
      channel: a.enum(['PORTAL_PUSH', 'WHATSAPP', 'BOTH']),
      templateName: a.string(),
      scheduledAt: a.string(),
      status: a.enum(['SENT', 'SCHEDULED']),
      recipientCount: a.integer().default(0),
      optInCount: a.integer().default(0),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['create', 'update', 'delete']),
    ]),

  AcademicItem: a
    .model({
      schoolId: a.string().required(),
      kind: a.enum(['HOMEWORK', 'TIMETABLE', 'EXAM']),
      className: a.string().required(),
      section: a.string(),
      subject: a.string().required(),
      title: a.string().required(),
      dateOrSlot: a.string(),
      teacherName: a.string(),
      published: a.boolean().default(true),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF', 'TEACHER']).to(['create', 'update', 'delete']),
    ]),

  Holiday: a
    .model({
      schoolId: a.string().required(),
      title: a.string().required(),
      date: a.string().required(),
      kind: a.enum(['HOLIDAY', 'EXAM', 'EVENT']),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read']),
      allow.groups(['ADMIN', 'OFFICE_STAFF']).to(['create', 'update', 'delete']),
    ]),

  UserProfile: a
    .model({
      schoolId: a.string().required(),
      userId: a.string().required(),
      email: a.string(),
      displayName: a.string(),
      emailVerified: a.boolean().default(false),
      role: a.enum(['ADMIN', 'OFFICE_STAFF', 'TEACHER', 'STUDENT_PARENT', 'VISITOR']),
      authProvider: a.enum(['FIREBASE', 'SUPABASE', 'COGNITO', 'LOCAL']),
      loginCount: a.integer().default(1),
      lastLoginAt: a.datetime(),
    })
    .authorization((allow) => [
      allow.authenticated().to(['read', 'create', 'update']),
      allow.groups(['ADMIN']).to(['delete']),
    ]),

  ActivityLog: a
    .model({
      schoolId: a.string().required(),
      actorUid: a.string().required(),
      actorEmail: a.string(),
      actorName: a.string().required(),
      actorRole: a.string().required(),
      authProvider: a.string().required(),
      eventType: a.string().required(),
      moduleKey: a.string(),
      action: a.string().required(),
      entityType: a.string().required(),
      entityId: a.string().required(),
      reason: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['ADMIN']).to(['read']),
      allow.authenticated().to(['create']),
    ]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: {
      expiresInDays: 30,
    },
  },
});
