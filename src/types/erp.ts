export type UserRole =
  | 'super_admin'
  | 'owner'
  | 'executive'
  | 'staff'
  | 'teacher'
  | 'parent'
  | 'visitor'
  | 'student_parent'
  | 'office_staff'
  | 'admin';

export type ApprovalStatus = 'pending_review' | 'approved' | 'suspended';

export type DbProviderId = 'firebase' | 'aws-amplify' | 'postgres-rest';

export type ContentSection = 'banner' | 'catalog' | 'gallery' | 'notice';

export interface PublicContentItem {
  id: string;
  schoolId: string;
  section: ContentSection;
  title: string;
  subtitle: string;
  category: string;
  mediaUrl: string;
  r2Key?: string;
  visible: boolean;
  sortOrder: number;
  consentVerified?: boolean;
  updatedAt: string;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  section: string;
  capacity: number | null; // null = unlimited per PRD
  classTeacherId?: string;
  teacherName: string;
  coTeachers?: string[];
  monthlyFee: number;
  studentCount: number;
}

export interface StudentMark {
  subject: string;
  score: number;
  maxScore: number;
  grade: string;
  examName?: string;
  enteredBy?: string;
  updatedAt?: string;
  notifiedStudent?: boolean;
  notifiedClassTeacher?: boolean;
}

export interface StudentRecord {
  id: string;
  schoolId: string;
  loginId: string;
  name: string;
  className: string;
  section: string;
  rollNo: string;
  cardCode: string; // NTAG213 / 13.56 MHz separate from loginId
  cardUid?: string; // Hardware NFC tag UUID (hex) captured on tap
  cardStatus?: 'active' | 'revoked' | 'unassigned';
  virtualCardToken?: string;
  photoUrl?: string; // Passport-size photo URL or compressed data URI
  photoR2Key?: string;
  guardianName: string;
  guardianPhone: string;
  guardianPhones?: string[];
  guardianEmail?: string;
  parentalConsent: boolean;
  status: 'active' | 'promoted' | 'transferred';
  feeDue: number;
  admissionType?: 'new' | 'old';
  joiningDate?: string; // YYYY-MM-DD
  pendingFromMonth?: string; // YYYY-MM
  openingBalancePaise?: number;
  attendancePct: number;
  lastRemarks: string;
  achievements: string[];
  marks: StudentMark[];
  ownerUid?: string;
  mustChangePassword?: boolean;
  passwordChangedAt?: string;
  enrollmentType?: 'school' | 'coaching';
  dateOfBirth?: string; // YYYY-MM-DD
  address?: string;
}

export interface StaffRecord {
  id: string;
  schoolId: string;
  loginId: string;
  name: string;
  email?: string; // Links Google Sign-In teacher account to StaffRecord
  role: 'teacher' | 'office_staff';
  department: string;
  cardCode: string;
  cardUid?: string;
  phone: string;
  salary: number;
  leaveBalance: number;
  assignedClasses: string[];
  assignedSubjects?: string[]; // Subjects taught by this teacher
  modules: string[]; // Office staff granular module access
  leaveRequests: { id: string; date: string; reason: string; status: 'pending' | 'approved' | 'rejected' }[];
  photoUrl?: string;
  photoR2Key?: string;
}

export interface AdmissionRecord {
  id: string;
  schoolId: string;
  applicantName: string;
  targetClass: string;
  guardianName: string;
  phone: string;
  email: string;
  notes: string;
  documentKey?: string;
  documentName?: string;
  status: 'pending' | 'reviewed' | 'approved' | 'converted' | 'rejected';
  createdAt: string;
}

export interface CardReaderDevice {
  id: string;
  name: string;
  deviceCode: string;
  gate: string;
  kind: 'nfc-reader' | 'android-phone';
  approved: boolean;
  lastSeen: string;
}

export interface AttendanceEvent {
  id: string;
  schoolId: string;
  cardCode: string;
  readerId: string;
  personId: string;
  personName: string;
  personType: 'student' | 'teacher' | 'unknown';
  eventType: 'tap_in' | 'tap_out' | 'duplicate_ignored' | 'rejected_unknown' | 'rejected_blocked' | 'manual_correction';
  timestampMs: number;
  dateKey: string;
  reason?: string;
  offlineSynced: boolean;
  parentAlertSent?: boolean;
  credentialType?: 'HCE_TOKEN' | 'NDEF' | 'PHYSICAL_ISO_DEP' | 'RAW_UID' | string;
  technology?: string;
  sessionId?: string;
  clientEventId?: string;
  attendanceStatus?: 'PRESENT' | 'LATE' | 'TAP_OUT' | 'REJECTED' | 'DUPLICATE';
}

