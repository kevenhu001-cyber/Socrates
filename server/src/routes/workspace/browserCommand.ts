import type { ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import {
  BrowserError,
  close,
  commandSchema,
  lookup,
  start,
} from '../../services/browser/session.js';

export async function handleBrowserCommand(
  owner: string,
  body: unknown,
  res: ServerResponse,
  connect?: Parameters<typeof start>[2],
  getPrompt?: () => Promise<string | null | undefined>,
) {
  function json(value: unknown, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(value));
  }
  res.setHeader('Cache-Control', 'no-store, no-transform');
  const result = commandSchema.safeParse(body);
  if (!result.success) return json({ code: 'BAD_COMMAND' }, 400);
  const cmd = result.data;
  try {
    if (cmd.op === 'start') {
      const session = await start(owner, cmd.url, connect);
      if (res.destroyed) return void close(session);
      return json({ id: session.id, revision: session.revision });
    }
    const session = lookup(owner, cmd.id);
    if (cmd.op === 'close') {
      await close(session);
      return json({ ok: true });
    }
    if (cmd.op === 'stream') {
      if (session.streaming) throw new BrowserError(409, 'BUSY');
      session.streaming = true;
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.flushHeaders();
      try {
        let missed = 0;
        while (!res.destroyed && !session.page.isClosed()) {
          const size = session.page.viewportSize();
          // A navigation can replace the document while Chromium is capturing it.
          // Skip interrupted frames without dropping the tab or the history stack.
          const image = await session.page
            .screenshot({ type: 'jpeg', quality: 78, timeout: 4500 })
            .catch(() => undefined);
          if (!image) {
            if (++missed >= 4) break;
            await delay(150);
            continue;
          }
          missed = 0;
          const address = new URL(session.page.url());
          const current = session.page.viewportSize();
          if (size?.width !== current?.width || size?.height !== current?.height) continue;
          const frame = {
            ...size,
            image: image.toString('base64'),
            url: address.origin + address.pathname,
          };
          if (!res.write(JSON.stringify(frame) + '\n')) {
            while (res.writableNeedDrain && !res.destroyed) await delay(60);
          }
          await delay(200);
        }
      } finally {
        session.streaming = false;
        if (!session.page.isClosed()) await close(session);
        res.end();
      }
      return;
    }
    if (cmd.op === 'grant') {
      const prompt = await getPrompt?.();
      if (!prompt || !session.streaming) throw new BrowserError(409, 'NOT_READY');
      return json({ ...(await session.run(cmd)), prompt });
    }
    return json(await session.run(cmd));
  } catch (error) {
    if (res.headersSent) return res.end();
    // Playwright errors can include page contents, entered text and the worker URL.
    const failure = error instanceof BrowserError ? error : new BrowserError(502, 'ACTION_FAILED');
    return json({ code: failure.code }, failure.status);
  }
}
