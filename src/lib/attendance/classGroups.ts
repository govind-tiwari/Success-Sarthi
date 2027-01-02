export interface AttendanceClassStudent {
  id: string;
  className?: string | null;
  section?: string | null;
}

export interface AttendanceClassOption {
  key: string;
  className: string;
  section: string;
  label: string;
  studentCount: number;
}

export function attendanceClassKey(
  className?: string | null,
  section?: string | null,
  sectionsEnabled = true,
): string {
  const cls = String(className || '').trim();
  const sec = sectionsEnabled ? String(section || '').trim() : '';
  return `${cls.toLocaleLowerCase('en-IN')}::${sec.toLocaleLowerCase('en-IN')}`;
}

export function attendanceClassLabel(
  className?: string | null,
  section?: string | null,
  sectionsEnabled = true,
): string {
  const cls = String(className || '').trim() || 'Unassigned class';
  const sec = sectionsEnabled ? String(section || '').trim() : '';
  return sec ? `${cls} - ${sec}` : cls;
}

/**
 * Builds every class represented by configured classes or actual students.
 * Student-derived classes are included so a newly enrolled class never
 * disappears from Manual Correction or Quick Tap because configuration lags.
 */
export function buildAttendanceClassOptions<T extends AttendanceClassStudent>(
  students: readonly T[],
  configuredClasses: readonly { name?: string | null; section?: string | null }[] = [],
  sectionsEnabled = true,
): AttendanceClassOption[] {
  const byKey = new Map<string, AttendanceClassOption>();
  const ensure = (className?: string | null, section?: string | null) => {
    const cls = String(className || '').trim();
    const sec = sectionsEnabled ? String(section || '').trim() : '';
    const key = attendanceClassKey(cls, sec, sectionsEnabled);
    let option = byKey.get(key);
    if (!option) {
      option = {
        key,
        className: cls,
        section: sec,
        label: attendanceClassLabel(cls, sec, sectionsEnabled),
        studentCount: 0,
      };
      byKey.set(key, option);
    }
    return option;
  };

  for (const cls of configuredClasses) ensure(cls.name, cls.section);
  for (const student of students) ensure(student.className, student.section).studentCount += 1;

  return [...byKey.values()].sort((a, b) =>
    a.label.localeCompare(b.label, 'en-IN', { numeric: true, sensitivity: 'base' }),
  );
}

export function studentsForAttendanceClass<T extends AttendanceClassStudent>(
  students: readonly T[],
  classKey: string,
  sectionsEnabled = true,
): T[] {
  if (!classKey) return [];
  return students.filter(
    (student) => attendanceClassKey(student.className, student.section, sectionsEnabled) === classKey,
  );
}
