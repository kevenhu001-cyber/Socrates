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
  }, []);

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
        </MantineProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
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
