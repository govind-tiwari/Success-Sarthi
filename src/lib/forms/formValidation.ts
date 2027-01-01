import { parseDate } from '@internationalized/date';
import { z } from 'zod';

/**
 * Shared form primitives for the ERP.
 *
 * Empty, null and zero are deliberately different states:
 * - an untouched/cleared optional number is '' in the UI and null in a payload;
 * - a required number stays empty and invalid until the user enters a value;
 * - typing 0 is a real value and is never treated as "missing".
 */
export const optionalNumberSchema = z
  .union([z.literal(''), z.null(), z.undefined(), z.number(), z.string()])
  .transform((value, ctx) => {
    if (value === '' || value === null || value === undefined) return null;
    const parsed = typeof value === 'number' ? value : Number(value.trim());
    if (!Number.isFinite(parsed)) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid number' });
      return z.NEVER;
    }
    return parsed;
  });

export const requiredNumberSchema = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    if (typeof value === 'string' && value.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'This field is required' });
      return z.NEVER;
    }
    const parsed = typeof value === 'number' ? value : Number(value.trim());
    if (!Number.isFinite(parsed)) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid number' });
      return z.NEVER;
    }
    return parsed;
  });

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid date')
  .refine((value) => {
    try {
      parseDate(value);
      return true;
    } catch {
      return false;
    }
  }, 'Choose a valid date');

export const isoMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a valid month');

export function parseOptionalNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const clean = value.trim().replace(/,/g, '');
  if (!clean || clean === '-' || clean === '.' || clean === '-.') return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validateField<T>(schema: z.ZodType<T>, value: unknown): string | null {
  const result = schema.safeParse(value);
  return result.success ? null : result.error.issues[0]?.message ?? 'Check this field';
}

export function validateNumericDraft(
  draft: string,
  options: {
    required?: boolean;
    min?: number | string;
    max?: number | string;
    allowDecimal?: boolean;
    allowNegative?: boolean;
  } = {},
): string | null {
  const clean = draft.trim();
  if (!clean) return options.required ? 'This field is required' : null;
  if (clean === '-' || clean === '.' || clean === '-.') return 'Enter a valid number';
  const parsed = parseOptionalNumber(clean);
  if (parsed === null) return 'Enter a valid number';
  if (!options.allowNegative && parsed < 0) return 'Enter zero or a positive number';
  if (options.allowDecimal === false && !Number.isInteger(parsed)) return 'Enter a whole number';
  if (options.min !== undefined && parsed < Number(options.min)) return `Minimum is ${options.min}`;
  if (options.max !== undefined && parsed > Number(options.max)) return `Maximum is ${options.max}`;
  return null;
}

