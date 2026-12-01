import type { ReactNode } from 'react';
import { cn } from 'cn';

/**
 * SettingsSection — one labelled group inside a settings pane.
 *
 * The group owns the heading row (title, optional description, optional
 * actions) and a body slot for SettingsRow controls. It replaces the repeated
 * `<section><div class="settings-section-head">…` markup so every pane keeps
 * the same heading level, gap and divider treatment.
 */
export function SettingsSection({
  title,
  description,
  descriptionId,
  actions,
  children,
  className,
  danger = false,
}: Readonly<{
  title?: ReactNode;
  description?: ReactNode;
  /** DOM id for the description, for `aria-describedby` on a control. */
  descriptionId?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Draw the group as the destructive area (uses the danger edge/tint). */
  danger?: boolean;
}>) {
  const hasHeader = Boolean(title || description || actions);
  return (
    <section
      className={cn('settings-section', danger && 'settings-danger-zone', className)}
      data-settings-section=""
    >
      {hasHeader ? (
        <div className={cn('settings-section-head', actions && 'settings-section-head--actions')}>
          <div className="settings-section-heading">
            {title ? <h3>{title}</h3> : null}
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          {actions ? <div className="settings-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div className="settings-section-body">{children}</div>
    </section>
  );
}
