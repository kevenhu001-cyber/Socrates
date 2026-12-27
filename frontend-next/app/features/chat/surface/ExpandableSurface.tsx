import { Button } from '@heroui/react/button';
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
 * preserves widget state without turning the conversation into a dialog.
 *
 * ADR 0031 phase 3: a surface is part of the answer, not a tool artifact, so
 * it carries no card chrome. The object chrome — provenance caption, the
 * view-definition escape hatch and the expand control — is one quiet row that
 * hover/focus reveals on precise pointers and that stays visible on coarse
 * ones, where hover never comes. */
export function ExpandableSurface({
  label,
  expandable = true,
  actions,
  objectActions,
  provenance,
  className,
  children,
  ...sectionProps
}: {
  label: string;
  expandable?: boolean;
  actions?: ReactNode;
  objectActions?: ReactNode;
  provenance?: string;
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
  const objectChrome = expandable || objectActions || provenance;

  return (
    <div className={styles.surfaceDisplay}>
      <section
        {...sectionProps}
        className={`${styles.surface}${expanded ? ` ${styles.surfaceExpanded}` : ''}${className ? ` ${className}` : ''}`}
        aria-label={label}
      >
        {objectChrome && (
          <div className={styles.surfaceObjectChrome} data-surface-chrome>
            {provenance && <span className={styles.surfaceProvenance}>{provenance}</span>}
            {objectActions}
            {expandable && (
              <Button
                variant="ghost"
                size="sm"
                className={styles.surfaceIconAction}
                aria-label={expandLabel}
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
                render={(attributes) => <button {...attributes} title={expandLabel} />}
              >
                {expanded ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
              </Button>
            )}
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
