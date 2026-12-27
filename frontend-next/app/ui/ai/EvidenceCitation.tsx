import { Button } from '@heroui/react/button';
import { Popover } from '@heroui/react/popover';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { faviconUrlOf } from '@socrates/core/toolCardModel';
import { useLanguage } from '../../lib/language';
import { ArrowUpRightIcon, GlobeIcon } from '../icons';
import styles from './citation.module.css';

type CitationProps = ComponentPropsWithoutRef<'a'> & {
  href: string;
  description?: string;
  group?: { url: string; title: string }[];
};

export function CitationMark({ href, className }: Readonly<{ href: string; className?: string }>) {
  const [broken, setBroken] = useState(false);
  const url = faviconUrlOf(href);
  return (
    <span className={className ?? styles.mark} data-citation-mark aria-hidden>
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <GlobeIcon size={14} />
      )}
    </span>
  );
}

// A single source stays a direct link on desktop, with a preview on hover.
export function EvidenceCitation({
  href,
  children,
  className,
  title,
  description,
  group,
  ...anchor
}: CitationProps) {
  const t = useLanguage();
  const touch = useMediaQuery('(hover: none), (pointer: coarse)');
  const trigger = useRef<HTMLAnchorElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [hovered, setHovered] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const showPreview = (show: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHovered(show), show ? 220 : 160);
  };
  const domain = new URL(href).hostname.replace(/^www\./, '');
  const label = group
    ? t({ en: `${domain} and ${group.length - 1} more`, zh: `${domain} 等 ${group.length} 个来源` })
    : anchor['aria-label'];
  const preview = group ? (
    <ul className={styles.sources}>
      {group.map((source) => (
        <li key={source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">
            <CitationMark href={source.url} />
            <span className={styles.headingCopy}>
              <span className={styles.label}>{source.title}</span>
              <span className={styles.domain}>
                {new URL(source.url).hostname.replace(/^www\./, '')}
              </span>
            </span>
            <ArrowUpRightIcon size={16} />
          </a>
        </li>
      ))}
    </ul>
  ) : (
    <>
      <div className={styles.sourceHeading}>
        <CitationMark key={href} href={href} />
        <div className={styles.headingCopy}>
          <div className={styles.label}>{title || children}</div>
          <div className={styles.domain}>{domain}</div>
        </div>
      </div>
      {description && <p className={styles.snippet}>{description}</p>}
      <a className={styles.open} href={href} target="_blank" rel="noopener noreferrer">
        <span>{t({ en: 'Open source', zh: '打开来源' })}</span>
        <ArrowUpRightIcon size={16} />
      </a>
    </>
  );
  const previewProps = {
    className: styles.preview,
    offset: 7,
    containerPadding: 12,
    placement: 'bottom start' as const,
  };
  const previewLabel = t({ en: 'Source preview', zh: '来源预览' });
  const chip = (
    <span data-citation-pill>
      <CitationMark key={href} href={href} />
      <span data-citation-label>{children}</span>
      {group && <span data-citation-count>+{group.length - 1}</span>}
    </span>
  );
  return touch || group ? (
    <Popover>
      <Button
        size="sm"
        variant="ghost"
        className={className}
        aria-label={label}
        data-slot="citation-trigger"
      >
        {chip}
      </Button>
      <Popover.Content {...previewProps}>
        <Popover.Dialog aria-label={previewLabel}>{preview}</Popover.Dialog>
      </Popover.Content>
    </Popover>
  ) : (
    <>
      <a
        {...anchor}
        href={href}
        ref={trigger}
        className={className}
        data-slot="citation-trigger"
        onMouseEnter={() => showPreview(true)}
        onMouseLeave={() => showPreview(false)}
        onFocus={() => showPreview(true)}
        onBlur={() => showPreview(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setHovered(false);
        }}
      >
        {chip}
      </a>
      <Popover.Content
        {...previewProps}
        triggerRef={trigger}
        isOpen={hovered}
        onOpenChange={setHovered}
        isNonModal
      >
        <Popover.Dialog aria-label={previewLabel}>
          <div onMouseEnter={() => showPreview(true)} onMouseLeave={() => showPreview(false)}>
            {preview}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </>
  );
}
