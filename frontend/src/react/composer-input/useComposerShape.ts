import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ComposerSurface } from '../../composer/types.ts';
import { syncComposerMultiline } from './composerShapeGeometry.ts';

export interface ComposerShapeHandlers {
  syncComposerShape(editor: HTMLElement): void;
  handleComposerFocus(editor: HTMLElement): void;
  handleComposerBlur(event: FocusEvent): void;
}

export function useComposerShape(): ComposerShapeHandlers {
  const wrapRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingEditorRef = useRef<HTMLElement | null>(null);

  const syncComposerShape = useCallback((editor: HTMLElement) => {
    pendingEditorRef.current = editor;
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const currentEditor = pendingEditorRef.current;
      pendingEditorRef.current = null;
      if (!currentEditor?.isConnected) return;
      const wrap = currentEditor.closest<HTMLElement>('.composer-input-wrap');
      if (
        !wrap ||
        currentEditor.closest('.chat-view.hidden, .topic-setup.hidden, .main-inner.hidden')
      )
        return;
      wrapRef.current = wrap;
      syncComposerMultiline(currentEditor, wrap, window.matchMedia('(min-width: 769px)').matches);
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
      pendingEditorRef.current = null;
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
    // Expanded drafts do not resize when a trailing control changes width.
    // Recheck the inline fit when the available control column changes too.
    const inline = editor.closest('[data-composer-slot="inline"]');
    const trailing = inline?.querySelector('[data-composer-slot="trailing"]');
    const leading = inline?.querySelector('[data-composer-control="tools"]');
    for (const target of [inline, trailing, leading]) {
      if (target) observer.observe(target);
    }
    return () => observer.disconnect();
  }, [editor, surface, syncComposerShape]);
}
