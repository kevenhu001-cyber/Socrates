import type { ReactNode } from 'react';
import { useLoadingFeedbackDelay } from './useLoadingFeedbackDelay';

/** Announce one loading state; keep decorative skeletons out of the accessibility tree.
 * Geometry remains owned by the page-specific skeleton, not this wrapper. */
export function PageLoadingState({
  label,
  children,
  active = true,
}: Readonly<{ label: string; children: ReactNode; active?: boolean }>) {
  const visible = useLoadingFeedbackDelay(active, true);
  if (!visible) return null;

  return (
    <div
      data-page-loading={active ? 'active' : 'leaving'}
      role={active ? 'status' : undefined}
      aria-hidden={!active || undefined}
      inert={!active}
    >
      {active ? <span className="sr-only">{label}</span> : null}
      <div aria-hidden="true">{children}</div>
    </div>
  );
}
