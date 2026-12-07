import type { ReactNode } from 'react';
import { cn } from 'cn';
import { Icon, type IconProps } from '../icons/Icon';

/**
 * SettingsPaneHeader — the one heading block for a settings subpage.
 *
 * Every pane renders the same hierarchy: a tinted category icon, an optional
 * group eyebrow ("Preferences" / "Models & services" / "Data & account"),
 * the section title, and one short description. The header is separated from
 * the body by the same hairline the rest of the settings surface uses, so
 * switching categories never changes the vertical rhythm.
 */
export function SettingsPaneHeader({
  titleId,
  title,
  description,
  eyebrow,
  icon,
  actions,
  className,
}: Readonly<{
  titleId?: string;
  title: string;
  description?: string;
  eyebrow?: string;
  /** Category glyph, drawn in the same tile as the settings rail. */
  icon?: IconProps['name'];
  actions?: ReactNode;
  className?: string;
}>) {
  return (
    <header className={cn('settings-pane-header', className)} data-settings-pane-header="">
      <div className="settings-pane-heading">
        <div className="settings-pane-title-row">
          {icon ? (
            <span className="settings-pane-icon" aria-hidden="true">
              <Icon name={icon} size={20} />
            </span>
          ) : null}
          <div className="settings-pane-title-copy">
            {eyebrow ? <p className="settings-pane-eyebrow">{eyebrow}</p> : null}
            <h2 id={titleId}>{title}</h2>
            {description ? <p className="settings-pane-description">{description}</p> : null}
          </div>
        </div>
      </div>
      {actions ? <div className="settings-pane-actions">{actions}</div> : null}
    </header>
  );
}
