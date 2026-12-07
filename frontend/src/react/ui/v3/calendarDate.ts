import { DateTime } from 'luxon';

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar selection is a local day, not a UTC timestamp. Reject rollover. */
export function parseCalendarDate(value: unknown, language?: string): DateTime | null {
  if (typeof value !== 'string' || !PLAIN_DATE.test(value)) return null;
  const date = DateTime.fromISO(value, { zone: 'local', locale: language });
  return date.isValid && date.toISODate() === value ? date : null;
}

export function formatCalendarDate(value: DateTime | null): string {
  return value?.toISODate() ?? '';
}
