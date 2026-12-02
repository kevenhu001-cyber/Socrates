import type { ReactNode } from 'react';

/** Announce one loading state; keep decorative skeletons out of the accessibility tree.
 * Geometry remains owned by the page-specific skeleton, not this wrapper. */
export function PageLoadingState({ label, children }: Readonly<{
  label: string;
  children: ReactNode;
}>) {
  return (
    <div data-page-loading="" role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}
