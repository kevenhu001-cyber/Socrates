import { Menu } from '@mantine/core';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useLanguage } from '../../lib/language';
import { actionMenuSize } from '../../lib/theme';
import { ListIcon } from '../../ui/icons';
import styles from './chat.module.css';
import activity from './turnActivity.module.css';

// A hidden or fading-in transcript can have empty innerText. Read the DOM
// without forcing layout or repeating KaTeX's parallel HTML and MathML.
function headingTitle(node: HTMLElement) {
  if (!node.querySelector('.katex')) return node.textContent.trim();
  const copy = node.cloneNode(true) as HTMLElement;
  for (const duplicate of copy.querySelectorAll('.katex-html, annotation')) duplicate.remove();
  return copy.textContent.trim();
}

// Read the rendered headings only. This skips code examples, tool details,
// widget headings and Markdown that the rich renderer has replaced.
export function AnswerOutline({ parts }: Readonly<{ parts: RefObject<HTMLDivElement | null> }>) {
  const t = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const destination = useRef<HTMLElement | null>(null);
  const [sections, setSections] = useState<{ node: HTMLElement; label: string }[]>([]);
  useEffect(() => {
    const root = parts.current;
    if (!root) return;
    const collect = () => {
      for (const block of root.querySelectorAll(`:scope > .${styles.markdown}`))
        observer.observe(block, { childList: true });
      const headings = Array.from(
        root.querySelectorAll<HTMLElement>(`:scope > .${styles.markdown} > :is(h1, h2, h3)`),
      )
        .map((node) => ({ node, label: headingTitle(node) }))
        .filter(({ label }) => label);
      setSections((previous) =>
        previous.length === headings.length &&
        headings.every(
          ({ node, label }, i) => node === previous[i]?.node && label === previous[i]?.label,
        )
          ? previous
          : headings,
      );
    };
    // Markdown and math can settle after the turn. Observe just the child
    // lists that can contain sections, never charts or token changes.
    const observer = new MutationObserver(collect);
    observer.observe(root, { childList: true });
    collect();
    return () => observer.disconnect();
  }, [parts]);
  if (sections.length < 3) return null;
  return (
    <Menu
      returnFocus={false}
      position="bottom-start"
      shadow="md"
      middlewares={{ size: actionMenuSize }}
      onExitTransitionEnd={() => {
        const heading = destination.current;
        destination.current = null;
        if (!heading?.isConnected) {
          if (document.activeElement === document.body)
            trigger.current?.focus({ preventScroll: true });
          return;
        }
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start', behavior: 'instant' });
      }}
    >
      <Menu.Target>
        <button ref={trigger} type="button" className={activity.outline}>
          <ListIcon size={16} aria-hidden />
          {t({ en: 'Outline', zh: '目录' })}
        </button>
      </Menu.Target>
      <Menu.Dropdown className={styles.messageActionMenu}>
        {sections.map(({ node, label }, index) => (
          <Menu.Item
            key={index}
            leftSection={<span className={activity.number}>{index + 1}</span>}
            onClick={() => {
              destination.current = node;
            }}
          >
            {label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
