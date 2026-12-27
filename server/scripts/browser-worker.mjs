// Run on a dedicated, network-isolated worker. Only the API may reach this loopback port.
import { createBrowserProxy } from './browser-proxy.mjs';
import { chromium } from 'playwright-core';
import { resolveAndPin } from '../src/lib/publicHttp.js';

const endpoint = new URL(process.env.SOCRATES_BROWSER_WS || 'ws://127.0.0.1/');
if (
  endpoint.hostname !== '127.0.0.1' ||
  endpoint.protocol !== 'ws:' ||
  !endpoint.port ||
  !/^\/[a-z0-9_-]{32,128}$/i.test(endpoint.pathname)
) {
  throw new Error(
    'Set SOCRATES_BROWSER_WS to a loopback WS URL with a random path of at least 32 characters.',
  );
}
const proxy = await createBrowserProxy(resolveAndPin);
try {
  const worker = await chromium.launchServer({
    host: endpoint.hostname,
    port: Number(endpoint.port),
    wsPath: endpoint.pathname,
    ...proxy.options,
  });
  worker.once('close', () => proxy.close());
  console.log('Chromium worker ready');
} catch {
  proxy.close();
  throw new Error(
    'Could not launch sandboxed Chromium. Check the browser installation and worker port.',
  );
}
