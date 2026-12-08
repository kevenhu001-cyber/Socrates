import type { AccountTheme, CustomInstructionsDraft } from './settings.types';

const RESPONSE_PREFIX = '[How to respond]\n';
const ABOUT_PREFIX = '[About the user]\n';
const ABOUT_DIVIDER = `\n\n${ABOUT_PREFIX}`;

/** The account stores custom instructions as one string. The legacy app used
 * these two section headers, so keep parsing and writing the same format and
 * an existing account's instructions round-trip unchanged. */
export function parseCustomInstructions(value: string | null | undefined): CustomInstructionsDraft {
  if (!value) return { response: '', about: '' };
  if (value.startsWith(RESPONSE_PREFIX)) {
    const content = value.slice(RESPONSE_PREFIX.length);
    const divider = content.indexOf(ABOUT_DIVIDER);
    return divider < 0
      ? { response: content, about: '' }
      : {
          response: content.slice(0, divider),
          about: content.slice(divider + ABOUT_DIVIDER.length),
        };
  }
  if (value.startsWith(ABOUT_PREFIX)) {
    return { response: '', about: value.slice(ABOUT_PREFIX.length) };
  }
  return { response: value, about: '' };
}

export function buildCustomInstructions(value: CustomInstructionsDraft): string {
  const parts: string[] = [];
  if (value.response.trim()) parts.push(`${RESPONSE_PREFIX}${value.response}`);
  if (value.about.trim()) parts.push(`${ABOUT_PREFIX}${value.about}`);
  return parts.join('\n\n');
}

export function normalizeTheme(value: unknown): AccountTheme {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function preferenceString(
  preferences: Record<string, unknown> | null | undefined,
  key: string,
  fallback: string,
): string {
  const value = preferences?.[key];
  return typeof value === 'string' ? value : fallback;
}

export function readDeviceSetting(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    /* empty-catch: intentional — disabled storage leaves the default in place. */
    return fallback;
  }
}

export function writeDeviceSetting(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    /* empty-catch: intentional — the preference still applies for this page session. */
    return false;
  }
}

export function readErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

export function isoFromDateInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function percent(used: number, limit: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}
