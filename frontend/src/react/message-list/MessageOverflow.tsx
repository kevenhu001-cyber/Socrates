import { Icon, type IconProps } from '../icons/Icon';
import { Fragment, useRef, useState, type MouseEvent } from 'react';
import { i18n } from '../../ui/legacyI18n.ts';
import { DeferredMenu } from '../menu/DeferredMenu';
import { ToolButton } from './ToolButton';
import type { MessageContextMenu } from './useMessageContextMenu';

export interface OverflowAction {
  label: string;
  icon: IconProps['name'];
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  destructive?: boolean;
}

/** The shared primitive owns navigation and placement. */
export function MessageOverflow({
  actions,
  contextMenu,
}: {
  actions: OverflowAction[];
  contextMenu?: MessageContextMenu;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = contextMenu?.open ?? localOpen;
  const setOpen = contextMenu?.setOpen ?? setLocalOpen;
  const trigger = useRef<HTMLButtonElement>(null);
  const label = i18n('message.moreActions', 'More actions');
  return (
    <DeferredMenu
      open={open}
      onOpenChange={setOpen}
      className="msg-action-menu"
      anchor={contextMenu?.anchor}
      finalFocus={contextMenu?.source}
      label={label}
      align="start"
      trigger={
        <ToolButton
          ref={trigger}
          label={label}
          tabIndex={contextMenu ? -1 : undefined}
          style={
            contextMenu
              ? {
                  position: 'absolute',
                  width: 0,
                  height: 0,
                  padding: 0,
                  opacity: 0,
                  pointerEvents: 'none',
                }
              : undefined
          }
        >
          <Icon
            name="more"
            size={18}
            className="msg-more-glyph"
            shapeRendering="geometricPrecision"
          />
        </ToolButton>
      }
    >
      {({ FoundationMenuItem }) =>
        actions.map((action) => (
          <Fragment key={action.label}>
            {action.destructive ? <div className="msg-action-divider" role="separator" /> : null}
            <FoundationMenuItem
              className="ui-choice-row"
              variant={action.destructive ? 'destructive' : undefined}
              onClick={(event) => {
                // Match hidePopover's synchronous return to the toolbar before an
                // action opens a modal and captures its own focus-return target.
                setOpen(false);
                (contextMenu?.source.current ?? trigger.current)?.focus({ preventScroll: true });
                action.onClick?.(event);
              }}
            >
              <Icon name={action.icon} size={20} />
              {action.label}
            </FoundationMenuItem>
          </Fragment>
        ))
      }
    </DeferredMenu>
  );
}
