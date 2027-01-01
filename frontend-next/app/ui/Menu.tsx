import { Dropdown } from '@heroui/react/dropdown';
import { Header } from '@heroui/react/header';
import { Label } from '@heroui/react/label';
import { Separator } from '@heroui/react/separator';
import {
  Children,
  Fragment,
  createContext,
  isValidElement,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Pressable } from 'react-aria-components/Modal';
import { Link } from 'react-router';
import { Button } from '@heroui/react/button';
import { IconButton } from './IconButton';
import { scheduleStalledOverlayReveal } from './stalledOverlay';

type MenuState = {
  placement: ComponentProps<typeof Dropdown.Popover>['placement'];
  width: string | number | undefined;
  offset: number | undefined;
  crossOffset: number | undefined;
  open: boolean;
  classNames: { dropdown?: string; itemIndicator?: string } | undefined;
  styles: { dropdown?: React.CSSProperties } | undefined;
  onExit: (() => void) | undefined;
};
const MenuContext = createContext<MenuState | null>(null);

export function overlayPlacement(position?: string): MenuState['placement'] {
  return position?.replace('-', ' ') as MenuState['placement'];
}

type MenuProps = {
  children: ReactNode;
  opened?: boolean;
  onChange?: (open: boolean) => void;
  onOpen?: () => void;
  onClose?: () => void;
  onExitTransitionEnd?: () => void;
  position?: string;
  offset?: number | { mainAxis?: number; crossAxis?: number };
  width?: string | number;
  classNames?: NonNullable<MenuState['classNames']>;
  styles?: NonNullable<MenuState['styles']>;
};

function Root({
  children,
  opened,
  onChange,
  onOpen,
  onClose,
  onExitTransitionEnd,
  position,
  offset,
  width,
  classNames,
  styles,
}: Readonly<MenuProps>) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = opened ?? localOpen;
  const reportedOpen = useRef(false);
  useEffect(() => {
    if (reportedOpen.current === open) return;
    reportedOpen.current = open;
    if (open) onOpen?.();
    else onClose?.();
  }, [open, onOpen, onClose]);
  const value = useMemo(
    () => ({
      open,
      placement: overlayPlacement(position),
      offset: typeof offset === 'number' ? offset : offset?.mainAxis,
      crossOffset: typeof offset === 'number' ? undefined : offset?.crossAxis,
      width,
      onExit: onExitTransitionEnd,
      classNames,
      styles,
    }),
    [open, position, offset, width, onExitTransitionEnd, classNames, styles],
  );
  return (
    <MenuContext value={value}>
      <Dropdown
        isOpen={open}
        onOpenChange={(next) => {
          setLocalOpen(next);
          onChange?.(next);
        }}
      >
        {children}
      </Dropdown>
    </MenuContext>
  );
}

export function OverlayTarget({ children }: { children: ReactElement }) {
  return children.type === Button || children.type === IconButton ? (
    children
  ) : (
    <Pressable>{children as ComponentProps<typeof Pressable>['children']}</Pressable>
  );
}

type ContentProps = Omit<ComponentProps<'div'>, 'children'> & {
  children: ReactNode;
  triggerRef?: ComponentProps<typeof Dropdown.Popover>['triggerRef'];
  shouldFlip?: ComponentProps<typeof Dropdown.Popover>['shouldFlip'];
  isNonModal?: ComponentProps<typeof Dropdown.Popover>['isNonModal'];
  menuClassName?: string;
};
function LabelMarker({
  children,
  className,
  role,
}: Readonly<{ children: ReactNode; className?: string; role?: string }>) {
  return (
    <span className={className} role={role}>
      {children}
    </span>
  );
}

function sectionChildren(children: ReactNode): ReactNode[] {
  const sections: ReactNode[] = [];
  let entries: ReactNode[] = [];
  let header: ReactElement<ComponentProps<typeof LabelMarker>> | undefined;
  const flush = () => {
    if (header) {
      sections.push(
        <Dropdown.Section key={sections.length}>
          <Header className={header.props.className} role={header.props.role}>
            {header.props.children}
          </Header>
          {entries}
        </Dropdown.Section>,
      );
    } else {
      sections.push(...entries);
    }
    entries = [];
    header = undefined;
  };
  function collect(nodes: ReactNode) {
    Children.toArray(nodes).forEach((node) => {
      if (isValidElement<{ children: ReactNode }>(node) && node.type === Fragment) {
        collect(node.props.children);
      } else if (
        isValidElement<ComponentProps<typeof LabelMarker>>(node) &&
        node.type === LabelMarker
      ) {
        flush();
        header = node;
      } else if (isValidElement(node) && node.type === Separator) {
        flush();
        sections.push(node);
      } else {
        entries.push(node);
      }
    });
  }
  collect(children);
  flush();
  return sections;
}

