import { useId, type ReactNode } from 'react';
import { cn } from 'cn';

/** The page title identifies the pane; a section names only a distinct group of settings. */
export function SettingsSection({
  title, description, descriptionId, actions, children, className, danger = false,
}: Readonly<{
  title?: ReactNode;
  description?: ReactNode;
  descriptionId?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  danger?: boolean;
}>) {
  const titleId = useId();
  return (
    <section
      className={cn('settings-section', danger && 'settings-danger-zone', className)}
      data-settings-section=""
      aria-labelledby={title ? titleId : undefined}
    >
      {title || description || actions ? (
        <div className="settings-section-head">
          <div className="settings-section-heading">
            {title ? <h2 className="settings-section-title" id={titleId}>{title}</h2> : null}
            {description ? <p id={descriptionId} className="settings-section-description">{description}</p> : null}
          </div>
          {actions ? <div className="settings-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div className="settings-section-body">{children}</div>
    </section>
  );
}
