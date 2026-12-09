import { createTheme, type CSSVariablesResolver } from '@mantine/core';

/**
 * Typography, spacing and the light palette follow the vendored chat-demo
 * sample; the flat 52px composer follows the shipped `frontend/` contract.
 * The dark ladder follows the ChatGPT reference hierarchy: a #212121 canvas
 * with the sidebar one step darker (#171717) and raised surfaces (composer,
 * menus, panels) one step above at #2f2f2f. Neutral-bluish ladder, 14px UI
 * type with 16px message text, a 28px composer, 22px message bubbles and one
 * blue brand accent reserved for primary actions, links and the selected
 * sidebar row.
 */
export const theme = createTheme({
  fontFamily: 'var(--sc-font-ui)',
  fontFamilyMonospace: 'Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
  defaultRadius: 'md',
  respectReducedMotion: true,
  radius: { xs: '6px', sm: '8px', md: '12px', lg: '16px', xl: '22px' },
  fontSizes: {
    xs: '0.75rem',
    sm: '0.8125rem',
    md: '0.875rem',
    lg: '1rem',
    xl: '1.25rem',
  },
  headings: {
    fontWeight: '600',
    sizes: {
      h1: { fontSize: '1.75rem', lineHeight: '1.2' },
      h2: { fontSize: '1.375rem', lineHeight: '1.3' },
      h3: { fontSize: '1.125rem', lineHeight: '1.4' },
      h4: { fontSize: '1rem', lineHeight: '1.45' },
    },
  },
  primaryColor: 'brand',
  primaryShade: { light: 5, dark: 4 },
  colors: {
    // chat-demo blue: 50 → 900, brand fill at 500 (light) and 450 (dark).
    brand: [
      '#edf3fe', '#e4edfd', '#d3e2ff', '#b7c8fe', '#5686fe',
      '#3956fe', '#4868b2', '#3d59a1', '#34415b', '#283142',
    ],
    // Neutral ramp, light mode: pure white → ink.
    graphite: [
      '#ffffff', '#f7f7f7', '#f0f0f0', '#e8e8e8', '#e0e0e0',
      '#c9c9c9', '#a8a8a8', '#8a8a8a', '#5c5c5c', '#111111',
    ],
    // Neutral ramp, dark mode: light ink → pure black.
    dark: [
      '#f5f5f5', '#cfcfcf', '#a8a8a8', '#8a8a8a', '#444444',
      '#333333', '#262626', '#1a1a1a', '#0d0d0d', '#000000',
    ],
  },
  components: {
    Modal: {
      defaultProps: { radius: 'lg', transitionProps: { transition: 'pop', duration: 180 } },
      styles: {
        content: { backgroundColor: 'var(--sc-float)', boxShadow: 'var(--sc-shadow-float)' },
        header: { backgroundColor: 'var(--sc-float)' },
      },
    },
  },
});

