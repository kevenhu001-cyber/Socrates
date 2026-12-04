import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type DisclosureState = {
  expanded: ReadonlySet<string>;
  setExpanded: (id: string, open: boolean) => void;
};
const ToolRunDisclosure = createContext<DisclosureState | null>(null);

/** A tool can move into a settled group without losing the reader's choice. */
export function ToolRunDisclosureProvider({ children }: { children: ReactNode }) {
  const [expanded, setExpandedTools] = useState<ReadonlySet<string>>(() => new Set());
  const setExpanded = useCallback((id: string, open: boolean) => {
    setExpandedTools((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ expanded, setExpanded }), [expanded, setExpanded]);
  return <ToolRunDisclosure.Provider value={value}>{children}</ToolRunDisclosure.Provider>;
}

export function useToolRunDisclosure(id: string) {
  const context = useContext(ToolRunDisclosure);
  const [localOpen, setLocalOpen] = useState(false);
  return {
    open: context ? context.expanded.has(id) : localOpen,
    setOpen: (open: boolean) => (context ? context.setExpanded(id, open) : setLocalOpen(open)),
  };
}

export function useExpandedToolIds() {
  return useContext(ToolRunDisclosure)?.expanded;
}

/** Keep the region ID stable and retain its content only through a closing
 * transition. A rapid reopen cancels disposal; closed details are inert
 * immediately, even while their visual height is still animating. */
export function ToolRunDisclosureBody({
  id,
  open,
  children,
  className = 'tool-run-disclosure',
  testId,
}: {
  id: string;
  open: boolean;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const [retained, setRetained] = useState(open);
  useEffect(() => {
    if (open) {
      setRetained(true);
      return;
    }
    if (!retained) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) {
      setRetained(false);
      return;
    }
    // Fallback for a hidden ancestor or a zero-height region: no transitionend
    // is guaranteed. CSS owns the actual timing (220ms by default).
    const timeout = window.setTimeout(() => setRetained(false), 350);
    return () => window.clearTimeout(timeout);
  }, [open, retained]);
  return (
    <div
      id={id}
      className={`ui-collapse ${className}${open ? '' : ' collapsed'}`}
      data-testid={testId}
      aria-hidden={!open}
      inert={!open}
      onTransitionEnd={(event) => {
        if (
          !open &&
          event.target === event.currentTarget &&
          event.propertyName === 'grid-template-rows'
        ) {
          setRetained(false);
        }
      }}
    >
      <div className="ui-collapse-inner">{open || retained ? children : null}</div>
    </div>
  );
}
