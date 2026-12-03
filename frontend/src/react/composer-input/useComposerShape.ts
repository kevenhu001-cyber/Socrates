import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ComposerSurface } from '../../composer/types.ts';
import { hasMultilineDraft } from './composerShapeGeometry.ts';

export interface ComposerShapeHandlers {
  syncComposerShape(editor: HTMLElement): void;
  handleComposerFocus(editor: HTMLElement): void;
  handleComposerBlur(event: FocusEvent): void;
}

export function useComposerShape(): ComposerShapeHandlers {
  const wrapRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<number | null>(null);

  const syncComposerShape = useCallback((editor: HTMLElement) => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const wrap = editor.closest<HTMLElement>('.composer-input-wrap');
      if (!wrap || editor.closest('.chat-view.hidden, .topic-setup.hidden, .main-inner.hidden'))
        return;
      wrapRef.current = wrap;
      /* Measure the draft at the inline (single-tier) width, never at the
         expanded width. The multiline layout gives the editor the full frame
         width, so a soft-wrapped draft that fits one line once expanded would
         otherwise be classified as single-line, collapse back to the narrow
         inline column, wrap again, and flip the shape class every frame
         (editor 628↔736px, frame 74↔88px). Removing the class and reading
         scrollHeight in the same frame forces layout at the inline width
         without ever painting the intermediate state. Explicit breaks (p+p,
         br, li+li) short-circuit before the read, so toggling stays cheap. */
      if (wrap.classList.contains('composer-multiline')) {
        wrap.classList.remove('composer-multiline');
        if (hasMultilineDraft(editor, wrap)) wrap.classList.add('composer-multiline');
      } else if (hasMultilineDraft(editor, wrap)) {
        wrap.classList.add('composer-multiline');
      }
    });
  }, []);

  const handleComposerFocus = useCallback((editor: HTMLElement) => {
    wrapRef.current = editor.closest<HTMLElement>('.composer-input-wrap');
    wrapRef.current?.classList.add('composer-focused');
  }, []);

  const handleComposerBlur = useCallback((event: FocusEvent) => {
    const wrap = wrapRef.current;
    if (wrap && !wrap.contains(event.relatedTarget as Node | null)) {
      wrap.classList.remove('composer-focused');
    }
  }, []);

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      wrapRef.current?.classList.remove('composer-focused', 'composer-multiline');
      wrapRef.current = null;
    };
  }, []);

  return { syncComposerShape, handleComposerFocus, handleComposerBlur };
}

export function useComposerShapeObserver(
  editor: HTMLElement | null,
  surface: ComposerSurface,
  syncComposerShape: ComposerShapeHandlers['syncComposerShape'],
): void {
  useLayoutEffect(() => {
    if (!editor) return;
    const observer = new ResizeObserver(() => syncComposerShape(editor));
    observer.observe(editor);
    return () => observer.disconnect();
  }, [editor, surface, syncComposerShape]);
}
