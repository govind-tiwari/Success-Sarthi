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
  parentalConsent: boolean;
  status: 'active' | 'promoted' | 'transferred';
  feeDue: number;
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
  attachments?: AcademicAttachment[];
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
  schoolEmail?: string;
  schoolLogoUrl?: string;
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
  channel: 'email_resend' | 'push_fcm';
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

