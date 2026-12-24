import { Button } from '@mantine/core';
import {
  createContext,
  useContext,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { CollapseIcon, ExpandIcon } from '../../../ui/icons';
import styles from '../chat.module.css';

// Nested OpenUI blocks can be inside an already expanded parent surface.
export const ExpandedSurfaceContext = createContext(false);

type SectionProps = Omit<ComponentPropsWithoutRef<'section'>, 'children' | 'className' | 'role'>;

/** Expansion stays in the normal transcript flow. Keeping one mounted subtree
 * preserves widget state without turning the conversation into a dialog. */
export function ExpandableSurface({
  label,
  expandable = true,
  actions,
  className,
  children,
  ...sectionProps
}: {
  label: string;
  expandable?: boolean;
  actions?: ReactNode;
  className?: string;
  children: ReactNode | ((expanded: boolean) => ReactNode);
} & SectionProps) {
  const t = useLanguage();
  const parentExpanded = useContext(ExpandedSurfaceContext);
  const [expanded, setExpanded] = useState(false);
  const expandLabel = t({
    en: expanded ? 'Collapse interactive result' : 'Expand interactive result',
    zh: expanded ? '收起交互结果' : '展开交互结果',
  });
  const expandedState = expanded || parentExpanded;

  return (
    <div className={styles.surfaceDisplay}>
      <section
        {...sectionProps}
        className={`${styles.surface}${expanded ? ` ${styles.surfaceExpanded}` : ''}${className ? ` ${className}` : ''}`}
        aria-label={label}
      >
        {expandable && (
          <div className={styles.surfaceObjectChrome}>
            <Button
              variant="subtle"
              size="compact-xs"
              radius="xl"
              className={styles.surfaceIconAction}
              aria-label={expandLabel}
              title={expandLabel}
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
            </Button>
          </div>
        )}
        <div className={styles.surfaceBody}>
          <ExpandedSurfaceContext.Provider value={expandedState}>
            {typeof children === 'function' ? children(expandedState) : children}
          </ExpandedSurfaceContext.Provider>
        </div>
        {actions && <div className={styles.surfaceChrome}>{actions}</div>}
      </section>
    </div>
  );
}
