import { useEffect, useRef } from 'react';
import { Button } from '../ui/v3/button';
import { DialogFrame } from '../dialog/DialogFrame';
import { createRootSlot } from '../lib/boot/ownedRoot';
import { ensureBodyContainer } from '../lib/boot/mountContainer';
import { useShareDispatch, useShareSnapshot } from './shareModal.store';
import { ShareLinkPanel } from './ShareLinkPanel';
import { ShareVisibilityOptions } from './ShareVisibilityOptions';
import { shareText } from './shareText';
import { i18n } from '../../ui/legacyI18n.ts';

const OVERLAY_ID = 'shareOverlay';

/**
 * Renders the whole modal, overlay included. React owns the surface: the
 * static `#shareOverlay` markup was removed from index.html, so the legacy
 * module only publishes the open flag and the link state.
 */
function ShareModal() {
  const snap = useShareSnapshot();
  const dispatch = useShareDispatch();
  const busy = snap.phase !== 'idle';
  const afterWrite = useRef<'shareCopyBtn' | 'shareCreateBtn' | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!snap.open || snap.phase === 'loadError') {
      afterWrite.current = null;
    } else if (snap.phase === 'idle' && afterWrite.current) {
      contentRef.current?.querySelector<HTMLButtonElement>('#' + afterWrite.current)?.focus();
      afterWrite.current = null;
    }
  }, [snap.phase, snap.open, snap.shareUrl]);
  const createLink = () => {
    afterWrite.current = 'shareCopyBtn';
    dispatch.createLink();
  };
  const revokeLink = () => {
    afterWrite.current = 'shareCreateBtn';
    dispatch.revokeLink();
  };
  const options = (
    <ShareVisibilityOptions
      visibility={snap.visibility}
      onSelect={dispatch.selectVis}
      disabled={busy}
    />
  );

  return (
    <DialogFrame
      id={OVERLAY_ID}
      open={snap.open}
      onOpenChange={(open) => {
        if (!open) dispatch.close();
      }}
      size="sm"
      title={shareText('share.title', 'Share conversation')}
      aria-label={i18n('chrome.shareChat', 'Share chat')}
      data-i18n-aria="chrome.shareChat"
      overlayClassName="share-overlay"
      className="share-modal"
      closeClassName="share-close"
      keepMounted
    >
      <div className="share-content" ref={contentRef}>
        {snap.error && (
          <p className="share-error" role="alert">{snap.error}</p>
        )}
        {snap.status && (
          <p className="share-status" role="status">{snap.status}</p>
        )}
        {snap.phase === 'loading' ? (
          <p className="share-status" role="status">
            {shareText('common.loading', 'Loading…')}
          </p>
        ) : snap.phase === 'loadError' ? (
          <Button onClick={() => snap.sessionId && dispatch.reload(snap.sessionId)}>
            {shareText('common.retry', 'Retry')}
          </Button>
        ) : snap.shareUrl ? (
          <>
            <p className="share-access">
              {snap.linkVisibility === 'private'
                ? shareText('share.privateTitle', 'Only you')
                : shareText('share.publicTitle', 'Anyone with the link')}
            </p>
            <ShareLinkPanel shareUrl={snap.shareUrl} key={snap.shareUrl} disabled={busy} />
            <details className="share-manage" key={'manage-' + snap.shareUrl}>
              <summary>{shareText('share.manage', 'Manage link')}</summary>
              {options}
              <p className="share-status">
                {shareText('share.replaceHint', 'Replacing this link makes the previous link stop working.')}
              </p>
              <div className="share-manage-actions">
                <Button variant="outline" onClick={createLink} loading={snap.phase === 'creating'} disabled={busy}>
                  {shareText('share.replace', 'Replace link')}
                </Button>
                <Button variant="ghost" onClick={revokeLink} loading={snap.phase === 'revoking'} disabled={busy}>
                  {shareText('share.revoke', 'Revoke share link')}
                </Button>
              </div>
            </details>
          </>
        ) : (
          <>
            {options}
            <div className="share-create-action">
              <Button id="shareCreateBtn" onClick={createLink} loading={snap.phase === 'creating'} disabled={busy}>
                {shareText('share.create', 'Create share link')}
              </Button>
            </div>
          </>
        )}
      </div>
    </DialogFrame>
  );
}

const rootSlot = createRootSlot('share-modal');

/**
 * Mount the React-owned share modal into its own body-level root.
 */
export function mountShareModal(): void {
  const container = ensureBodyContainer('shareModalReactRoot');
  rootSlot.mount(container, <ShareModal />);
}

export function unmountShareModal(): void {
  rootSlot.destroy();
}
