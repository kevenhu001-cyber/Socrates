import assert from 'node:assert/strict';
import test from 'node:test';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
const sessionStorage = new Map();
globalThis.sessionStorage = {
  getItem: (key) => sessionStorage.get(key) ?? null,
  setItem: (key, value) => sessionStorage.set(key, String(value)),
  removeItem: (key) => sessionStorage.delete(key),
};
globalThis.window = { CURRENT_USER: null, TIER_KEY_LIMITS: {} };
globalThis.document = { cookie: '' };

const store = await import('../src/config/providerConfig.store.ts');
const service = await import('../src/config/providerConfig.service.ts');
const { LAST_ACTIVE_ID_KEY } = service;

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  };
}

function reset() {
  service.resetProviderConfigForUser();
  storage.clear();
  window.CURRENT_USER = { id: 'user-one' };
  service.setServerBuiltInKeyAvailable(false);
}

test('provider refresh honors saved selection before server active and omits credentials from snapshots', async () => {
  reset();
  service.setServerBuiltInKeyAvailable(true);
  storage.set(LAST_ACTIVE_ID_KEY, 'provider-local');
  const key = 'never-publish-this-secret';
  globalThis.fetch = async () =>
    jsonResponse({
      providers: [
        {
          id: 'provider-server',
          label: 'Server',
          url: 'https://api.deepseek.com',
          model: 'server',
          key: 'server-key',
          isActive: true,
        },
        {
          id: 'provider-local',
          label: 'Local',
          url: 'https://openrouter.ai/api/v1',
          model: 'local',
          key,
          isActive: false,
        },
      ],
    });

  const snapshot = await service.refreshProviderConfig();
  const selected = snapshot.providers.find((provider) => provider.id === 'provider-local');
  assert.equal(snapshot.activeId, 'provider-local');
  assert.equal(snapshot.providers[0].id, 'beagle-built-in');
  assert.equal(selected.hasKey, true);
  assert.equal('key' in selected, false);
  assert.equal(JSON.stringify(snapshot).includes(key), false);
});

test('provider active fallback uses server, built-in, then first custom row', async () => {
  reset();
  storage.set(LAST_ACTIVE_ID_KEY, 'provider-removed');
  let rows = [
    { id: 'provider-first', providerId: 'openai', hasKey: true, label: 'First', model: 'first' },
    {
      id: 'provider-server',
      providerId: 'deepseek',
      hasKey: true,
      label: 'Server',
      model: 'server',
      isActive: true,
    },
  ];
  globalThis.fetch = async () => jsonResponse({ providers: rows });

  assert.equal((await service.refreshProviderConfig()).activeId, 'provider-server');

  service.resetProviderConfigForUser();
  storage.clear();
  service.setServerBuiltInKeyAvailable(true);
  rows = [
    { id: 'provider-first', providerId: 'openai', hasKey: true, label: 'First', model: 'first' },
    {
      id: 'provider-second',
      providerId: 'openrouter',
      hasKey: true,
      label: 'Second',
      model: 'second',
    },
  ];
  assert.equal((await service.refreshProviderConfig()).activeId, 'beagle-built-in');

  service.resetProviderConfigForUser();
  service.setServerBuiltInKeyAvailable(false);
  assert.equal((await service.refreshProviderConfig()).activeId, 'provider-first');
});

test('an unsupported saved endpoint is shown as retired and cannot be activated or resaved', async () => {
  reset();
  const requests = [];
  storage.set(LAST_ACTIVE_ID_KEY, 'retired');
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    return jsonResponse({
      providers: [
        {
          id: 'retired',
          label: 'Old',
          url: 'https://legacy.example.test/v1',
          hasKey: true,
          isActive: true,
        },
        {
          id: 'known',
          label: 'Known',
          providerId: 'deepseek',
          model: 'deepseek-chat',
          hasKey: true,
        },
      ],
    });
  };
  const state = await service.refreshProviderConfig();
  assert.equal(state.activeId, 'known');
  assert.equal(state.providers[0].providerId, null);
  assert.equal(state.providers[0].url, '');
  await service.setActiveProvider('retired');
  await service.saveProviderConfig();
  assert.equal(service.getProviderConfigSnapshot().activeId, 'known');
  assert.equal(
    requests.some(({ url }) => String(url).includes('/retired')),
    false,
  );
  const patch = requests.find(({ options }) => options.method === 'PATCH');
  assert.ok(patch);
  assert.equal('url' in JSON.parse(patch.options.body), false);
});

test('missing user and user-switch reset clear provider state and key drafts', async () => {
  reset();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('/api/v2/api-key?'))
      return jsonResponse({
        providers: [
          {
            id: 'provider-one',
            label: 'Provider',
            url: 'https://api.openai.com/v1',
            model: 'model',
            hasKey: true,
          },
        ],
      });
    return jsonResponse({ ok: true });
  };

  await service.refreshProviderConfig();
  service.updateProviderField('provider-one', 'key', 'user-one-secret');
  assert.equal(store.getProviderConfigSnapshot().providers.length, 1);

  window.CURRENT_USER = null;
  await service.refreshProviderConfig();
  assert.equal(store.getProviderConfigSnapshot().providers.length, 0);
  assert.equal(store.getProviderConfigSnapshot().activeId, null);
  const callsWithoutUser = calls.length;

  window.CURRENT_USER = { id: 'user-two' };
  await service.refreshProviderConfig();
  service.resetProviderConfigForUser();
  window.CURRENT_USER = { id: 'user-three' };
  await service.refreshProviderConfig();
  await service.saveProviderConfig();

  const update = calls.find((call) => call.options.method === 'PATCH');
  assert.equal(callsWithoutUser, 1);
  assert.ok(update);
  assert.equal('key' in JSON.parse(update.options.body), false);
  assert.equal(
    JSON.stringify(store.getProviderConfigSnapshot()).includes('user-one-secret'),
    false,
  );
});

