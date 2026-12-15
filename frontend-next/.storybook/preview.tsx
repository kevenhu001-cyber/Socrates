import type { Preview } from '@storybook/react-vite';
import { MantineProvider } from '@mantine/core';
import { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
import { useLayoutEffect, type ReactNode } from 'react';
import { theme } from '../app/lib/theme';
import '@mantine/core/styles.css';
import '../app/sdk-ui.css';
import '../app/theme.css';
import '../app/styles.css';

function ThemeFrame({ children, mode }: { children: ReactNode; mode: 'light' | 'dark' }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = mode;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [mode]);
  return (
    <MantineProvider theme={theme} forceColorScheme={mode}>
      <AppsSDKUIProvider linkComponent="a">{children}</AppsSDKUIProvider>
    </MantineProvider>
  );
}

const preview: Preview = {
  parameters: { layout: 'padded' },
  globalTypes: {
    theme: {
      description: 'Production color scheme',
      toolbar: { icon: 'paintbrush', items: ['light', 'dark'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, context) => (
      <ThemeFrame mode={context.globals.theme === 'dark' ? 'dark' : 'light'}>
        <Story />
      </ThemeFrame>
    ),
  ],
};

export default preview;
