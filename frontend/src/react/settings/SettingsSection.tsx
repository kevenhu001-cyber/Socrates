import type { ReactNode } from 'react';
import { cn } from 'cn';
import { GroupCard, GroupLabel } from '../ui/page/GroupCard';

/**
 * SettingsSection — one setting per card, LobeHub's SettingCard grammar.
 *
 * A single outlined card: the title and its description form the card's
 * header block, the rows below are the body. The label sits inside the
 * card, so the card reads as one self-contained setting.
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
      <GroupCard className="settings-section-body">
        {title || description || actions ? (
          <div className={cn('settings-section-head', actions && 'settings-section-head--actions')}>
            <div className="settings-section-heading">
              {title ? (
                <GroupLabel danger={danger} className="settings-section-heading-label">
                  {title}
                </GroupLabel>
              ) : null}
              {description ? (
                <p id={descriptionId} className="ui-group-hint settings-section-description">
                  {description}
                </p>
              ) : null}
            </div>
            {actions ? <div className="settings-section-actions">{actions}</div> : null}
          </div>
        ) : null}
        {children}
      </GroupCard>
    </section>
  );
}
