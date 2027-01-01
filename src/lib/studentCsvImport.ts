/**
 * Student CSV import parsing and validation (shared rules, web + Android mirror).
 *
 * Columns (backward compatible with the legacy 7-column format):
 *   Name, Class, Section, Guardian, Phone, CardCode, LoginId(optional),
 *   FeeDue(optional)
 *
 * Safety rules (phase 4 hardening):
 * - RFC 4180 parsing: quoted fields may contain commas, quotes ("") and
 *   newlines; CRLF and LF line endings are both accepted.
 * - Name, Class and a real guardian Phone are required. No fake phone,
 *   fake guardian, fake class or random card code is invented.
 * - Class must match an existing class (case-insensitive). When sections
 *   are enabled the section must match an existing section of that class
 *   (blank section resolves to the only section, or "A" if it exists).
 * - FeeDue is explicit: blank means 0 (no dues assumed). Fee-plan
 *   enrollment is NOT automatic; imported students are not enrolled in a
 *   fee plan by this import.
 * - Duplicate LoginId and duplicate CardCode (against existing students,
 *   staff card codes and within the file) abort the whole import before
 *   any ID is allocated.
 * - Roll numbers are allocated per class+section after the current
 *   maximum numeric roll in that class+section.
 */

export interface StudentCsvRow {
  lineNo: number;
  name: string;
  className: string;
  section: string;
  guardianName: string;
  phone: string;
  cardCode: string;
  explicitLoginId: string;
  feeDue: number;
  rollNo: string;
}

export interface StudentCsvExistingStudent {
  loginId: string;
  cardCode?: string;
  className: string;
  section?: string;
  rollNo?: string;
}

export interface StudentCsvClassOption {
  name: string;
  section?: string;
}

export interface StudentCsvParseResult {
  rows: StudentCsvRow[];
  errors: string[];
}

/** RFC 4180 CSV parser. Returns records with 1-based starting line numbers. */
export function parseRfc4180Csv(text: string): { lineNo: number; fields: string[] }[] {
  const records: { lineNo: number; fields: string[] }[] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  let lineNo = 1;
  let recordStartLine = 1;
  let recordHasContent = false;
  const src = text.replace(/^\uFEFF/, '');

  const endRecord = () => {
    record.push(field);
    field = '';
    if (recordHasContent || record.some((f) => f.trim() !== '')) {
      records.push({ lineNo: recordStartLine, fields: record });
    }
    record = [];
    recordHasContent = false;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') lineNo++;
        field += ch;
      }
      recordHasContent = true;
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      inQuotes = true;
      field = '';
      recordHasContent = true;
    } else if (ch === ',') {
      record.push(field);
      field = '';
      recordHasContent = true;
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      endRecord();
      lineNo++;
      recordStartLine = lineNo;
    } else if (ch === '\n') {
      endRecord();
      lineNo++;
      recordStartLine = lineNo;
    } else {
      field += ch;
      if (ch.trim() !== '') recordHasContent = true;
    }
  }
  if (inQuotes || field !== '' || record.length > 0) {
    endRecord();
  }
  return records;
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function isValidGuardianPhone(phone: string): boolean {
  const digits = normalizePhoneDigits(phone);
  // Indian 10-digit, or with country code (11-15 digits total).
  return digits.length >= 10 && digits.length <= 15;
}

function classKey(className: string, section: string): string {
  return `${className.trim().toLowerCase()}|${section.trim().toLowerCase()}`;
}

