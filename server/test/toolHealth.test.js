/*
 * toolHealth — the cross-turn breaker.
 *
 * The per-turn policy forgets its failures when the turn ends, so a broken
 * connector used to cost the same three failed rounds on every later question.
 * These cases pin the three properties that make the breaker safe: it counts
 * only tool-side failures, it scopes per user and per tool, and it always
 * expires on its own.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolHealthStore, isToolHealthFailure } from '../src/services/tools/toolHealth.js';

/** A store on a manual clock, with the env knobs neutralised. */
function createStore(overrides = {}) {
  let now = 1_000_000;
  const store = createToolHealthStore({
    threshold: 3,
    ttlMs: 60_000,
    maxEntries: 100,
    disabled: false,
    now: () => now,
    ...overrides,
  });
  return { store, advance: (ms) => (now += ms) };
}

test('a code names a broken tool, not a bad call', () => {
  for (const code of [
    'arguments_parse_failed',
    'arguments_schema_failed',
    'arguments_too_large',
    'arguments_truncated',
    'invalid_tool_arguments',
    'invalid_query',
    'result_page_unavailable',
    'illustration_not_supported',
    'unknown_tool',
    'tool_not_available',
    'duplicate_tool_call',
    'tool_budget_exhausted',
    'tool_cancelled',
    '',
  ]) {
    assert.equal(isToolHealthFailure(code), false, `${code} must not count`);
  }
  for (const code of [
    'tool_execution_failed',
    'tool_dispatch_failed',
    'github_auth_expired',
    'image_search_unavailable',
  ]) {
    assert.equal(isToolHealthFailure(code), true, `${code} must count`);
  }
});

test('a tool stays available until it reaches the threshold', () => {
  const { store } = createStore();
  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  assert.deepEqual(store.unavailable('user-1'), []);

  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  assert.deepEqual(store.unavailable('user-1'), ['github_search']);
});

test('a success clears the history', () => {
  const { store } = createStore();
  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  store.note('user-1', 'github_search', false, 'tool_execution_failed');
  assert.deepEqual(store.unavailable('user-1'), ['github_search']);

  store.note('user-1', 'github_search', true, '');
  assert.deepEqual(store.unavailable('user-1'), []);
});

test('the model getting the call wrong never hides a healthy tool', () => {
  const { store } = createStore();
  for (let i = 0; i < 6; i += 1) {
    store.note('user-1', 'web_search', false, 'arguments_schema_failed');
    store.note('user-1', 'web_search', false, 'invalid_query');
  }
  assert.deepEqual(store.unavailable('user-1'), []);
});

test('the entry expires on its own', () => {
  const { store, advance } = createStore();
  for (let i = 0; i < 3; i += 1) {
    store.note('user-1', 'github_search', false, 'tool_execution_failed');
  }
  assert.deepEqual(store.unavailable('user-1'), ['github_search']);

  advance(59_000);
  assert.deepEqual(store.unavailable('user-1'), ['github_search']);

  advance(2_000);
  assert.deepEqual(store.unavailable('user-1'), []);
});

test('failures are scoped per user and per tool', () => {
  const { store } = createStore();
  for (let i = 0; i < 3; i += 1) {
    store.note('user-1', 'github_search', false, 'tool_execution_failed');
  }
  assert.deepEqual(store.unavailable('user-1'), ['github_search']);
  assert.deepEqual(store.unavailable('user-2'), []);
  assert.deepEqual(store.unavailable(undefined), []);
});

test('a disconnected user id records nothing', () => {
  const { store } = createStore();
  for (let i = 0; i < 3; i += 1) {
    store.note(undefined, 'github_search', false, 'tool_execution_failed');
  }
  assert.deepEqual(store.unavailable(undefined), []);
});

test('the store stays bounded by dropping the stalest entry', () => {
  const { store } = createStore({ maxEntries: 2 });
  for (const user of ['user-1', 'user-2', 'user-3']) {
    for (let i = 0; i < 3; i += 1) {
      store.note(user, 'github_search', false, 'tool_execution_failed');
    }
  }
  assert.deepEqual(store.unavailable('user-1'), []);
  assert.deepEqual(store.unavailable('user-2'), ['github_search']);
  assert.deepEqual(store.unavailable('user-3'), ['github_search']);
});

test('the breaker can be switched off entirely', () => {
  const { store } = createStore({ disabled: true });
  for (let i = 0; i < 5; i += 1) {
    store.note('user-1', 'github_search', false, 'tool_execution_failed');
  }
  assert.deepEqual(store.unavailable('user-1'), []);
});
