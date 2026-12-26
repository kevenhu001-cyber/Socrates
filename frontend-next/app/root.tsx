import './heroui.css';
import './theme.css';
import './styles.css';

import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  type NavigateOptions,
} from 'react-router';
import { appQueryClient } from './lib/appQueryClient';
import {
  applyDisplayPrefs,
  appearanceBootstrap,
  installAppearance,
  useDisplayPrefs,
} from './lib/display';
import { useLanguage, usePreferences } from './lib/language';
import { installMarkdownScrollbarAutohide } from './lib/markdownScrollbars';
import { motion } from './lib/theme';
import { LoadingMark } from './ui/LoadingMark';

declare module 'react-aria-components' {
  interface RouterConfig {
    routerOptions: NavigateOptions;
  }
}

/* Cold-boot data prefetch. These are exactly the GETs the workspace fires
   after hydration; starting them while the HTML is still parsing overlaps
   them with the JS bundle download instead of chaining them behind the
   auth waterfall. Each response is consumed at most once by the matching
   queryFn through `lib/bootstrap.ts`. The promises never reject — a failed
   network read resolves undefined and the queryFn refetches normally.

   Font scale and content width are also applied here before the first paint
   so a returning visitor never watches the root font-size (and therefore
   every rem) reflow a beat after mount; the tables mirror FONT_SIZE and
   COLUMN_WIDTH in lib/display.ts, and the custom-canvas derivation mirrors
   customCanvasVars/applyDisplayPrefs (only lightness survives — surfaces
   become neutral grayscale steps). Keep all three in sync; the React effect
   re-applies the authoritative values. Comments stay out of the inline
   string itself: every byte ships in the HTML. */
const dataBootstrap = `(() => {
  if (location.pathname.startsWith('/a/')) return;
  let headers = {};
  try {
    const prefs = JSON.parse(localStorage.getItem('socrates-web-preferences') || '{}');
    const lang = prefs && prefs.state && prefs.state.language;
    if (lang === 'zh' || lang === 'en') headers = { 'X-Socrates-Locale': lang };
  } catch (error) { /* storage blocked — defaults apply */ }
  const get = (path, signal) => fetch(path, { credentials: 'include', headers, signal }).catch(() => undefined);
  const account = new AbortController();
  window.__socratesBootstrap = {
    me: { controller: account, response: get('/api/v2/auth/me', account.signal) },
    config: get('/api/v2/config'),
    sessions: get('/api/v2/sessions?limit=40&cursorVersion=2'),
    apiKeys: get('/api/v2/api-keys'),
  };
  const chatMatch = location.pathname.match(/^\\/chat\\/([^/]+)$/);
  if (chatMatch) {
    window.__socratesBootstrapChat = {
      id: decodeURIComponent(chatMatch[1]),
      response: get('/api/v2/sessions/' + chatMatch[1] + '?tail=40'),
    };
  }
  try {
    const display = JSON.parse(localStorage.getItem('socrates-web-display') || '{}');
    const prefs = display && display.state;
    if (prefs) {
      const fontSizes = { s: '87.5%', m: '100%', l: '112.5%' };
      const widths = { narrow: '40rem', normal: '48rem', wide: '60rem' };
      if (fontSizes[prefs.fontScale]) document.documentElement.style.fontSize = fontSizes[prefs.fontScale];
      if (widths[prefs.contentWidth]) document.documentElement.style.setProperty('--sc-content-width', widths[prefs.contentWidth]);
      if (prefs.showGrid === true) document.documentElement.dataset.showGrid = 'true';
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      var bgHex = dark ? prefs.backgroundDark : prefs.backgroundLight;
      if (typeof bgHex === 'string' && /^#?[0-9a-fA-F]{3,6}$/.test(bgHex.trim())) {
        var h = bgHex.trim().replace('#', '');
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        var r = parseInt(h.substr(0, 2), 16) / 255, g = parseInt(h.substr(2, 2), 16) / 255, b = parseInt(h.substr(4, 2), 16) / 255;
        var L = ((Math.max(r, g, b) + Math.min(r, g, b)) / 2) * 100;
        var page, raised, surface, control;
        if (!dark) {
          page = L;
          if (L >= 95) { raised = 96; surface = 88; control = 76; }
          else { raised = Math.min(L + 4, 97); surface = Math.max(L - 6, 3); control = Math.max(L - 14, 0); }
        } else {
          page = L;
          if (L <= 5) { raised = 8; surface = 14; control = 22; }
          else { raised = Math.min(L + 3.5, 95); surface = Math.max(L - 2.7, 0); control = Math.max(L - 6.7, 0); }
        }
        var gy = function (v) { return 'hsl(0 0% ' + Math.round(v) + '%)'; };
        var vars = {
          '--sc-canvas': gy(page), '--sc-panel': gy(raised), '--sc-float': gy(raised),
          '--sc-dialog': gy(raised), '--sc-composer-bg': gy(control), '--sc-soft': gy(surface),
          '--sc-group': gy(surface), '--sc-sidebar': gy(surface), '--sc-phone-chat': gy(page),
          '--sc-phone-sheet': gy(raised), '--sc-phone-control': gy(surface),
          '--sc-phone-card': gy(raised), '--sc-phone-drawer': gy(surface),
          '--sc-phone-backdrop': gy(surface),
        };
        for (var k in vars) document.documentElement.style.setProperty(k, vars[k]);
        document.documentElement.dataset.customCanvas = 'true';
      }
    }
  } catch (error) { /* storage blocked — the defaults apply */ }
})();`;

