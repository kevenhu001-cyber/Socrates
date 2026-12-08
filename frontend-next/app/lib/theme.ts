import { createTheme, type CSSVariablesResolver } from '@mantine/core';

/**
 * Typography, spacing and the light palette follow the vendored chat-demo
 * sample; the deep-black dark canvas and the flat 52px composer follow the
 * shipped `frontend/` contract. Neutral-bluish ladder, 14px UI type with 16px
 * message text, a 28px composer, 22px message bubbles and one blue brand
 * accent reserved for primary actions, links and the selected sidebar row.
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
    /* chat-demo column: 840px list minus 2 × 44px gutter = 752px of text. */
    '--sc-content-width': '47rem',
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
    /* Ladder: pure-white page → #f6 rail → #f2 composer → white float. */
    '--sc-rail': '#f6f6f6',
    '--sc-panel': '#ffffff',
    '--sc-float': '#ffffff',
    '--sc-line': 'rgb(0 0 0 / 8%)',
    '--sc-line-soft': 'rgb(0 0 0 / 5%)',
    '--sc-line-strong': 'rgb(0 0 0 / 16%)',
    '--sc-soft': '#f0f0f0',
    '--sc-active': 'rgb(0 0 0 / 6%)',
    '--sc-dimmed': '#5c5c5c',
    '--sc-faint': '#8a8a8a',
    '--sc-link': '#3956fe',
    '--sc-focus': '#3956fe',
    '--sc-brand': '#111111',
    '--sc-brand-fill': '#3956fe',
    '--sc-brand-hover': '#2f49e0',
    '--sc-brand-text': '#3956fe',
    '--sc-nav-hover': '#ededed',
    '--sc-nav-active': '#ededed',
    '--sc-nav-active-text': '#111111',
    '--sc-pill': '#ffffff',
    '--sc-pill-shadow': '0 1px 2px rgb(0 0 0 / 6%), 0 2px 6px rgb(0 0 0 / 4%)',
    '--sc-pill-shadow-hover': '0 2px 4px rgb(0 0 0 / 7%), 0 6px 14px rgb(0 0 0 / 6%)',
    '--sc-composer-bg': '#f2f2f2',
    '--sc-composer-line': 'rgb(0 0 0 / 6%)',
    '--sc-composer-shadow': '0 1px 2px rgb(0 0 0 / 5%), 0 8px 24px rgb(0 0 0 / 5%)',
    '--sc-composer-shadow-focus': '0 1px 2px rgb(0 0 0 / 6%), 0 10px 30px rgb(0 0 0 / 8%)',
    '--sc-placeholder': '#9b9b9b',
    '--sc-bubble': '#edf3fe',
    '--sc-code': '#e8e8e8',
    '--sc-shadow-float': '0 0 1px rgb(0 0 0 / 20%), 0 0 4px rgb(0 0 0 / 2%), 0 12px 32px rgb(0 0 0 / 8%)',
  },
  dark: {
    '--mantine-color-body': '#000000',
    '--mantine-color-text': '#f5f5f5',
    '--mantine-color-dimmed': '#b3b3b3',
    '--mantine-color-default-border': 'rgb(255 255 255 / 12%)',
    '--mantine-color-default-hover': 'rgb(255 255 255 / 8%)',
    /* Ladder: pure-black page → #0d rail → #1a composer → #222 float. */
    '--sc-rail': '#0d0d0d',
    '--sc-panel': '#1a1a1a',
    '--sc-float': '#222222',
    '--sc-line': 'rgb(255 255 255 / 10%)',
    '--sc-line-soft': 'rgb(255 255 255 / 7%)',
    '--sc-line-strong': 'rgb(255 255 255 / 20%)',
    '--sc-soft': '#1a1a1a',
    '--sc-active': 'rgb(255 255 255 / 10%)',
    '--sc-dimmed': '#b3b3b3',
    '--sc-faint': '#858585',
    '--sc-link': '#79b8ff',
    '--sc-focus': '#79b8ff',
    '--sc-brand': '#f5f5f5',
    '--sc-brand-fill': '#5686fe',
    '--sc-brand-hover': '#4a79f0',
    '--sc-brand-text': '#79b8ff',
    '--sc-nav-hover': '#161616',
    '--sc-nav-active': '#242424',
    '--sc-nav-active-text': '#ffffff',
    '--sc-pill': '#242424',
    '--sc-pill-shadow': 'inset 0 1px 1px rgb(255 255 255 / 8%), 0 2px 4px rgb(0 0 0 / 24%)',
    '--sc-pill-shadow-hover': 'inset 0 1px 1px rgb(255 255 255 / 10%), 0 2px 6px rgb(0 0 0 / 32%)',
    '--sc-composer-bg': '#1a1a1a',
    '--sc-composer-line': 'rgb(255 255 255 / 7%)',
    '--sc-composer-shadow': '0 1px 2px rgb(0 0 0 / 60%), 0 10px 28px rgb(0 0 0 / 45%)',
    '--sc-composer-shadow-focus': '0 1px 2px rgb(0 0 0 / 60%), 0 12px 34px rgb(0 0 0 / 55%)',
    '--sc-placeholder': '#8a8a8a',
    '--sc-bubble': '#262626',
    '--sc-code': '#222222',
    /* Dark elevated surfaces: Mantine reads dark-4 for borders and dark-6/7 for
       overlay bodies (Menu, Popover, Combobox). Pin them to the token scale so
       every floating layer shares one shade instead of drifting with the palette. */
    '--mantine-color-dark-4': 'rgb(255 255 255 / 20%)',
    '--mantine-color-dark-6': '#222222',
    '--mantine-color-dark-7': '#222222',
    '--sc-shadow-float': '0 8px 24px rgb(0 0 0 / 48%)',
  },
});
