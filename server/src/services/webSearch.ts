import { TOOL_NAMES } from './tools/toolNames.js';
import { BadRequest } from '../lib/errors.js';
import { detectLanguageCluster } from './embeddings/scoring.js';
import * as searchResultCache from '../lib/searchResultCache.js';
import { decodeHtmlEntities } from '../lib/sanitize.js';
import { logger } from '../lib/logger.js';
import { searchTinyfish, type TinyfishSearchResult } from './searchEngines/tinyfish.js';
export { WebSearchUnavailableError } from './searchEngines/tinyfish.js';

/* cite_sources' own description is the authoritative citation contract and
   ships whenever the tool is available (always). This footer repeats only the
   anti-patterns the numbered results themselves invite, plus the Markdown
   fallback the cite_sources contract does not cover. */
export const WEB_SEARCH_CITATION_GUIDANCE =
  'Cite with cite_sources using the Source IDs above — the bracketed numbers are retrieval order only, never a citation format. Write a sentence grounded in a result, then call cite_sources with a short phrase from that sentence immediately. Never invent IDs or write numerical reference markers yourself. Link results without a Source ID as Markdown; do not append a separate bibliography.';

export const WEB_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.webSearch,
    description:
      '## What this tool does\n' +
      'Searches the web through TinyFish TinySearch. Returns up to 12 ranked results with title, URL, snippet, and (when available) date.\n\n' +
      '## When to call\n' +
      '- Factual questions about the present-day world: current events, prices, leaders, policies, products, recent news.\n' +
      '- Time-sensitive questions where training data may be stale.\n' +
      '- Verification of specific binary facts ("did X happen?", "who currently holds role Y?").\n' +
      '- Looking up a specific person, company, paper, or product by name.\n\n' +
      '## When NOT to call\n' +
      '- Stable concepts, definitions, code review, or facts you can answer confidently without fresh evidence.\n' +
      '- Ordinary arithmetic or unit conversion you can perform reliably; use code_interpreter only for substantial computation.\n' +
      '- Questions whose answer you already have from a previous tool call in this turn.\n' +
      '- Queries that match the system-injected [Referenced page] block — that content is already in your context.\n\n' +
      '## Query construction\n' +
      '- Keep the subject, important qualifiers, dates, location and version in each query.\n' +
      '- For recent events, include the actual year if relevant (ranking favours fresh content).\n' +
      '- Use exact names for people / products / companies. Avoid pronouns, articles, and question marks.\n' +
      '- Bad:  "what is the latest version of python and when was it released"\n' +
      '- Good: "Python latest version release date"\n\n' +
      '## Output format\n' +
      'Results are numbered [1], [2], … purely as retrieval order for your scanning convenience — these numbers are NOT citation markers and must never appear in your answer. Order is a heuristic, not ground truth — judge each result by its title, URL, and snippet before deciding what to open with web_fetch. Results carry Source IDs for cite_sources.' +
      '\n\n' +
      '## Caching\n' +
      'Identical queries within the same session are cached for 5 minutes. Re-running the same query does NOT refresh pages and will not surface fresher results — wait 5 minutes or change the query wording if you need a refresh.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query (specific and concise).',
          minLength: 1,
          maxLength: 200,
        },
        count: {
          type: 'number',
          default: 6,
          minimum: 1,
          maximum: 12,
          description:
            'How many results to return. 6 is a good default; use 3-5 for a quick check, 10-12 for a thorough sweep.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
};

export const IMAGE_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.imageSearch,
    description:
      'Search the web for real-world images, photographs, diagrams, and illustrations. ' +
      'Results are rendered automatically inside the reply with attribution to the original page. ' +
      'Use this tool when the user asks for pictures, images, photos, or when visual illustrations from the web would make your explanation richer. ' +
      'Call just after the paragraph the images illustrate when possible. Do not repeat them as Markdown or a separate visual tool.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query for the desired images (1-6 concise descriptive words).',
          minLength: 1,
          maxLength: 200,
        },
        count: {
          type: 'number',
          description: 'Maximum number of images to return (1-8, default 4).',
          default: 4,
          minimum: 1,
          maximum: 8,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
};

/* ─── Configuration ─── */

const MAX_RESULTS = 12;

type WebSearchResults = TinyfishSearchResult[] & {
  readonly diagnostics: readonly {
    name: 'tinyfish';
    status: 'ok' | 'partial';
  }[];
};

