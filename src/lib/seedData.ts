import type {
  AcademicItem,
  AdmissionRecord,
  AttendanceEvent,
  AuditEntry,
  CardReaderDevice,
  FeeBill,
  HolidayEvent,
  InventoryItem,
  NoticeRecord,
  PublicContentItem,
  SchoolClass,
  SchoolSettings,
  StaffRecord,
  StudentRecord,
  WebsiteConfig,
} from '../types/erp';

export const SCHOOL_IMAGES = {
  campus: '/assets/images/campus.webp',
  classroom: '/assets/images/classroom.webp',
  lab: '/assets/images/lab.webp',
  library: '/assets/images/library.webp',
  crest: '/assets/images/icon.webp',
};

export const DEFAULT_WEBSITE_CONFIG: WebsiteConfig = {
  version: 1,
  updatedAt: '2026-12-20T00:00:00.000Z',
  updatedBy: 'System Default',
  primaryColor: '#0F2942',
  accentColor: '#C99A32',
  nfcLabel: 'Attendance System',
  nfcTitle: 'Smart Card',
  nfcSubtitle: 'Instant check-in & parent alerts',
  footerText: 'Official School Website & Parent Portal',
  inventoryEnabled: false,
  sections: [
    {
      id: 'topper',
      label: 'Topper Showcase Banner',
      enabled: true,
      order: 1,
      heading: 'Overall School Topper',
      subheading: 'Honour Roll & Class Toppers',
      badgeText: 'Overall School Topper',
      backgroundTone: 'navy',
      accentColor: '#FCD34D',
    },
    {
      id: 'hero',
      label: 'Hero Banner',
      enabled: true,
      order: 2,
      heading: 'Grounded academics, daily clarity for every family.',
      subheading:
        'Success Sarthi unites classroom learning, smart card attendance, transparent fee billing, and parent updates in one campus system.',
      badgeText: 'Admissions Open',
      primaryCtaLabel: 'Apply for Admission',
      secondaryCtaLabel: 'Student, Teacher & Staff Portal',
      backgroundTone: 'light',
    },
    {
      id: 'stats',
      label: 'Institutional Highlights Strip',
      enabled: true,
      order: 3,
      heading: 'Campus Highlights',
      subheading: 'Live enrollment, smart card attendance, library collection, and academic session.',
      backgroundTone: 'light',
    },
    {
      id: 'catalog',
      label: 'Academic Catalog & Facilities',
      enabled: true,
      order: 4,
      heading: 'Academic Catalog & Facilities',
      subheading: 'Academic programmes, campus facilities, and learning resources.',
      primaryCtaLabel: 'Enquire for placement',
      secondaryCtaLabel: 'Manage content in portal',
      backgroundTone: 'light',
    },
    {
      id: 'gallery',
      label: 'Campus Gallery',
      enabled: true,
      order: 5,
      heading: 'Campus Gallery',
      subheading: 'Student names and photographs appear publicly only after recorded parental consent.',
      backgroundTone: 'light',
    },
    {
      id: 'notices',
      label: 'School Notices',
      enabled: true,
      order: 6,
      heading: 'School Notices',
      subheading: 'Announcements published for families, prospective parents, and staff.',
      backgroundTone: 'light',
    },
    {
      id: 'contact',
      label: 'Campus Contact Details',
      enabled: true,
      order: 7,
      heading: 'Campus Contact & Office Hours',
      subheading: 'Visit the admissions office or reach us by phone and email.',
      backgroundTone: 'light',
    },
    {
      id: 'admissions',
      label: 'Admission Enquiry & Upload',
      enabled: true,
      order: 8,
      heading: 'Admission Enquiry & Document Upload',
      subheading:
        'Submit an enquiry online and attach supporting PDFs or images securely.',
      primaryCtaLabel: 'Submit Enquiry',
      backgroundTone: 'light',
    },
    {
      id: 'footer',
      label: 'Website Footer',
      enabled: true,
      order: 9,
      heading: 'Success Sarthi',
      subheading: 'Official School Website & Parent Portal',
      secondaryCtaLabel: 'Staff & Parent Portal',
      backgroundTone: 'light',
    },
  ],
};

