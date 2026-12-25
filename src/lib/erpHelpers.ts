import type { SchoolSettings } from '../types/erp';

/**
 * Formats a student login ID according to Admin-configured sequence rules.
 * Example: prefix="SS-2026-", nextSeq=105, padding=4, suffix="" => "SS-2026-0105"
 */
export function formatStudentId(
  settings: Pick<SchoolSettings, 'studentIdPrefix' | 'studentIdPadding' | 'studentIdSuffix'>,
  sequenceNumber: number
): string {
  const safeSeq = Math.max(0, Math.floor(Number.isFinite(sequenceNumber) ? sequenceNumber : 1));
  const padding = Math.max(0, Math.min(10, Math.floor(Number(settings.studentIdPadding ?? 0))));
  const numberPart = padding > 0 ? String(safeSeq).padStart(padding, '0') : String(safeSeq);
  return `${settings.studentIdPrefix ?? ''}${numberPart}${settings.studentIdSuffix ?? ''}`;
}

export function calculateGrade(score: number, maxScore: number): string {
  if (!maxScore || maxScore <= 0) return '-';
  const pct = (score / maxScore) * 100;
  if (pct >= 91) return 'A1';
  if (pct >= 81) return 'A2';
  if (pct >= 71) return 'B1';
  if (pct >= 61) return 'B2';
  if (pct >= 51) return 'C1';
  if (pct >= 41) return 'C2';
  if (pct >= 33) return 'D';
  return 'E';
}

export function sanitizeIdToken(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48);
}

export function downloadJsonFile(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
