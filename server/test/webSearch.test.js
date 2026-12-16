import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { webSearch } from '../src/services/webSearch.js';
import { clear } from '../src/lib/searchResultCache.js';

const originalKey = process.env.TINYFISH_API_KEY;

afterEach(() => {
  clear();
  if (originalKey === undefined) delete process.env.TINYFISH_API_KEY;
  else process.env.TINYFISH_API_KEY = originalKey;
});

const item = (n, page = 0) => ({
  position: n + 1,
  site_name: 'example.org',
  title: 'Result ' + page + '-' + n,
  snippet: 'Evidence snippet ' + page + '-' + n,
  url: 'https://example.org/' + page + '/' + n,
  date: '2026-01-02',
});

const payload = (count, page = 0) =>
  JSON.stringify({
    query: 'q',
    results: Array.from({ length: count }, (_, n) => item(n, page)),
    total_results: count,
    page,
  });

const json = (body, status = 200) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('TinyFish receives the query, purpose, locale and API key and results are normalized', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    calls.push({ input: String(input), init });
    return json(
      JSON.stringify({
        results: [
          item(0),
          { ...item(1), url: 'javascript:alert(1)' },
          { ...item(1), title: '', snippet: '' },
          item(1),
        ],
      }),
    );
  });

  const results = await webSearch('Python 3.13 release', 3, {
    userId: 'user-a',
    locale: 'zh-CN',
  });

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].input);
  assert.equal(url.origin, 'https://api.search.tinyfish.ai');
  assert.equal(url.searchParams.get('query'), 'Python 3.13 release');
  assert.equal(url.searchParams.get('language'), 'zh');
  assert.equal(url.searchParams.get('location'), 'CN');
  assert.equal(url.searchParams.get('page'), '0');
  assert.match(url.searchParams.get('purpose'), /Python 3\.13 release/);
  assert.equal(calls[0].init.headers['X-API-Key'], 'tinyfish-test-key');
  assert.equal(results.length, 2);
  assert.equal(results[0].source, 'tinyfish');
  assert.equal(results[0].url, 'https://example.org/0/0');
  assert.equal(results[0].date, '2026-01-02');
  assert.equal(JSON.stringify(results).includes('tinyfish-test-key'), false);
});

test('explicit news and paper queries use TinyFish domain types', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const types = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    types.push(new URL(String(input)).searchParams.get('domain_type'));
    return json(payload(1));
  });
  await webSearch('AI news today', 1, { userId: 'user-a' });
  await webSearch('quantum computing research paper', 1, { userId: 'user-a' });
  await webSearch('Python release notes', 1, { userId: 'user-a' });
  assert.deepEqual(types, ['news', 'research_paper', null]);
});

test('count above ten fetches the next TinyFish page and merges unique results', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const page = Number(new URL(String(input)).searchParams.get('page'));
    pages.push(page);
    return json(payload(page === 0 ? 10 : 5, page));
  });

  const results = await webSearch('pagination query', 12, { userId: 'user-a', locale: 'en-US' });
  assert.deepEqual(pages.sort(), [0, 1]);
  assert.equal(results.length, 12);
  assert.equal(new Set(results.map((r) => r.url)).size, 12);
});

test('either transiently failed page can preserve the other page’s evidence', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const params = new URL(String(input)).searchParams;
    const page = Number(params.get('page'));
    const missing = Number(params.get('query').slice(-1));
    pages.push(page);
    return page === missing ? json('{}', 503) : json(payload(10, page));
  });

  for (const missing of [0, 1]) {
    const query = 'partial pagination ' + missing;
    const opts = { userId: 'user-a' };
    const results = await webSearch(query, 12, opts);
    assert.deepEqual(
      results.map((r) => r.url),
      Array.from({ length: 10 }, (_, n) => item(n, 1 - missing).url),
    );
    assert.equal(results.diagnostics[0].status, 'partial');
    assert.strictEqual(await webSearch(query, 12, opts), results);
  }
  assert.deepEqual(pages, [0, 1, 0, 1], 'a partial response is cached without extra calls');
});

