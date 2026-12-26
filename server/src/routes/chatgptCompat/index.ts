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
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  handleAuthorize,
  handleAuthorizeNext,
  handlePhoneCodes,
  handlePrepare,
  handleSentinel,
  scCookieFor,
} from './wizard.js';
import { eq } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { users } from '../../db/schema/auth.js';
import { getActiveApiKey } from '../../services/core/apiKey.js';
import { compatUserIdFrom, handleConversationInit, handleConversationSend } from './conversation.js';
import { listConversations, loadConversation, userIdForScCookie } from './persistence.js';
import { COMPAT_USER_ID, mintJwt, nowSeconds, uuidHex } from './tokens.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
/* Fixture JSONs are static assets tsc does not emit into dist/. In the
   compiled runtime fall back to the source tree — the same convention
   lib/prompts.ts uses for repo-root prompt files. */
const SERVER_ROOT = path.resolve(moduleDir, '../../..');
const fixtureDir = existsSync(path.join(moduleDir, 'fixtures'))
  ? path.join(moduleDir, 'fixtures')
  : path.join(SERVER_ROOT, 'src/routes/chatgptCompat/fixtures');

function fixture(name: string) {
  return (_req: Request, res: Response): void => {
    try {
      const body = readFileSync(path.join(fixtureDir, name), 'utf8');
      res.json(JSON.parse(body));
    } catch {
      res.json({});
    }
  };
}

function celsiusWsTicket(req: Request, res: Response): void {
  const host = process.env.CHATGPT_COMPAT_WS_HOST || req.headers.host || '10.0.2.2:8443';
  res.json({
    websocket_url: `wss://${host}/p2/ws/user/${COMPAT_USER_ID}?verify=compat`,
  });
}

function heartbeat(_req: Request, res: Response): void {
  res.json({ status: 'OK' });
}