export const themeVariables: CSSVariablesResolver = () => ({
  variables: {
    '--sc-radius-composer': '28px',
    '--sc-radius-bubble': '22px',
    /* Reference column: a 48rem (768px) measure shared by transcript and
       composer, matching the vendored sample and the design notes. */
    '--sc-content-width': '48rem',
    '--sc-view-gutter': 'clamp(1rem, 3.2vw, 1.5rem)',
    '--sc-topbar-height': '60px',
    '--sc-motion-fast': '140ms',
    '--sc-motion-standard': '220ms',
    '--sc-ease-out': 'cubic-bezier(.4, 0, .2, 1)',
    '--sc-ease-panel': 'cubic-bezier(.4, 0, .2, 1)',
  },
  light: {
    '--mantine-color-body': '#ffffff',
    '--mantine-color-text': '#111111',
    '--mantine-color-dimmed': '#5c5c5c',
    '--mantine-color-default-border': 'rgb(0 0 0 / 10%)',
    '--mantine-color-default-hover': 'rgb(0 0 0 / 5%)',
    /* Light sidebar: #fafafa against a white page, one #e5e5e5 hairline, rows
       at 90% ink and labels at 50%. */
    '--sc-sidebar': '#f9f9f9',
    '--sc-sidebar-line': '#e5e5e5',
    '--sc-sidebar-fill': 'rgb(0 0 0 / 8%)',
    '--sc-sidebar-hover': 'rgb(0 0 0 / 5%)',
    '--sc-sidebar-muted': 'rgb(0 0 0 / 50%)',
    '--sc-nav-text': 'rgb(0 0 0 / 90%)',
    '--sc-rail': '#f3f3f3',
    '--sc-panel': '#ffffff',
    '--sc-float': '#ffffff',
    '--sc-line': 'rgb(0 0 0 / 8%)',
    '--sc-line-soft': 'rgb(0 0 0 / 5%)',
    '--sc-line-strong': 'rgb(0 0 0 / 16%)',
    '--sc-soft': '#f0f0f0',
    '--sc-active': 'rgb(0 0 0 / 6%)',
    '--sc-dimmed': '#5c5c5c',
    '--sc-faint': '#8f8f8f',
    '--sc-link': '#3956fe',
    '--sc-focus': '#3956fe',
    '--sc-brand': '#111111',
    '--sc-brand-fill': '#2c67c5',
    '--sc-brand-hover': '#2559b0',
    '--sc-brand-text': '#2c67c5',
    '--sc-nav-hover': '#ececec',
    '--sc-nav-active': '#e5e5e5',
    '--sc-nav-active-text': '#111111',
    '--sc-pill': '#ffffff',
    '--sc-pill-shadow': '0 1px 2px rgb(0 0 0 / 6%), 0 2px 6px rgb(0 0 0 / 4%)',
    '--sc-pill-shadow-hover': '0 2px 4px rgb(0 0 0 / 7%), 0 6px 14px rgb(0 0 0 / 6%)',
    '--sc-composer-bg': '#ffffff',
    /* The ChatGPT composer is a white pill with no border or shadow on a
       #fcfcfc canvas; the two-unit step is what draws its outline. */
    '--sc-canvas': '#fcfcfc',
    '--sc-composer-icon': '#8f8f8f',
    '--sc-placeholder': '#8f8f8f',
    '--sc-bubble': '#f3f3f3',
    '--sc-bubble-text': '#111111',
    '--sc-code': '#e8e8e8',
    '--sc-shadow-float': '0 8px 12px rgb(0 0 0 / 8%), 0 0 1px rgb(0 0 0 / 18%)',
  },
  dark: {
    '--mantine-color-body': '#212121',
    '--mantine-color-text': '#f5f5f5',
    '--mantine-color-dimmed': '#b3b3b3',
    '--mantine-color-default-border': 'rgb(255 255 255 / 12%)',
    '--mantine-color-default-hover': 'rgb(255 255 255 / 8%)',
    /* Reference hierarchy: the #212121 canvas carries the conversation, the
       #171717 sidebar sits one step darker, and raised surfaces (composer,
       floating layers, panels) sit one step above the canvas at #2f2f2f.
       Separation is by tone between sidebar/canvas and by step above the
       canvas for everything interactive. */
    '--sc-sidebar': '#171717',
    '--sc-sidebar-line': 'rgb(255 255 255 / 8%)',
    '--sc-sidebar-fill': 'rgb(255 255 255 / 8%)',
    '--sc-sidebar-hover': 'rgb(255 255 255 / 8%)',
    '--sc-sidebar-muted': '#b4b4b4',
    '--sc-nav-text': 'rgb(237 237 237 / 88%)',
    '--sc-rail': '#171717',
    '--sc-panel': '#2f2f2f',
    '--sc-float': '#2f2f2f',
    '--sc-line': 'rgb(255 255 255 / 10%)',
    '--sc-line-soft': 'rgb(255 255 255 / 7%)',
    '--sc-line-strong': 'rgb(255 255 255 / 20%)',
    '--sc-soft': '#2f2f2f',
    '--sc-active': 'rgb(255 255 255 / 10%)',
    '--sc-dimmed': '#b8b8b8',
    '--sc-faint': '#8f8f8f',
    '--sc-link': '#79b8ff',
    '--sc-focus': '#79b8ff',
    '--sc-brand': '#f5f5f5',
    '--sc-brand-fill': '#4baffb',
    '--sc-brand-hover': '#3ba3ea',
    '--sc-brand-text': '#79b8ff',
    '--sc-nav-hover': '#2a2a2a',
    '--sc-nav-active': '#303030',
    '--sc-nav-active-text': '#f2f2f2',
    '--sc-pill': '#2f2f2f',
    '--sc-pill-shadow': 'inset 0 1px 1px rgb(255 255 255 / 8%), 0 2px 4px rgb(0 0 0 / 24%)',
    '--sc-pill-shadow-hover': 'inset 0 1px 1px rgb(255 255 255 / 10%), 0 2px 6px rgb(0 0 0 / 32%)',
    '--sc-composer-bg': '#2f2f2f',
    '--sc-canvas': '#212121',
    '--sc-composer-icon': '#8a8a8a',
    '--sc-placeholder': '#8f8f8f',
    /* Neutral raised bubble, matching the reference's dark user bubble
       instead of a blue tint. */
    '--sc-bubble': '#2f2f2f',
    '--sc-bubble-text': '#f5f5f5',
    '--sc-code': '#2f2f2f',
    /* Dark elevated surfaces: Mantine reads dark-4 for borders and dark-6/7 for
       overlay bodies (Menu, Popover, Combobox). Pin them to the token scale so
       every floating layer shares one shade instead of drifting with the palette. */
    '--mantine-color-dark-4': 'rgb(255 255 255 / 20%)',
    '--mantine-color-dark-6': '#2f2f2f',
    '--mantine-color-dark-7': '#2f2f2f',
    '--sc-shadow-float': '0 12px 32px -4px rgb(0 0 0 / 48%), 0 4px 12px -2px rgb(0 0 0 / 24%)',
  },
});
