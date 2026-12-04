import { appShellHost } from '../../ui/shellHosts.ts';
import { Button as UiButton } from '../ui/Button';
import {
  useId,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Menu } from '@base-ui/react/menu';
import { cn } from 'cn';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import {
  ENABLED_MENU_ITEM_SELECTOR,
  MENU_ANCHOR_GAP,
  MENU_EDGE_GUTTER,
  MENU_PHONE_SPILL_OFFSET,
} from './menuPrimitive';

export interface FoundationMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
  id?: string;
  labelledByTrigger?: boolean;
  children: ReactNode;
  className: string;
  label?: string;
  above?: boolean;
  align?: 'start' | 'end';
  spill?: boolean;
  initialItem?: 'first' | 'last';
  contentKey?: string;
  focusTarget?: RefObject<HTMLElement | null>;
  anchor?: Menu.Positioner.Props['anchor'];
  finalFocus?: Menu.Popup.Props['finalFocus'];
}

/** Socrates owns the surface and motion; Base UI owns menu interactions.
 * Keep the dependency behind this adapter as each product menu migrates. */
export function FoundationMenu({
  open,
  onOpenChange,
  trigger,
  id,
  labelledByTrigger,
  children,
  className,
  label,
  above = false,
  align = 'end',
  spill = false,
  initialItem = 'first',
  contentKey,
  focusTarget,
  anchor,
  finalFocus,
}: FoundationMenuProps) {
  const generatedId = useId();
  const initialItemRef = useRef(initialItem);
  const previousContent = useRef(contentKey);
  useLayoutEffect(() => {
    const changed = previousContent.current !== contentKey;
    previousContent.current = contentKey;
    if (changed && open) focusTarget?.current?.focus({ preventScroll: true });
  }, [contentKey, focusTarget, open]);
  const triggerId = (trigger.props as ComponentPropsWithRef<'button'>).id || generatedId;
  const mobile = useMobileViewport();
  const phoneSpill = spill && mobile;
  const host = appShellHost();
  return (
    <Menu.Root
      data-slot="dropdown-menu"
      open={open}
      onOpenChange={onOpenChange}
      modal={false}
      triggerId={triggerId}
    >
      <Menu.Trigger data-slot="dropdown-menu-trigger" id={triggerId} render={trigger} />
      {host && (
        <Menu.Portal data-slot="dropdown-menu-portal" container={host}>
          <Menu.Positioner
            anchor={anchor}
            positionMethod="fixed"
            side={above ? 'top' : 'bottom'}
            align={phoneSpill ? 'start' : align}
            alignOffset={phoneSpill ? -MENU_PHONE_SPILL_OFFSET : 0}
            sideOffset={above ? MENU_EDGE_GUTTER : phoneSpill ? -MENU_ANCHOR_GAP : MENU_ANCHOR_GAP}
            collisionAvoidance={{ side: 'flip', align: 'shift' }}
            collisionPadding={MENU_EDGE_GUTTER}
            style={{ zIndex: 'var(--ui-z-popover)' }}
          >
            <Menu.Popup
              id={id}
              finalFocus={finalFocus}
              data-slot="dropdown-menu-content"
              className={cn('anchored-menu', className)}
              aria-label={label}
              aria-labelledby={labelledByTrigger ? triggerId : undefined}
              style={{ maxHeight: 'var(--available-height)', overflowY: 'auto' }}
              render={(props, state) => (
                <div
                  {...props}
                  inert={!state.open}
                  data-anchored-menu=""
                  data-state={state.open ? 'open' : 'closing'}
                  data-placement={state.side === 'top' ? 'above' : 'below'}
                  data-align={state.align}
                />
              )}
              onFocus={(event) => {
                // Preserve Socrates' first-item focus on pointer opening. Keyboard
                // opening (including ArrowUp) is handled by Base UI list navigation.
                if (open && event.target === event.currentTarget) {
                  const selected = event.currentTarget.querySelector<HTMLElement>(
                    '[role="menuitemradio"][aria-checked="true"]:not([aria-disabled="true"]):not(:disabled)',
                  );
                  const items = [
                    ...event.currentTarget.querySelectorAll<HTMLElement>(
                      ENABLED_MENU_ITEM_SELECTOR,
                    ),
                  ];
                  const item =
                    initialItemRef.current === 'last'
                      ? items[items.length - 1]
                      : selected || items[0];
                  initialItemRef.current = 'first';
                  item?.focus({ preventScroll: true });
                }
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <Menu.Group data-slot="dropdown-menu-group">{children}</Menu.Group>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      )}
    </Menu.Root>
  );
}

type MenuItemProps = Omit<ComponentProps<typeof Menu.Item>, 'onClick'> & {
  onClick?: ComponentProps<'button'>['onClick'];
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export function FoundationMenuItem({
  onClick,
  className,
  inset,
  variant = 'default',
  ...props
}: MenuItemProps) {
  // Base UI types Item events against its default div; this adapter always
  // renders a native button, including for callbacks that need currentTarget.
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "group/dropdown-menu-item relative flex cursor-default min-h-(--ui-control-desktop) items-center gap-(--ui-menu-item-gap) rounded-(--ui-radius-row) px-2 py-1.5 text-sm select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
        className,
      )}
      {...props}
      onClick={onClick as ComponentProps<typeof Menu.Item>['onClick']}
      nativeButton
      render={<UiButton type="button" />}
    />
  );
}

export function FoundationMenuLink(props: ComponentProps<typeof Menu.LinkItem>) {
  return <Menu.LinkItem data-slot="dropdown-menu-item" closeOnClick {...props} />;
}

export function FoundationMenuRadioGroup(props: ComponentProps<typeof Menu.RadioGroup>) {
  return <Menu.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

export function FoundationMenuRadioItem({
  className,
  inset,
  ...props
}: ComponentProps<typeof Menu.RadioItem> & { inset?: boolean }) {
  return (
    <Menu.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      className={cn(
        "relative flex cursor-default min-h-(--ui-control-desktop) items-center gap-(--ui-menu-item-gap) rounded-(--ui-radius-row) py-1.5 pr-8 pl-2 text-sm select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      closeOnClick
      {...props}
      nativeButton
      render={<UiButton type="button" />}
    />
  );
}
