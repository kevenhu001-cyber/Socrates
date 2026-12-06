import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROVIDER_PRESETS,
  findProviderPresetByUrl,
  getProviderPreset,
} from '@socrates/contracts/provider-presets';
import {
  resolveUserProviderPreset,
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
    resolveUserProviderPreset({ providerId: 'openrouter' }).baseUrl,
    'https://openrouter.ai/api/v1',
  );
  assert.throws(
    () => resolveUserProviderPreset({ providerId: 'openai', url: 'https://api.deepseek.com/v1' }),
    { status: 400 },
  );
  assert.doesNotThrow(() =>
    validateUserProviderPatch('https://api.deepseek.com', { providerId: 'deepseek' }),
  );
  assert.throws(
    () => validateUserProviderPatch('https://api.moonshot.cn/v1', { providerId: 'kimi-intl' }),
    { status: 400 },
  );
  const retired = 'https://provider.example.test/v1';
  assert.doesNotThrow(() => validateUserProviderPatch(retired, { isActive: false }));
  assert.throws(() => validateUserProviderPatch(retired, { isActive: true }), { status: 400 });
  assert.throws(() => validateUserProviderPatch(retired, { providerId: 'openai' }), {
    status: 400,
  });
});
