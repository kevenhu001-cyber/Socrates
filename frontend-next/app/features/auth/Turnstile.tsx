import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../../lib/api';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        options: Record<string, unknown>,
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

/* Cloudflare Turnstile widget (ADR 0029). The sitekey is fetched from
 * /api/v2/auth/turnstile-config — public by design — and the widget only
 * renders when the deployment enabled it. Self-hosted/dev deployments
 * get {enabled:false} and this component renders nothing; the server
 * middleware is likewise a no-op without TURNSTILE_SECRET_KEY, so the
 * token is simply absent from POST bodies. */

type TurnstileConfig = { enabled: boolean; siteKey: string | null };

let configRequest: Promise<TurnstileConfig> | undefined;
function loadConfig(): Promise<TurnstileConfig> {
  configRequest ??= api<TurnstileConfig>('/api/v2/auth/turnstile-config')
    .catch(() => ({ enabled: false, siteKey: null }))
    .finally(() => {
      configRequest = undefined;
    });
  return configRequest;
}

let scriptRequest: Promise<void> | undefined;
function loadScript(): Promise<void> {
  scriptRequest ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve();
    const script = document.createElement('script');
    script.src =
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptRequest = undefined;
      reject(new Error('Turnstile script failed to load'));
    };
    document.head.appendChild(script);
  });
  return scriptRequest;
}

export type TurnstileHandle = {
  /** Latest single-use token, or undefined when disabled/expired. */
  token: () => string | undefined;
  /** Clear the widget for a fresh token (call after every submit). */
  reset: () => void;
};

export const TurnstileWidget = forwardRef<
  TurnstileHandle,
  { onToken?: (token: string | undefined) => void }
>(function TurnstileWidget({ onToken }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const tokenRef = useRef<string | undefined>(undefined);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    token: () => tokenRef.current,
    reset: () => {
      tokenRef.current = undefined;
      onTokenRef.current?.(undefined);
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
      }
    },
  }));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const config = await loadConfig();
      if (cancelled || !config.enabled || !config.siteKey || !containerRef.current) return;
      try {
        await loadScript();
      } catch {
        return; /* script blocked — the server still enforces, user sees the API error */
      }
      if (cancelled || !containerRef.current || !window.turnstile) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: config.siteKey,
        callback: (token: string) => {
          tokenRef.current = token;
          onTokenRef.current?.(token);
        },
        'expired-callback': () => {
          tokenRef.current = undefined;
          onTokenRef.current?.(undefined);
        },
        'error-callback': () => {
          tokenRef.current = undefined;
          onTokenRef.current?.(undefined);
        },
      });
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, []);

  /* Keep the container mounted only when the widget will render — an
   * empty div would still take layout space. `ready` flips after render;
   * before that we render the container hidden to give turnstile a node. */
  return <div ref={containerRef} data-turnstile={ready ? 'ready' : 'pending'} />;
});
