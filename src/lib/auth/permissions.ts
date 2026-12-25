import type { ApprovalStatus, ErpCollectionKey, UserRole } from '../../types/erp';

export type AssignableRole = 'owner' | 'executive' | 'staff' | 'teacher' | 'parent';

export type PortalModuleKey =
  | 'overview'
  | 'cms'
  | 'people'
  | 'attendance'
  | 'billing'
  | 'academics'
  | 'notices'
  | 'operations'
  | 'studio'
  | 'audit'
  | 'settings';

export const ASSIGNABLE_ROLES: readonly AssignableRole[] = [
  'owner',
  'executive',
  'staff',
  'teacher',
  'parent',
] as const;

export const ROLE_LABELS: Record<AssignableRole, string> = {
  owner: 'Owner (Admin)',
  executive: 'Executive',
  staff: 'Staff',
  teacher: 'Teacher',
  parent: 'Parent / Student',
};

export const ROLE_DESCRIPTIONS: Record<AssignableRole, string> = {
  owner: 'Full school ERP, Website CMS, DB/ID settings, and user role assignment.',
  executive: 'Leadership oversight across students, staff, classes, billing, academics, notices, inventory, and audit logs.',
  staff: 'Day-to-day admissions, student records, attendance, billing counter, notices, and inventory.',
  teacher: 'Overview, NFC attendance, academics/homework/exams, and notices.',
  parent: 'Student & Parent Portal only — own profile, attendance, marks, fees, timetable, and notices.',
};

/**
 * Single source of truth: maps every ERP page/module to the roles eligible to open it.
 */
export const PAGE_ACCESS_MATRIX: Record<PortalModuleKey, readonly AssignableRole[]> = {
  overview: ['owner', 'executive', 'staff', 'teacher', 'parent'],
  cms: ['owner'],
  people: ['owner', 'executive', 'staff'],
  attendance: ['owner', 'executive', 'staff', 'teacher'],
  billing: ['owner', 'executive', 'staff'],
  academics: ['owner', 'executive', 'teacher', 'parent'],
  notices: ['owner', 'executive', 'staff', 'teacher', 'parent'],
  operations: ['owner', 'executive', 'staff'],
  studio: ['owner'],
  audit: ['owner', 'executive'],
  settings: ['owner'],
};

/**
 * Normalizes legacy role aliases ('admin', 'office_staff', 'student_parent') into
 * the canonical 5-role model. Unknown/visitor values return null (pending assignment).
 */
export function normalizeRole(raw: string | null | undefined): AssignableRole | null {
  const value = (raw || '').trim().toLowerCase();
  if (value === 'owner' || value === 'admin') return 'owner';
  if (value === 'executive') return 'executive';
  if (value === 'staff' || value === 'office_staff') return 'staff';
  if (value === 'teacher') return 'teacher';
  if (value === 'parent' || value === 'student_parent') return 'parent';
  return null;
}

export function isOwnerRole(raw: string | null | undefined): boolean {
  return normalizeRole(raw) === 'owner';
}

export function getRoleDisplayLabel(raw: string | null | undefined): string {
  const normalized = normalizeRole(raw);
  return normalized ? ROLE_LABELS[normalized] : 'Pending Role Assignment';
}

/**
 * Checks whether a user is authorized to open a specific portal page/module.
 * Users with 'pending_review' or 'suspended' status cannot access ANY portal page
 * and must remain on the public school home page.
 */
export function canAccessModule(
  role: UserRole | string | null | undefined,
  approvalStatus: ApprovalStatus | string | null | undefined,
  moduleKey: PortalModuleKey
): boolean {
  if (approvalStatus === 'pending_review' || approvalStatus === 'suspended') {
    return false;
  }
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return PAGE_ACCESS_MATRIX[moduleKey].includes(normalized);
}

export function getAllowedModulesForRole(
  role: UserRole | string | null | undefined,
  approvalStatus: ApprovalStatus | string | null | undefined
): PortalModuleKey[] {
  return (Object.keys(PAGE_ACCESS_MATRIX) as PortalModuleKey[]).filter((key) =>
    canAccessModule(role, approvalStatus, key)
  );
}

/**
 * Server-side write/delete authorization per ERP collection.
 * Mirrors PAGE_ACCESS_MATRIX so unauthorized API calls are rejected with 403.
 */
export function canWriteCollection(
  role: UserRole | string | null | undefined,
  approvalStatus: ApprovalStatus | string | null | undefined,
  collection: ErpCollectionKey | 'settings'
): boolean {
  if (approvalStatus === 'pending_review' || approvalStatus === 'suspended') {
    return false;
  }
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  if (collection === 'users') return false; // Always restricted to /api/admin/users
  if (normalized === 'owner') return true;
  if (normalized === 'parent') return false;

  switch (collection) {
    case 'settings':
    case 'content':
    case 'readers':
    case 'staff':
      return false;
    case 'classes':
      return normalized === 'executive';
    case 'students':
    case 'admissions':
    case 'inventory':
    case 'bills':
    case 'holidays':
      return normalized === 'executive' || normalized === 'staff';
    case 'attendance':
    case 'notices':
    case 'audit_logs':
      return normalized === 'executive' || normalized === 'staff' || normalized === 'teacher';
    case 'academics':
      return normalized === 'executive' || normalized === 'teacher';
    default:
      return false;
  }
}

export function canReadAdminConsole(
  role: UserRole | string | null | undefined,
  approvalStatus: ApprovalStatus | string | null | undefined
): boolean {
  if (approvalStatus === 'pending_review' || approvalStatus === 'suspended') return false;
  const normalized = normalizeRole(role);
  return normalized === 'owner' || normalized === 'executive';
}