export interface InventoryItem {
  id: string;
  schoolId: string;
  kind: 'book_set' | 'book' | 'stationery' | 'uniform' | 'library_book' | 'asset';
  sku: string;
  title: string;
  classTag: string;
  price: number;
  stock: number;
  issuedTo?: string;
  dueDate?: string;
  fineAmount?: number;
}

export interface FeeBill {
  id: string;
  schoolId: string;
  billNumber: string;
  studentId: string;
  studentName: string;
  className: string;
  items: { label: string; qty: number; price: number; sku?: string }[];
  subtotal: number;
  discount: number;
  lateFee: number;
  total: number;
  paymentMode: 'razorpay' | 'cashfree' | 'upi' | 'cash' | 'cheque';
  status: 'paid' | 'pending' | 'returned' | 'cancelled';
  reason?: string;
  gatewayEventId?: string;
  dateKey: string;
  createdAt: string;
}

export interface NoticeRecord {
  id: string;
  schoolId: string;
  title: string;
  body: string;
  audience: 'everyone' | 'class' | 'section' | 'student';
  targetValue: string;
  channel: 'portal_push' | 'whatsapp' | 'both';
  templateName: string;
  scheduledAt: string;
  status: 'sent' | 'scheduled';
  recipientCount: number;
  optInCount: number;
  senderName?: string;
  senderRole?: string;
  /** Server dispatch bookkeeping for scheduled notices (phase 4). Legacy
   * sent notices have no dispatchState and are never auto-recovered. */
  dispatchState?: 'claimed' | 'done' | 'failed';
  dispatchAttempts?: number;
  dispatchLeaseUntil?: string;
  dispatchError?: string;
}

export interface AcademicAttachment {
  key: string;
  name: string;
  url: string;
  contentType: string;
  size: number;
}

export interface AcademicItem {
  id: string;
  kind: 'homework' | 'timetable' | 'exam';
  className: string;
  section: string;
  subject: string;
  title: string;
  dateOrSlot: string;
  teacherName: string;
  published: boolean;
  description?: string;
  dueDate?: string;
  publishedAt?: string;
  pastDue?: boolean;
  attachments?: AcademicAttachment[];
  tableColumns?: string[];
  tableRows?: string[][];
}

export interface HolidayEvent {
  id: string;
  title: string;
  date: string;
  kind: 'holiday' | 'exam' | 'event';
}

export interface AuditEntry {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  createdAt: string;
}

export type WebsiteSectionId =
  | 'topper'
  | 'hero'
  | 'stats'
  | 'catalog'
  | 'gallery'
  | 'notices'
  | 'contact'
  | 'admissions'
  | 'footer';

export interface WebsiteSectionConfig {
  id: WebsiteSectionId;
  label: string;
  enabled: boolean;
  order: number;
  heading?: string;
  subheading?: string;
  badgeText?: string;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  backgroundTone?: 'light' | 'slate' | 'navy' | 'warm';
  accentColor?: string;
}

export interface WebsiteConfig {
  version: number;
  updatedAt: string;
  updatedBy?: string;
  primaryColor?: string;
  accentColor?: string;
  nfcLabel?: string;
  nfcTitle?: string;
  nfcSubtitle?: string;
  footerText?: string;
  /**
   * Builder-controlled module flag. When false/absent, Inventory is hidden
   * from the Android app and the CMS inventory tab; backend/DB support and
   * existing records are retained so it can be re-enabled per business.
   */
  inventoryEnabled?: boolean;
  sections: WebsiteSectionConfig[];
}

export interface WebsiteSnapshotVersion {
  version: number;
  publishedAt: string;
  publishedBy: string;
  note?: string;
  config: WebsiteConfig;
}

export interface SchoolSettings {
  schoolId: string;
  schoolName: string;
  dbProvider: DbProviderId;
  r2BucketName: string;
  r2PublicBaseUrl: string;
  cutoffTime: string;
  schoolGstin: string;
  studentIdPrefix: string;
  studentIdNextSeq: number;
  studentIdPadding: number;
  studentIdSuffix: string;
  // Owner-editable website branding, contact info & topper banner settings
  schoolTagline?: string;
  academicSession?: string;
  heroBadgeText?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  schoolPhones?: string[];
  schoolEmail?: string;
  schoolLogoUrl?: string;
  /** Authoritative storage key (`<school>/logo/<file>`). The URL is
   * resolved/versioned from this on every read, so a missing public base
   * URL can never clear or stale-cache the logo. */
  schoolLogoKey?: string;
  schoolLogoContentType?: string;
  schoolLogoSize?: number;
  schoolLogoWidth?: number;
  schoolLogoHeight?: number;
  /** Branding row revision (updated_at) for version-checked sync. */
  settingsRevision?: string;
  showTopperBanner?: boolean;
  featuredTopperStudentId?: string;
  libraryCountDisplay?: string;
  // Optional school structure & coaching customization (per-school multi-tenant settings)
  sectionsEnabled?: boolean;
  hasCoaching?: boolean;
  coachingIdPrefix?: string;
  coachingIdNextSeq?: number;
  coachingIdPadding?: number;
  coachingIdSuffix?: string;
  // Website Builder & Versioning
  websiteConfig?: WebsiteConfig;
  websiteDraft?: WebsiteConfig;
  websiteHistory?: WebsiteSnapshotVersion[];
}