export async function webSearch(
  query: string,
  count: string | number = 10,
  opts: { userId?: string; locale?: string; apiKeyHint?: string } = {},
): Promise<WebSearchResults> {
  if (typeof query !== 'string' || !query.trim()) {
    throw new BadRequest('Query is required');
  }
  query = query.trim();
  if (query.length > 500) throw new BadRequest('Query too long');
  const limit = Math.max(1, Math.min(MAX_RESULTS, parseInt(count as string, 10) || 10));
  const locale = opts.locale || null;
  const langCluster = detectLanguageCluster(query);

  // 0. Cross-request result cache (per user × query × count × locale × apiKeyHint)
  const apiKeyHint = opts.apiKeyHint || 'no-key';
  const cacheInput = { userId: opts.userId, query, count: limit, locale, apiKeyHint };
  const cacheHit = searchResultCache.get(cacheInput);
  if (cacheHit) {
    return cacheHit as WebSearchResults;
  }

  return searchResultCache.getOrCreateInFlight(searchResultCache.keyFor(cacheInput), async () => {
    const { results: result, failed } = await searchTinyfish(query, limit, {
      locale: locale || undefined,
    });
    if (failed) logger.warn('tinyfish_search_partial', failed);
    Object.defineProperties(result, {
      expandedQueries: { value: [query] },
      language: { value: langCluster },
      diagnostics: { value: [{ name: 'tinyfish', status: failed ? 'partial' : 'ok' }] },
    });
    searchResultCache.set({ ...cacheInput, result });
    return result as WebSearchResults;
  });
}

/* ═══════════════════════════════════════════════════════════════════
   Image search (unchanged — Bing Images only)
   ═══════════════════════════════════════════════════════════════════ */

const BING_HOST_INTL = process.env.WEB_SEARCH_HOST || 'www.bing.com';
const REQUEST_TIMEOUT = 12_000;
const MAX_NEWS_RESULTS = 15;

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
];

function randomUA() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

interface ImageResult {
  title: string;
  url: string;
  thumbnailUrl: string;
  sourceUrl: string;
}

function decodeEntities(s: string): string {
  return decodeHtmlEntities(s);
}

export function parseBingImageHtml(html: string): ImageResult[] {
  if (!html) return [];
  const results: ImageResult[] = [];
  const seen = new Set();
  const cardRe = /<a[^>]*class="[^"]*iusc[^"]*"[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = cardRe.exec(html)) !== null) {
    const card = m[0];
    const madMatch = card.match(/mad\s*=\s*"([^"]+)"/) || card.match(/m\s*=\s*"([^"]+)"/);
    if (!madMatch) continue;
    try {
      const raw = decodeEntities(madMatch[1]);
      const data = JSON.parse(/^%7b/i.test(raw) ? decodeURIComponent(raw) : raw);
      const imgUrl = data.murl || data.imgurl || data.turl || '';
      const thumbUrl = data.thumburl || data.turl || '';
      const sourceUrl = data.purl || data.curl || '';
      const title = data.t || '';
      if (!imgUrl || seen.has(imgUrl)) continue;
      seen.add(imgUrl);
      results.push({ title, url: imgUrl, thumbnailUrl: thumbUrl, sourceUrl });
      if (results.length >= MAX_NEWS_RESULTS) break;
    } catch (_) {
      /* empty-catch: intentional — one malformed news item is skipped, the rest still parse */
    }
  }
  if (!results.length) {
    const imgRe =
      /<img[^>]*src="(https?:\/\/[^"]+)"[^>]*alt="([^"]*)"[^>]*data-src="(https?:\/\/[^"]+)"/g;
    let im: RegExpExecArray | null;
    while ((im = imgRe.exec(html)) !== null) {
      const thumbUrl = im[1];
      const imgUrl = im[3] || im[1];
      const title = decodeEntities(im[2].trim());
      if (!imgUrl || seen.has(imgUrl)) continue;
      seen.add(imgUrl);
      results.push({ title, url: imgUrl, thumbnailUrl: thumbUrl, sourceUrl: '' });
      if (results.length >= MAX_NEWS_RESULTS) break;
    }
  }
  return results;
}

export async function imageSearch(query: string, count: string | number = 8) {
  if (!query || !String(query).trim()) {
    throw new BadRequest('Query is required');
  }
  const limit = Math.max(1, Math.min(MAX_NEWS_RESULTS, parseInt(count as string, 10) || 8));
  const url = `https://${BING_HOST_INTL}/images/search?q=${encodeURIComponent(query)}&count=${limit + 4}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const r = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': randomUA(),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
      },
      redirect: 'follow',
    });
    clearTimeout(timer);
    if (!r.ok) return [];
    const html = await r.text();
    const capped = html.length > 500_000 ? html.slice(0, 500_000) : html;
    const results = parseBingImageHtml(capped);
    return results.slice(0, limit);
  } catch (e) {
    clearTimeout(timer);
    return [];
  }
}
