import type { ComponentPropsWithoutRef, ReactNode, Ref } from 'react';
import { t as translate } from '../../ui/legacyI18n.ts';
import { SidebarNavRow } from '@socrates/ui/shell';
import type { UiGlyphName, TextStyle } from '@socrates/ui/primitives';
import { webClass } from '../rn/webHost';
import { tooltipClass } from '../ui/Tooltip';
import { navButtonId, type NavButtonSpec } from './sidebarNav.items';

function i18n(key: string, fallback: string): string {
  const value = translate(key);
  return value !== key ? value : fallback;
}

/* The shared shell draws glyphs from the shared interface icon set. */
const GLYPHS: Record<NavButtonSpec['key'], UiGlyphName> = {
  new: 'compose',
  search: 'search',
  library: 'library',
  projects: 'folder',
  scheduled: 'clock',
  plugins: 'puzzle',
  images: 'image',
  assistants: 'assistant',
  sites: 'site',
  exam: 'exam',
  skills: 'skills',
  more: 'more',
} as Record<NavButtonSpec['key'], UiGlyphName>;

/* The label size is a CSS role so the phone drawer can take the reference's
   phone step (polish/mobile-sidebar.css sets --nav-label-size under
   768px); everywhere else it resolves to the shared 14px body-sm step. */
const LABEL_STYLE = {
  fontSize: 'var(--nav-label-size, var(--ui-font-size-sm))',
} as unknown as TextStyle;

/*
 * RN-7 — one primary destination, drawn by the shared RN shell row
 * (packages/ui/src/shell/Sidebar.tsx). `sidebar-nav-btn` / `active` stay as
 * class hooks: the shell CSS keys the collapsed rail, the phone drawer and
 * the per-destination order off them, and e2e reads `active` as the
 * selected-state marker.
 */
type SidebarNavButtonProps = {
  id?: string;
  item: NavButtonSpec;
  active: boolean;
  expanded?: boolean;
  trailing?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
} & Pick<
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

export function SidebarNavButton({
  id,
  item,
  active,
  expanded,
  trailing,
  ref,
  onClick,
  onMouseDown,
  onPointerEnter,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  onFocus,
  onBlur,
  onKeyDown,
  'aria-busy': ariaBusy,
  'aria-controls': ariaControls,
  'aria-expanded': ariaExpanded,
  'aria-haspopup': ariaHaspopup,
}: SidebarNavButtonProps) {
  const label = i18n(item.i18nKey, item.label);
  // The web renderer selects the lightweight Socrates chrome geometry.
  // The glyph stays 20px; the row owns the larger touch target.
  const glyph = GLYPHS[item.key] ?? 'compose';
  /* The primary action reads one weight step above the destinations, the
     way the reference's filled "New chat" does. */
  const labelStyle =
    item.key === 'new' && !active
      ? { ...LABEL_STYLE, fontWeight: 'var(--ui-font-weight-medium)' }
      : LABEL_STYLE;
  return (
    <SidebarNavRow
      id={id ?? navButtonId(item.key)}
      navKey={item.key}
      icon={glyph}
      label={label}
      i18nKey={item.i18nKey}
      variant={
        item.key === 'new' || item.key === 'search' || item.key === 'more'
          ? 'action'
          : 'destination'
      }
      active={active}
      trailing={trailing}
      menu={
        item.key === 'more'
          ? { expanded: Boolean(expanded), controls: 'moreNavPopover' }
          : undefined
      }
      ref={ref}
      buttonProps={{
        'aria-busy': ariaBusy,
        'aria-controls': ariaControls,
        'aria-expanded': ariaExpanded,
        'aria-haspopup': ariaHaspopup,
        onClick,
        // The loaded menu handles mouse activation on mousedown.
        onMouseDown,
        onPointerDown,
        onPointerUp,
        onPointerCancel,
        onPointerEnter,
        onPointerLeave,
        onFocus,
        onBlur,
        onKeyDown,
      }}
      backgroundVar="--sidebar-row-bg"
      hostStyle={webClass('sidebar-nav-btn', tooltipClass('right'), active && 'active')}
      labelStyle={labelStyle}
      onPress={onClick}
    />
  );
}
