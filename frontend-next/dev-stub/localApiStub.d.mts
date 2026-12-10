import type { Plugin } from 'vite';

export declare function createLocalApiStubPlugin(options?: {
  localAuthBypass?: boolean;
  forceAuthBypass?: boolean;
}): Plugin;
