import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROVIDER_PRESETS,
  findProviderPresetByUrl,
  getProviderPreset,
} from '@socrates/contracts/provider-presets';
import {
  normalizeCustomProviderUrl,
  resolveUserProviderEndpoint,
  validateUserProviderPatch,
} from '../src/lib/userProviderPolicy.js';

test('catalog has fixed unique ids and URLs and matches only known provider forms', () => {
  assert.equal(new Set(PROVIDER_PRESETS.map((row) => row.id)).size, PROVIDER_PRESETS.length);
  assert.equal(new Set(PROVIDER_PRESETS.map((row) => row.baseUrl)).size, PROVIDER_PRESETS.length);
  for (const preset of PROVIDER_PRESETS) {
    assert.equal(getProviderPreset(preset.id), preset);
    assert.equal(findProviderPresetByUrl(preset.baseUrl), preset);
    assert.equal(findProviderPresetByUrl(preset.baseUrl + '/chat/completions/'), preset);
    assert.equal(findProviderPresetByUrl(preset.baseUrl + '?setting=custom'), undefined);
  }
  assert.equal(findProviderPresetByUrl('https://api.deepseek.com')?.id, 'deepseek');
  assert.equal(findProviderPresetByUrl('https://api.moonshot.cn/v1')?.id, 'kimi');
  assert.equal(findProviderPresetByUrl('https://api.moonshot.ai/v1')?.id, 'kimi-intl');
  assert.equal(findProviderPresetByUrl('https://provider.example.test/v1'), undefined);
});

test('provider writes resolve fixed endpoints but saved credentials cannot change services', () => {
  assert.equal(
    resolveUserProviderEndpoint({ providerId: 'openrouter' }).baseUrl,
    'https://openrouter.ai/api/v1',
  );
  assert.throws(
    () =>
      resolveUserProviderEndpoint({ providerId: 'openai', url: 'https://api.deepseek.com/v1' }),
    { status: 400 },
  );
  assert.doesNotThrow(() =>
    validateUserProviderPatch('https://api.deepseek.com', { providerId: 'deepseek' }),
  );
  assert.throws(
    () => validateUserProviderPatch('https://api.moonshot.cn/v1', { providerId: 'kimi-intl' }),
    { status: 400 },
  );
});

test('custom endpoints resolve when the SSRF guard passes and normalize pasted forms', () => {
  const custom = resolveUserProviderEndpoint({
    providerId: 'custom',
    url: 'https://llm.example.com/v1/chat/completions/',
  });
  assert.equal(custom.id, 'custom');
  assert.equal(custom.baseUrl, 'https://llm.example.com/v1');
  assert.equal(custom.label, 'llm.example.com');

  // A bare URL with no providerId is the custom wire form too.
  const bare = resolveUserProviderEndpoint({ url: 'https://llm.example.com/v1' });
  assert.equal(bare.id, 'custom');
  assert.equal(bare.baseUrl, 'https://llm.example.com/v1');

  // Trailing slashes are dropped consistently.
  assert.equal(normalizeCustomProviderUrl('https://llm.example.com/v1/'), 'https://llm.example.com/v1');
});

test('a custom-shaped request naming a preset URL still resolves to the preset', () => {
  const resolved = resolveUserProviderEndpoint({
    providerId: 'custom',
    url: 'https://api.deepseek.com/v1',
  });
  assert.equal(resolved.id, 'deepseek');
});

test('custom endpoints reject private or malformed URLs', () => {
  for (const url of [
    'http://llm.example.com/v1',
    'https://localhost/v1',
    'https://192.168.1.1/v1',
    'https://169.254.169.254/latest/meta-data',
    'not a url',
    '',
  ]) {
    assert.throws(() => resolveUserProviderEndpoint({ providerId: 'custom', url }), {
      status: 400,
    });
    assert.equal(normalizeCustomProviderUrl(url), null);
  }
});

test('custom rows patch freely but cannot migrate to a different endpoint', () => {
  const stored = 'https://llm.example.com/v1';
  assert.doesNotThrow(() => validateUserProviderPatch(stored, { isActive: true }));
  assert.doesNotThrow(() => validateUserProviderPatch(stored, { label: 'renamed' }));
  assert.doesNotThrow(() =>
    validateUserProviderPatch(stored, { providerId: 'custom', url: stored + '/chat/completions' }),
  );
  assert.throws(
    () => validateUserProviderPatch(stored, { providerId: 'custom', url: 'https://other.example.com/v1' }),
    { status: 400 },
  );
  assert.throws(() => validateUserProviderPatch(stored, { providerId: 'openai' }), { status: 400 });
});

test('truly retired rows may only be deactivated', () => {
  // A row whose URL fails even the custom-endpoint guard (e.g. a private host
  // stored before the guard existed) stays frozen except for deactivation.
  const retired = 'https://10.0.0.1/v1';
  assert.doesNotThrow(() => validateUserProviderPatch(retired, { isActive: false }));
  assert.throws(() => validateUserProviderPatch(retired, { isActive: true }), { status: 400 });
  assert.throws(() => validateUserProviderPatch(retired, { providerId: 'openai' }), {
    status: 400,
  });
});
