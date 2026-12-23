import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGenerateImageExecutor,
  executeGenerateImage,
} from '../src/routes/chat/pipeline/executors/generateImage.js';
import {
  GENERATE_IMAGE_TOOL,
  ImageProviderError,
} from '../src/services/core/imageGeneration.js';
import { createToolRegistry } from '../src/services/tools/toolCapabilityCatalog.js';

const harness = () => {
  const events = [];
  return {
    events,
    ctx: {
      emitter: { event: (name, data) => events.push({ name, data }) },
      req: { userId: 'user-1' },
    },
    call: { id: 'call_1', name: 'generate_image' },
  };
};

test('generate_image tool schema is well-formed', () => {
  assert.equal(GENERATE_IMAGE_TOOL.type, 'function');
  assert.equal(GENERATE_IMAGE_TOOL.function.name, 'generate_image');
  assert.deepEqual(GENERATE_IMAGE_TOOL.function.parameters.required, ['prompt']);
});

test('generate_image is gated on imageGenerationEnabled in the registry', () => {
  const off = createToolRegistry({});
  assert.equal(off.get('generate_image')?.enabled, false);
  assert.ok(!off.definitions.some((d) => d.function?.name === 'generate_image'));
  const on = createToolRegistry({ imageGenerationEnabled: true });
  assert.equal(on.get('generate_image')?.enabled, true);
  assert.ok(on.definitions.some((d) => d.function?.name === 'generate_image'));
});

test('generate_image rejects an empty prompt as retryable input error', async () => {
  const { ctx, call, events } = harness();
  const { result } = await executeGenerateImage({ prompt: '  ' }, call, ctx);
  assert.equal(result.status, 'failed');
  assert.equal(result.errorCode, 'invalid_prompt');
  assert.equal(events.at(-1).data.ok, false);
});

test('generate_image explains the missing configuration instead of failing opaquely', async () => {
  const { ctx, call } = harness();
  const execute = createGenerateImageExecutor({
    getActiveApiKey: async () => ({ url: 'https://api.example/v1', keyPlaintext: 'k' }),
    resolveImageModel: async () => null,
  });
  const { result } = await execute({ prompt: 'a lighthouse' }, call, ctx);
  assert.equal(result.status, 'failed');
  assert.equal(result.errorCode, 'image_provider_not_configured');
  assert.match(result.output, /not configured/i);
});

test('generate_image returns exact embeddable markdown for the stored file', async () => {
  const { ctx, call } = harness();
  const execute = createGenerateImageExecutor({
    getActiveApiKey: async () => ({ url: 'https://api.example/v1', keyPlaintext: 'k' }),
    resolveImageModel: async () => 'image-model-x',
    generateImageToFile: async (userId, provider, model, prompt) => {
      assert.equal(userId, 'user-1');
      assert.equal(model, 'image-model-x');
      assert.equal(prompt, 'a lighthouse');
      return { id: 'f1', name: 'a lighthouse.png', url: '/api/files/f1/raw' };
    },
  });
  const { result } = await execute({ prompt: 'a lighthouse' }, call, ctx);
  assert.equal(result.status, 'completed');
  assert.match(result.output, /!\[a lighthouse\]\(\/api\/files\/f1\/raw\)/);
  assert.match(result.output, /exactly this Markdown/);
});

test('transient provider failures are retryable, refusals are not', async () => {
  const { ctx, call } = harness();
  const failing = (status) =>
    createGenerateImageExecutor({
      getActiveApiKey: async () => ({ url: 'https://api.example/v1', keyPlaintext: 'k' }),
      resolveImageModel: async () => 'image-model-x',
      generateImageToFile: async () => {
        throw new ImageProviderError('upstream said no', status);
      },
    });
  const busy = await failing(429)({ prompt: 'x' }, call, ctx);
  assert.equal(busy.result.retryable, true);
  assert.match(busy.result.output, /retry once/);
  const refused = await failing(400)({ prompt: 'x' }, call, ctx);
  assert.equal(refused.result.retryable, false);
  assert.match(refused.result.output, /Do not retry/);
});
