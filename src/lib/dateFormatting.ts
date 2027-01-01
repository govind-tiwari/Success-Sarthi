const publishedAtFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const publishedDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * Formats publish timestamps from ISO, legacy naive, concatenated legacy,
 * and date-only values. Naive values are treated as IST wall time.
 */
export function formatPublishedAt(raw?: string | null): string {
  const value = raw?.trim() ?? '';
  if (!value) return 'Date not recorded';

  const concatenated = value.match(/^(\d{4}-\d{2}-\d{2})(\d{2}:\d{2}(?::\d{2})?)$/);
  const normalized = concatenated
    ? `${concatenated[1]}T${concatenated[2]}+05:30`
    : /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(value) && !/(Z|[+-]\d{2}:?\d{2})$/.test(value)
      ? `${value.replace(' ', 'T')}+05:30`
      : value;

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? publishedDateFormatter.format(date)
    : `${publishedAtFormatter.format(date)} IST`;
}
