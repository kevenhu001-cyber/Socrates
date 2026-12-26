import { Popover as HeroPopover } from '@heroui/react/popover';
import { createContext, use, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { OverlayTarget, overlayPlacement } from './Menu';

const Context = createContext<
  Pick<
    ComponentProps<typeof HeroPopover.Content>,
    'placement' | 'offset' | 'crossOffset' | 'style' | 'isKeyboardDismissDisabled'
  >
>({});

function Root({
  children,
  opened,
  onChange,
  onDismiss,
  position,
  offset,
  width,
  closeOnEscape = true,
  styles,
}: {
  children: ReactNode;
  opened?: boolean;
  onChange?: (open: boolean) => void;
  onDismiss?: () => void;
  position?: string;
  offset?: number | { mainAxis?: number; crossAxis?: number };
  width?: string | number;
  closeOnEscape?: boolean;
  styles?: { dropdown?: CSSProperties };
}) {
  return (
    <Context
      value={{
        placement: overlayPlacement(position),
        offset: typeof offset === 'number' ? offset : offset?.mainAxis,
        crossOffset: typeof offset === 'number' ? undefined : offset?.crossAxis,
        style: {
          width: width === 'target' ? 'var(--trigger-width)' : (width ?? undefined),
          ...styles?.dropdown,
        },
        isKeyboardDismissDisabled: !closeOnEscape,
      }}
    >
      <HeroPopover
        isOpen={opened}
        onOpenChange={(open) => {
          onChange?.(open);
          if (!open) onDismiss?.();
        }}
      >
        {children}
      </HeroPopover>
    </Context>
  );
}

function Content({
  children,
  'aria-label': label,
  onKeyDown,
  onKeyDownCapture,
  onMouseEnter,
  onMouseLeave,
  ...props
}: ComponentProps<'div'>) {
  const context = use(Context);
  return (
    <HeroPopover.Content {...context} {...props}>
      <HeroPopover.Dialog aria-label={label}>
        <div
          onKeyDown={onKeyDown}
          onKeyDownCapture={onKeyDownCapture}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        >
          {children}
        </div>
      </HeroPopover.Dialog>
    </HeroPopover.Content>
  );
}

export const Popover = Object.assign(Root, { Target: OverlayTarget, Dropdown: Content });
