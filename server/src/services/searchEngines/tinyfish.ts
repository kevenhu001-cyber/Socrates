const TINYFISH_SEARCH_URL = 'https://api.search.tinyfish.ai';
const REQUEST_TIMEOUT_MS = 10_000;
const RESULTS_PER_PAGE = 10;

export interface TinyfishSearchResult {
  title: string;
  url: string;
  snippet: string;
  date?: string;
  source: 'tinyfish';
  authority: 'normal';
  matchedQuery: string;
  matchedQueries: string[];
}

export class WebSearchUnavailableError extends Error {
  code = 'web_search_unavailable';

  constructor(
    public diagnostics: string,
    public retryable = true,
    readonly scope?: 'provider' | 'optional_page',
  ) {
    super('web_search_unavailable');
    this.name = 'WebSearchUnavailableError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function cleanText(value: unknown, maxLength: number) {
  return typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLength)
    : '';
}

function validWebUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password)
      return null;
    return url.href;
  } catch {
    return null;
  }
}

function localeSettings(locale?: string): { language?: string; location?: string } {
  const match = locale?.trim().match(/^([a-zA-Z]{2,3})(?:[-_]([a-zA-Z]{2}))?/);
  if (!match) return {};
  return {
    language: match[1].toLowerCase(),
    ...(match[2] ? { location: match[2].toUpperCase() } : {}),
  };
}

function domainType(query: string) {
  if (/\b(?:arxiv|research paper|academic paper)\b|论文|学术论文/i.test(query))
    return 'research_paper';
  if (/\b(?:news|headlines)\b|新闻|快讯|头条/i.test(query)) return 'news';
  return 'web';
}

function upstreamErrorCode(body: string) {
  try {
    const payload: unknown = JSON.parse(body);
    if (!isRecord(payload)) return '';
    for (const key of ['code', 'error', 'errorCode']) {
      const value = payload[key];
      if (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)) return value;
    }
  } catch {
    return '';
  }
  return '';
}

function throwForStatus(status: number, body: string): never {
  const upstream = upstreamErrorCode(body);
  const suffix = upstream ? ':' + upstream : '';
  if (status === 400)
    throw new WebSearchUnavailableError('tinyfish_invalid_request' + suffix, false);
  if (status === 401)
    throw new WebSearchUnavailableError('tinyfish_unauthorized' + suffix, false, 'provider');
  if (status === 402)
    throw new WebSearchUnavailableError('tinyfish_quota_exceeded' + suffix, false, 'provider');
  if (status === 403)
    throw new WebSearchUnavailableError('tinyfish_forbidden' + suffix, false, 'provider');
  if (status === 404) throw new WebSearchUnavailableError('tinyfish_unavailable' + suffix, false);
  if (status === 429)
    throw new WebSearchUnavailableError('tinyfish_rate_limited' + suffix, false, 'provider');
  throw new WebSearchUnavailableError('tinyfish_upstream_' + status + suffix, status >= 500);
}

function parseResults(payload: unknown, query: string): TinyfishSearchResult[] {
  if (!isRecord(payload) || !Array.isArray(payload.results))
    throw new WebSearchUnavailableError('tinyfish_invalid_response', false);
  const results: TinyfishSearchResult[] = [];
  const seen = new Set<string>();
  for (const item of payload.results) {
    if (!isRecord(item)) continue;
    const url = validWebUrl(item.url);
    if (!url || seen.has(url)) continue;
    const title = cleanText(item.title, 240);
    const snippet = cleanText(item.snippet, 500);
    if (!title && !snippet) continue;
    seen.add(url);
    const date = cleanText(item.date, 40);
    results.push({
      title: title || new URL(url).hostname,
      url,
      snippet,
      ...(date ? { date } : {}),
      source: 'tinyfish',
      authority: 'normal',
      matchedQuery: query,
      matchedQueries: [query],
    });
  }
  return results;
}

async function fetchTinyfishPage(
  query: string,
  page: number,
  locale: string | undefined,
  apiKey: string,
) {
  const url = new URL(TINYFISH_SEARCH_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('purpose', `Find accurate, directly relevant sources for: ${query}`);
  url.searchParams.set('page', String(page));
  const type = domainType(query);
  if (type !== 'web') url.searchParams.set('domain_type', type);
  const { language, location } = localeSettings(locale);
  if (language) url.searchParams.set('language', language);
  if (location) url.searchParams.set('location', location);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-API-Key': apiKey,
      },
    });
    const body = await response.text();
    if (!response.ok) throwForStatus(response.status, body);
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new WebSearchUnavailableError('tinyfish_invalid_response', false);
    }
    return parseResults(payload, query);
  } catch (error) {
    if (error instanceof WebSearchUnavailableError) throw error;
    if ((error as Error).name === 'AbortError')
      throw new WebSearchUnavailableError('tinyfish_timeout', true);
    throw new WebSearchUnavailableError('tinyfish_network_error', true);
  } finally {
    clearTimeout(timer);
  }
}

export async function searchTinyfish(
  query: string,
  limit: number,
  opts: { locale?: string } = {},
) {
  const apiKey = process.env.TINYFISH_API_KEY?.trim();
  if (!apiKey) throw new WebSearchUnavailableError('missing_tinyfish_api_key', false);

  const requests = [fetchTinyfishPage(query, 0, opts.locale, apiKey)];
  if (limit > RESULTS_PER_PAGE)
    requests.push(fetchTinyfishPage(query, 1, opts.locale, apiKey));
  const pages = await Promise.allSettled(requests);
  // Account-wide failures must not be hidden behind a healthy page.
  for (const page of pages) {
    if (
      page.status === 'rejected' &&
      page.reason instanceof WebSearchUnavailableError &&
      page.reason.scope === 'provider'
    ) {
      throw page.reason;
    }
  }
  const failedPage = pages.findIndex((page) => page.status === 'rejected');
  const failure = pages[failedPage];

  // Limit only after cross-page deduplication: a repeated URL must not hide
  // a later distinct result from a page we already requested.
  const merged: TinyfishSearchResult[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (page.status !== 'fulfilled') continue;
    for (const result of page.value) {
      if (seen.has(result.url)) continue;
      seen.add(result.url);
      merged.push(result);
    }
  }

  // A failed page with no usable evidence differs from a successful empty search.
  if (failure?.status === 'rejected') {
    if (!(failure.reason instanceof WebSearchUnavailableError)) throw failure.reason;
    if (!merged.length) {
      if (failedPage === 0) throw failure.reason;
      throw new WebSearchUnavailableError(
        failure.reason.diagnostics,
        failure.reason.retryable,
        'optional_page',
      );
    }
    return {
      results: merged.slice(0, limit),
      failed: { page: failedPage, reason: failure.reason.diagnostics.split(':', 1)[0] },
    };
  }
  return { results: merged.slice(0, limit), failed: null };
}