test('unavailable search is not a successful empty or partial result', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const cases = new Map([
    ['empty', [200, 200]],
    ['unavailable', [200, 503]],
    ['quota', [503, 402]],
    ['forbidden', [200, 403]],
  ]);
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const params = new URL(String(input)).searchParams;
    const page = Number(params.get('page'));
    const query = params.get('query');
    const status = cases.get(query)[page];
    pages.push(page);
    return json(status === 200 ? payload(query === 'forbidden' ? 10 : 0, page) : '{}', status);
  });

  const opts = { userId: 'user-a' };
  assert.deepEqual(await webSearch('empty', 12, opts), []);
  for (const [query, diagnostics, retryable, scope] of [
    ['unavailable', 'tinyfish_upstream_503', true, 'optional_page'],
    ['quota', 'tinyfish_quota_exceeded', false, 'provider'],
    ['forbidden', 'tinyfish_forbidden', false, 'provider'],
  ]) {
    await assert.rejects(webSearch(query, 12, opts), { diagnostics, retryable, scope });
  }
  assert.deepEqual(pages, [0, 1, 0, 1, 0, 1, 0, 1]);
});

test('completed TinyFish searches are cached per user, query, count and locale', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return json(payload(2));
  });
  const opts = { userId: 'user-a', locale: 'en-US' };
  const first = await webSearch('cache query', 2, opts);
  const second = await webSearch('cache query', 2, opts);
  assert.equal(calls, 1);
  assert.strictEqual(first, second);
  await webSearch('cache query', 2, { ...opts, userId: 'user-b' });
  assert.equal(calls, 2);
});

test('missing TinyFish API key fails before any upstream request', async (t) => {
  delete process.env.TINYFISH_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return json(payload(1));
  });
  await assert.rejects(webSearch('missing key query', 2, { userId: 'user-a' }), (error) => {
    assert.equal(error.diagnostics, 'missing_tinyfish_api_key');
    assert.equal(error.retryable, false);
    return true;
  });
  assert.equal(calls, 0);
});

test('TinyFish HTTP errors map to stable diagnostics and retry policy', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  t.mock.method(globalThis, 'fetch', async (input) => {
    const query = new URL(String(input)).searchParams.get('query');
    const status = Number(query.match(/\d+$/)[0]);
    return json(JSON.stringify({ code: 'UPSTREAM_' + status }), status);
  });

  for (const [status, diagnostic, retryable] of [
    [401, 'tinyfish_unauthorized', false],
    [402, 'tinyfish_quota_exceeded', false],
    [429, 'tinyfish_rate_limited', false],
    [500, 'tinyfish_upstream_500', true],
  ]) {
    await assert.rejects(webSearch('status ' + status, 2, { userId: 'user-a' }), (error) => {
      assert.ok(error.diagnostics.startsWith(diagnostic), error.diagnostics);
      assert.equal(error.retryable, retryable);
      return true;
    });
  }
});

test('malformed TinyFish JSON is rejected instead of inventing results', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  t.mock.method(globalThis, 'fetch', async () => new Response('not json', { status: 200 }));
  await assert.rejects(webSearch('bad json query', 2, { userId: 'user-a' }), (error) => {
    assert.equal(error.diagnostics, 'tinyfish_invalid_response');
    assert.equal(error.retryable, false);
    return true;
  });
});

test('page overlap does not hide the third second-page result or exceed the result cap', async (t) => {
  process.env.TINYFISH_API_KEY = 'tinyfish-test-key';
  const notice = {
    title: '第38届腾飞杯校级通知',
    url: 'https://dean.xjtu.edu.cn/info/1091/10697.htm',
    snippet: '参赛报名在1月8日前；3月8日前完成院级选推。',
    position: 3,
  };
  const first = Array.from({ length: 10 }, (_, n) => item(n));
  const later = [first[0], first[1], notice, item(3, 1), item(4, 1)];
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const page = Number(new URL(String(input)).searchParams.get('page'));
    pages.push(page);
    return json(JSON.stringify({ results: page === 0 ? first : later }));
  });

  const results = await webSearch('腾飞杯 学生报名 院级选推', 20, { userId: 'user-a' });
  assert.deepEqual(pages, [0, 1]);
  assert.deepEqual(
    results.map((result) => result.url),
    [...first.map((result) => result.url), notice.url, later[3].url],
  );
  assert.equal(results[10].snippet, notice.snippet);
});