test('the browser expresses the selected effort and leaves vendor encoding to the server', async () => {
  reset();
  const { buildChatRequestBody } = await import('../src/chat/api/requestBody.ts');
  store.publishProviderConfig({
    providers: [
      { id: 'minimax', model: 'MiniMax-M3.1-Flash-Preview', label: 'MiniMax', hasKey: true },
    ],
    activeId: 'minimax',
  });
  storage.set('socrates-reasoning-effort', 'low');
  try {
    const body = buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7);
    assert.equal(body.reasoning_effort, 'low');
    /* The browser must not inject vendor fields. MiniMax's reasoning_split
       and its thinking switch are resolved server-side from the real model —
       the built-in model's name is deliberately hidden from the browser, so
       a name-based guess in the SPA cannot be right for it. */
    assert.equal('extra_body' in body, false);
  } finally {
    reset();
  }
});

test('the effort intent is sent for models whose family ignores effort levels', async () => {
  reset();
  const { buildChatRequestBody } = await import('../src/chat/api/requestBody.ts');
  store.publishProviderConfig({
    providers: [{ id: 'minimax', model: 'MiniMax-M3', label: 'MiniMax', hasKey: true }],
    activeId: 'minimax',
  });
  storage.set('socrates-reasoning-effort', 'low');
  try {
    const body = buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7);
    /* MiniMax-M3 accepts the field but ignores it. The server knows that and
       drops it; the browser only states what the user picked. */
    assert.equal(body.reasoning_effort, 'low');
    assert.equal('extra_body' in body, false);
  } finally {
    reset();
  }
});

test('Instant remains available across all providers without a model allowlist', async () => {
  const { buildChatRequestBody } = await import('../src/chat/api/requestBody.ts');
  for (const model of [
    'MiniMax-M3',
    'MiniMax-M3.1-Flash-Preview',
    'deepseek-chat',
    'Qwen3-32B',
    'gpt-5.2',
    'custom-model',
    '',
  ]) {
    reset();
    storage.set('socrates-reasoning-effort', 'instant');
    store.publishProviderConfig({
      providers: [{ id: 'active', model, label: model, hasKey: true }],
      activeId: 'active',
    });
    const body = buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7);
    assert.equal(body.reasoning_effort, 'none', model);
    assert.equal(storage.get('socrates-reasoning-effort'), 'instant');
  }
  reset();
});

test('the request body follows the capability the server published', async () => {
  const { buildChatRequestBody } = await import('../src/chat/api/requestBody.ts');
  const publish = (capabilities) => {
    reset();
    storage.set('socrates-reasoning-effort', 'instant');
    store.publishProviderConfig({
      providers: [{ id: 'active', model: 'kimi-k3', label: 'Kimi', hasKey: true, capabilities }],
      activeId: 'active',
    });
  };

  /* The model always reasons: an Instant request would be rejected by the
     server, so the closest level the app has is sent instead. */
  publish({ isReasoning: true, supportsInstant: false, supportsEffort: true });
  assert.equal(
    buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7).reasoning_effort,
    'low',
  );

  /* The model has neither Instant nor effort levels: no effort parameter
     goes on the wire at all. */
  publish({ isReasoning: true, supportsInstant: false, supportsEffort: false });
  assert.equal(
    'reasoning_effort' in buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7),
    false,
  );

  /* A model that supports Instant keeps the standard no-thinking field. */
  publish({ isReasoning: true, supportsInstant: true, supportsEffort: true });
  assert.equal(
    buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7).reasoning_effort,
    'none',
  );

  /* Nothing published → the intent is forwarded and the server decides. */
  publish(undefined);
  assert.equal(
    buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7).reasoning_effort,
    'none',
  );
  reset();
});

test('chat request pins the selected provider rather than relying on server active state', async () => {
  reset();
  const { buildChatRequestBody } = await import('../src/chat/api/requestBody.ts');
  const id = 'a9fcb19b-47cc-4b68-a993-7e5d8b5cb299';
  store.publishProviderConfig({
    providers: [{ id, model: 'custom', label: 'Custom', hasKey: true }],
    activeId: id,
  });
  assert.equal(buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7).providerId, id);
  store.publishProviderConfig({
    providers: [{ id: 'beagle-built-in', model: '', label: 'Beagle', hasKey: true }],
    activeId: 'beagle-built-in',
  });
  assert.equal(
    buildChatRequestBody([{ role: 'user', content: 'Hello' }], 100, 0.7).providerId,
    'beagle-built-in',
  );
  reset();
});
