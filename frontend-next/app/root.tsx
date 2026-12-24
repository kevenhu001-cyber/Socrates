// Import only the Mantine component styles this app uses. The monolithic
// styles.css entry costs ~19 kB gzip in the critical path; when adding a
// Mantine component, add its matching style module here as well.
import '@mantine/core/styles/baseline.css';
import '@mantine/core/styles/global.css';
import '@mantine/core/styles/default-css-variables.css';
import '@mantine/core/styles/UnstyledButton.css';
import '@mantine/core/styles/Typography.css';
import '@mantine/core/styles/ActionIcon.css';
import '@mantine/core/styles/Alert.css';
import '@mantine/core/styles/Anchor.css';
import '@mantine/core/styles/AppShell.css';
import '@mantine/core/styles/Avatar.css';
import '@mantine/core/styles/Badge.css';
import '@mantine/core/styles/Button.css';
import '@mantine/core/styles/Card.css';
import '@mantine/core/styles/Center.css';
import '@mantine/core/styles/Checkbox.css';
import '@mantine/core/styles/CloseButton.css';
import '@mantine/core/styles/Code.css';
import '@mantine/core/styles/Combobox.css';
import '@mantine/core/styles/Divider.css';
import '@mantine/core/styles/Drawer.css';
import '@mantine/core/styles/Group.css';
import '@mantine/core/styles/Image.css';
import '@mantine/core/styles/InlineInput.css';
import '@mantine/core/styles/Input.css';
import '@mantine/core/styles/Loader.css';
import '@mantine/core/styles/Menu.css';
import '@mantine/core/styles/Modal.css';
import '@mantine/core/styles/ModalBase.css';
import '@mantine/core/styles/NumberInput.css';
import '@mantine/core/styles/Overlay.css';
import '@mantine/core/styles/Paper.css';
import '@mantine/core/styles/PasswordInput.css';
import '@mantine/core/styles/Popover.css';
import '@mantine/core/styles/Progress.css';
import '@mantine/core/styles/Radio.css';
import '@mantine/core/styles/ScrollArea.css';
import '@mantine/core/styles/SimpleGrid.css';
import '@mantine/core/styles/Skeleton.css';
import '@mantine/core/styles/Slider.css';
import '@mantine/core/styles/Stack.css';
import '@mantine/core/styles/Switch.css';
import '@mantine/core/styles/Table.css';
import '@mantine/core/styles/Text.css';
import '@mantine/core/styles/ThemeIcon.css';
import '@mantine/core/styles/Title.css';
import '@mantine/core/styles/Tooltip.css';
import '@mantine/core/styles/VisuallyHidden.css';
import './sdk-ui.css';
import './theme.css';
import './styles.css';

import {
  Center,
  ColorSchemeScript,
  Group,
  MantineProvider,
  Stack,
  Text,
  mantineHtmlProps,
} from '@mantine/core';
import { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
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
} from 'react-router';
import { appQueryClient } from './lib/appQueryClient';
import {
  applyDisplayPrefs,
  appearanceBootstrap,
  colorSchemeStorageKey,
  useDisplayPrefs,
} from './lib/display';
import { useLanguage, usePreferences } from './lib/language';
import { installMarkdownScrollbarAutohide } from './lib/markdownScrollbars';
import { motion, theme } from './lib/theme';
import { Spinner } from './ui/Spinner';

// Mantine stays the single color-scheme owner. The SDK reads the same
// resolved value on the document, including for overlays portaled to body.
const sdkThemeBootstrap = `(() => {
  const root = document.documentElement;
  const sync = () => { root.dataset.theme = root.getAttribute('data-mantine-color-scheme') === 'light' ? 'light' : 'dark'; };
  sync();
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-mantine-color-scheme'] });
})();`;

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
      var dark = document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark';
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
    /* Custom canvas vars are mode-scoped: re-derive them whenever Mantine
       flips data-mantine-color-scheme (toggle, system change, auto). */
    const observer = new MutationObserver(apply);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mantine-color-scheme'],
    });
    return () => observer.disconnect();
  }, [fontScale, contentWidth, backgroundDark, backgroundLight, showGrid]);

  return (
    <html
      {...mantineHtmlProps}
      data-theme="dark"
      data-mantine-color-scheme="dark"
      lang={language === 'zh' ? 'zh-CN' : 'en'}
    >
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"
        />
        <title>Socrates</title>
        <link rel="icon" type="image/png" href="/favicon.png" />
        <script
          dangerouslySetInnerHTML={{
            /* The legacy-key migration must finish before Mantine reads the
               stored scheme. */
            __html: appearanceBootstrap,
          }}
        />
        <ColorSchemeScript defaultColorScheme="dark" localStorageKey={colorSchemeStorageKey} />
        <script
          dangerouslySetInnerHTML={{
            /* After Mantine resolves the scheme, mirror it for SDK overlays. */
            __html: sdkThemeBootstrap,
          }}
        />
        <script dangerouslySetInnerHTML={{ __html: dataBootstrap }} />
        <Meta />
        <Links />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="dark">
          <AppsSDKUIProvider linkComponent="a">
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
            <CookieConsent />
          </AppsSDKUIProvider>
        </MantineProvider>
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
      <Text size="sm" c="dimmed">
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
      </Text>
      <div className="cookieConsentActions">
        <SdkButton color="secondary" variant="soft" size="md" onClick={() => choose('essential')}>
          {t({ en: 'Essential cookies only', zh: '仅必要 Cookie' })}
        </SdkButton>
        <SdkButton color="primary" size="md" onClick={() => choose('all')}>
          {t({ en: 'Accept all', zh: '全部接受' })}
        </SdkButton>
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
      <Spinner
        size={32}
        label={language === 'zh' ? '正在加载 Socrates' : 'Loading Socrates'}
        delayed={false}
      />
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
    <Center mih="100dvh" p="xl">
      <Stack align="center" maw="32rem">
        <Text fw={600}>{t({ en: 'This page couldn’t open', zh: '无法打开此页面' })}</Text>
        {detail && (
          <Text c="dimmed" size="sm" ta="center" style={{ overflowWrap: 'anywhere' }}>
            {detail}
          </Text>
        )}
        <Group gap="sm" mt="xs">
          {/* Reloading keeps the requested route and the persisted composer draft. */}
          <SdkButton color="primary" onClick={() => window.location.reload()}>
            {t({ en: 'Try again', zh: '重试' })}
          </SdkButton>
          <a href="/">{t({ en: 'Back to Socrates', zh: '返回 Socrates' })}</a>
        </Group>
      </Stack>
    </Center>
  );
}

export default function App() {
  return <Outlet />;
}