export const INITIAL_SETTINGS: SchoolSettings = {
  schoolId: 'success-sarthi',
  schoolName: 'Success Sarthi',
  dbProvider: 'aws-amplify',
  r2BucketName: 'success-sarthi-media',
  r2PublicBaseUrl: '',
  cutoffTime: '08:30',
  schoolGstin: '',
  studentIdPrefix: 'SS-2026-',
  studentIdNextSeq: 1,
  studentIdPadding: 3,
  studentIdSuffix: '',
  schoolTagline: '',
  academicSession: '2026–27',
  heroBadgeText: '',
  schoolAddress: '',
  schoolPhone: '',
  schoolPhones: [],
  schoolEmail: '',
  showTopperBanner: true,
  featuredTopperStudentId: '',
  libraryCountDisplay: '',
  sectionsEnabled: true,
  hasCoaching: false,
  coachingIdPrefix: 'SC-2026-',
  coachingIdNextSeq: 1,
  coachingIdPadding: 3,
  coachingIdSuffix: '',
  websiteConfig: DEFAULT_WEBSITE_CONFIG,
};

// All demo/hardcoded seed arrays intentionally emptied; real data comes strictly from the database.
export const INITIAL_CONTENT: PublicContentItem[] = [];

export const INITIAL_CLASSES: SchoolClass[] = [];

export const INITIAL_STUDENTS: StudentRecord[] = [];

export const INITIAL_STAFF: StaffRecord[] = [];

export const INITIAL_ADMISSIONS: AdmissionRecord[] = [];

export const INITIAL_READERS: CardReaderDevice[] = [];

export const INITIAL_ATTENDANCE: AttendanceEvent[] = [];

export const INITIAL_INVENTORY: InventoryItem[] = [];

export const INITIAL_BILLS: FeeBill[] = [];

export const INITIAL_NOTICES: NoticeRecord[] = [];

export const INITIAL_ACADEMICS: AcademicItem[] = [];

export const INITIAL_HOLIDAYS: HolidayEvent[] = [];

export const INITIAL_AUDIT: AuditEntry[] = [];

export const SAMPLE_EDITABLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320" width="640" height="320">
  <g id="background-panel" data-layer-name="Background Panel">
    <rect x="0" y="0" width="640" height="320" rx="16" fill="#0F2942"/>
    <rect x="18" y="18" width="604" height="284" rx="10" fill="none" stroke="#C99A32" stroke-width="2" stroke-opacity="0.7"/>
  </g>
  <g id="crest-emblem" data-layer-name="School Crest">
    <circle cx="122" cy="160" r="64" fill="#173859" stroke="#C99A32" stroke-width="2.5"/>
    <path d="M84 180 L94 146 L122 156 L122 190 Z" fill="#FFFFFF"/>
    <path d="M160 180 L150 146 L122 156 L122 190 Z" fill="#FFFFFF"/>
    <polygon points="122,108 132,140 162,140 137,158 145,186 122,169 99,186 107,158 82,140 112,140" fill="#C99A32"/>
  </g>
  <g id="school-typography" data-layer-name="School Title">
    <text x="218" y="138" fill="#FFFFFF" font-family="Georgia, serif" font-size="40" font-weight="600">Success Sarthi</text>
    <text x="220" y="176" fill="#E2E8F0" font-family="sans-serif" font-size="16" letter-spacing="1.2">STUDENT SMART IDENTITY CARD</text>
    <text x="220" y="214" fill="#C99A32" font-family="monospace" font-size="14">SESSION 2026–27 · NFC 13.56 MHz</text>
  </g>
  <g id="accent-band" data-layer-name="Footer Accent">
    <rect x="218" y="236" width="356" height="4" rx="2" fill="#C99A32"/>
    <text x="218" y="264" fill="#CBD5E1" font-family="sans-serif" font-size="13">Affiliated K-12 Campus · Tap at Main Gate Reader</text>
  </g>
</svg>`;
