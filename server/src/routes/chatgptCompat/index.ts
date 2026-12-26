/**
 * ChatGPT-protocol compatibility layer — native module.
 *
 * Serves the ChatGPT Android private API surface (/backend-api/*, the
 * first-party auth wizard, sentinel/conduit tokens, celsius WebSocket) so the
 * reconstructed ChatGPT client can run against this Socrates server with no
 * separate shim process. Ported from the Python reference implementation
 * (ChatGPT-Android-Re/shim/server.py); the protocol contract and empirical
 * findings are documented in docs/BACKEND_ALIGNMENT.md of that repo.
 *
 * The module is opt-in: CHATGPT_COMPAT=1 plus cert/key paths. It runs its
 * own TLS listener (default 8443) with a dedicated Express instance, because
 * the compat surface must not inherit the main application's auth/CORS/
 * rate-limit middleware — the ChatGPT client carries its own token shapes.
 *
 * SECURITY: preview-grade. The wizard does not verify OTPs; inference rides
 * the operator-funded built-in provider. Expose only in controlled
 * environments.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response, type Router } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  handleAuthorize,
  handleAuthorizeNext,
  handlePhoneCodes,
  handlePrepare,
  handleSentinel,
  scCookie,
} from './wizard.js';
import { handleConversationInit, handleConversationSend } from './conversation.js';
import { COMPAT_USER_ID, mintJwt, nowSeconds, uuidHex } from './tokens.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(moduleDir, 'fixtures');

function fixture(name: string) {
  return (_req: Request, res: Response): void => {
    try {
      const body = readFileSync(path.join(fixtureDir, name), 'utf8');
      res.type('application/json').send(body);
    } catch {
      res.json({});
    }
  };
}

function celsiusWsTicket(_req: Request, res: Response): void {
  res.json({
    websocket_url: `wss://10.0.2.2:8443/p2/ws/user/${COMPAT_USER_ID}?verify=compat`,
  });
}

function heartbeat(_req: Request, res: Response): void {
  res.json({ status: 'OK' });
}

function appSupport(_req: Request, res: Response): void {
  res.set('Set-Cookie', scCookie());
  res.json({
    status: 'supported',
    deprecation_datetime: null,
    message: null,
    button_url: null,
    button_title: null,
  });
}

function greeting(_req: Request, res: Response): void {
  res.json({ greeting: '欢迎使用 Socrates', location: null });
}

function systemHints(_req: Request, res: Response): void {
  res.json({ system_hints: [] });
}

function switchWorkspace(_req: Request, res: Response): void {
  const t = nowSeconds();
  res.json({
    access_token: mintJwt({ scope: 'compat', iat: t, exp: t + 3600 }),
    expires_in: 3600,
    refresh_token: `rt.ws.${uuidHex()}`,
    scope: 'compat',
    token_type: 'Bearer',
  });
}

export function buildCompatRouter(): Router {
  const router = express.Router();

  router.get('/api/accounts/phone-country-codes/supported', handlePhoneCodes);
  router.get('/api/accounts/authorize', handleAuthorize);
  router.post('/api/first_party_authorize/next', handleAuthorizeNext);

  router.get('/backend-api/me', fixture('me.json'));
  router.get('/api/me', fixture('me.json'));
  router.get('/backend-api/accounts/check/v4-2023-04-27', fixture('accounts_check.json'));
  router.post('/backend-api/accounts/switch-workspace-token', switchWorkspace);
  router.get('/backend-api/models', fixture('models.json'));
  router.get('/backend-anon/models', fixture('anon_models.json'));
  router.get('/backend-api/conversations', fixture('conversations.json'));
  router.get('/backend-api/memories', fixture('memories.json'));
  router.get('/backend-api/locked_chats/status', fixture('locked_chats.json'));
  router.get('/backend-api/dictation/custom_dictionary', fixture('custom_dictionary.json'));
  router.get('/backend-api/gizmos/snorlax/sidebar', fixture('gizmos_sidebar.json'));
  router.get('/backend-api/settings/user', fixture('settings_user.json'));
  router.get('/backend-api/system_hints', systemHints);
  router.get('/backend-anon/system_hints', systemHints);
  router.get('/backend-anon/greeting', greeting);

  router.post('/backend-api/conversation/init', handleConversationInit);
  router.post('/backend-anon/conversation/init', handleConversationInit);
  router.post('/backend-api/f/conversation', handleConversationSend);
  router.post('/backend-anon/f/conversation', handleConversationSend);
  router.post('/backend-api/f/conversation/prepare', handlePrepare);
  router.post('/backend-anon/f/conversation/prepare', handlePrepare);
  router.post('/backend-api/sentinel/chat-requirements', handleSentinel);
  router.post('/backend-anon/sentinel/chat-requirements', handleSentinel);
  router.post('/backend-api/sentinel/heartbeat', heartbeat);

  router.get('/backend-api/celsius/ws/user', celsiusWsTicket);
  router.get('/public-api/mobile/server_status/v1', fixture('server_status.json'));
  router.get('/public-api/dynamic-delivery/config', fixture('dynamic_delivery.json'));
  router.get('/public-api/mobile/app_support_status/v1', appSupport);

  // Telemetry + unknown endpoints: acknowledge and move on.
  router.use((req: Request, res: Response) => {
    if (!req.path.startsWith('/ces/')) {
      console.log(`[chatgpt-compat] unhandled ${req.method} ${req.path}`);
    }
    res.json({ status: 'ok' });
  });
  return router;
}

interface CelsiusCommand {
  id?: number;
  command?: { type?: string; topic_id?: string };
}

function attachCelsiusWebSocket(wss: WebSocketServer): void {
  wss.on('connection', (socket: WebSocket, req) => {
    console.log('[chatgpt-compat] ws connected', req.url);
    socket.on('message', (raw) => {
      let cmds: CelsiusCommand[];
      try {
        const parsed = JSON.parse(raw.toString());
        cmds = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return;
      }
      const replies: unknown[] = [];
      for (const c of cmds) {
        const cid = c.id;
        const ct = c.command?.type;
        if (ct === 'connect') {
          replies.push({ id: cid, type: 'reply', reply: { type: 'connect', subscriptions: {} } });
        } else if (ct === 'subscribe') {
          replies.push({
            id: cid,
            type: 'reply',
            reply: { type: 'subscribe', topic_id: c.command?.topic_id, recovered: false },
          });
        } else {
          replies.push({ id: cid, type: 'reply', reply: { type: ct || 'unknown' } });
        }
      }
      if (replies.length) socket.send(JSON.stringify(replies));
    });
    // Pre-warm push, mirroring the captured real-server behavior.
    socket.send(
      JSON.stringify({
        type: 'dil-v2-prewarm',
        payload: { session_id: uuidHex() },
        metadata: null,
      }),
    );
  });
}

/**
 * Start the compat TLS listener. No-op unless CHATGPT_COMPAT=1.
 * Cert paths default to the same emulator-trusted PEM pair the Python shim
 * used; override with CHATGPT_COMPAT_CERT / CHATGPT_COMPAT_KEY.
 */
