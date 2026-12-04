import {
  cloneElement,
  useCallback,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { reportSwallow } from '../../util/reportSwallow';
import type { FoundationMenuProps } from './FoundationMenu';

type MenuRuntime = typeof import('./FoundationMenu');
let runtimePromise: Promise<MenuRuntime> | null = null;

function loadMenuRuntime() {
  return (runtimePromise ??= import('./FoundationMenu').catch((error) => {
    runtimePromise = null;
    throw error;
  }));
}

function preloadMenuRuntime() {
  void loadMenuRuntime().catch((error) => reportSwallow(error, 'menu:preload'));
}

/** Keep a native trigger in the eager shell. A preload never replaces a focused
 * button; only an explicit open mounts the menu runtime and moves focus. */
export function DeferredMenu({
  children,
  trigger,
  open,
  onOpenChange,
  ...props
}: Omit<FoundationMenuProps, 'children' | 'initialItem'> & {
  children: (runtime: MenuRuntime) => ReactNode;
}) {
  const generatedId = useId();
  const buttonTrigger = trigger as ReactElement<ComponentPropsWithRef<'button'>>;
  const triggerProps = buttonTrigger.props;
  const triggerId = triggerProps.id || generatedId;
  const anchor = useRef<HTMLButtonElement>(null);
  const triggerRef = triggerProps.ref;
  const connectAnchor = useCallback(
    (node: HTMLButtonElement | null) => {
      anchor.current = node;
      if (typeof triggerRef === 'function') {
        const dispose = triggerRef(node);
        if (typeof dispose === 'function')
          return () => {
            if (anchor.current === node) anchor.current = null;
            dispose();
          };
      } else if (triggerRef) {
        triggerRef.current = node;
      }
    },
    [triggerRef],
  );
  const onOpenChangeRef = useRef(onOpenChange);
  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);
  const [runtime, setRuntime] = useState<MenuRuntime | null>(null);
  const [initialItem, setInitialItem] = useState<'first' | 'last'>('first');

  useLayoutEffect(() => {
    if (!open || runtime) return;
    let cancelled = false;
    void loadMenuRuntime()
      .then((loaded) => {
        if (!cancelled) setRuntime(loaded);
      })
      .catch((error) => {
        if (cancelled) return;
        reportSwallow(error, 'menu:open');
        onOpenChangeRef.current(false);
      });

    // Dismiss pending opens too: a delayed chunk must not reopen the menu after
    // Escape, Tab or a click that has already moved the user somewhere else.
    const dismiss = () => {
      cancelled = true;
      onOpenChangeRef.current(false);
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) dismiss();
    };
    const dismissKey = (event: KeyboardEvent) => {
      if (!event.isComposing && (event.key === 'Escape' || event.key === 'Tab')) dismiss();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', dismissKey);
    return () => {
      cancelled = true;
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', dismissKey);
    };
  }, [open, runtime]);

  if (runtime) {
    return (
      <runtime.FoundationMenu
        {...props}
        open={open}
        onOpenChange={onOpenChange}
        initialItem={initialItem}
        trigger={cloneElement(buttonTrigger, { id: triggerId })}
      >
        {children(runtime)}
      </runtime.FoundationMenu>
    );
  }

  return cloneElement(buttonTrigger, {
    id: triggerId,
    ref: connectAnchor,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': props.id,
    'aria-busy': open || undefined,
    onPointerEnter: (event) => {
      triggerProps.onPointerEnter?.(event);
      preloadMenuRuntime();
    },
    onFocus: (event) => {
      triggerProps.onFocus?.(event);
      preloadMenuRuntime();
    },
    onClick: (event) => {
      triggerProps.onClick?.(event);
      if (event.defaultPrevented) return;
      setInitialItem('first');
      onOpenChange(!open);
    },
    onKeyDown: (event) => {
      triggerProps.onKeyDown?.(event);
      if (
        event.defaultPrevented ||
        event.nativeEvent.isComposing ||
        !['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)
      )
        return;
      event.preventDefault();
      setInitialItem(event.key === 'ArrowUp' ? 'last' : 'first');
      onOpenChange(true);
    },
  });
}
