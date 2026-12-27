import { Popover as HeroPopover } from '@heroui/react/popover';
import { OverlayTriggerStateContext } from 'react-aria-components/Dialog';
import { PopoverContext as RACPopoverContext } from 'react-aria-components/Popover';
import { useSlottedContext } from 'react-aria-components/slots';
import {
  cloneElement,
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { Button } from '@heroui/react/button';
import { IconButton } from './IconButton';
import { overlayPlacement } from './Menu';
import { scheduleStalledOverlayReveal } from './stalledOverlay';

const Context = createContext<
  Pick<
    ComponentProps<typeof HeroPopover.Content>,
    'placement' | 'offset' | 'crossOffset' | 'style' | 'isKeyboardDismissDisabled' | 'isNonModal'
  > & { opened?: boolean; overlayElement?: RefObject<HTMLDivElement | null> }
>({});

type RACPopoverContextValue = {
  triggerRef?: { current: Element | null };
  'aria-labelledby'?: string;
};

function NonModalDismiss() {
  const state = use(OverlayTriggerStateContext);
  const popoverContext = useSlottedContext(RACPopoverContext) as
    | RACPopoverContextValue
    | null
    | undefined;
  const triggerRef = popoverContext?.triggerRef;
  const overlayElement = use(Context).overlayElement;
  useEffect(() => {
    if (!state?.isOpen) return undefined;
    const closeOutside = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return;
      if (triggerRef?.current?.contains(target)) return;
      if (overlayElement?.current?.contains(target)) return;
      state.close();
    };
    const onPointerDown = (event: PointerEvent) => closeOutside(event.target);
    const onFocusIn = (event: FocusEvent) => closeOutside(event.target);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [state, triggerRef, overlayElement]);
  return null;
}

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
}: Readonly<{
  children: ReactNode;
  opened?: boolean;
  onChange?: (open: boolean) => void;
  onDismiss?: () => void;
  position?: string;
  offset?: number | { mainAxis?: number; crossAxis?: number };
  width?: string | number;
  closeOnEscape?: boolean;
  styles?: { dropdown?: CSSProperties };
}>) {
  const overlayElement = useRef<HTMLDivElement | null>(null);
  const value = useMemo(
    () => ({
      placement: overlayPlacement(position),
      offset: typeof offset === 'number' ? offset : offset?.mainAxis,
      crossOffset: typeof offset === 'number' ? undefined : offset?.crossAxis,
      style: {
        width: width === 'target' ? 'var(--trigger-width)' : (width ?? undefined),
        ...styles?.dropdown,
      },
      isKeyboardDismissDisabled: !closeOnEscape,
      isNonModal: true,
      opened,
      overlayElement,
    }),
    [position, offset, width, closeOnEscape, styles, opened, overlayElement],
  );
  return (
    <Context value={value}>
      <HeroPopover
        isOpen={opened}
        onOpenChange={(open) => {
          onChange?.(open);
          if (!open) onDismiss?.();
        }}
      >
        <NonModalDismiss />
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
  shouldCloseOnInteractOutside,
  ref,
  ...props
}: ComponentProps<'div'> & {
  children?: ReactNode;
  shouldCloseOnInteractOutside?: ComponentProps<
    typeof HeroPopover.Content
  >['shouldCloseOnInteractOutside'];
}) {
  const context = use(Context);
  const popoverContext = useSlottedContext(RACPopoverContext) as
    | RACPopoverContextValue
    | null
    | undefined;
  const triggerRef = popoverContext?.triggerRef;
  const { overlayElement, opened, ...contentContext } = context;
  useEffect(
    () => scheduleStalledOverlayReveal(() => overlayElement?.current ?? null, opened === true),
    [opened, overlayElement],
  );
  const setOverlayElement = useCallback(
    (node: HTMLDivElement | null) => {
      if (overlayElement) overlayElement.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [overlayElement, ref],
  );
  const focusAutofocus = useCallback((dialog: HTMLElement | null) => {
    const target = dialog?.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)');
    if (!target) return undefined;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <HeroPopover.Content
      {...contentContext}
      {...props}
      ref={setOverlayElement}
      shouldCloseOnInteractOutside={(target) => {
        if (triggerRef?.current?.contains(target)) return false;
        return shouldCloseOnInteractOutside?.(target) ?? true;
      }}
    >
      <dialog
        open
        ref={focusAutofocus}
        className="popoverDialog"
        aria-label={label}
        aria-labelledby={label ? undefined : popoverContext?.['aria-labelledby']}
        tabIndex={-1}
        onKeyDown={(event) =>
          onKeyDown?.(event as unknown as ReactKeyboardEvent<HTMLDivElement>)
        }
        onKeyDownCapture={(event) =>
          onKeyDownCapture?.(event as unknown as ReactKeyboardEvent<HTMLDivElement>)
        }
        onMouseEnter={(event) =>
          onMouseEnter?.(event as unknown as ReactMouseEvent<HTMLDivElement>)
        }
        onMouseLeave={(event) =>
          onMouseLeave?.(event as unknown as ReactMouseEvent<HTMLDivElement>)
        }
      >
        {children}
      </dialog>
    </HeroPopover.Content>
  );
}

function Target({ children }: { children: ReactElement }) {
  const popoverContext = useSlottedContext(RACPopoverContext) as
    | RACPopoverContextValue
    | null
    | undefined;
  const triggerRef = popoverContext?.triggerRef;
  const childRef = (children.props as { ref?: Ref<Element> }).ref;
  const mergedRef = useCallback(
    (node: Element | null) => {
      if (triggerRef) triggerRef.current = node;
      if (typeof childRef === 'function') childRef(node);
      else if (childRef) childRef.current = node;
    },
    [childRef, triggerRef],
  );
  const isButtonLike = children.type === Button || children.type === IconButton;
  if (isButtonLike) return children;
  return cloneElement(children, { ref: mergedRef } as Partial<typeof children.props>);
}

export const Popover = Object.assign(Root, { Target, Dropdown: Content });