export interface PublicTopper {
  studentId: string;
  name: string;
  className: string;
  section: string;
  percentage: number;
  grade: string;
  totalScore: number;
  totalMax: number;
  photoUrl?: string;
  achievement?: string;
  consentVerified: boolean;
  scope: 'overall' | 'class';
}

export interface UserProfileRecord {
  id: string; // matches internal user_id
  schoolId: string;
  email: string | null;
  displayName: string;
  emailVerified: boolean;
  role: UserRole;
  approvalStatus?: ApprovalStatus;
  isProtectedAdmin?: boolean;
  authProvider: 'firebase' | 'supabase' | 'cognito' | 'aws' | 'email_password' | 'local';
  authMethods?: string[];
  loginCount: number;
  firstLoginAt?: string;
  lastLoginAt: string;
  syncedTo?: string[];
}

export interface NotificationOutboxRecord {
  id: string;
  schoolId: string;
  channel: 'email_resend' | 'push_fcm' | 'sms';
  eventType: string;
  recipient: string;
  subject: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped_unconfigured';
  attempts: number;
  lastError?: string | null;
  createdAt: string;
  sentAt?: string | null;
}

export interface AccountAuditRecord {
  id: string;
  actorUid: string;
  actorEmail?: string | null;
  targetUid: string;
  targetEmail?: string | null;
  action: string;
  previousValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  createdAt: string;
}

export interface ImpersonationSessionRecord {
  id: string;
  superAdminUid: string;
  superAdminEmail: string;
  targetUserId: string;
  targetUserEmail?: string | null;
  targetUserName: string;
  targetUserRole: string;
  targetUserType: 'staff' | 'student';
  schoolId: string;
  reason: string;
  status: 'active' | 'ended' | 'revoked' | 'expired';
  startedAt: string;
  expiresAt: string;
  endedAt?: string | null;
  durationSeconds?: number | null;
}

export interface ImpersonationAuditRecord {
  id: string;
  sessionId: string;
  superAdminUid: string;
  superAdminEmail: string;
  targetUserId: string;
  targetUserRole: string;
  schoolId: string;
  action: string;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  createdAt: string;
}

export type ErpCollectionKey =
  | 'content'
  | 'classes'
  | 'students'
  | 'staff'
  | 'admissions'
  | 'readers'
  | 'attendance'
  | 'inventory'
  | 'bills'
  | 'notices'
  | 'academics'
  | 'holidays'
  | 'audit_logs'
  | 'users';

export interface ErpSnapshot {
  settings: SchoolSettings;
  content: PublicContentItem[];
  classes: SchoolClass[];
  students: StudentRecord[];
  staff: StaffRecord[];
  admissions: AdmissionRecord[];
  readers: CardReaderDevice[];
  attendance: AttendanceEvent[];
  inventory: InventoryItem[];
  bills: FeeBill[];
  notices: NoticeRecord[];
  academics: AcademicItem[];
  holidays: HolidayEvent[];
  audit_logs: AuditEntry[];
  users?: UserProfileRecord[];
}

// =============================================================================
// Fee & Billing Management System (Integer Paise — zero float math)
// =============================================================================

export type FeeOfferType = 'fixed' | 'percentage' | 'bundle' | 'advance';

export type FeeOfferScope = 'global' | 'class' | 'student';

export type FeeInvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'void';

export type FeePaymentSubmissionStatus = 'pending_verification' | 'verified' | 'rejected' | 'reversed' | 'refunded' | 'partially_refunded';

export interface BillingSettings {
  schoolId: string;
  currency: string;
  receiptPrefix: string;
  receiptNextSeq: number;
  receiptPadding: number;
  dueDayOfMonth: number;
  lateFeePaise: number;
  autoGenerateMonthly: boolean;
  upiId?: string;
  upiPayeeName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  qrCodeUrl?: string;
  paymentInstructions?: string;
  publicOfferBannerEnabled: boolean;
  updatedAt: string;
}

