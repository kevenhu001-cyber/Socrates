import { usePreferences } from './language';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const csrfEndpoint = '/api/v2/auth/csrf-token';
const refreshEndpoint = '/api/v2/auth/refresh';
/* Pre-auth endpoints must never trigger a refresh attempt — a 401 there
 * is the answer itself (bad credentials, expired MFA token, …), and
 * letting it recurse would turn every failed login into two requests.
 * Authenticated account endpoints (/me, /sessions, /passkeys, …) are NOT
 * listed: an expired sid there should rotate the family and retry. */
const noRefreshPaths = new Set([
  '/api/v2/auth/refresh',
  '/api/v2/auth/login',
  '/api/v2/auth/login-with-code',
  '/api/v2/auth/register',
  '/api/v2/auth/send-code',
  '/api/v2/auth/forgot-password',
  '/api/v2/auth/reset-password',
  '/api/v2/auth/methods',
  '/api/v2/auth/mfa/verify',
  '/api/v2/auth/verify',
]);
const noRefreshPrefixes = ['/api/v2/auth/passkey/login/', '/api/v2/auth/oauth/'];
const legacyApiPaths = [
  '/api/mistakes',
  '/api/knowledge-boundary',
  '/api/web-search',
  '/api/fetch-batch',
];
let csrfRequest: Promise<void> | undefined;

function csrfToken() {
  for (const cookie of document.cookie.split(';')) {
    const [name, ...value] = cookie.trim().split('=');
    if (name === 'csrf' || name === '__Host-socrates-csrf') return value.join('=');
  }
}

function initializeCsrf() {
  csrfRequest ??= fetch(csrfEndpoint, { credentials: 'include' })
    .then(async (response) => {
      if (!response.ok) throw await readError(response);
    })
    .finally(() => {
      csrfRequest = undefined;
    });
  return csrfRequest;
}

async function readError(response: Response): Promise<ApiError> {
  const body: {
    error?: string | { message?: string; code?: string };
    message?: string;
    code?: string;
  } = await response.json().catch(() => ({}));
  const detail = typeof body.error === 'object' ? body.error?.message : body.error;
  const code = typeof body.error === 'object' ? body.error?.code : body.code;
  return new ApiError(response.status, detail || body.message || response.statusText, code);
}

let refreshRequest: Promise<boolean> | undefined;

/* ADR 0029 — browser sessions are sid(7d) + rt(90d, rotating). When an
 * API call 401s on an expired sid, rotate the family once and retry the
 * original request. Concurrent 401s share a single refresh call; a
 * failed refresh means the session is genuinely gone and the original
 * 401 propagates to the caller. */
function refreshSession(): Promise<boolean> {
  refreshRequest ??= fetch(refreshEndpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshRequest = undefined;
    });
  return refreshRequest;
}

async function requestApi(path: string, init: RequestInit): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = new Headers(init.headers);
  headers.set('X-Socrates-Locale', usePreferences.getState().language);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const request = async () => {
    if (mutating) {
      const token = csrfToken();
      if (token) headers.set('X-CSRF-Token', token);
      else headers.delete('X-CSRF-Token');
    }
    return fetch(path, { ...init, headers, credentials: 'include' });
  };

  if (mutating && !csrfToken()) await initializeCsrf();
  let response = await request();
  if (response.status === 403 && mutating) {
    const error = await readError(response.clone());
    if (error.code !== 'CSRF_TOKEN_MISMATCH' && error.code !== 'CSRF_TOKEN_PARTIAL')
      return response;
    await initializeCsrf();
    response = await request();
  }
  if (
    response.status === 401 &&
    !noRefreshPaths.has(path.split('?')[0]) &&
    !noRefreshPrefixes.some((prefix) => path.startsWith(prefix))
  ) {
    if (await refreshSession()) response = await request();
  }
  return response;
}

export async function apiResponse(path: string, init: RequestInit = {}): Promise<Response> {
  if (!path.startsWith('/api/v2/')) throw new Error('Expected a same-origin /api/v2/ URL');
  return requestApi(path, init);
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiResponse(path, init);
  return apiData<T>(response);
}

/** Parse an already-received response with the same error contract as `api`.
 *  Used for responses the cold-boot inline prefetch started before the JS
 *  bundles were even downloaded (see `lib/bootstrap.ts`). */
export async function apiData<T>(response: Response): Promise<T> {
  if (!response.ok) throw await readError(response);
  const data: T = response.status === 204 ? (undefined as T) : await response.json();
  return data;
}

/** Narrow compatibility boundary for endpoints not yet mounted at
 * `/api/v2`. Keep new app requests on the versioned API by default. */
export async function apiLegacy<T>(path: string, init: RequestInit = {}): Promise<T> {
  const allowed = legacyApiPaths.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}?`) || path.startsWith(`${prefix}/`),
  );
  if (!allowed) throw new Error('Unsupported legacy API path');
  const response = await requestApi(path, init);
  if (!response.ok) throw await readError(response);
  return response.status === 204 ? (undefined as T) : await response.json();
}
