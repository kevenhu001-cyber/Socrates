import '@mantine/core/styles.css';
import './sdk-ui.css';
import './theme.css';
import './styles.css';

import {
  Center,
  ColorSchemeScript,
  MantineProvider,
  Stack,
  Text,
  mantineHtmlProps,
} from '@mantine/core';
import { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useRouteError } from 'react-router';
import favicon from '../../frontend/public/favicon.png?url';
import { ApiError } from './lib/api';
import { applyDisplayPrefs, appearanceBootstrap, colorSchemeStorageKey, useDisplayPrefs } from './lib/display';
import { useLanguage, usePreferences } from './lib/language';
import { theme } from './lib/theme';
import { BrandLoading } from './ui/BrandMark';

// Mantine stays the single color-scheme owner. The SDK reads the same
// resolved value on the document, including for overlays portaled to body.
const sdkThemeBootstrap = `(() => {
  const root = document.documentElement;
  const sync = () => { root.dataset.theme = root.getAttribute('data-mantine-color-scheme') === 'light' ? 'light' : 'dark'; };
  sync();
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-mantine-color-scheme'] });
})();`;

export function Layout({ children }: { children: ReactNode }) {
  const language = usePreferences((state) => state.language);
  const [queryClient] = useState(
    () => new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          retry: (count, error) => count < 2 &&
            (!(error instanceof ApiError) || error.status >= 500),
        },
      },
    }),
  );

  useEffect(() => {
    void usePreferences.persist.rehydrate();
    void useDisplayPrefs.persist.rehydrate();
  }, []);

  const fontScale = useDisplayPrefs((state) => state.fontScale);
  const contentWidth = useDisplayPrefs((state) => state.contentWidth);
  useEffect(() => {
    applyDisplayPrefs(fontScale, contentWidth);
  }, [fontScale, contentWidth]);

  return (
    <html {...mantineHtmlProps} data-theme="dark" data-mantine-color-scheme="dark" lang={language === 'zh' ? 'zh-CN' : 'en'}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content" />
        <title>Socrates</title>
        <link rel="icon" type="image/png" href={favicon} />
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
        <ColorSchemeScript defaultColorScheme="dark" localStorageKey={colorSchemeStorageKey} />
        <script dangerouslySetInnerHTML={{ __html: sdkThemeBootstrap }} />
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
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    try {
      setVisible(!localStorage.getItem(COOKIE_CONSENT_KEY));
    } catch {
      setVisible(false);
    }
  }, []);
  useEffect(() => {
    if (!visible) return undefined;
    const root = document.documentElement;
    root.dataset.cookieConsent = 'visible';
    const measure = () => {
      const height = rootRef.current?.getBoundingClientRect().height ?? 0;
      root.style.setProperty('--sc-cookie-consent-clearance', `${Math.ceil(height + 20)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (rootRef.current) observer.observe(rootRef.current);
    return () => {
      observer.disconnect();
      delete root.dataset.cookieConsent;
      root.style.removeProperty('--sc-cookie-consent-clearance');
    };
  }, [visible]);
  if (!visible) return null;
  const choose = (value: 'all' | 'essential') => {
    try { localStorage.setItem(COOKIE_CONSENT_KEY, value); } catch { /* best-effort */ }
    setLeaving(true);
    window.setTimeout(() => setVisible(false), 180);
  };
  return (
    <div ref={rootRef} className="cookieConsent" data-leaving={leaving || undefined}
      role="region" aria-labelledby="cookie-consent-title">
      <strong id="cookie-consent-title">{t({ en: 'We respect your privacy', zh: '我们尊重你的隐私' })}</strong>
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
        <SdkButton color="secondary" variant="outline" size="md" onClick={() => choose('essential')}>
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
  const t = useLanguage();
  return <Center mih="100dvh"><BrandLoading delayed size={32} label={t({ en: 'Loading Socrates', zh: '正在加载 Socrates' })} /></Center>;
}

export function ErrorBoundary() {
  const t = useLanguage();
  const error = useRouteError();
  return (
    <Center mih="100dvh" p="xl">
      <Stack align="center">
        <Text fw={600}>{t({ en: 'This page couldn’t open', zh: '无法打开此页面' })}</Text>
        {isRouteErrorResponse(error) && <Text c="dimmed">{error.status} {error.statusText}</Text>}
        <a href="/">{t({ en: 'Back to Socrates', zh: '返回 Socrates' })}</a>
      </Stack>
    </Center>
  );
}

export default function App() {
  return <Outlet />;
}
