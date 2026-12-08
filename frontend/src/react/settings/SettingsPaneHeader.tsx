import type { ReactNode } from 'react';
import { cn } from 'cn';

/**
 * SettingsPaneHeader — the one heading block for a settings subpage,
 * LobeHub's NavHeader grammar: the category title and one short
 * description, nothing else. The header keeps the hairline that separates
 * it from the body, so switching categories never changes the rhythm.
 */
export function SettingsPaneHeader({
  titleId,
  title,
  description,
  actions,
  className,
}: Readonly<{
  titleId?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}>) {
  return (
    <header className={cn('settings-pane-header', className)} data-settings-pane-header="">
      <div className="settings-pane-heading">
        <div className="settings-pane-title-copy">
          <h2 id={titleId}>{title}</h2>
          {description ? <p className="settings-pane-description">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="settings-pane-actions">{actions}</div> : null}
    </header>
  );
}