function appSupport(req: Request, res: Response): void {
  const sc = scCookieFor(req);
  if (sc) res.set('Set-Cookie', sc);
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


/** Models list stamped with the real provider's model name. */
async function handleModels(req: Request, res: Response): Promise<void> {
  try {
    const provider = await getActiveApiKey(null);
    if (provider?.model) {
      const raw = readFileSync(path.join(fixtureDir, 'models.json'), 'utf8');
      const body = JSON.parse(raw) as { models?: Array<{ slug?: string; title?: string; description?: string }> };
      const first = body.models?.[0];
      if (first) {
        first.title = provider.model;
        first.slug = provider.model;
        first.description = `Socrates backend model: ${provider.model}`;
      }
      res.json(body);
      return;
    }
  } catch (err) {
    console.warn('[chatgpt-compat] models provider lookup failed:', (err as Error).message);
  }
  fixture('models.json')(req, res);
}

/** /me shaped from the real Socrates user behind the bearer token. */
async function handleAccountsCheck(req: Request, res: Response): Promise<void> {
  const userId = compatUserIdFrom(req);
  try {
    const raw = readFileSync(path.join(fixtureDir, 'accounts_check.json'), 'utf8');
    const body = JSON.parse(raw) as Record<string, unknown>;
    const accounts = body.accounts as Record<string, Record<string, unknown>>;
    const firstKey = Object.keys(accounts).find((k) => k !== 'default') ?? Object.keys(accounts)[0];
    const entry = accounts[firstKey];
    for (const k of Object.keys(accounts)) delete accounts[k];
    if (userId && entry) {
      const inner = entry.account as Record<string, unknown> | undefined;
      if (inner) {
        inner.account_user_id = `user-${userId}__${firstKey}`;
        inner.account_owner_id = `user-${userId}`;
        inner.id = firstKey;
        inner.account_id = firstKey;
      }
      accounts[firstKey] = entry;
      body.account_ordering = [firstKey];
    } else if (entry) {
      accounts[firstKey] = entry;
    }
    res.json(body);
  } catch {
    fixture('accounts_check.json')(req, res);
  }
}

async function handleMe(req: Request, res: Response): Promise<void> {
  const userId = compatUserIdFrom(req);
  if (userId) {
    try {
      const db = getDb();
      const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      const u = rows[0];
      if (u) {
        const name = u.displayName || u.email.split('@')[0] || 'User';
        res.json({
          object: 'user',
          id: `user-${u.id}`,
          name,
          email: u.email,
          phone_number: null,
          picture: null,
          created: Math.floor((u.createdAt?.getTime() ?? Date.now()) / 1000),
          is_test_user: false,
          chatgpt_eval_data: null,
          ads_segment_id: 619,
          country: 'US',
          region: 'Oregon',
          region_code: 'OR',
          first_name: name,
          email_domain_type: 'gmail',
        });
        return;
      }
    } catch (err) {
      console.warn('[chatgpt-compat] me lookup failed:', (err as Error).message);
    }
  }
  fixture('me.json')(req, res);
}

async function handleListConversations(req: Request, res: Response): Promise<void> {
  const userId = compatUserIdFrom(req);
  console.log('[chatgpt-compat] conversations resolve: userId=%s cookie=%s auth=%s', userId ? userId.slice(0,8) : 'NULL', String(req.headers.cookie ?? '').slice(0, 80), String(req.headers.authorization ?? '').slice(0, 40));
  if (!userId) {
    fixture('conversations.json')(req, res);
    return;
  }
  res.json(await listConversations(userId));
}

async function handleGetConversation(req: Request, res: Response): Promise<void> {
  const userId = compatUserIdFrom(req);
  const convId = String(req.params.id ?? '');
  if (userId && convId) {
    const conv = await loadConversation(userId, convId);
    if (conv) {
      res.json(conv);
      return;
    }
  }
  res.status(404).json({ detail: 'Conversation not found' });
}

export function buildCompatRouter(): Router {
  const router = express.Router();

  router.get('/api/accounts/phone-country-codes/supported', handlePhoneCodes);
  router.get('/api/accounts/authorize', handleAuthorize);
  router.post('/api/first_party_authorize/next', handleAuthorizeNext);

  router.get('/backend-api/me', (req, res) => { void handleMe(req, res); });
  router.get('/api/me', fixture('me.json'));
  router.get('/backend-api/accounts/check/v4-2023-04-27', (req, res) => { void handleAccountsCheck(req, res); });
  router.post('/backend-api/accounts/switch-workspace-token', switchWorkspace);
  router.get('/backend-api/models', (req, res) => { void handleModels(req, res); });
  router.get('/backend-anon/models', fixture('anon_models.json'));
  router.get('/backend-api/conversations', (req, res) => { void handleListConversations(req, res); });

  router.post('/backend-api/conversation/gen_title/:id', async (req: Request, res: Response) => {
    try {
      const userId = compatUserIdFrom(req);
      const convId = String(req.params.id ?? '');
      if (userId && convId) {
        const { conversationTitleFor } = await import('./persistence.js');
        const title = await conversationTitleFor(userId, convId);
        if (title) {
          res.json({ title });
          return;
        }
      }
      res.json({ title: 'New chat' });
    } catch (err) {
      console.warn('[chatgpt-compat] gen_title failed:', (err as Error).message);
      res.json({ title: 'New chat' });
    }
  });
  router.get('/backend-api/conversation/:id', (req, res) => { void handleGetConversation(req, res); });
  router.get('/backend-api/memories', fixture('memories.json'));
  router.get('/backend-api/pins', (_req, res) => res.json([]));
  router.get('/backend-api/calpico/chatgpt/rooms', (_req, res) => res.json({ items: [] }));
  router.get('/backend-api/calpico/chatgpt/rooms/summary', (_req, res) => res.json({}));
  router.get('/backend-api/websites/access', (_req, res) => res.json({ allowed: false, enabled: true, requires_workspace_slug: false, custom_domains_enabled: false, workspace_slug: null, supports_editable_listing: false, websites: [], items: [] }));
  router.get('/backend-api/college-plan/availability', (_req, res) => res.json({ available: false }));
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

  // Debug: inject a celsius push — POST /debug/ws-push {type,payload,...}
  // Dev-only affordance: never registered in production mounts.
  if (process.env.CHATGPT_COMPAT_DEBUG === '1') {
  router.post('/debug/ws-push', (req: Request, res: Response) => {
    broadcastCelsius(req.body ?? {});
    res.json({ sent: true, sockets: liveSockets.size });
  });
  }

  // ---- Subpage endpoints: settings / plugins / explore / notifications ----
  router.get('/backend-api/user_system_messages', (req: Request, res: Response) => {
    res.json({
      enabled: true,
      about_user_message: '',
      about_model_message: '',
      name_user_message: '',
      role_user_message: '',
      traits_model_message: '',
      personality_type_selection: '',
      other_user_message: '',
      personality_traits: {},
      disabled_tools: [],
    });
  });
  router.post('/backend-api/user_system_messages', (req: Request, res: Response) => {
    res.json(req.body && typeof req.body === 'object' ? req.body : {});
  });
  router.get('/backend-api/ps/plugins/installed', (_req: Request, res: Response) => {
    res.json({ items: [], count: 0, offset: 0, limit: 250 });
  });
  router.get('/backend-api/ps/plugins/home', (_req: Request, res: Response) => {
    res.json({ sections: [], items: [], plugins: [], featured: [], categories: [] });
  });

  router.get('/backend-api/notifications/settings', (_req: Request, res: Response) => {
    res.json({ settings: [], channels: [], master_enabled: false, notifications_enabled: false, items: [] });
  });
  router.get('/backend-api/accounts/security_settings/info', (_req: Request, res: Response) => {
    res.json({ mfa_enabled: false, has_password: false, sessions: [], items: [] });
  });
  router.get('/backend-api/accounts/sessions', (_req: Request, res: Response) => {
    res.json({ sessions: [], items: [], total: 0 });
  });
  router.get('/backend-api/accounts/mfa_info', (_req: Request, res: Response) => {
    res.json({ mfa_enabled: false, methods: [] });
  });
  router.get('/backend-api/accounts/security/recommendations', (_req: Request, res: Response) => {
    res.json({ recommendations: [], items: [] });
  });
  router.get('/backend-api/wham/usage', (_req: Request, res: Response) => {
    res.json({ usage: [], items: [], rate_limits: [] });
  });
  router.get('/backend-api/wham/rate-limit-reset-credits', (_req: Request, res: Response) => {
    res.json({ credits: [], items: [] });
  });
  router.get('/backend-api/images/image-tags/self', (_req: Request, res: Response) => {
    res.json({ tags: [], items: [], photos: [], images: [] });
  });
  router.get('/backend-api/files/library/storage/usage', (_req: Request, res: Response) => {
    res.json({ usage_bytes: 0, total_bytes: 0, limit_bytes: 0, items: [] });
  });
  router.get('/backend-api/images/image-tags', (_req: Request, res: Response) => {
    res.json({ tags: [], items: [] });
  });
  router.get('/backend-api/settings/is_adult', (_req: Request, res: Response) => {
    res.json({ is_adult: true, age_is_known: true, has_verified_age_or_dob: false, enabled: true, requires_workspace_slug: false, custom_domains_enabled: false, workspace_slug: null, supports_editable_listing: false });
  });
  router.get('/backend-api/settings/voices', (_req: Request, res: Response) => {
    res.json({
      voices: [
        { voice: 'cove', name: 'Cove', preview_url: '' },
        { voice: 'spruce', name: 'Spruce', preview_url: '' },
        { voice: 'juniper', name: 'Juniper', preview_url: '' },
      ],
      default_voice: 'cove',
      selected: 'cove',
    });
  });
  router.get('/backend-api/trusted_contact/enabled', (_req: Request, res: Response) => {
    res.json({ enabled: false });
  });
  router.get('/backend-api/notifications/android/channels', (_req: Request, res: Response) => {
    res.json({ channels: [] });
  });
  router.post('/backend-api/notifications/subscription/register', (_req: Request, res: Response) => {
    res.json({ status: 'ok', token: '' });
  });
  router.get('/backend-api/conversation/nudges/active', (_req: Request, res: Response) => {
    res.json({ nudges: [] });
  });
  router.get('/backend-api/images/styles', (_req: Request, res: Response) => {
    res.json({ items: [] });
  });
  router.get('/backend-api/prompt_library/', (_req: Request, res: Response) => {
    res.json({ items: [], total: 0 });
  });
  router.get('/backend-api/gizmos/bootstrap', (_req: Request, res: Response) => {
    res.json({ gizmos: [], sots: [], tags: [], featured: [] });
  });
  router.get('/backend-api/conversations/:id', (req: Request, res: Response) => {
    void handleGetConversation(req, res);
  });
  router.get('/backend-api/connectors/directory/:id', (req: Request, res: Response) => {
    const cid = req.params.id;
    const connector = { id: cid, name: 'Connector', enabled: false, requires_workspace_slug: false, custom_domains_enabled: false, workspace_slug: null, supports_editable_listing: false };
    res.json(connector);
  });
  router.get('/backend-api/aip/connectors/:id/link', (req: Request, res: Response) => {
    const cid = req.params.id;
    res.json({ id: cid, name: 'Connector', url: null, linked: false, enabled: false, requires_workspace_slug: false, custom_domains_enabled: false, workspace_slug: null, supports_editable_listing: false });
  });

  router.get('/backend-api/personality_types', (_req: Request, res: Response) => {
    const personalities = [
      ['default', 'Default'], ['professional', 'Professional'], ['friendly', 'Friendly'],
      ['candid', 'Candid'], ['quirky', 'Quirky'], ['efficient', 'Efficient'],
      ['nerdy', 'Nerdy'], ['cynical', 'Cynical'],
    ] as const;
    res.json(personalities.map(([k, label]) => ({
      key: k,
      id: k,
      name: label,
      label,
      description: `${label} personality.`,
      selected: k === 'default',
      enabled: true,
      requiresWorkspaceSlug: false,
      ageIsKnown: true,
      hasVerifiedAgeOrDob: false,
    })));
  });
  router.get('/backend-api/personality_trait_types', (_req: Request, res: Response) => {
    const lvl = [
      { key: 'less', label: 'Less', optionLabel: 'Less', option_label: 'Less' },
      { key: 'default', label: 'Default', optionLabel: 'Default', option_label: 'Default' },
      { key: 'more', label: 'More', optionLabel: 'More', option_label: 'More' },
    ];
    const traits = [
      ['warm', 'Warm'], ['enthusiastic', 'Enthusiastic'],
      ['headers_and_lists', 'Headers & Lists'], ['emoji', 'Emoji'],
    ] as const;
    const traitItems = traits.map(([k, label]) => ({
      key: k,
      id: k,
      name: label,
      label,
      description: `${label} trait.`,
      enabled: true,
      requiresWorkspaceSlug: false,
      ageIsKnown: true,
      hasVerifiedAgeOrDob: false,
      levels: lvl,
    }));
    res.json({ trait_types: traitItems, traitTypes: traitItems });
  });
  router.get('/backend-api/settings/user', (_req: Request, res: Response) => {
    res.json({
      settings: {
        m3m: false,
        sunshine: true,
        moonshine: true,
        memory_in_search: true,
        amphora_locks: {},
      },
    });
  });
  router.patch('/backend-api/user_system_messages', (req: Request, res: Response) => {
    res.json({ status: 'ok', ...(req.body && typeof req.body === 'object' ? req.body : {}) });
  });
  router.patch('/backend-api/settings/account_user_setting', (_req: Request, res: Response) => {
    res.json({ status: 'ok', updated: true });
  });
  router.get('/backend-api/apps/directory/installed', (_req: Request, res: Response) => {
    res.json({ items: [] });
  });
  router.get('/backend-api/saved-credentials', (_req: Request, res: Response) => {
    res.json({ items: [], credentials: [] });
  });
  router.get('/backend-api/compliance', (_req: Request, res: Response) => {
    res.json({ compliance: null, is_compliant: true, enabled: true, requires_workspace_slug: false, custom_domains_enabled: false, workspace_slug: null, supports_editable_listing: false });
  });
  router.get('/backend-api/amphora/notifications', (_req: Request, res: Response) => {
    res.json({ items: [], notifications: [] });
  });
  router.get('/backend-api/aip/first-party/eligibility', (_req: Request, res: Response) => {
    res.json({ eligible: true });
  });
  router.get('/backend-api/backend-api/beacons_v2', (_req: Request, res: Response) => {
    res.json({ beacons: [], items: [] });
  });
  router.get('/backend-api/beacons_v2', (_req: Request, res: Response) => {
    res.json({ beacons: [], items: [] });
  });
  router.get('/backend-api/memories/about_you/summary/stream', (_req: Request, res: Response) => {
    res.json({
      enabled: true, about_user_message: '', about_model_message: '', name_user_message: '',
      role_user_message: '', traits_model_message: '', personality_type_selection: '', other_user_message: '',
      disabled_tools: [], personality_traits: {}, is_empty: true, checksum: '',
    });
  });
  router.get('/backend-api/memories', (_req: Request, res: Response) => {
    res.json({ items: [], memories: [], total: 0 });
  });
  router.post('/backend-api/memories/about_you/regenerate', (_req: Request, res: Response) => {
    res.json({ status: 'ok', enabled: true, aboutUserMessage: '', aboutModelMessage: '', nameUserMessage: '', roleUserMessage: '', traitsModelMessage: '', personalityTypeSelection: '', otherUserMessage: '', requiresWorkspaceSlug: false, token: '' });
  });

  router.get('/backend-api/memories/about_you/summary/checksum', (_req: Request, res: Response) => {
    res.json({ checksum: '', is_empty: true, enabled: true, about_user_message: '', about_model_message: '', name_user_message: '', role_user_message: '', traits_model_message: '', personality_type_selection: '', other_user_message: '' });
  });
  router.get('/backend-api/memories/about_you/selection_correction_actions', (_req: Request, res: Response) => {
    res.json({ selection_actions: [], items: [], actions: [], corrections: [] });
  });

  router.post('/backend-api/memories/about_you/summary/stream', (_req: Request, res: Response) => {
    res.json({
      enabled: true, about_user_message: '', about_model_message: '', name_user_message: '',
      role_user_message: '', traits_model_message: '', personality_type_selection: '', other_user_message: '',
      disabled_tools: [], personality_traits: {}, is_empty: true, checksum: '',
    });
  });
  router.post('/backend-api/aip/connectors/links/list_accessible', (_req: Request, res: Response) => {
    res.json({ items: [], links: [] });
  });
  router.post('/backend-api/personality_settings_impression', (_req: Request, res: Response) => {
    res.json({ status: 'ok', enabled: true, aboutUserMessage: '', aboutModelMessage: '', nameUserMessage: '', roleUserMessage: '', traitsModelMessage: '', personalityTypeSelection: '', otherUserMessage: '', requiresWorkspaceSlug: false, token: '' });
  });
  router.post('/backend-api/personality_settings', (_req: Request, res: Response) => {
    res.json({ status: 'ok', enabled: true, aboutUserMessage: '', aboutModelMessage: '', nameUserMessage: '', roleUserMessage: '', traitsModelMessage: '', personalityTypeSelection: '', otherUserMessage: '', requiresWorkspaceSlug: false, token: '' });
  });

  // Telemetry + unknown endpoints: acknowledge and move on. Non-compat
  // namespaces pass through: in the production topology this router is
  // mounted on the main app, whose own routes must not be swallowed.
  const COMPAT_PREFIXES = ['/backend-api', '/backend-anon', '/public-api', '/ces', '/p2', '/oauth', '/auth', '/v1', '/profile', '/connection_id', '/mfa', '/api/accounts'];
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (!COMPAT_PREFIXES.some((p) => req.path === p || req.path.startsWith(p + '/') || req.path.startsWith(p))) {
      return next();
    }
    if (!req.path.startsWith('/ces/')) {
      console.log(`[chatgpt-compat] unhandled ${req.method} ${req.path}`);
    }
    res.json({
      status: 'ok',
      token: '',
      id: '',
      name: '',
      enabled: true,
      requires_workspace_slug: false,
      about_user_message: '',
      about_model_message: '',
      name_user_message: '',
      role_user_message: '',
      traits_model_message: '',
      personality_type_selection: '',
      other_user_message: '',
      disabled_tools: [],
      personality_traits: {},
      ageIsKnown: true,
      hasVerifiedAgeOrDob: false,
      isEmpty: true,
      is_empty: true,
      checksum: '',
      items: [],
      memories: [],
      channels: [],
      nudges: [],
      rooms: [],
      links: [],
      features: [],
      settings: {},
    });
  });
  return router;
}

