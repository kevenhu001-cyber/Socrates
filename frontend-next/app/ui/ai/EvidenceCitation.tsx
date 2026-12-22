import { HoverCard, Popover } from 'radix-ui';
import { useMediaQuery } from '@mantine/hooks';
import { useState, type ComponentPropsWithoutRef } from 'react';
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

// shadcn Inline Citation composition: Hover Card on fine pointers, the same
// source preview opened explicitly on touch. Source URLs are verified by the
// caller; this component never fetches page contents or parses answer citations.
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
              <span className={styles.domain}>{new URL(source.url).hostname.replace(/^www\./, '')}</span>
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
    sideOffset: 7,
    collisionPadding: 12,
    align: 'start' as const,
  };
  const chip = (
    <span data-citation-pill>
      <CitationMark key={href} href={href} />
      <span data-citation-label>{children}</span>
      {group && <span data-citation-count>+{group.length - 1}</span>}
    </span>
  );
  return touch || group ? (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={className}
          aria-label={label}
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
        <a {...anchor} href={href} className={className} data-slot="citation-trigger">
          {chip}
        </a>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content {...previewProps}>{preview}</HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
