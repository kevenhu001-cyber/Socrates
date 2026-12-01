import { appShellHost } from '../../ui/shellHosts.ts';
import { useEffect, useRef, useState } from 'react';
import { createRootSlot } from '../lib/boot/ownedRoot';
import { Button } from '../ui/Button';
import { i18n } from '../../ui/legacyI18n.ts';
import { SourceAvatar } from './SourceAvatar';
import { MathText } from '../rn/useInlineMath';
import { Icon } from '../icons/Icon';
import { closeSources, useSourcesPanel, type SourcesPanelItem } from './sourcesStore';

const rootSlot = createRootSlot('sources-panel');
let mounted = false;

export function mountSourcesPanel(): void {
  if (mounted) return;
  const host = document.getElementById('sourcesPanel');
  if (!host) return;
  /* The host and its backdrop are static shell markup so the panel can occupy
     the transcript's second grid column; hand them in rather than looking the
     same ids up again from inside the component. */
  rootSlot.mount(
    host,
    <SourcesPanel host={host} backdrop={document.getElementById('sourcesBackdrop')} />,
  );
  mounted = true;
}

function hostOf(item: SourcesPanelItem): string {
  if (item.host) return item.host;
  try {
    return new URL(item.url).hostname;
  } catch {
    return item.source || item.url;
  }
}

function SourceCard({ item }: Readonly<{ item: SourcesPanelItem }>) {
  const host = hostOf(item);
  return (
    <li className="sources-list-item">
      <a
        className="source-card"
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${item.title} · ${host}`}
      >
        <span className="source-card-mark" aria-hidden="true">
          <SourceAvatar
            url={item.url}
            host={host}
            className="source-card-avatar"
            imageClassName="source-card-favicon"
          />
        </span>
        <span className="source-card-copy">
          <span className="source-card-title">
            <MathText text={item.title} />
          </span>
          <span className="source-card-site">
            {item.source || host}
            {item.date ? <span className="source-card-date"> · {item.date}</span> : null}
          </span>
          {item.snippet ? (
            <span className="source-card-snippet">
              <MathText text={item.snippet} />
            </span>
          ) : null}
        </span>
        <svg
          className="source-card-arrow"
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 3h7v7M13 3 5.5 10.5M12 9v4H3V4h4" />
        </svg>
      </a>
    </li>
  );
}

export function SourcesPanel({
  host,
  backdrop,
}: {
  host: HTMLElement;
  backdrop: HTMLElement | null;
}) {
  const { isOpen, entry } = useSourcesPanel();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  const [, setLanguageRevision] = useState(0);

  useEffect(() => {
    /* The shell owns the grid column, so it stays a document lookup. */
    const shell = appShellHost();
    host.classList.toggle('hidden', !isOpen);
    host.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    backdrop?.classList.toggle('hidden', !isOpen);
    backdrop?.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    shell?.classList.toggle('has-sources-open', isOpen);
    if (isOpen && !wasOpen.current) closeRef.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen, host, backdrop]);

  useEffect(() => {
    const refresh = () => setLanguageRevision((revision) => revision + 1);
    document.addEventListener('socrates:langchange', refresh);
    return () => document.removeEventListener('socrates:langchange', refresh);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const media = window.matchMedia('(max-width: 768px)');
    const syncRole = () => {
      host.setAttribute('role', 'dialog');
      host.setAttribute('aria-labelledby', 'sourcesPanelTitle');
      if (media.matches) host.setAttribute('aria-modal', 'true');
      else host.removeAttribute('aria-modal');
    };
    syncRole();
    media.addEventListener('change', syncRole);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSources();
        return;
      }
      // Desktop is non-modal; the phone sheet keeps keyboard navigation inside.
      if (event.key !== 'Tab' || !media.matches) return;
      const focusable = Array.from(
        host.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]'),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !host.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !host.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      media.removeEventListener('change', syncRole);
      host.removeAttribute('aria-modal');
      host.removeAttribute('role');
      host.removeAttribute('aria-labelledby');
    };
  }, [isOpen, host]);

  useEffect(() => {
    if (!backdrop) return;
    const dismiss = () => closeSources();
    backdrop.addEventListener('pointerdown', dismiss);
    return () => backdrop.removeEventListener('pointerdown', dismiss);
  }, [backdrop]);

  if (!isOpen || !entry) return null;

  return (
    <div className="sources-panel-inner">
      <header className="sources-panel-header">
        <div className="sources-panel-heading">
          <Icon name="document" size={16} className="sources-panel-icon" />
          <h2 id="sourcesPanelTitle" className="sources-panel-title">
            {entry.title}
          </h2>
          <span className="sources-panel-count" aria-hidden="true">
            {entry.items.length}
          </span>
        </div>
        <Button
          ref={closeRef}
          type="button"
          className="sources-panel-close"
          onClick={closeSources}
          aria-label={i18n('sources.close', 'Close sources')}
          title={i18n('sources.close', 'Close sources')}
        >
          <Icon name="close" size={16} />
        </Button>
      </header>
      <div className="sources-panel-body">
        <ul className="sources-list" role="list" aria-label={entry.title}>
          {entry.items.map((item) => (
            <SourceCard key={item.id} item={item} />
          ))}
        </ul>
      </div>
    </div>
  );
}
