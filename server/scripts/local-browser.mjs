// Loaded only by the loopback Vite stub. No production session, cookies or AI grants.
import { chromium } from 'playwright-core';
import { tsImport } from 'tsx/esm/api';
import { createBrowserProxy } from './browser-proxy.mjs';

const { handleBrowserCommand } = await tsImport('../src/routes/workspace/browserCommand.ts', import.meta.url);
const { resolveAndPin } = await tsImport('../src/lib/publicHttp.ts', import.meta.url);

async function launch() {
  const proxy = await createBrowserProxy(resolveAndPin);
  try {
    const browser = await chromium.launch(proxy.options);
    browser.once('disconnected', proxy.close);
    return browser;
  } catch (error) {
    proxy.close();
    throw error;
  }
}

export function localBrowser(body, res) {
  return handleBrowserCommand('local-preview', body, res, launch);
}
