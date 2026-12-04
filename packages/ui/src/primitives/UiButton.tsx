import { useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { uiMotion, uiRadius, uiSpace } from '@socrates/theme';
import { dataAttributes, type DataSet } from '../domProps';
import { domStyle } from '../domStyle';
import { useUiTheme } from './theme';
import { UiText } from './UiText';

export type UiButtonVariant = 'primary' | 'secondary' | 'ghost';
export type UiButtonSize = 'sm' | 'md' | 'lg';

const HEIGHT: Record<UiButtonSize, number> = { sm: 32, md: 40, lg: 48 };
const PAD_X: Record<UiButtonSize, number> = { sm: uiSpace[3], md: uiSpace[4], lg: uiSpace[5] };

/** Shared DOM press and focus feedback for buttons and interactive rows. */
export function usePressFeedback() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);

  const press = () => setPressed(true);
  const release = () => setPressed(false);
  const enter = () => setHovered(true);
  const leave = () => {
    setHovered(false);
    setPressed(false);
  };

  return {
    scale: pressed ? 0.97 : 1,
    pressed,
    hovered,
    focused,
    handlers: {
      onPointerDown: press,
      onPointerUp: release,
      onPointerCancel: release,
      onPointerEnter: enter,
      onPointerLeave: leave,
      onFocus: (event: unknown) => setFocused(isKeyboardFocus(event)),
      onBlur: () => setFocused(false),
    },
  };
}

/** Ask the focused node for `:focus-visible` (the browser's own
 * keyboard-vs-pointer heuristic). Unknown hosts fall back to showing the
 * ring rather than hiding a keyboard cue. */
function isKeyboardFocus(event: unknown): boolean {
  const node = event as {
    currentTarget?: { matches?: (selector: string) => boolean };
    target?: { matches?: (selector: string) => boolean };
    nativeEvent?: { target?: { matches?: (selector: string) => boolean } };
  } | null;
  const target = node?.currentTarget ?? node?.nativeEvent?.target ?? node?.target;
  if (target && typeof target.matches === 'function') {
    try {
      return target.matches(':focus-visible');
    } catch {
      return true;
    }
  }
  return true;
}

export interface UiButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'style' | 'children'
> {
  label: string;
  variant?: UiButtonVariant;
  size?: UiButtonSize;
  /** Optional leading glyph (icon component or short text). */
  leading?: ReactNode;
  /** Marks a toggle button as on (ghost/secondary render as filled ink). */
  selected?: boolean;
  style?: unknown;
  /** RN alias kept while callers migrate. DOM callers should use onClick. */
  onPress?: (event: MouseEvent<HTMLButtonElement>) => void;
  accessibilityRole?: string;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean; [key: string]: unknown };
  testID?: string;
  nativeID?: string;
  dataSet?: DataSet;
  focusable?: boolean;
}

/**
 * Pill button. `primary` is the black capsule, `secondary` the pale grey
 * capsule, `ghost` a transparent capsule that fills on hover.
 *
 * React DOM by design (ADR 0027): a plain `<button>` with an inline flex
 * label, no React Native layer.
 */
export function UiButton({
  label,
  variant = 'primary',
  size = 'md',
  leading,
  selected,
  style,
  onPress,
  accessibilityRole,
  accessibilityLabel,
  accessibilityState,
  testID,
  nativeID,
  dataSet,
  focusable,
  disabled,
  type,
  onClick,
  ...rest
}: UiButtonProps) {
  const { colors } = useUiTheme();
  const { pressed, hovered, focused, handlers } = usePressFeedback();
  const unavailable = Boolean(
    disabled ||
    accessibilityState?.disabled ||
    rest['aria-disabled'] === true ||
    rest['aria-disabled'] === 'true',
  );
  const inked = variant === 'primary' || selected === true;
  const background = inked
    ? !unavailable && (hovered || pressed)
      ? colors.inkHover
      : colors.ink
    : variant === 'secondary'
      ? !unavailable && (hovered || pressed)
        ? colors.fillHover
        : colors.fill
      : !unavailable && (hovered || pressed)
        ? colors.fill
        : 'transparent';
  const pressedState =
    (accessibilityState && 'selected' in accessibilityState
      ? accessibilityState.selected
      : selected) ?? (rest['aria-pressed'] as boolean | undefined);

  return (
    <button
      {...rest}
      type={type ?? 'button'}
      disabled={unavailable}
      id={nativeID || (rest.id as string | undefined)}
      data-testid={testID}
      role={accessibilityRole ?? (rest.role as string | undefined) ?? 'button'}
      aria-label={accessibilityLabel ?? (rest['aria-label'] as string | undefined)}
      aria-pressed={pressedState}
      aria-disabled={unavailable || undefined}
      tabIndex={focusable === false ? -1 : rest.tabIndex}
      {...dataAttributes(dataSet)}
      {...handlers}
      onClick={onPress ?? onClick}
      style={{
        appearance: 'none',
        background: 'none',
        border: 'none',
        padding: 0,
        margin: 0,
        font: 'inherit',
        color: 'inherit',
        cursor: unavailable ? 'default' : 'pointer',
        opacity: unavailable ? 'var(--ui-opacity-disabled, 0.45)' : 1,
        ...domStyle(style),
      }}
    >
      <span
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: uiSpace[2],
          /* The host may raise the touch target without changing the visual
             size of every button on the surface. */
          height: `var(--ui-button-height, ${HEIGHT[size]}px)`,
          paddingLeft: PAD_X[size],
          paddingRight: PAD_X[size],
          borderRadius: uiRadius.pill,
          backgroundColor: background,
          boxShadow: focused ? 'var(--ui-focus-shadow)' : undefined,
          transition: `background-color var(--ui-duration-fast, ${uiMotion.fast}ms) var(--ui-ease-out, ease)`,
        }}
      >
        {leading}
        <UiText
          variant={size === 'sm' ? 'labelSm' : 'label'}
          tone={inked ? 'onInk' : 'ink'}
          numberOfLines={1}
        >
          {label}
        </UiText>
      </span>
    </button>
  );
}
