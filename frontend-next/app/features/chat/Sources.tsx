/* Source surfaces for the transcript: favicon marks, the compact source list,
   the full source browser used by tool rows and the reply action-bar trigger.
   Kept apart from Transcript so the reading layout and the evidence chrome can
   evolve independently. */
import { Button as HeroButton } from '@heroui/react/button';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useId, useRef, useState } from 'react';
import type { SourceCardView } from '@socrates/core/toolCardModel';
import { Drawer } from '../../ui/Drawer';
import { Popover } from '../../ui/Popover';
import { ArrowUpRightIcon, ChevronRightIcon, GlobeIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

export type LinkedSource = SourceCardView & { url: string; cited?: true; snippet?: string };

/* Share icon outcomes across messages so failed marks can be dropped
   from the compact stack without retrying them on every render. */
const faviconOutcomes = new Map<string, 'ok' | 'failed'>();
const faviconListeners = new Set<() => void>();

function noteFaviconOutcome(url: string, outcome: 'ok' | 'failed') {
  if (faviconOutcomes.get(url) === outcome) return;
  faviconOutcomes.set(url, outcome);
  faviconListeners.forEach((listener) => listener());
}

export function useFaviconVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    faviconListeners.add(listener);
    return () => {
      faviconListeners.delete(listener);
    };
  }, []);
  return version;
}

export function faviconOutcome(url: string | null): 'ok' | 'failed' | 'pending' {
  if (!url) return 'failed';
  return faviconOutcomes.get(url) ?? 'pending';
}

export function SiteMark({ source }: Readonly<{ source: SourceCardView }>) {
  useFaviconVersion();
  const outcome = faviconOutcome(source.favicon);
  return (
    <span className={styles.siteMark} aria-hidden data-loaded={outcome === 'ok' || undefined}>
      {outcome === 'failed' || !source.favicon ? (
        <GlobeIcon size={14} data-no-autosize />
      ) : (
        <img
          src={source.favicon}
          loading="lazy"
          decoding="async"
          alt=""
          onLoad={() => noteFaviconOutcome(source.favicon!, 'ok')}
          onError={() => noteFaviconOutcome(source.favicon!, 'failed')}
        />
      )}
    </span>
  );
}

/* Compact proof of the sources a reply cites: up to three real site marks,
   overlapping like favicon fans in the browser, falling back to the globe. */
function SourceFaviconStack({ pages }: Readonly<{ pages: LinkedSource[] }>) {
  useFaviconVersion();
  // Several references can cite pages on the same domain. Keep the actual
  // source count, but give each distinct site one place in its visual stack.
  const marks = [...new Map(
    pages
      .filter((page) => page.favicon && faviconOutcome(page.favicon) !== 'failed')
      .map((page) => [page.host, page]),
  ).values()].slice(0, 3);
  if (!marks.length) return <GlobeIcon size={16} aria-hidden />;
  return (
    <span className={styles.sourceFaviconStack} aria-hidden>
      {marks.map((page) => (
        <SiteMark key={page.url} source={page} />
      ))}
    </span>
  );
}

