import type { ComponentPropsWithoutRef } from 'react';

/** Recovery must not depend on the UI package that may have failed to load.
 * The surface owns the same plain text-button styling as before. */
export function RecoveryButton(props: ComponentPropsWithoutRef<'button'>) {
  return (
    <button
      type="button"
      data-slot="button"
      data-variant="surface"
      data-size="surface"
      {...props}
    />
  );
}