export function startChatGPTCompatServer(): void {
  if (process.env.CHATGPT_COMPAT !== '1') return;
  const certPath = process.env.CHATGPT_COMPAT_CERT || '/tmp/shim-cert.pem';
  const keyPath = process.env.CHATGPT_COMPAT_KEY || '/tmp/shim-key.pem';
  if (!existsSync(certPath) || !existsSync(keyPath)) {
    console.warn('[chatgpt-compat] enabled but cert/key missing — not listening');
    return;
  }
  const port = Number.parseInt(process.env.CHATGPT_COMPAT_PORT || '8443', 10);

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use((req, res, next) => {
    console.log(`[chatgpt-compat] --> ${req.method} ${req.path}`);
    next();
  });
  app.use(buildCompatRouter());

  const server = createHttpsServer(
    { cert: readFileSync(certPath), key: readFileSync(keyPath) },
    app,
  );
  // The app's ticket URL carries the user id as a path suffix; accept any.
  const wssUser = new WebSocketServer({ noServer: true });
  attachCelsiusWebSocket(wssUser);
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/p2/ws/user/')) {
      wssUser.handleUpgrade(req, socket, head, (ws) => {
        wssUser.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  server.on('connection', (sock) => sock.setNoDelay(true));
  server.listen(port, '0.0.0.0', () => {
    console.log(`[chatgpt-compat] listening on https://0.0.0.0:${port}`);
  });
}