function SourceList({ sources, preview = false }: Readonly<{ sources: LinkedSource[]; preview?: boolean }>) {
  const listId = useId();
  return (
    <ul className={preview ? `${styles.sourceList} ${styles.sourcePreviewList}` : styles.sourceList}>
      {sources.map((source, index) => {
        const fullLabel = `${source.title} — ${source.host}`;
        const description = !preview && source.snippet ? `${listId}-${index}` : undefined;
        return (
          <li key={source.url}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.sourceLink}
              title={fullLabel}
              aria-label={fullLabel}
              aria-describedby={description}
            >
              <SiteMark source={source} />
              <span className={styles.sourceCopy}>
                <span className={styles.sourceTitle}>{source.title}</span>
                {source.host !== source.title && <span className={styles.sourceHost}>{source.host}</span>}
                {!preview && source.snippet && <span id={description} className={styles.sourceSnippet}>{source.snippet}</span>}
              </span>
              <ArrowUpRightIcon size={16} aria-hidden />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function SourceBrowser({ pages, drawer = false }: Readonly<{ pages: LinkedSource[]; drawer?: boolean }>) {
  const t = useLanguage();
  const cited = pages.filter((page) => page.cited);
  const additional = pages.filter((page) => !page.cited);
  const sections = cited.length && additional.length ? [
    { name: t({ en: 'Cited sources', zh: '正文引用' }), pages: cited },
    { name: t({ en: 'Other sources', zh: '其他来源' }), pages: additional },
  ] : [];
  return (
    <div className={styles.sourceScroll} data-source-scroll data-source-drawer={drawer || undefined}>
      {sections.length ? sections.map((section) => (
        <section className={styles.sourceSection} key={section.name} aria-label={section.name}>
          <div className={styles.sourceSectionTitle} aria-hidden>{section.name}</div>
          <SourceList sources={section.pages} />
        </section>
      )) : <SourceList sources={pages} />}
    </div>
  );
}

export type SourcesOrigin = 'trigger' | null;

export function ResponseSources({
  pages,
  origin,
  setOrigin,
  compact = false,
  inline = false,
}: Readonly<{
  pages: LinkedSource[];
  origin: SourcesOrigin;
  setOrigin: (origin: SourcesOrigin) => void;
  /** Use an icon and count in the reply action bar. */
  compact?: boolean;
  /** Show the cited-first compact reading strip with one complete-source control. */
  inline?: boolean;
}>) {
  const t = useLanguage();
  const phone = useMediaQuery('(max-width: 47.999em)');
  const panelMode = phone && pages.length > 4;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (origin !== 'trigger' || panelMode) return;
    // React Aria handles portaled tab order in document capture. Link the
    // first source back to the opener before it skips to the previous action.
    function directSourceKeys(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      const onTrigger = event.target === trigger.current;
      if (onTrigger && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOrigin(null);
        return;
      }
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const firstLink = panel.current?.querySelector<HTMLAnchorElement>('a[href]');
      if (!firstLink || (event.shiftKey ? event.target !== firstLink : !onTrigger)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) trigger.current?.focus({ preventScroll: true });
      else firstLink.focus();
    }
    window.addEventListener('keydown', directSourceKeys, true);
    return () => window.removeEventListener('keydown', directSourceKeys, true);
  }, [origin, panelMode, setOrigin]);

  const count =
    pages.length === 1
      ? t({ en: '1 source', zh: '1 个来源' })
      : t({ en: `${pages.length} sources`, zh: `${pages.length} 个来源` });
  const sourceButton = (
    <HeroButton
      ref={trigger}
      variant="ghost"
      size="sm"
      className={styles.responseSourcesTrigger}
      aria-label={count}
      onPress={() => setOrigin(origin === null ? 'trigger' : null)}
      aria-expanded={origin !== null}
    >
      <SourceFaviconStack pages={pages} />
      <span aria-hidden>
        {inline ? t({ en: pages.length === 1 ? 'Details' : `All ${pages.length}`, zh: pages.length === 1 ? '详情' : `全部 ${pages.length} 个` }) : compact ? pages.length : count}
      </span>
      {inline && <ChevronRightIcon size={14} aria-hidden />}
    </HeroButton>
  );
  const sourceControl = panelMode ? (
      <>
        {sourceButton}
        <Drawer
          opened={origin !== null}
          onClose={() => setOrigin(null)}
          title={count}
          position="bottom"
          size="min(72dvh, 32rem)"
          closeButtonProps={{ 'aria-label': t({ en: 'Close sources', zh: '关闭来源' }) }}
        >
          <SourceBrowser pages={pages} drawer />
        </Drawer>
      </>
    ) : (
    <Popover
      position="top-end"
      opened={origin !== null}
      onChange={(opened) => setOrigin(opened ? 'trigger' : null)}
      width={320}
      offset={8}
    >
      <Popover.Target>{sourceButton}</Popover.Target>
      <Popover.Dropdown
        ref={panel}
        className={styles.sourcesPopover}
        aria-label={count}
      >
        <div className={styles.sourcesPopoverTitle}>{count}</div>
        <SourceBrowser pages={pages} />
      </Popover.Dropdown>
    </Popover>
  );
  if (!inline) return sourceControl;
  const cited = pages.filter((page) => page.cited);
  const preview = (cited.length ? cited : pages).slice(0, phone ? 2 : 4);
  const heading = cited.length
    ? t({ en: 'Cited sources', zh: '正文引用' })
    : t({ en: 'Sources', zh: '来源' });
  return (
    <section className={styles.sourcePreview} aria-label={t({ en: 'Response sources preview', zh: '回答来源预览' })} data-source-preview>
      <div className={styles.sourcePreviewHeader}>
        <span aria-hidden>{heading}</span>
        {sourceControl}
      </div>
      <div inert={origin !== null || undefined} aria-hidden={origin !== null || undefined}>
        <SourceList sources={preview} preview />
      </div>
    </section>
  );
}