export interface StudentFeeEnrollment {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  section?: string;
  monthlyFeePaise: number;
  enrollmentDate: string; // YYYY-MM-DD
  startPeriod: string; // YYYY-MM (always full month, never prorated)
  endPeriod?: string | null;
  status: 'active' | 'paused' | 'withdrawn';
  isActive: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeeOffer {
  id: string;
  schoolId: string;
  code: string;
  title: string;
  description?: string;
  offerType: FeeOfferType;
  scope: FeeOfferScope;
  isPublic: boolean;
  targetClassNames: string[];
  targetStudentIds: string[];
  discountPaise: number;
  discountBps: number; // basis points: 1000 = 10%, 10000 = 100%
  bundleMonths: number;
  bundleTotalPaise: number;
  applicablePeriods: string[];
  minMonths: number;
  startDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  maxRedemptions: number | null;
  redemptionsCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeeInvoice {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  billingPeriod: string; // YYYY-MM
  dueDate: string; // YYYY-MM-DD
  baseAmountPaise: number;
  discountPaise: number;
  lateFeePaise: number;
  amountDuePaise: number;
  amountPaidPaise: number;
  status: FeeInvoiceStatus;
  /** monthly | opening_balance | adjustment | legacy — non-month kinds never masquerade as a month charge. */
  invoiceKind?: 'monthly' | 'opening_balance' | 'adjustment' | 'legacy';
  /** Immutable base as first materialised; corrections live in fee history, not by rewriting this. */
  originalBaseAmountPaise?: number;
  classNameAtPeriod?: string;
  sectionAtPeriod?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeePaymentSubmission {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  idempotencyKey: string;
  selectedInvoiceIds: string[];
  selectedPeriods: string[];
  /** Explicit per-month amounts requested by payer (integer paise). Empty = not stated; never auto-filled. */
  requestedAllocations?: FeeAllocationInput[];
  /** Verified amount not allocated to any month (identifiable advance/unallocated). */
  unallocatedPaise?: number;
  refundedPaise?: number;
  reversedPaise?: number;
  source?: 'portal' | 'counter' | 'advance_apply' | 'legacy';
  offerId?: string | null;
  quotedBasePaise: number;
  quotedDiscountPaise: number;
  submittedAmountPaise: number;
  verifiedAmountPaise?: number | null;
  paymentMode: 'upi' | 'bank_transfer' | 'cash' | 'cheque' | 'card' | 'online';
  referenceUtr?: string;
  proofUrl?: string;
  proofR2Key?: string;
  notes?: string;
  status: FeePaymentSubmissionStatus;
  rejectionReason?: string | null;
  verifiedById?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  submittedById?: string | null;
  submittedByName?: string | null;
  submittedAt: string;
  paymentDate?: string | null;
  updatedAt: string;
}

export interface FeeAllocationInput { period: string; amountPaise: number; }

export interface FeePaymentAllocation {
  id: string;
  schoolId: string;
  submissionId: string;
  invoiceId: string;
  billingPeriod: string;
  allocatedPaise: number;
  /** payment | advance_applied | reversal | refund — compensating rows are append-only, signed via kind. */
  allocationKind?: 'payment' | 'advance_applied' | 'reversal' | 'refund';
  reversalOfAllocationId?: string | null;
  studentId?: string;
  createdAt: string;
}

export type FeeLedgerEntryType =
  | 'invoice_charge'
  | 'payment_verified'
  | 'discount_applied'
  | 'advance_credit'
  | 'advance_applied'
  | 'late_fee'
  | 'adjustment'
  | 'payment_reversal'
  | 'refund'
  | 'opening_balance';

export interface FeeLedgerEntry {
  id: string;
  schoolId: string;
  studentId: string;
  invoiceId?: string | null;
  submissionId?: string | null;
  receiptId?: string | null;
  entryType: FeeLedgerEntryType;
  amountPaise: number;
  direction: 'debit' | 'credit';
  description: string;
  billingPeriod?: string | null;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface FeeReceipt {
  id: string;
  schoolId: string;
  receiptNumber: string; // RCP-YYYY-000001
  submissionId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  amountPaise: number;
  discountPaise: number;
  advanceCreditPaise: number;
  allocations?: FeeAllocationInput[];
  unallocatedPaise?: number;
  paymentMode: string;
  referenceUtr?: string;
  issuedById?: string | null;
  issuedByName?: string | null;
  issuedAt: string;
}

export interface FeeQuoteLineItem {
  period: string;
  label: string;
  amountPaise: number;
}

export interface FeeQuote {
  basePaise: number;
  discountPaise: number;
  payablePaise: number;
  lineItems: FeeQuoteLineItem[];
  appliedOffer: Pick<FeeOffer, 'id' | 'code' | 'title' | 'offerType' | 'scope'> | null;
  rejectionReason: string | null;
}

export interface StudentFinancialSummary {
  totalGeneratedPaise: number;
  totalVerifiedPaise: number;
  outstandingPaise: number;
  pendingVerificationPaise: number;
  advanceBalancePaise: number;
  /** Month-wise (joining..current) outstanding from the authoritative ledger. */
  monthlyDuePaise?: number;
  /** Non-month balance (opening/adjustment/legacy) kept separate, never allocated to a month. */
  lumpSumDuePaise?: number;
  monthlyFeePaise?: number;
  openingBalancePaise?: number;
  /** Periods whose historical applicable fee is unknown (not priced at today's fee). */
  unknownFeePeriods?: string[];
  overAllocatedPaise?: number;
  unallocatedAdvancePaise?: number;
  refundedPaise?: number;
  reversedPaise?: number;
  /** True when any month fee is unknown: totals exclude those months and must be labelled partial. */
  totalsIncomplete?: boolean;
}

// =============================================================================
// Month-wise fee ledger (Part C) — one authoritative calculation
// =============================================================================

export type FeeAmountSource =
  | 'month_override'
  | 'special_fee'
  | 'class_fee'
  | 'invoice_base'
  | 'enrollment_current'
  | 'class_current'
  | 'unknown';

export interface ClassFeeHistoryEntry {
  id: string;
  schoolId: string;
  className: string;
  section: string;
  monthlyFeePaise: number;
  effectiveFromPeriod: string; // YYYY-MM
  effectiveToPeriod?: string | null;
  createdBy: string;
  createdByName?: string | null;
  reason?: string | null;
  source?: string;
  createdAt: string;
}

export interface StudentSpecialFeeHistoryEntry {
  id: string;
  schoolId: string;
  studentId: string;
  monthlyFeePaise: number;
  effectiveFromPeriod: string;
  effectiveToPeriod?: string | null;
  createdBy: string;
  createdByName?: string | null;
  reason?: string | null;
  source?: string;
  createdAt: string;
}

export interface StudentMonthFeeOverride {
  id: string;
  schoolId: string;
  studentId: string;
  billingPeriod: string;
  monthlyFeePaise: number;
  createdBy: string;
  createdByName?: string | null;
  reason: string;
  source?: string;
  createdAt: string;
}

export type MonthlyFeeRowStatus = 'paid' | 'partial' | 'unpaid' | 'unknown_fee';

export interface MonthlyFeeLedgerRow {
  period: string; // YYYY-MM
  dueDate: string; // joining date for joining month, else YYYY-MM-01
  /** Applicable fee for exactly this month; null when historically unknown. */
  feePaise: number | null;
  feeSource: FeeAmountSource;
  discountPaise: number;
  lateFeePaise: number;
  /** fee - discount + late fee; null when fee unknown. */
  payablePaise: number | null;
  /** Verified allocations to exactly this month (deduped), or invoice-paid cache if larger. */
  allocatedPaise: number;
  allocationPaise: number;
  allocations?: Array<{ id: string; submissionId?: string; amountPaise: number; kind?: string }>;
  invoicePaidPaise: number;
  /** max(0, payable - allocated); null when fee unknown. */
  outstandingPaise: number | null;
  overAllocatedPaise: number;
  status: MonthlyFeeRowStatus;
  invoiceId: string | null;
  flags: string[];
}

export interface FeeReconciliationIssue {
  code: string;
  period?: string;
  detail: string;
  amountPaise?: number;
}

export interface MonthlyFeeLedger {
  startPeriod: string;
  currentPeriod: string;
  endPeriod: string | null;
  rows: MonthlyFeeLedgerRow[];
  /** Sum of known month outstanding (unknown-fee months excluded, listed separately). */
  monthlyOutstandingPaise: number;
  /** Opening/adjustment/legacy non-month outstanding, never allocated to a month. */
  nonMonthOutstandingPaise: number;
  totalOutstandingPaise: number;
  totalFeePaise: number;
  totalAllocatedPaise: number;
  overAllocatedPaise: number;
  unallocatedAdvancePaise?: number;
  nonMonthCreditPaise?: number;
  unknownFeePeriods: string[];
  reconciliation: FeeReconciliationIssue[];
}

export interface BillingAuditLog {
  id: string;
  schoolId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}


