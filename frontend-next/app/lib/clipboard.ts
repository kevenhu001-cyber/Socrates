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

export function useCopyFeedback(duration = 1600) {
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

  const copy = async (text: string) => {
    if (active.current || !text) return;
    active.current = true;
    clearTimeout(timer.current);
    const written = await copyText(text);
    active.current = false;
    if (!mounted.current) return;
    setStatus(written ? 'copied' : 'failed');
    timer.current = setTimeout(() => setStatus('idle'), duration);
  };
  return { copy, status };
}
