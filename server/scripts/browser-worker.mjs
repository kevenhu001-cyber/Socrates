// Run on a dedicated, network-isolated worker. Only the API may reach this loopback port.
import { createServer } from 'node:http';
import { connect, isIP } from 'node:net';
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
const proxy = createServer((_, response) => response.writeHead(403).end());
proxy.on('connect', async (request, socket, head) => {
  socket.on('error', () => socket.destroy());
  try {
    const match = /^([a-z0-9.-]+):443$/i.exec(request.url ?? '');
    if (!match || isIP(match[1])) return socket.destroy();
    const records = await resolveAndPin(match[1]);
    const address = records.find((r) => r.family === 4)?.address;
    if (!address || socket.destroyed) return socket.destroy();
    const upstream = connect({ host: address, port: 443 });
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
    upstream.on('close', () => socket.destroy());
    upstream.setTimeout(30000, () => upstream.destroy());
    upstream.once('connect', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
  } catch {
    socket.destroy();
  }
});
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
try {
  const worker = await chromium.launchServer({
    host: endpoint.hostname,
    port: Number(endpoint.port),
    wsPath: endpoint.pathname,
    headless: true,
    chromiumSandbox: true,
    proxy: { server: 'http://127.0.0.1:' + proxy.address().port },
    args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  });
  worker.once('close', () => proxy.close());
  console.log('Chromium worker ready');
} catch {
  proxy.close();
  throw new Error(
    'Could not launch sandboxed Chromium. Check the browser installation and worker port.',
  );
}
