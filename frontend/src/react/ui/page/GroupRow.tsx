import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from 'cn';
import { Icon } from '../../icons/Icon';

export interface GroupRowProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'title' | 'value'
> {
  /** Row label. Named `title` because every row reads as title + value. */
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  /** A quiet right-aligned current value. */
  value?: ReactNode;
  /** An interactive control on the right; suppresses the default chevron. */
  control?: ReactNode;
  /** Explicit trailing content (check, custom chevron, switch). */
  trailing?: ReactNode;
  selected?: boolean;
  /** Render a button even without an onClick (rare: custom activation). */
  interactive?: boolean;
  className?: string;
  /** Forwarded to the button; lets a trigger restore focus to its row. */
  ref?: Ref<HTMLButtonElement>;
  /** Host hooks such as `data-chat-config-focus`. */
  [dataAttribute: `data-${string}`]: string | undefined;
}

/**
 * One settings/model row: leading glyph, title (+ description), then either
 * a value, a control, or a chevron. `onClick` makes the row a real button;
 * otherwise it is a static container for an embedded control.
 */
export function GroupRow({
  title,
  description,
  leading,
  value,
  control,
  trailing,
  selected = false,
  interactive = false,
  className,
  ref,
  onClick,
  ...buttonProps
}: GroupRowProps) {
  const copy = (
    <span className="ui-group-row-copy" data-settings-row-copy="">
      <span className="ui-group-row-title">{title}</span>
      {description ? <span className="ui-group-row-description">{description}</span> : null}
    </span>
  );
  const body = (
    <>
      {leading ? <span className="ui-group-row-leading">{leading}</span> : null}
      {copy}
      {value ? <span className="ui-group-row-value">{value}</span> : null}
      {control ? (
        <span className="ui-group-row-control" data-settings-row-control="">
          {control}
        </span>
      ) : null}
      {trailing !== undefined ? (
        trailing
      ) : onClick && !control ? (
        <Icon name="chevronRight" size={16} className="ui-group-row-chevron" />
      ) : null}
    </>
  );
  const classes = cn(
    'ui-group-row',
    (onClick || interactive) && 'is-interactive',
    selected && 'is-selected',
    className,
  );

  if (onClick || interactive) {
    return (
      <button
        ref={ref}
        type="button"
        className={classes}
        data-settings-row=""
        onClick={onClick}
        {...buttonProps}
      >
        {body}
      </button>
    );
  }

  return (
    <div className={classes} data-settings-row="">
      {body}
    </div>
  );
}
