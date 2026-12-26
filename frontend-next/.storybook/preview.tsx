import type { Preview } from '@storybook/react-vite';
import { useLayoutEffect, type ReactNode } from 'react';
import '../app/heroui.css';
import '../app/heroui-controls.css';
import '../app/theme.css';
import '../app/styles.css';

function ThemeFrame({ children, mode }: { children: ReactNode; mode: 'light' | 'dark' }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = mode;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [mode]);
  return <>{children}</>;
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
