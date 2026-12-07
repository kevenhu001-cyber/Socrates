/**
 * The sidebar's outer shell: the brand lockup, the header icon actions
 * (search, new chat, collapse) and the primary navigation rows. The session
 * list (rows, drag, rename, virtualisation) is not part of this file and stays
 * with the web host.
 *
 * Language: the marketing site's chrome (public.css nav pills, product.css
 * jump-nav). Rows are 36px with 10px corners; hover takes the shared fill;
 * the current destination is the flat 8% ink wash (`--ui-bg-row-selected`),
 * never a coloured bar, a card or a shadow.
 *
 * React DOM by design (ADR 0027). The desktop row height, phone 44px touch
 * rung and collapsed rail come from the shell CSS, not from inline geometry:
 * an inline height would win over the phone media query. Only the interactive
 * paint (hover / current) is inline.
 *
 * DOM-free: the host passes ids, labels, glyph names, i18n keys (forwarded as
 * `data-*` so the web i18n pass can retitle the controls), press handlers and
 * structural class hooks through `hostStyle`.
 */
import type { ComponentPropsWithoutRef, CSSProperties, ReactNode, Ref } from 'react';
import { uiMotion, uiRadius, uiStep } from '@socrates/theme';
import { dataAttributes } from '../domProps';
import { domClassName, domStyle, type ViewStyle } from '../domStyle';
import { useUiTheme } from '../primitives/theme';
import { usePressFeedback } from '../primitives/UiButton';
import { UiText, type UiTextStyle } from '../primitives/UiText';
import { UiIcon, type UiGlyphName } from '../primitives/UiIcon';

const styles: Record<string, ViewStyle> = {
  brand: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: uiStep[75],
    minWidth: 0,
    height: 'var(--sidebar-brand-height, 36px)',
    paddingLeft: uiStep[50] + 2,
    paddingRight: uiStep[50] + 2,
  },
  actions: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: uiStep[25],
  },
  iconButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 'var(--sidebar-icon-action-size, 32px)',
    height: 'var(--sidebar-icon-action-size, 32px)',
    minWidth: 'var(--sidebar-icon-action-size, 32px)',
    padding: 0,
    borderRadius: uiRadius.pill,
  },
  row: {
    position: 'relative',
    flexShrink: 0,
  },
  glyph: {
    width: 'var(--sidebar-glyph-size, 20px)',
    height: 'var(--sidebar-glyph-size, 20px)',
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelWrap: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: uiStep[50] + 2,
    minWidth: 0,
    flexShrink: 1,
  },
  badge: {
    paddingLeft: uiStep[50] + 2,
    paddingRight: uiStep[50] + 2,
    paddingTop: uiStep[25],
    paddingBottom: uiStep[25],
    borderRadius: uiRadius.pill,
    borderWidth: 1,
    borderStyle: 'solid',
  },
};

function clamp(lines?: number): CSSProperties | undefined {
  if (!lines || lines < 1) return undefined;
  return {
    display: '-webkit-box',
    WebkitLineClamp: lines,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };
}

/* ── Brand lockup ────────────────────────────────────────────────────── */

export interface SidebarBrandProps {
  name: string;
  /** The mark, as an image source the host resolves ('/logo.png' on the web). */
  logo: { uri: string };
  /** Phones: the drawer's 24px mark and 28px line. */
  compact?: boolean;
  hostStyle?: unknown;
  logoStyle?: unknown;
  nameStyle?: unknown;
  /** Draw a ⌄ after the name (the phone drawer's reference lockup). Decorative. */
  caret?: boolean;
  /** Hide the mark and let the wordmark carry the lockup. */
  hideLogo?: boolean;
  /**
   * Take the lockup out of the layout entirely.
   *
   * The brand paints its own `display: flex` / height inline, and an inline
   * declaration wins over the shell stylesheet — so a host that folds the
   * column to an icon rail cannot hide the wordmark from CSS alone: it keeps
   * its 117px box inside the 52px rail and is clipped mid-word ("Socra…").
   * Same contract as `SidebarIconAction.visible`: the only thing this prop
   * ever forces is `display: none`; when shown, the host's layout CSS decides.
   */
  hidden?: boolean;
}

