import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type ElementHandle, type Page } from 'playwright-core';
import { z } from 'zod';
import { resolveAndPin } from '../../lib/publicHttp.js';

const viewport = { width: 960, height: 640 };
const id = z.uuid();
const short = z.string().min(1).max(2000);
const index = z.int().min(0).max(79);
export const commandSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('start'), url: short }),
  z.object({ op: z.enum(['close', 'take', 'stream']), id }),
  z.object({ op: z.literal('grant'), id, revision: z.int() }),
  z.object({ op: z.literal('observe'), id, lease: id }),
  z.object({
    op: z.literal('act'),
    id,
    lease: id,
    snapshot: id,
    index,
    action: z.enum(['click', 'fill', 'select']),
    value: short.optional(),
  }),
  z.object({
    op: z.literal('scroll'),
    id,
    lease: id.optional(),
    delta: z.int().min(-640).max(640),
  }),
  z.object({ op: z.literal('navigate'), id, url: short }),
  z.object({
    op: z.literal('resize'),
    id,
    width: z.int().min(320).max(1440),
    height: z.int().min(240).max(1080),
  }),
  z.object({
    op: z.literal('pointer'),
    id,
    x: z.number().min(0).lt(1440),
    y: z.number().min(0).lt(1080),
  }),
  z.object({ op: z.literal('type'), id, text: short }),
  z.object({
    op: z.literal('key'),
    id,
    key: z.enum(['Enter', 'Tab', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown',
      'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Delete', 'PageUp', 'PageDown', 'ControlOrMeta+a']),
  }),
  z.object({ op: z.enum(['back', 'forward', 'reload']), id }),
]);
type Command = z.infer<typeof commandSchema>;

export class BrowserError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function publicUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password) return url;
  } catch {
    /* empty-catch: intentional — reject malformed and non-HTTPS destinations alike. */
  }
  throw new BrowserError(400, 'HTTPS_REQUIRED');
}

// This function executes in the page. Never copy field values, cookies or page HTML.
function describe(node: unknown) {
  const el = node as {
    tagName: string;
    type?: string;
    name?: string;
    placeholder?: string;
    autocomplete?: string;
    disabled?: boolean;
    readOnly?: boolean;
    innerText?: string;
    labels?: ArrayLike<{ innerText: string }>;
    options?: ArrayLike<{ label: string }>;
    getAttribute(name: string): string | null;
    getBoundingClientRect(): { top: number; left: number; bottom: number; right: number };
  };
  const { innerWidth, innerHeight } = globalThis as unknown as {
    innerWidth: number;
    innerHeight: number;
  };
  const rect = el.getBoundingClientRect();
  if (el.disabled || rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth)
    return null;
  const tag = el.tagName.toLowerCase();
  const type = el.type || tag;
  const label = (
    el.getAttribute('aria-label') ||
    el.labels?.[0]?.innerText ||
    el.placeholder ||
    el.getAttribute('title') ||
    el.name ||
    (tag === 'button' || tag === 'a' ? el.innerText : '') ||
    ''
  )
    .trim()
    .slice(0, 140);
  if (
    /password|file|hidden/i.test(type) ||
    /password|cc-|one-time-code|密码|验证码|credit.card|cvv/i.test(
      [el.autocomplete, el.name, label].join(' '),
    )
  )
    return null;
  const editable =
    tag === 'textarea' ||
    (tag === 'input' && /^(text|search|email|url|tel|number|date|time)$/.test(type));
  const action = tag === 'select' ? 'select' : editable ? 'fill' : 'click';
  if (editable && el.readOnly) return null;
  return {
    label,
    type,
    action,
    x: (Math.max(rect.left, 0) + Math.min(rect.right, innerWidth)) / 2,
    y: (Math.max(rect.top, 0) + Math.min(rect.bottom, innerHeight)) / 2,
    options: el.options ? Array.from(el.options, (o) => o.label.slice(0, 80)).slice(0, 32) : [],
  };
}

interface Target {
  handle: ElementHandle;
  info: ReturnType<typeof describe>;
}

export class Session {
  readonly id = randomUUID();
  readonly started = Date.now();
  lastAction = Date.now();
  revision = 0;
  streaming = false;
  busy = false;
  private lease?: { id: string; controller: AbortController; origin: string };
  private targets: Target[] = [];
  private snapshot = '';

  constructor(
    readonly owner: string,
    readonly browser: Browser,
    readonly page: Page,
  ) {}

  private clearTargets() {
    this.snapshot = '';
    for (const target of this.targets) void target.handle.dispose().catch(() => undefined);
    this.targets = [];
  }

  take() {
    this.lease?.controller.abort();
    this.lease = undefined;
    this.clearTargets();
    return { revision: ++this.revision };
  }

  private check(key?: string) {
    if (key !== this.lease?.id) throw new BrowserError(409, 'CONTROL_CHANGED');
    if (this.lease && publicUrl(this.page.url()).origin !== this.lease.origin) {
      this.take();
      throw new BrowserError(409, 'ORIGIN_CHANGED');
    }
    return this.lease?.controller.signal;
  }

