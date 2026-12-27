import { createServer } from 'node:http';
import { connect, isIP } from 'node:net';

export async function createBrowserProxy(resolveAndPin) {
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
  return {
    options: {
      headless: true,
      chromiumSandbox: true,
      proxy: { server: 'http://127.0.0.1:' + proxy.address().port, bypass: '<-loopback>' },
      args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    },
    close: () => proxy.close(),
  };
}