/** The mark and the wordmark. Decorative: the drawer is named by its nav landmark. */
export function SidebarBrand({
  name,
  logo,
  compact = false,
  hostStyle,
  logoStyle,
  nameStyle,
  caret = false,
  hideLogo = false,
  hidden = false,
}: Readonly<SidebarBrandProps>) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const size = compact ? 24 : 20;
  return (
    <div
      aria-hidden
      className={domClassName(hostStyle)}
      style={domStyle([
        styles.brand,
        hostStyle,
        /* Last, so it wins over the base row: a folded rail has no room for
           the lockup, and an inline `display: none` is the one value a host
           stylesheet cannot take back. */
        hidden ? { display: 'none' } : null,
      ])}
      {...dataAttributes({ part: 'sidebar-brand' })}
    >
      {hideLogo ? null : (
        <img
          src={logo.uri}
          alt=""
          className={domClassName(logoStyle)}
          style={{
            width: size,
            height: size,
            borderRadius: uiRadius.xs,
            ...domStyle(logoStyle),
          }}
        />
      )}
      <span
        {...dataAttributes({ part: 'brand-name' })}
        className={domClassName(nameStyle)}
        style={domStyle([
          {
            fontFamily,
            fontSize: Math.round(18 * typeScale * 10) / 10,
            lineHeight: compact ? '28px' : '20px',
            fontWeight: '600',
            letterSpacing: compact ? -0.36 : -0.18,
            color: colors.ink,
          },
          nameStyle,
          clamp(1),
        ])}
      >
        {name}
      </span>
      {caret ? (
        <div {...dataAttributes({ part: 'brand-caret' })}>
          <UiIcon name="chevron-down" size={16} color={colors.inkSecondary} />
        </div>
      ) : null}
    </div>
  );
}

/* ── Header icon action ──────────────────────────────────────────────── */

export interface SidebarIconActionProps {
  id: string;
  icon: UiGlyphName;
  label: string;
  /** i18n key the web host re-applies to `title` / `aria-label` on a language switch. */
  i18nKey?: string;
  expanded?: boolean;
  controls?: string;
  visible?: boolean;
  backgroundVar?: string;
  hostStyle?: unknown;
  onPress: () => void;
}

export function SidebarIconAction({
  id,
  icon,
  label,
  i18nKey,
  expanded,
  controls,
  visible = true,
  backgroundVar,
  hostStyle,
  onPress,
}: Readonly<SidebarIconActionProps>) {
  const { colors } = useUiTheme();
  const { pressed, hovered, handlers } = usePressFeedback();
  /* Pressed beats hover, which beats the host's background variable. */
  let background = backgroundVar ? `var(${backgroundVar}, transparent)` : 'transparent';
  if (hovered) background = colors.fill;
  if (pressed) background = colors.fillPressed;
  return (
    <button
      type="button"
      id={id}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-hidden={!visible}
      onClick={onPress}
      {...dataAttributes({ i18nTitle: i18nKey, i18nAria: i18nKey, sidebarAction: id })}
      {...handlers}
      className={domClassName(hostStyle)}
      style={domStyle([
        styles.iconButton,
        hostStyle,
        {
          /* Only ever forces `none`: when shown, the host's layout CSS decides. */
          ...(visible ? null : { display: 'none' }),
          backgroundColor: background,
          transitionProperty: 'background-color',
          transitionDuration: `${uiMotion.fast}ms`,
        },
      ])}
    >
      <UiIcon name={icon} size={20} color={colors.ink} />
    </button>
  );
}

/** The trailing group of header actions. */
export function SidebarHeaderActions({
  children,
  hostStyle,
}: Readonly<{
  children: ReactNode;
  hostStyle?: unknown;
}>) {
  return (
    <div className={domClassName(hostStyle)} style={domStyle([styles.actions, hostStyle])}>
      {children}
    </div>
  );
}

/* ── Primary navigation row ──────────────────────────────────────────── */

type SidebarNavTriggerProps = Pick<
  ComponentPropsWithoutRef<'button'>,
  | 'aria-busy'
  | 'aria-controls'
  | 'aria-expanded'
  | 'aria-haspopup'
  | 'onClick'
  | 'onBlur'
  | 'onFocus'
  | 'onKeyDown'
  | 'onMouseDown'
  | 'onPointerCancel'
  | 'onPointerDown'
  | 'onPointerEnter'
  | 'onPointerLeave'
  | 'onPointerUp'
>;

export interface SidebarNavRowProps {
  id: string;
  /** The destination key, published as `data-nav`. */
  navKey: string;
  icon: UiGlyphName;
  label: string;
  /** i18n key for the label and the collapsed rail's tooltip. */
  i18nKey?: string;
  /** `action` rows (new chat, search, more) never look like a destination. */
  variant?: 'destination' | 'action';
  /** A small outlined word after the label ("新"). */
  badge?: string;
  badgeI18nKey?: string;
  active: boolean;
  /** Rows that open a menu (更多) announce it. */
  menu?: { expanded: boolean; controls: string };
  /** Optional right-aligned slot (keyboard hint, status, chevron). */
  trailing?: ReactNode;
  hostStyle?: unknown;
  badgeStyle?: unknown;
  labelStyle?: unknown;
  /**
   * Web-only escape hatch: read the row's state paint from this CSS custom
   * property and use the inline palette only as its fallback. The phone
   * drawer sets the property to its reference values.
   */
  backgroundVar?: string;
  /** Optional native trigger props for menu adapters that wrap this row. */
  buttonProps?: Partial<SidebarNavTriggerProps>;
  ref?: Ref<HTMLButtonElement>;
  onPress: ComponentPropsWithoutRef<'button'>['onClick'];
}