  async run(cmd: Command) {
    this.lastAction = Date.now();
    if (cmd.op === 'take') return this.take();
    if (this.busy) throw new BrowserError(409, 'BUSY');
    this.busy = true;
    try {
      const page = this.page;
      if (cmd.op === 'grant') {
        if (this.lease || cmd.revision !== this.revision)
          throw new BrowserError(409, 'CONTROL_CHANGED');
        this.lease = {
          id: randomUUID(),
          controller: new AbortController(),
          origin: publicUrl(page.url()).origin,
        };
        return { lease: this.lease.id };
      }
      const signal = this.check('lease' in cmd ? cmd.lease : undefined);
      switch (cmd.op) {
        case 'observe': {
          this.clearTargets();
          const handles = await page
            .locator(
              'a[href]:visible,button:visible,input:visible,textarea:visible,select:visible,[role=button]:visible',
            )
            .elementHandles();
          const keep = new Set<ElementHandle>();
          try {
            const items = await Promise.all(
              handles
                .slice(0, 160)
                .map(async (handle) => ({ handle, info: await handle.evaluate(describe) })),
            );
            this.check(cmd.lease);
            this.targets = items.filter((item) => item.info).slice(0, 80);
            for (const target of this.targets) keep.add(target.handle);
            this.snapshot = randomUUID();
            return {
              snapshot: this.snapshot,
              controls: this.targets.map(({ info }, index) => ({ index, ...info })),
            };
          } finally {
            for (const handle of handles)
              if (!keep.has(handle)) void handle.dispose().catch(() => undefined);
          }
        }
        case 'act': {
          const target = this.targets[cmd.index];
          if (
            cmd.snapshot !== this.snapshot ||
            !target?.info ||
            cmd.action !== target.info.action ||
            JSON.stringify(await target.handle.evaluate(describe)) !== JSON.stringify(target.info)
          ) {
            throw new BrowserError(409, 'PAGE_CHANGED');
          }
          this.check(cmd.lease);
          const options = { timeout: 2500, signal };
          if (cmd.action === 'click') await target.handle.click(options);
          else if (cmd.action === 'fill' && cmd.value) await target.handle.fill(cmd.value, options);
          else if (
            cmd.action === 'select' &&
            cmd.value &&
            target.info.options.includes(cmd.value)
          ) {
            await target.handle.selectOption({ label: cmd.value }, options);
          } else throw new BrowserError(400, 'INVALID_VALUE');
          this.clearTargets();
          break;
        }
        case 'resize':
          await page.setViewportSize({ width: cmd.width, height: cmd.height });
          break;
        case 'pointer':
          await page.mouse.click(cmd.x, cmd.y);
          break;
        case 'type':
          await page.keyboard.insertText(cmd.text);
          break;
        case 'key':
          await page.keyboard.press(cmd.key);
          break;
        case 'scroll':
          await page.mouse.wheel(0, cmd.delta);
          break;
        case 'back':
          await page.goBack({ waitUntil: 'commit' });
          break;
        case 'forward':
          await page.goForward({ waitUntil: 'commit' });
          break;
        case 'reload':
          await page.reload({ waitUntil: 'commit' });
          break;
        case 'navigate':
          await page.goto(publicUrl(cmd.url).href, { waitUntil: 'commit' });
          break;
        default:
          throw new BrowserError(400, 'BAD_COMMAND');
      }
      return { ok: true };
    } finally {
      this.busy = false;
    }
  }
}

const sessions = new Map<string, Session>();
const opening = new Set<string>();

export function lookup(owner: string, id: string) {
  const session = sessions.get(id);
  if (!session || session.owner !== owner) throw new BrowserError(404, 'SESSION_ENDED');
  return session;
}

export async function close(session: Session) {
  sessions.delete(session.id);
  session.take();
  await session.page
    .context()
    .close()
    .catch(() => undefined);
  await session.browser.close().catch(() => undefined);
}

async function connectWorker() {
  const endpoint = process.env.SOCRATES_BROWSER_WS;
  if (!endpoint) throw new BrowserError(503, 'BROWSER_OFFLINE');
  return chromium.connect(endpoint, { timeout: 8000 });
}

export async function start(owner: string, destination: string, connect = connectWorker) {
  const url = publicUrl(destination);
  if (
    sessions.size + opening.size >= 6 ||
    opening.has(owner) ||
    [...sessions.values()].some((s) => s.owner === owner)
  )
    throw new BrowserError(409, 'SESSION_LIMIT');
  opening.add(owner);
  let browser: Browser | undefined;
  try {
    await resolveAndPin(url.hostname);
    browser = await connect();
    const context = await browser.newContext({
      viewport,
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    context.setDefaultTimeout(5000);
    context.setDefaultNavigationTimeout(15000);
    // The isolated worker must also enforce public-only egress on redirects and subresources.
    await context.route('**/*', async (route) => {
      try {
        const request = route.request();
        const target = publicUrl(request.url());
        if (request.isNavigationRequest()) await resolveAndPin(target.hostname);
        await route.continue();
      } catch {
        await route.abort().catch(() => undefined);
      }
    });
    await context.routeWebSocket('**/*', (socket) => socket.close());
    const page = await context.newPage();
    context.on('page', (popup) => {
      if (popup !== page) void popup.close().catch(() => undefined);
    });
    await page.goto(url.href, { waitUntil: 'commit' });
    const session = new Session(owner, browser, page);
    sessions.set(session.id, session);
    browser.on('disconnected', () => sessions.delete(session.id));
    return session;
  } catch (error) {
    await browser?.close().catch(() => undefined);
    if (error instanceof BrowserError) throw error;
    throw new BrowserError(502, 'OPEN_FAILED');
  } finally {
    opening.delete(owner);
  }
}

setInterval(() => {
  for (const session of sessions.values()) {
    if (
      Date.now() - session.lastAction > 5 * 60_000 ||
      Date.now() - session.started > 30 * 60_000
    ) {
      void close(session);
    }
  }
}, 15000).unref();