interface CelsiusCommand {
  id?: number;
  command?: { type?: string; topic_id?: string };
}

const liveSockets = new Set<WebSocket>();

export function broadcastCelsius(payload: unknown): void {
  const data = JSON.stringify(payload);
  for (const sock of liveSockets) {
    try {
      sock.send(data);
    } catch {
      /* empty-catch: intentional — A disconnected socket must not stop delivery to the other subscribers. */
    }
  }
}

function attachCelsiusWebSocket(wss: WebSocketServer): void {
  wss.on('connection', (socket: WebSocket, req) => {
    liveSockets.add(socket);
    socket.on('close', () => { liveSockets.delete(socket); console.log('[chatgpt-compat] ws closed, remaining:', liveSockets.size); });
    console.log('[chatgpt-compat] ws connected', req.url);
    socket.on('message', async (raw) => {
      let cmds: CelsiusCommand[];
      try {
        const parsed = JSON.parse(raw.toString());
        cmds = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return;
      }
      console.log('[chatgpt-compat] ws recv:', raw.toString().slice(0, 600));
      const replies: unknown[] = [];
      for (const c of cmds) {
        const cid = c.id;
        const ct = c.command?.type;
        if (ct === 'connect') {
          replies.push({ id: cid, type: 'reply', reply: { type: 'connect', subscriptions: {} } });
        } else if (ct === 'subscribe') {
          const replyObj: Record<string, unknown> = { type: 'subscribe', topic_id: c.command?.topic_id, recovered: false };
          if (c.command?.topic_id === 'conversations') {
            try {
              const cookieHeader = String(req.headers.cookie ?? '');
              const m = /oai-sc=compat-([0-9a-f-]+)/.exec(cookieHeader);
              const uid = m ? (userIdForScCookie(m[1]) ?? (m[1].length === 36 ? m[1] : null)) : null;
              if (uid) {
                const data = (await listConversations(uid)) as { items?: Array<Record<string, unknown>> };
                const catchups: unknown[] = [];
                for (const item of data.items ?? []) {
                  const isoCreate = new Date(Number(item.create_time ?? 0) * 1000).toISOString();
                  const isoUpdate = new Date(Number(item.update_time ?? 0) * 1000).toISOString();
                  const nativeConv = {
                    id: item.id,
                    remote_id: item.id,
                    creation_date: isoCreate,
                    modification_date: isoUpdate,
                    title: item.title,
                    default_model_slug: 'auto',
                  };
                  catchups.push({
                    type: 'message',
                    topic_id: 'conversations',
                    payload: {
                      type: 'conversation-created',
                      payload: { conversation_id: item.id, conversation: nativeConv },
                    },
                  });
                }
                if (catchups.length) (replyObj as { catchups?: unknown[] }).catchups = catchups;
                console.log('[chatgpt-compat] subscribe conversations: injecting', catchups.length, 'catchups');
              } else {
                console.log('[chatgpt-compat] subscribe conversations: no uid, cookie=', cookieHeader.slice(0, 90));
              }
            } catch (err) {
              console.warn('[chatgpt-compat] catchup injection failed:', (err as Error).message);
            }
          }
          replies.push({
            id: cid,
            type: 'reply',
            reply: replyObj,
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
 * Upgrade handler factory for mounting the celsius WebSocket on the main
 * HTTP server (production topology: compat endpoints behind the same
 * valid-TLS host). Returns a handler for server.on('upgrade').
 */
export function createCompatUpgradeHandler(): (
  req: import('node:http').IncomingMessage,
  socket: import('node:net').Socket,
  head: Buffer,
) => void {
  const wssUser = new WebSocketServer({ noServer: true });
  attachCelsiusWebSocket(wssUser);
  return (req, socket, head) => {
    if (req.url?.startsWith('/p2/ws/user/')) {
      wssUser.handleUpgrade(req, socket, head, (ws) => {
        wssUser.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  };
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
    console.log(`[chatgpt-compat] ${new Date().toISOString().slice(11,23)} --> ${req.method} ${req.originalUrl}`);
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const defaults: Record<string, unknown> = {
        enabled: true, requires_workspace_slug: false, custom_domains_enabled: false,
        supports_editable_listing: false, about_user_message: '', about_model_message: '',
        name_user_message: '', role_user_message: '', traits_model_message: '',
        personality_type_selection: '', other_user_message: '', disabled_tools: [],
        personality_traits: {}, token: '', id: '', name: '', selected: false, suggestions: [],
      };
      const enrich = (val: unknown, depth: number, parentKey?: string): void => {
        if (depth > 4 || !val || typeof val !== 'object') return;
        if (parentKey === 'personalityTraits' || parentKey === 'personality_traits') return;
        if (Array.isArray(val)) {
          for (const item of val) enrich(item, depth + 1, parentKey);
          return;
        }
        const obj = val as Record<string, unknown>;
        const existingEntries = Object.entries(obj);
        for (const [k, v] of Object.entries(defaults)) {
          if (false && !(k in obj)) {
            obj[k] = Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : v;
          }
        }
        for (const [k, v] of existingEntries) {
          if (v && typeof v === 'object') enrich(v, depth + 1, k);
        }
      };
      enrich(body, 0);
      return origJson(body);
    }) as typeof res.json;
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
