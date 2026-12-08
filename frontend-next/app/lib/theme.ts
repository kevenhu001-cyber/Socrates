import { createTheme, type CSSVariablesResolver } from '@mantine/core';

/**
 * Chat-first neutrals use surface contrast for hierarchy. Reserve hue for
 * linked text and meaning, and give primary controls one high-contrast fill.
 */
export const theme = createTheme({
  fontFamily: 'var(--sc-font-ui)',
  fontFamilyMonospace: 'Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
  defaultRadius: 'md',
  respectReducedMotion: true,
  radius: { xs: '6px', sm: '8px', md: '10px', lg: '14px', xl: '22px' },
  fontSizes: {
    xs: '0.75rem',
    sm: '0.8125rem',
    md: '0.9375rem',
    lg: '1.0625rem',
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
  primaryColor: 'graphite',
  primaryShade: { light: 9, dark: 3 },
  colors: {
    graphite: [
      '#f7f7f8', '#f0f0f2', '#e7e7ea', '#dbdbdf', '#c2c2c8',
      '#9b9ba2', '#77777f', '#5b5b63', '#3f3f46', '#17171a',
    ],
    dark: [
      '#f1f1f1', '#e0e0e0', '#b4b4b4', '#9e9e9e', '#8a8a8a',
      '#707070', '#595959', '#424242', '#2f2f2f', '#1f1f1f',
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
    '--sc-radius-composer': '26px',
    '--sc-radius-bubble': '22px',
    '--sc-content-width': '48rem',
    '--sc-view-gutter': 'clamp(1rem, 3.2vw, 1.5rem)',
    '--sc-topbar-height': '56px',
    '--sc-motion-fast': '140ms',
    '--sc-motion-standard': '220ms',
    '--sc-ease-out': 'cubic-bezier(.2, .8, .2, 1)',
    '--sc-ease-panel': 'cubic-bezier(.3, 0, .2, 1)',
  },
  light: {
    '--mantine-color-body': '#fcfcfc',
    '--mantine-color-text': '#0d0d0d',
    '--mantine-color-dimmed': '#5d5d5d',
    '--mantine-color-default-border': 'rgb(0 0 0 / 8%)',
    '--mantine-color-default-hover': 'rgb(0 0 0 / 4%)',
    '--sc-rail': '#fcfcfc',
    '--sc-panel': '#ffffff',
    '--sc-float': '#ffffff',
    '--sc-line': 'rgb(0 0 0 / 8%)',
    '--sc-soft': '#f4f4f4',
    '--sc-active': '#ececec',
    '--sc-link': '#2563eb',
    '--sc-dimmed': '#5d5d5d',
    '--sc-line-strong': 'rgb(0 0 0 / 16%)',
    '--sc-focus': '#656565',
    '--sc-composer-line': '#d7d7d7',
    '--sc-placeholder': '#757575',
    '--sc-shadow-composer': '0 1px 3px rgb(0 0 0 / 8%), 0 5px 18px rgb(0 0 0 / 4%)',
    '--sc-shadow-composer-focus': '0 1px 2px rgb(0 0 0 / 4%), 0 8px 28px rgb(0 0 0 / 9%)',
    '--sc-shadow-float': '0 4px 24px rgb(0 0 0 / 12%)',
  },
  dark: {
    '--mantine-color-body': '#212121',
    '--mantine-color-text': '#ececec',
    '--mantine-color-dimmed': '#b4b4b4',
    '--mantine-color-default-border': 'rgb(255 255 255 / 10%)',
    '--mantine-color-default-hover': 'rgb(255 255 255 / 6%)',
    '--sc-rail': '#171717',
    '--sc-panel': '#2f2f2f',
    '--sc-float': '#2f2f2f',
    '--sc-line': 'rgb(255 255 255 / 10%)',
    '--sc-soft': '#2f2f2f',
    '--sc-active': '#2f2f2f',
    '--sc-link': '#8ab4f8',
    '--sc-dimmed': '#b4b4b4',
    '--sc-line-strong': 'rgb(255 255 255 / 18%)',
    '--sc-focus': '#b4b4b4',
    /* Dark elevated surfaces: Mantine reads dark-4 for borders and dark-6/7 for
       overlay bodies (Menu, Popover, Combobox). Pin them to the token scale so
       every floating layer shares one shade instead of drifting with the palette. */
    '--mantine-color-dark-4': 'rgb(255 255 255 / 14%)',
    '--mantine-color-dark-6': '#2f2f2f',
    '--mantine-color-dark-7': '#2f2f2f',
    '--sc-shadow-composer': '0 1px 2px rgb(0 0 0 / 24%), 0 4px 16px rgb(0 0 0 / 20%)',
    '--sc-shadow-composer-focus': '0 1px 2px rgb(0 0 0 / 28%), 0 8px 28px rgb(0 0 0 / 32%)',
    '--sc-shadow-float': '0 8px 32px rgb(0 0 0 / 48%)',
  },
});
