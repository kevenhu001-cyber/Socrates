import { Button } from '@heroui/react/button';
import { Popover } from '@heroui/react/popover';
import { useState, type ReactNode } from 'react';
import { faviconUrlOf } from '@socrates/core/toolCardModel';
import { useLanguage } from '../../lib/language';
import { ArrowUpRightIcon, GlobeIcon } from '../icons';
import styles from './citation.module.css';

type CitationProps = Readonly<{
  href: string;
  children: ReactNode;
  className?: string;
  title?: string;
  label?: string;
  description?: string;
  group?: { url: string; title: string; snippet?: string }[];
}>;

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

// Opening a preview never navigates away, regardless of pointer type.
export function EvidenceCitation({ href, children, className, title, label, description, group }: CitationProps) {
  const t = useLanguage();
  const domain = new URL(href).hostname.replace(/^www\./, '');
  const triggerLabel = group
    ? t({ en: `${domain} and ${group.length - 1} more`, zh: `${domain} 等 ${group.length} 个来源` })
    : label || title || domain;
  return (
    <Popover>
      <Button size="sm" variant="ghost" className={className} aria-label={triggerLabel} data-slot="citation-trigger">
        <span data-citation-pill>
          <CitationMark key={href} href={href} />
          <span data-citation-label>{children}</span>
          {group && <span data-citation-count>+{group.length - 1}</span>}
        </span>
      </Button>
      <Popover.Content className={styles.preview} offset={7} containerPadding={12} placement="bottom start">
        <Popover.Dialog className={styles.previewBody} aria-label={t({ en: 'Source preview', zh: '来源预览' })}>
          {group ? (
            <ul className={styles.sources}>
              {group.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    <CitationMark href={source.url} />
                    <span className={styles.headingCopy}>
                      <span className={styles.label}>{source.title}</span>
                      <span className={styles.domain}>{new URL(source.url).hostname.replace(/^www\./, '')}</span>
                      {source.snippet && <span className={styles.groupSnippet}>{source.snippet}</span>}
                    </span>
                    <ArrowUpRightIcon size={16} aria-hidden />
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
                <ArrowUpRightIcon size={16} aria-hidden />
              </a>
            </>
          )}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
