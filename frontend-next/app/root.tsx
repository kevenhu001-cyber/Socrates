import '@mantine/core/styles.css';
import './styles.css';

import {
  Center,
  ColorSchemeScript,
  Loader,
  MantineProvider,
  Stack,
  Text,
  mantineHtmlProps,
} from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useRouteError } from 'react-router';
import favicon from '../../frontend/public/favicon.png?url';
import { ApiError } from './lib/api';
import { applyDisplayPrefs, useDisplayPrefs } from './lib/display';
import { useLanguage, usePreferences } from './lib/language';
import { theme, themeVariables } from './lib/theme';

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
    <html lang={language === 'zh' ? 'zh-CN' : 'en'} {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content" />
        <title>Socrates</title>
        <link rel="icon" type="image/png" href={favicon} />
        <ColorSchemeScript defaultColorScheme="auto" />
        <Meta />
        <Links />
      </head>
      <body>
        <MantineProvider theme={theme} cssVariablesResolver={themeVariables} defaultColorScheme="auto">
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
          <CookieConsent />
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
  useEffect(() => {
    try {
      setVisible(!localStorage.getItem(COOKIE_CONSENT_KEY));
    } catch {
      setVisible(false);
    }
  }, []);
  if (!visible) return null;
  const choose = (value: 'all' | 'essential') => {
    try { localStorage.setItem(COOKIE_CONSENT_KEY, value); } catch { /* best-effort */ }
    setVisible(false);
  };
  return (
    <div className="cookieConsent" role="region" aria-label={t({ en: 'Cookie consent', zh: 'Cookie 同意' })}>
      <Text size="sm">
        {t({
          en: 'Socrates uses essential cookies to keep you signed in. Optional cookies measure usage. See the ',
          zh: 'Socrates 使用必要 Cookie 保持登录状态；可选 Cookie 用于统计使用情况。详见',
        })}
        <a href="https://topodrive.top/privacy" target="_blank" rel="noopener noreferrer">
          {t({ en: 'privacy policy', zh: '隐私政策' })}
        </a>
        {t({ en: '.', zh: '。' })}
      </Text>
      <div className="cookieConsentActions">
        <button type="button" onClick={() => choose('essential')}>
          {t({ en: 'Essential only', zh: '仅必要' })}
        </button>
        <button type="button" onClick={() => choose('all')}>
          {t({ en: 'Accept all', zh: '全部接受' })}
        </button>
      </div>
    </div>
  );
}

export function HydrateFallback() {
  return <Center mih="100dvh"><Loader aria-label="Socrates" size="sm" /></Center>;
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
