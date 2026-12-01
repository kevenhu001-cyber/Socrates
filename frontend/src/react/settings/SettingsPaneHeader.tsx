import type { ReactNode } from 'react';
import { cn } from 'cn';

/**
 * SettingsPaneHeader — the one heading block for a settings subpage.
 *
 * Every pane renders the same hierarchy: an optional group eyebrow
 * ("Preferences" / "Models & services" / "Data & account"), the section
 * title, and one short description. The header is separated from the body by
 * the same hairline the rest of the settings surface uses, so switching
 * categories never changes the vertical rhythm.
 */
export function SettingsPaneHeader({
  titleId,
  title,
  description,
  eyebrow,
  actions,
  className,
}: Readonly<{
  titleId?: string;
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
  className?: string;
}>) {
  return (
    <header className={cn('settings-pane-header', className)} data-settings-pane-header="">
      <div className="settings-pane-heading">
        {eyebrow ? <p className="settings-pane-eyebrow">{eyebrow}</p> : null}
        <h2 id={titleId}>{title}</h2>
        {description ? <p className="settings-pane-description">{description}</p> : null}
      </div>
      {actions ? <div className="settings-pane-actions">{actions}</div> : null}
    </header>
  );
}