export function SidebarNavRow({
  id,
  navKey,
  icon,
  label,
  i18nKey,
  variant = 'destination',
  badge,
  badgeI18nKey,
  active,
  menu,
  trailing,
  hostStyle,
  badgeStyle,
  labelStyle,
  backgroundVar,
  buttonProps,
  ref,
  onPress,
}: Readonly<SidebarNavRowProps>) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const { pressed, hovered, focused, handlers } = usePressFeedback();
  /* The current row outranks press and hover; press outranks hover. */
  let statePaint = 'transparent';
  if (hovered || focused || menu?.expanded) statePaint = colors.fill;
  if (pressed) statePaint = colors.fillPressed;
  if (active) statePaint = 'var(--ui-bg-row-selected, transparent)';

  return (
    <button
      ref={ref}
      type="button"
      id={id}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      aria-haspopup={buttonProps?.['aria-haspopup'] ?? (menu ? 'menu' : undefined)}
      aria-expanded={buttonProps?.['aria-expanded'] ?? (menu ? menu.expanded : undefined)}
      aria-controls={buttonProps?.['aria-controls'] ?? menu?.controls}
      aria-busy={buttonProps?.['aria-busy']}
      {...dataAttributes({ nav: navKey, navVariant: variant, i18nTitle: i18nKey })}
      {...handlers}
      onClick={buttonProps?.onClick ?? onPress}
      onMouseDown={buttonProps?.onMouseDown}
      onPointerDown={(event) => {
        handlers.onPointerDown();
        buttonProps?.onPointerDown?.(event);
      }}
      onPointerUp={(event) => {
        handlers.onPointerUp();
        buttonProps?.onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        handlers.onPointerCancel();
        buttonProps?.onPointerCancel?.(event);
      }}
      onPointerEnter={(event) => {
        handlers.onPointerEnter();
        buttonProps?.onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        handlers.onPointerLeave();
        buttonProps?.onPointerLeave?.(event);
      }}
      onFocus={(event) => {
        handlers.onFocus(event);
        buttonProps?.onFocus?.(event);
      }}
      onBlur={(event) => {
        handlers.onBlur();
        buttonProps?.onBlur?.(event);
      }}
      onKeyDown={buttonProps?.onKeyDown}
      className={domClassName(hostStyle)}
      style={domStyle([
        styles.row,
        hostStyle,
        /* Resting rows paint transparent unless the host supplies a
           background variable, so a host can still mark a row as the
           implied current place (new chat on the empty home). */
        {
          backgroundColor: backgroundVar ? `var(${backgroundVar}, ${statePaint})` : statePaint,
        },
        {
          transitionProperty: 'background-color',
          transitionDuration: `${uiMotion.fast}ms`,
        },
      ])}
    >
      <div aria-hidden style={domStyle([styles.glyph])} {...dataAttributes({ part: 'nav-glyph' })}>
        {/* Quiet at rest, ink on the current row or while it is being
            pressed/hovered: the reference sidebar keeps glyphs one step
            lighter than labels so the list reads as one calm column. */}
        <UiIcon
          name={icon}
          size={20}
          color={active || hovered || focused || menu?.expanded ? colors.ink : colors.inkSecondary}
        />
      </div>
      <div style={domStyle([styles.labelWrap])} {...dataAttributes({ part: 'nav-label' })}>
        <UiText
          variant="bodySm"
          numberOfLines={1}
          {...dataAttributes({ i18nKey })}
          style={[{ fontWeight: active ? '500' : '400', flexShrink: 1 }, labelStyle as UiTextStyle]}
        >
          {label}
        </UiText>
        {badge ? (
          <span
            aria-hidden
            {...dataAttributes({ i18nKey: badgeI18nKey })}
            className={domClassName(badgeStyle)}
            style={domStyle([
              styles.badge,
              {
                fontFamily,
                fontSize: Math.round(10 * typeScale * 10) / 10,
                lineHeight: '14px',
                fontWeight: '600',
                color: colors.inkTertiary,
                borderColor: colors.hairlineStrong,
              },
              badgeStyle,
              clamp(1),
            ])}
          >
            {badge}
          </span>
        ) : null}
        {trailing ? (
          <span
            aria-hidden
            style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center' }}
            {...dataAttributes({ part: 'nav-trailing' })}
          >
            {trailing}
          </span>
        ) : null}
      </div>
    </button>
  );
}

/* ── Section header ──────────────────────────────────────────────────── */

export function SidebarSectionLabel({
  children,
  i18nKey,
  hostStyle,
}: Readonly<{ children: ReactNode; i18nKey?: string; hostStyle?: unknown }>) {
  return (
    <div
      className={domClassName(hostStyle)}
      style={{
        flex: 1,
        minWidth: 0,
        fontSize: 'var(--ui-font-size-xs)',
        lineHeight: '16px',
        fontWeight: '500',
        letterSpacing: 0,
        textTransform: 'none',
        color: 'var(--ui-text-tertiary)',
      }}
      {...dataAttributes({ part: 'sidebar-section-label', i18nKey })}
    >
      {children}
    </div>
  );
}
