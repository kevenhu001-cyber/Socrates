/**
 * The answer-language preference lives on this device, so it is read at send
 * time rather than cached in a store: a change in Settings applies to the very
 * next message without a reload.
 */
const REPLY_LANGUAGE_KEY = 'socrates-reply-language';

export type ReplyLanguage = 'auto' | 'zh' | 'en';

export function normalizeReplyLanguage(value: string | null | undefined): ReplyLanguage {
  return value === 'zh' || value === 'en' ? value : 'auto';
}

export function readReplyLanguage(): ReplyLanguage {
  if (typeof window === 'undefined') return 'auto';
  try {
    return normalizeReplyLanguage(window.localStorage.getItem(REPLY_LANGUAGE_KEY));
  } catch {
    /* empty-catch: intentional — disabled storage leaves the default in place. */
    return 'auto';
  }
}

export function writeReplyLanguage(value: ReplyLanguage): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(REPLY_LANGUAGE_KEY, value);
    return true;
  } catch {
    /* empty-catch: intentional — the preference still applies for this page session. */
    return false;
  }
}