function MenuExit({ onExit }: { onExit: () => void }) {
  const finish = useEffectEvent(onExit);
  useEffect(() => () => queueMicrotask(finish), []);
  return null;
}

function Content({
  children,
  className,
  menuClassName,
  style,
  'aria-label': label,
  ref,
  ...props
}: ContentProps) {
  const ctx = use(MenuContext);
  const overlay = useRef<HTMLDivElement | null>(null);
  const setOverlay = useCallback(
    (node: HTMLDivElement | null) => {
      overlay.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  useEffect(
    () => scheduleStalledOverlayReveal(() => overlay.current, ctx?.open === true),
    [ctx?.open],
  );
  return (
    <Dropdown.Popover
      {...props}
      ref={setOverlay}
      className={[ctx?.classNames?.dropdown, className].filter(Boolean).join(' ') || undefined}
      placement={ctx?.placement}
      offset={ctx?.offset}
      crossOffset={ctx?.crossOffset}
      style={{
        width: ctx?.width === 'target' ? 'var(--trigger-width)' : ctx?.width,
        ...ctx?.styles?.dropdown,
        ...style,
      }}
    >
      <Dropdown.Menu aria-label={label} className={menuClassName}>
        {sectionChildren(children)}
      </Dropdown.Menu>
      {ctx?.onExit && (
        <MenuExit
          onExit={() => {
            if (!ctx.open) ctx.onExit?.();
          }}
        />
      )}
    </Dropdown.Popover>
  );
}

type ItemProps = Omit<ComponentProps<typeof Dropdown.Item>, 'children' | 'onClick' | 'id'> & {
  children: ReactNode;
  onClick?: () => void;
  leftSection?: ReactNode;
  rightSection?: ReactNode;
  disabled?: boolean;
  color?: string;
  component?: typeof Link;
  to?: string;
  state?: unknown;
  prefetch?: ComponentProps<typeof Link>['prefetch'];
  viewTransition?: boolean;
  closeMenuOnClick?: boolean;
  checked?: boolean;
  id?: string;
  value?: string;
  title?: string;
  'aria-disabled'?: boolean;
};

function Item({
  children,
  onClick,
  leftSection,
  rightSection,
  disabled,
  color,
  component,
  to,
  state,
  prefetch,
  viewTransition,
  closeMenuOnClick,
  id,
  value,
  checked,
  title,
  'aria-disabled': ariaDisabled,
  ...props
}: ItemProps) {
  const ctx = use(MenuContext);
  return (
    <Dropdown.Item
      {...props}
      id={value ?? id}
      href={to}
      routerOptions={component && to ? { state, viewTransition } : undefined}
      data-prefetch={prefetch}
      isDisabled={disabled || ariaDisabled}
      variant={color === 'red' ? 'danger' : undefined}
      shouldCloseOnSelect={closeMenuOnClick}
      onAction={onClick}
      data-menu-item
    >
      {leftSection}
      <Label title={title}>{children}</Label>
      {rightSection}
      {(checked !== undefined || value !== undefined) && (
        <Dropdown.ItemIndicator className={ctx?.classNames?.itemIndicator} />
      )}
    </Dropdown.Item>
  );
}

function RadioItem({
  checked,
  checkIcon,
  onChange,
  value,
  ...props
}: ItemProps & {
  checkIcon?: ReactNode;
  onChange?: (checked: boolean) => void;
}) {
  const id = useId();
  const itemValue = value ?? id;
  if (checked === undefined) return <Item {...props} value={value} />;
  return (
    <Dropdown.Section selectionMode="single" selectedKeys={checked ? [itemValue] : []}>
      <Item
        {...props}
        value={itemValue}
        checked={checked}
        rightSection={checked ? checkIcon : props.rightSection}
        onClick={props.onClick ?? (() => onChange?.(!checked))}
      />
    </Dropdown.Section>
  );
}

function CheckboxItem({
  checked,
  onChange,
  ...props
}: ItemProps & { onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <Dropdown.Section selectionMode="multiple" selectedKeys={checked ? [id] : []}>
      <Item {...props} value={id} checked={checked} onClick={() => onChange(!checked)} />
    </Dropdown.Section>
  );
}

function RadioGroup({
  value,
  onChange,
  children,
  ...props
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  'aria-label'?: string;
}>) {
  return (
    <Dropdown.Section
      {...props}
      selectionMode="single"
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        if (keys === 'all') return;
        const key = keys.values().next().value;
        if (typeof key === 'string') onChange(key);
      }}
    >
      {children}
    </Dropdown.Section>
  );
}

export const Menu = Object.assign(Root, {
  Target: OverlayTarget,
  Dropdown: Content,
  Item,
  Divider: Separator,
  Label: LabelMarker,
  RadioGroup,
  RadioItem,
  CheckboxItem,
});
