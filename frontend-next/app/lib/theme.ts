import {
  createTheme,
  defaultVariantColorsResolver,
  type MenuProps,
  type VariantColorsResolver,
} from '@mantine/core';

/* Mirrors the duration tiers in app/theme.css for Mantine transitions and for
   timers that unmount an element after its CSS exit has played. */
const duration = { micro: 100, fast: 150, base: 200, large: 300, editor: 300, slow: 420 } as const;
export const motion = {
  ...duration,
  overlay: duration.base,
  panel: duration.base,
  drawer: duration.large,
  dock: duration.slow,
} as const;

const primaryVariants: VariantColorsResolver = (input) => {
  const colors = defaultVariantColorsResolver(input);
  if ((input.color ?? input.theme.primaryColor) !== 'brand') return colors;

  if (input.variant === 'filled') {
    return {
      background: 'var(--sc-brand-fill)',
      hover: 'var(--sc-brand-hover)',
      color: 'var(--sc-on-action)',
      border: '1px solid transparent',
    };
  }

  if (input.variant === 'light' || input.variant === 'subtle' || input.variant === 'outline') {
    return {
      background: input.variant === 'light' ? 'var(--sc-soft)' : 'transparent',
      hover: 'var(--sc-active)',
      color: 'var(--sc-text)',
      border: input.variant === 'outline' ? '1px solid var(--sc-line)' : '1px solid transparent',
    };
  }

  return colors;
};

/* Menus and popovers grow from the edge nearest their trigger (the origin
   follows Floating UI's placement in styles.css); dialogs settle from below. */
const growTransition = {
  in: { opacity: 1, transform: 'scale(1)' },
  out: { opacity: 0, transform: 'scale(0.96)' },
  transitionProperty: 'opacity, transform',
};
const settleTransition = {
  in: { opacity: 1, transform: 'translateY(0) scale(1)' },
  out: { opacity: 0, transform: 'translateY(8px) scale(0.985)' },
  transitionProperty: 'opacity, transform',
};
const overlayTransition = {
  transition: growTransition,
  duration: motion.fast,
  exitDuration: motion.micro,
  timingFunction: 'var(--sc-ease-out)',
};
const surface = {
  backgroundColor: 'var(--sc-float)',
  borderColor: 'var(--sc-line)',
  boxShadow: 'var(--sc-shadow-float)',
};
const dropdownStyle = { dropdown: surface };

export const actionMenuSize: NonNullable<MenuProps['middlewares']>['size'] = {
  padding: 10,
  apply: ({ availableHeight, elements }) => {
    elements.floating.style.setProperty(
      '--sc-action-menu-room',
      `${Math.max(0, Math.floor(availableHeight))}px`,
    );
  },
};

export const theme = createTheme({
  fontFamily: 'var(--sc-font-ui)',
  fontFamilyMonospace: 'var(--sc-font-mono)',
  defaultRadius: 'sm',
  respectReducedMotion: true,
  /* Mantine's stock focus class draws a second rectangular outline outside
     the control. The global :focus-visible outline in styles.css is the
     single keyboard-focus baseline; component CSS may refine its shape. */
  focusClassName: 'mantine-focus-never',
  radius: {
    xs: '6px',
    sm: 'var(--sc-radius-control)',
    md: 'var(--sc-radius-panel)',
    lg: 'var(--sc-radius-menu)',
    xl: 'var(--sc-radius-pill)',
  },
  fontSizes: { xs: '0.75rem', sm: '0.8125rem', md: '0.875rem', lg: '1rem', xl: '1.25rem' },
  headings: {
    fontWeight: 'var(--sc-weight-bold)',
    sizes: {
      h1: { fontSize: '1.75rem', lineHeight: '1.2' },
      h2: { fontSize: '1.375rem', lineHeight: '1.3' },
      h3: { fontSize: '1.125rem', lineHeight: '1.4' },
      h4: { fontSize: '1rem', lineHeight: '1.45' },
    },
  },
  primaryColor: 'brand',
  colors: {
    brand: [
      'var(--sc-soft)',
      'var(--sc-soft)',
      'var(--sc-active)',
      'var(--sc-active)',
      'var(--sc-brand-hover)',
      'var(--sc-brand-fill)',
      'var(--sc-brand-fill)',
      'var(--sc-brand-hover)',
      'var(--sc-brand-fill)',
      'var(--sc-brand-text)',
    ],
  },
  variantColorResolver: primaryVariants,
  components: {
    Button: {
      defaultProps: { radius: 'xl' },
      styles: { root: { fontWeight: 'var(--sc-weight-medium)' } },
    },
    Input: { defaultProps: { radius: 'sm' } },
    Menu: {
      classNames: { dropdown: 'scActionMenu' },
      defaultProps: {
        radius: 'lg',
        shadow: 'none',
        transitionProps: overlayTransition,
        middlewares: { size: actionMenuSize },
      },
      styles: dropdownStyle,
    },
    Popover: {
      defaultProps: { radius: 'lg', shadow: 'none', transitionProps: overlayTransition },
      styles: dropdownStyle,
    },
    Combobox: { defaultProps: { radius: 'md' }, styles: dropdownStyle },
    Modal: {
      defaultProps: {
        centered: true,
        radius: 'var(--sc-radius-dialog)',
        padding: 'lg',
        transitionProps: {
          ...overlayTransition,
          transition: settleTransition,
          duration: motion.overlay,
        },
        closeButtonProps: { 'aria-label': 'Close' },
      },
      styles: {
        content: {
          backgroundColor: 'var(--sc-dialog)',
          boxShadow: 'var(--sc-shadow-dialog)',
          border: '1px solid var(--sc-line)',
        },
        header: { backgroundColor: 'var(--sc-dialog)', marginBottom: '1rem' },
        title: { fontSize: '1.125rem', fontWeight: 'var(--sc-weight-bold)' },
        overlay: { background: 'var(--sc-mask)' },
      },
    },
    Drawer: {
      defaultProps: {
        transitionProps: { duration: motion.drawer, timingFunction: 'var(--sc-ease-panel)' },
      },
      styles: {
        content: { backgroundColor: 'var(--sc-panel)' },
        header: { backgroundColor: 'var(--sc-panel)' },
      },
    },
    Radio: { defaultProps: { iconColor: 'var(--sc-on-action)' } },
    Checkbox: { defaultProps: { iconColor: 'var(--sc-on-action)' } },
    Skeleton: { classNames: { root: 'scSkeleton' } },
    Switch: { defaultProps: { color: 'var(--sc-accent)' } },
    Tooltip: {
      defaultProps: {
        openDelay: 400,
        radius: 'sm',
        transitionProps: { ...overlayTransition, transition: 'fade' as const },
      },
    },
  },
});
