import { memo, type ComponentPropsWithoutRef } from 'react';
import type { Components } from 'react-markdown';
import { useLanguage } from '../../lib/language';
import { RichText as SharedRichText } from '../../ui/RichText';
import styles from './chat.module.css';

function MarkdownTable({ children }: Readonly<ComponentPropsWithoutRef<'table'>>) {
  const t = useLanguage();
  return (
    <div
      className={styles.tableScroll}
      role="region"
      tabIndex={0}
      aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })}
      data-slot="markdown-table"
    >
      <table>{children}</table>
    </div>
  );
}

const plainMarkdownComponents = { table: MarkdownTable };

/* Transcript-adjacent prose keeps the chat markdown typography while the
   renderer itself stays reusable for OpenUI, visualization, library and
   public artifact surfaces that cannot import the streaming Markdown module
   without creating a renderer cycle. */
export const RichText = memo(function RichText({
  text,
  inline = false,
  links = false,
  components,
}: Readonly<{
  text: string;
  inline?: boolean;
  links?: boolean;
  components?: Components;
}>) {
  return (
    <SharedRichText
      text={text}
      inline={inline}
      links={links}
      className={styles.markdown}
      skeletonClassName={styles.proseSkeleton}
      components={components ? { ...plainMarkdownComponents, ...components } : plainMarkdownComponents}
    />
  );
});