export function parseStudentCsvImport(
  csvText: string,
  options: {
    existingStudents: StudentCsvExistingStudent[];
    existingStaffCardCodes?: string[];
    classes: StudentCsvClassOption[];
    sectionsEnabled: boolean;
    maxRows?: number;
  }
): StudentCsvParseResult {
  const errors: string[] = [];
  const rows: StudentCsvRow[] = [];
  const maxRows = options.maxRows ?? 200;
  const records = parseRfc4180Csv(csvText);

  const existingLoginIds = new Set(
    options.existingStudents.map((s) => s.loginId.trim().toLowerCase()).filter(Boolean)
  );
  const existingCardCodes = new Set<string>();
  for (const s of options.existingStudents) {
    const code = String(s.cardCode || '').trim().toLowerCase();
    if (code) existingCardCodes.add(code);
  }
  for (const code of options.existingStaffCardCodes ?? []) {
    const clean = String(code || '').trim().toLowerCase();
    if (clean) existingCardCodes.add(clean);
  }
  const seenLoginIds = new Set<string>();
  const seenCardCodes = new Set<string>();

  // Existing class lookup: name -> set of sections (original casing kept).
  const classSections = new Map<string, { name: string; sections: Map<string, string> }>();
  for (const cls of options.classes) {
    const nameKey = cls.name.trim().toLowerCase();
    if (!nameKey) continue;
    if (!classSections.has(nameKey)) {
      classSections.set(nameKey, { name: cls.name.trim(), sections: new Map() });
    }
    const section = String(cls.section || '').trim();
    classSections.get(nameKey)!.sections.set(section.toLowerCase(), section);
  }

  // Per class+section roll allocation starts after current max numeric roll.
  const nextRollByClass = new Map<string, number>();
  for (const s of options.existingStudents) {
    const key = classKey(s.className, options.sectionsEnabled ? String(s.section || '') : '');
    const roll = Number.parseInt(String(s.rollNo || '').trim(), 10);
    if (Number.isFinite(roll)) {
      nextRollByClass.set(key, Math.max(nextRollByClass.get(key) ?? 0, roll));
    }
  }

  let dataRowCount = 0;
  records.forEach((record, recordIdx) => {
    const cols = record.fields.map((c) => c.trim());
    const isHeader =
      recordIdx === 0 &&
      cols[0]?.toLowerCase().includes('name') &&
      cols[1]?.toLowerCase().includes('class');
    if (isHeader) return;
    if (cols.every((c) => c === '')) return;
    dataRowCount += 1;
    const lineNo = record.lineNo;
    const [name = '', rawClass = '', rawSection = '', guardianName = '', phone = '', cardCode = '', explicitLoginId = '', rawFeeDue = ''] = cols;

    if (!name) {
      errors.push(`Row ${lineNo}: Name is required.`);
      return;
    }
    if (!rawClass) {
      errors.push(`Row ${lineNo}: Class is required for "${name}" (no default class is assumed).`);
      return;
    }
    const classEntry = classSections.get(rawClass.toLowerCase());
    if (!classEntry) {
      errors.push(
        `Row ${lineNo}: Class "${rawClass}" does not exist. Create the class first, then import.`
      );
      return;
    }
    let section = '';
    if (options.sectionsEnabled) {
      if (rawSection) {
        const matched = classEntry.sections.get(rawSection.toLowerCase());
        if (matched === undefined) {
          errors.push(
            `Row ${lineNo}: Section "${rawSection}" does not exist for class "${classEntry.name}".`
          );
          return;
        }
        section = matched;
      } else if (classEntry.sections.size === 1) {
        section = [...classEntry.sections.values()][0];
      } else if (classEntry.sections.has('a')) {
        section = classEntry.sections.get('a')!;
      } else {
        errors.push(
          `Row ${lineNo}: Section is required for class "${classEntry.name}" (multiple sections exist).`
        );
        return;
      }
    }
    if (!phone) {
      errors.push(`Row ${lineNo}: Guardian phone is required for "${name}" (no fake phone is used).`);
      return;
    }
    if (!isValidGuardianPhone(phone)) {
      errors.push(`Row ${lineNo}: Guardian phone "${phone}" for "${name}" is not a valid phone number.`);
      return;
    }
    let feeDue = 0;
    if (rawFeeDue !== '') {
      const parsedFee = Number(rawFeeDue.replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        errors.push(`Row ${lineNo}: FeeDue "${rawFeeDue}" for "${name}" must be a number of 0 or more.`);
        return;
      }
      feeDue = parsedFee;
    }
    if (explicitLoginId) {
      const lower = explicitLoginId.toLowerCase();
      if (existingLoginIds.has(lower)) {
        errors.push(`Row ${lineNo}: Student ID "${explicitLoginId}" already exists.`);
        return;
      }
      if (seenLoginIds.has(lower)) {
        errors.push(`Row ${lineNo}: Duplicate Student ID "${explicitLoginId}" within CSV.`);
        return;
      }
      seenLoginIds.add(lower);
    }
    if (cardCode) {
      const lowerCode = cardCode.toLowerCase();
      if (existingCardCodes.has(lowerCode)) {
        errors.push(`Row ${lineNo}: Card code "${cardCode}" is already assigned to another student/staff member.`);
        return;
      }
      if (seenCardCodes.has(lowerCode)) {
        errors.push(`Row ${lineNo}: Duplicate card code "${cardCode}" within CSV.`);
        return;
      }
      seenCardCodes.add(lowerCode);
    }

    const rollKey = classKey(classEntry.name, section);
    const nextRoll = (nextRollByClass.get(rollKey) ?? 0) + 1;
    nextRollByClass.set(rollKey, nextRoll);

    rows.push({
      lineNo,
      name,
      className: classEntry.name,
      section,
      guardianName,
      phone,
      cardCode,
      explicitLoginId,
      feeDue,
      rollNo: String(nextRoll).padStart(2, '0'),
    });
  });

  if (dataRowCount > maxRows) {
    errors.push(`CSV has ${dataRowCount} rows; import at most ${maxRows} students at a time.`);
  }
  if (errors.length > 0) {
    return { rows: [], errors };
  }
  return { rows, errors };
}

export const STUDENT_CSV_COLUMNS_HINT =
  'Name, Class, Section, Guardian, Phone, CardCode, LoginId(optional), FeeDue(optional, blank = 0)';

export const STUDENT_CSV_IMPORT_NOTE =
  'Class and guardian phone are required; no fake phone or card code is created. ' +
  'Blank FeeDue means 0 dues. Fee-plan enrollment is not automatic after import.';