// The static shell and its loading label are prerendered in English. Match
// that snapshot for hydration, then let React apply the browser preference
// to both, including the document language used by assistive technology.
function useDocumentLanguage() {
  return useSyncExternalStore(
    usePreferences.subscribe,
    () => usePreferences.getState().language,
    () => 'en' as const,
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const language = useDocumentLanguage();
  const [queryClient] = useState(appQueryClient);

  useEffect(() => {
    void usePreferences.persist.rehydrate();
    void useDisplayPrefs.persist.rehydrate();
    installMarkdownScrollbarAutohide();
    return installAppearance();
  }, []);

  const fontScale = useDisplayPrefs((state) => state.fontScale);
  const contentWidth = useDisplayPrefs((state) => state.contentWidth);
  const backgroundDark = useDisplayPrefs((state) => state.backgroundDark);
  const backgroundLight = useDisplayPrefs((state) => state.backgroundLight);
  const showGrid = useDisplayPrefs((state) => state.showGrid);
  useEffect(() => {
    const apply = () =>
      applyDisplayPrefs(fontScale, contentWidth, { backgroundDark, backgroundLight, showGrid });
    apply();
    /* Canvas colors are scoped to the resolved document theme. */
    const observer = new MutationObserver(apply);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, [fontScale, contentWidth, backgroundDark, backgroundLight, showGrid]);

  return (
    <html suppressHydrationWarning data-theme="dark" lang={language === 'zh' ? 'zh-CN' : 'en'}>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"
        />
        <title>Socrates</title>
        <link rel="icon" type="image/png" href="/favicon.png" />
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
        <script dangerouslySetInnerHTML={{ __html: dataBootstrap }} />
        <Meta />
        <Links />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        <CookieConsent />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

const COOKIE_CONSENT_KEY = 'socrates-cookie-consent';

/** First-visit consent banner. The choice is recorded on this device; the
 *  app itself only uses essential storage, so "essential only" and
 *  "accept all" differ only in the recorded preference today. */
function CookieConsent() {
  const t = useLanguage();
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    try {
      setVisible(!localStorage.getItem(COOKIE_CONSENT_KEY));
    } catch {
      setVisible(false);
    }
  }, []);
  if (!visible) return null;
  const choose = (value: 'all' | 'essential') => {
    try {
      localStorage.setItem(COOKIE_CONSENT_KEY, value);
    } catch {
      /* empty-catch: intentional — consent persistence is best-effort */
    }
    setLeaving(true);
    window.setTimeout(() => setVisible(false), motion.fast);
  };
  return (
    <div
      className="cookieConsent"
      data-leaving={leaving || undefined}
      role="region"
      aria-labelledby="cookie-consent-title"
    >
      <strong id="cookie-consent-title">
        {t({ en: 'We respect your privacy', zh: '我们尊重你的隐私' })}
      </strong>
      <p className="text-sm text-muted">
        {t({
          en: 'We use strictly necessary cookies to keep Socrates working. Optional cookies, such as analytics cookies, are used only with your permission. Learn more in our ',
          zh: '我们使用严格必需的 Cookie 来让 Socrates 正常运行。只有在你允许后，我们才会放置非必要 Cookie（例如分析 Cookie）。详见',
        })}
        <a href="https://topodrive.top/privacy" target="_blank" rel="noopener noreferrer">
          {t({ en: 'Privacy policy', zh: '隐私政策' })}
        </a>
        {t({ en: ' and ', zh: '和' })}
        <a href="https://topodrive.top/terms" target="_blank" rel="noopener noreferrer">
          {t({ en: 'Terms of service', zh: '用户协议' })}
        </a>
        {t({ en: '.', zh: '。' })}
      </p>
      <div className="cookieConsentActions">
        <button
          type="button"
          className="button button--md button--secondary"
          onClick={() => choose('essential')}
        >
          {t({ en: 'Essential cookies only', zh: '仅必要 Cookie' })}
        </button>
        <button
          type="button"
          className="button button--md button--primary"
          onClick={() => choose('all')}
        >
          {t({ en: 'Accept all', zh: '全部接受' })}
        </button>
      </div>
    </div>
  );
}

export function HydrateFallback() {
  const language = useDocumentLanguage();
  /* Centering is inline on purpose: this markup is the prerendered boot
     document, and the external stylesheet has not necessarily loaded when it
     first paints. Class-based centering flashed the mark at the top-left. */
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* No `delayed` here: unlike in-app loaders, the boot document always
        stays up for hundreds of milliseconds while the bundles load, so the
        anti-flash delay only ever produced a blank first paint. */}
      <LoadingMark size={56} label={language === 'zh' ? '正在加载 Socrates' : 'Loading Socrates'} />
      {/* The entry bundle itself may not arrive. A native link works before
        hydration and retains the requested route and query string. */}
      <a className="bootReload" href="">
        Reload · <span lang="zh-CN">重新加载</span>
      </a>
    </div>
  );
}

export function ErrorBoundary() {
  const t = useLanguage();
  const error = useRouteError();
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`.trim()
    : error instanceof Error
      ? error.message
      : '';
  return (
    <div
      className="flex items-center justify-center"
      style={{ padding: '2rem', minHeight: '100dvh' }}
    >
      <div className="flex flex-col gap-4" style={{ maxWidth: '32rem', alignItems: 'center' }}>
        <p className="font-semibold">
          {t({ en: 'This page couldn’t open', zh: '无法打开此页面' })}
        </p>
        {detail && <p className="text-center text-sm text-muted wrap-anywhere">{detail}</p>}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.75rem', marginTop: '0.5rem' }}
        >
          {/* Reloading keeps the requested route and the persisted composer draft. */}
          <button
            type="button"
            className="button button--md button--primary"
            onClick={() => window.location.reload()}
          >
            {t({ en: 'Try again', zh: '重试' })}
          </button>
          <a href="/">{t({ en: 'Back to Socrates', zh: '返回 Socrates' })}</a>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return <Outlet />;
}
