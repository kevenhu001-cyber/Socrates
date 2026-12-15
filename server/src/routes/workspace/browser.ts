import { Router } from 'express';
import { setTimeout as delay } from 'node:timers/promises';
import { requireAuth } from '../../middleware/auth.js';
import { resourceScope } from '../../middleware/scopes.js';
import { getBrowserPrompt } from '../../lib/prompts.js';
import {
  BrowserError,
  close,
  commandSchema,
  lookup,
  start,
} from '../../services/browser/session.js';

const router = Router();

router.post('/', requireAuth, resourceScope('chat'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-transform');
  const result = commandSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ code: 'BAD_COMMAND' });
  const cmd = result.data;
  try {
    const owner = req.userId!;
    if (cmd.op === 'start') {
      const session = await start(owner, cmd.url);
      if (res.destroyed) return void close(session);
      return res.json({ id: session.id, revision: session.revision });
    }
    const session = lookup(owner, cmd.id);
    if (cmd.op === 'close') {
      await close(session);
      return res.json({ ok: true });
    }
    if (cmd.op === 'stream') {
      if (session.streaming) throw new BrowserError(409, 'BUSY');
      session.streaming = true;
      res.locals.timeoutMs = 0;
      res.setHeader('X-Accel-Buffering', 'no');
      res.type('application/x-ndjson');
      res.flushHeaders();
      try {
        while (!res.destroyed && !session.page.isClosed()) {
          const image = await session.page.screenshot({ type: 'jpeg', quality: 68, timeout: 4500 });
          const address = new URL(session.page.url());
          const frame = { image: image.toString('base64'), url: address.origin + address.pathname };
          if (!res.write(JSON.stringify(frame) + '\n')) {
            while (res.writableNeedDrain && !res.destroyed) await delay(60);
          }
          await delay(200);
        }
      } finally {
        session.streaming = false;
        session.take();
        res.end();
      }
      return;
    }
    if (cmd.op === 'grant') {
      const prompt = await getBrowserPrompt();
      if (!prompt || !session.streaming) throw new BrowserError(409, 'NOT_READY');
      return res.json({ ...(await session.run(cmd)), prompt });
    }
    return res.json(await session.run(cmd));
  } catch (error) {
    if (res.headersSent) return res.end();
    // Playwright errors can include page contents, entered text and the worker URL.
    const failure = error instanceof BrowserError ? error : new BrowserError(502, 'ACTION_FAILED');
    return res.status(failure.status).json({ code: failure.code });
  }
});

export default router;
