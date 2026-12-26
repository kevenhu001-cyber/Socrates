import { useEffect, useRef, useState } from 'react';

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Embedded browsers can deny Clipboard API access during a user gesture.
    const active = document.activeElement;
    const selection = document.getSelection();
    const ranges = selection
      ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
      : [];
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.readOnly = true;
    textarea.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none';
    (active?.closest('[role="dialog"]') ?? document.body).appendChild(textarea);
    textarea.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
      if (active instanceof HTMLElement) active.focus({ preventScroll: true });
      if (selection && ranges.length) {
        selection.removeAllRanges();
        ranges.forEach((range) => selection.addRange(range));
      }
    }
  }
}

export type CopyPayload = string | { plainText: string; htmlText?: string };

/* Tables and rich transcript fragments need both representations when the
   platform supports them: HTML for sheets/documents and plain text elsewhere.
   Fall back to the plain-text path whenever richer clipboard writes are
   unavailable or denied. */
export async function copyRichText(payload: CopyPayload): Promise<boolean> {
  if (typeof payload === 'string') return copyText(payload);
  if (!payload.plainText) return false;
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const item: Record<string, Blob> = {
        'text/plain': new Blob([payload.plainText], { type: 'text/plain' }),
      };
      if (payload.htmlText)
        item['text/html'] = new Blob([payload.htmlText], { type: 'text/html' });
      await navigator.clipboard.write([new ClipboardItem(item)]);
      return true;
    }
  } catch {
    // empty-catch: intentional — rich clipboard support is best-effort; the
    // text-only fallback below owns the user-visible failure state.
  }
  return copyText(payload.plainText);
}

export function useCopyFeedback(duration = 2000) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const active = useRef(false);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const copy = async (payload: CopyPayload) => {
    const empty = typeof payload === 'string' ? !payload : !payload.plainText;
    if (active.current || empty) return;
    active.current = true;
    clearTimeout(timer.current);
    const written = await copyRichText(payload).catch(() => false);
    active.current = false;
    if (!mounted.current) return;
    setStatus(written ? 'copied' : 'failed');
    timer.current = setTimeout(() => setStatus('idle'), duration);
  };
  return { copy, status };
}
