import type { ReactNode } from 'react';
import { cn } from 'cn';
import { GroupCard, GroupLabel } from '../ui/page/GroupCard';

/**
 * SettingsSection — one labelled group inside a settings pane.
 *
 * The label sits above the card and the explanation below it, matching the
 * grouped-inset reference. The card owns the surface; rows own their own
 * hairlines and controls.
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
  return (
    <section
      className={cn('settings-section', danger && 'settings-danger-zone', className)}
      data-settings-section=""
    >
      {title || actions ? (
        <div className={cn('settings-section-head', actions && 'settings-section-head--actions')}>
          {title ? (
            <GroupLabel danger={danger} className="settings-section-heading">
              {title}
            </GroupLabel>
          ) : null}
          {actions ? <div className="settings-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      {description ? (
        <p id={descriptionId} className="ui-group-hint settings-section-description">
          {description}
        </p>
      ) : null}
      <GroupCard className="settings-section-body">{children}</GroupCard>
    </section>
  );
}
