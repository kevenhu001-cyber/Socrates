import type { StorybookConfig } from '@storybook/react-vite';
import { resolve } from 'node:path';

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../design/**/*.stories.tsx', '../app/**/*.stories.tsx'],
  core: {
    builder: {
      name: '@storybook/builder-vite',
      options: { viteConfigPath: resolve(import.meta.dirname, 'vite.config.ts') },
    },
  },
};

export default config;
