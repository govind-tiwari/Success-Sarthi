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
