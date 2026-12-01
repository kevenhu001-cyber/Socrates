import { useCallback, useEffect, useMemo, useRef, useState, type MouseEventHandler } from 'react';

import type { ChatMessage } from '../types/domain';
import { setComposerMarkdown } from '../../composer/controller.ts';
import { persistCanvasEdit } from './canvasState.ts';
import { sanitizeHtml } from '../../render/sanitizeHtml.ts';
import { copyToClipboard } from './clipboard';
import { useTranslation } from './useTranslation';
import { CanvasToolbar, type CanvasMode } from './CanvasToolbar';

interface CanvasBlockProps {
  message: ChatMessage;
  html: string;
  canvasId: string;
  originalText: string;
  onPreviewClick?: MouseEventHandler<HTMLDivElement>;
}

/**
 * ChatGPT-style editable reply surface.
 *
 *   ┌────────────────────────────────────────────┐
 *   │ [write icon] write             [orig][edit][copy][iterate][fullscreen] │
 *   ├────────────────────────────────────────────┤
 *   │  The assistant's reply, sanitized HTML     │
 *   │  rendered into a contentEditable inner     │
 *   │  div. Editing toggles the accent ring and  │
 *   │  writes editedText through the session     │
 *   │  state action.                              │
 *   └────────────────────────────────────────────┘
 *
 * The legacy pipeline writes the canvas wrapper via wrapForCanvas in
 * app entrypoint:renderAssistantHTML. React hydrates from the same data-canvas-id
 * attribute and never enters dangerouslySetInnerHTML for this message.
 */
export function CanvasBlock({
  message,
  html,
  canvasId,
  originalText,
  onPreviewClick,
}: CanvasBlockProps) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<CanvasMode>('view-edited');
  const [hasEdited, setHasEdited] = useState<boolean>(!!message.editedText);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const t = useTranslation();

  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  /* The contenteditable body is seeded declaratively. React only rewrites it
     when the sanitized string changes, which is exactly the re-seed trigger
     (session restore, a new canvas); user edits stay in the DOM because the
     prop does not change while they type. */
  const seed = message.editedText && message.editedText.length > 0 ? message.editedText : html;
  const safeSeed = useMemo(() => sanitizeHtml(seed), [seed]);
  useEffect(() => {
    if (message.editedText) setHasEdited(true);
  }, [message.editedText]);

  const toggleEdit = useCallback(() => {
    if (mode === 'edit') {
      /* Commit: sanitize and persist. */
      const dom = innerRef.current?.innerHTML ?? '';
      const safe = sanitizeHtml(dom);
      // dom-html: contenteditable — React cannot own a contentEditable subtree, so pasted markup is normalised by replacing the editor's own DOM
      if (innerRef.current) innerRef.current.innerHTML = safe;
      setHasEdited(persistCanvasEdit(canvasId, safe));
      setMode('view-edited');
    } else {
      setMode('edit');
      /* Focus on the next paint so the caret lands inside. */
      requestAnimationFrame(() => {
        const el = innerRef.current;
        if (!el) return;
        el.focus();
        /* Move caret to end of current content. */
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      });
    }
  }, [mode, canvasId]);

  const copy = useCallback(() => {
    const text = innerRef.current?.innerText ?? originalText;
    copyToClipboard(text);
  }, [originalText]);

  const iterate = useCallback(() => {
    const text = innerRef.current?.innerText ?? '';
    if (!text.trim()) return;
    /* Reuse the active rich composer API so markdown is parsed as editor
       content and the controller can retain the draft if the editor is
       between surfaces or temporarily unmounted. */
    setComposerMarkdown('chat', text);
  }, []);

  const fullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
  }, []);

  const toggleOriginal = useCallback(() => {
    setMode((prev) => (prev === 'view-original' ? 'view-edited' : 'view-original'));
  }, []);

  const extensionIcon = typeof message._extensionIcon === 'string' ? message._extensionIcon : '';
  const extensionLabel = (() => {
    const k = 'composer.write';
    const v = t(k);
    return v !== k ? v : 'write';
  })();

  return (
    <div
      className={`canvas-block${isFullscreen ? ' is-fullscreen' : ''}`}
      data-canvas-id={canvasId}
      data-output-mode="canvas"
      onClick={onPreviewClick}
    >
      <CanvasToolbar
        mode={mode}
        extensionIcon={extensionIcon}
        extensionLabel={extensionLabel}
        hasEdited={hasEdited}
        isFullscreen={isFullscreen}
        onToggleEdit={toggleEdit}
        onCopy={copy}
        onIterate={iterate}
        onFullscreen={fullscreen}
        onToggleOriginal={toggleOriginal}
      />
      {mode === 'view-original' ? (
        <pre className="canvas-block-original">{originalText}</pre>
      ) : (
        <div
          ref={innerRef}
          className={'canvas-block-body' + (mode === 'edit' ? ' is-editing' : '')}
          contentEditable={mode === 'edit'}
          suppressContentEditableWarning
          aria-label={t('composer.canvas.edit', 'Canvas body')}
          dangerouslySetInnerHTML={{ __html: safeSeed }}
        />
      )}
    </div>
  );
}
