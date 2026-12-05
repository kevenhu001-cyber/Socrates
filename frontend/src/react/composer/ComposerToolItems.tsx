import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import type { IconProps } from '../icons/Icon';
import { menuCopy, workflowGlyph, type MenuItemSpec } from './composerToolsMenuData';
import type { ComposerToolsAction } from './types';

export function MenuItem({
  spec,
  active,
  onPick,
}: {
  spec: MenuItemSpec;
  active: boolean;
  onPick: (action: ComposerToolsAction) => void;
}) {
  const { label, description } = menuCopy(spec);

  return (
    <Button
      type="button"
      variant="surface"
      size="surface"
      className={`composer-tools-item${active ? ' is-active' : ''}`}
      role={spec.kind === 'toggle' ? 'menuitemcheckbox' : 'menuitem'}
      data-composer-action={spec.key}
      aria-label={label}
      aria-description={description || undefined}
      aria-checked={spec.kind === 'toggle' ? active : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onPick(spec.key as ComposerToolsAction);
      }}
    >
      <span className="composer-tools-icon">
        <Icon name={workflowGlyph(spec.key)} size={18} />
      </span>
      <span className="composer-tools-title">{label}</span>
      {spec.shortcut ? <kbd aria-hidden="true">{spec.shortcut}</kbd> : null}
      {active ? (
        <Icon name="check" className="composer-tools-check composer-tools-active-check" />
      ) : null}
    </Button>
  );
}

export function MobileToolRow({
  action,
  iconName,
  title,
  subtitle,
  active,
  isToggle,
  tile = false,
  onPick,
}: {
  action: ComposerToolsAction;
  iconName: IconProps['name'];
  title: string;
  subtitle?: string;
  active?: boolean;
  isToggle?: boolean;
  tile?: boolean;
  onPick: (action: ComposerToolsAction) => void;
}) {
  return (
    <Button
      type="button"
      variant="surface"
      size="surface"
      className={`composer-tools-item composer-tools-row-item${tile ? ' composer-tools-media-tile' : ''}${active ? ' is-active' : ''}`}
      role={isToggle ? 'menuitemcheckbox' : 'menuitem'}
      data-composer-action={action}
      aria-label={title}
      aria-description={subtitle || undefined}
      aria-checked={isToggle ? Boolean(active) : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onPick(action);
      }}
    >
      <span className="composer-tools-icon composer-tools-row-icon">
        <Icon name={iconName} size={20} />
      </span>
      <span className="composer-tools-row-title">{title}</span>
      {subtitle ? <span className="composer-tools-row-subtitle">{subtitle}</span> : null}
      {active ? (
        <Icon name="check" className="composer-tools-check composer-tools-active-check" />
      ) : action === 'managePlugins' ||
        action === 'skills' ||
        action === 'libraryAttachment' ||
        action === 'projectChat' ? (
        <Icon name="chevronRight" size={16} className="composer-tools-row-arrow" />
      ) : null}
    </Button>
  );
}
