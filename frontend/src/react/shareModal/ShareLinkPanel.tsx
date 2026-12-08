import { Input } from '../ui/v3/input';
import { Button } from '../ui/v3/button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { shareText } from './shareText';

export function ShareLinkPanel({ shareUrl, disabled }: { shareUrl: string; disabled: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /* Copying belongs to the panel: it renders the link field, so it can
     select it for the legacy selection-copy fallback when the async
     clipboard API is unavailable (a plain-HTTP origin, for instance). */
  const handleCopy = useCallback(async () => {
    if (!shareUrl) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(shareUrl);
      copied = true;
    } catch {
      const input = inputRef.current;
      if (input) {
        input.select();
        try {
          copied = document.execCommand('copy');
        } catch {
          copied = false;
        }
      }
    }
    setCopyState(copied ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopyState(null), 1200);
  }, [shareUrl]);

  const copyLabel =
    copyState === 'copied'
      ? shareText('tool.copied', 'Copied')
      : copyState === 'failed'
        ? shareText('tool.copyFailed', 'Copy failed')
        : shareText('share.copy', 'Copy');

  return (
    <div className="share-link-area" id="shareLinkArea">
      <Input
        pill
        className="share-link-input"
        id="shareLinkInput"
        name="shareLinkInput"
        type="text"
        readOnly
        ref={inputRef}
        onClick={(event) => event.currentTarget.select()}
        aria-label={shareText('sidebar.shareLink', 'Share link')}
        value={shareUrl}
      />
      <Button
        variant="default"
        type="button"
        className="share-copy-btn"
        id="shareCopyBtn"
        disabled={disabled}
        onClick={() => {
          void handleCopy();
        }}
      >
        <span role="status">{copyLabel}</span>
      </Button>
    </div>
  );
}
