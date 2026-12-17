import { HoverCard, Popover } from 'radix-ui';
import { useMediaQuery } from '@mantine/hooks';
import { useState, type ComponentPropsWithoutRef } from 'react';
import { faviconUrlOf } from '@socrates/core/toolCardModel';
import { useLanguage } from '../../lib/language';
import { ArrowUpRightIcon } from '../icons';
import styles from './citation.module.css';

type CitationProps = ComponentPropsWithoutRef<'a'> & { href: string; description?: string };

export function CitationMark({ href, className }: Readonly<{ href: string; className?: string }>) {
  const [broken, setBroken] = useState(false);
  const url = faviconUrlOf(href);
  const { hostname } = new URL(href);
  return (
    <span className={className ?? styles.mark} data-citation-mark aria-hidden>
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        hostname
          .replace(/^www\./, '')
          .slice(0, 1)
          .toUpperCase()
      )}
    </span>
  );
}

// shadcn Inline Citation composition: Hover Card on fine pointers, the same
// source preview opened explicitly on touch. Source URLs are verified by the
// caller; this component never fetches page contents or parses answer citations.
export function EvidenceCitation({
  href,
  children,
  className,
  title,
  description,
  ...anchor
}: CitationProps) {
  const t = useLanguage();
  const touch = useMediaQuery('(hover: none), (pointer: coarse)');
  const domain = new URL(href).hostname.replace(/^www\./, '');
  const preview = (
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
        <ArrowUpRightIcon size={14} />
      </a>
    </>
  );
  const previewProps = {
    className: styles.preview,
    sideOffset: 7,
    collisionPadding: 12,
    align: 'start' as const,
  };
  const chip = (
    <>
      <CitationMark key={href} href={href} />
      <span data-citation-label>{children}</span>
    </>
  );
  return touch ? (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={className}
          aria-label={anchor['aria-label']}
          data-slot="citation-trigger"
        >
          {chip}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content {...previewProps} aria-label={t({ en: 'Source preview', zh: '来源预览' })}>
          {preview}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  ) : (
    <HoverCard.Root openDelay={220} closeDelay={160}>
      <HoverCard.Trigger asChild>
        <a {...anchor} href={href} title={title} className={className} data-slot="citation-trigger">
          {chip}
        </a>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content {...previewProps}>{preview}</HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
