/** Native text-to-image generation: renders through the user's configured
    image model and stores the result in their library. The model-facing
    output carries the exact Markdown to embed — the same contract the
    image composer mode's system prompt already describes. */
import { getActiveApiKey } from '../../../../services/core/apiKey.js';
import {
  generateImageToFile,
  ImageProviderError,
  resolveImageModel,
} from '../../../../services/core/imageGeneration.js';
import { TOOL_NAMES } from '../../../../services/tools/toolNames.js';
import type { ToolExecutor, ToolExecutionResult } from './types.js';
import type { ToolResult } from '../types.js';

export function createGenerateImageExecutor(deps?: {
  getActiveApiKey?: typeof getActiveApiKey;
  resolveImageModel?: typeof resolveImageModel;
  generateImageToFile?: typeof generateImageToFile;
}): ToolExecutor {
  const getKey = deps?.getActiveApiKey ?? getActiveApiKey;
  const resolveModel = deps?.resolveImageModel ?? resolveImageModel;
  const generate = deps?.generateImageToFile ?? generateImageToFile;
  const execute: ToolExecutor = async (
  args,
  call,
  ctx,
): Promise<ToolExecutionResult> => {
  const finish = (result: ToolResult, artifacts: Array<{ id: string; name: string; mimeType: string }> = []) => {
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: TOOL_NAMES.imageGeneration,
      ok: result.status === 'completed',
      artifacts,
      ...result,
    });
    return { result };
  };
  const fail = (error: string, output: string, retryable = false) =>
    finish({ status: 'failed', error, errorCode: error, output, retryable });

  const prompt = typeof args.prompt === 'string' ? args.prompt.trim().slice(0, 2000) : '';
  if (!prompt) return fail('invalid_prompt', 'The prompt argument must be a non-empty string.', true);
  const userId = ctx.req.userId;
  if (!userId) return fail('generation_requires_auth', 'Image generation requires a signed-in user.');

  ctx.emitter.event('tool_progress', { id: call.id, phase: 'generating', elapsedMs: 0 });
  try {
    const [provider, model] = await Promise.all([
      getKey(userId).catch(() => null),
      resolveModel(userId).catch(() => null),
    ]);
    if (!provider?.keyPlaintext || !provider.url || !model) {
      return fail(
        'image_provider_not_configured',
        'Image generation is not configured: no image model is set. Tell the user they can pick one in Settings → Account → image model, then offer to continue once configured. Do not invent or embed an image.',
      );
    }
    const stored = await generate(
      userId,
      { url: provider.url, keyPlaintext: provider.keyPlaintext },
      model,
      prompt,
      ctx.abortSignal,
    );
    /* The exact Markdown is given so the reply embeds the stored copy, not
       an invented URL; the alt text keeps the user's phrasing short. */
    const output =
      `Image generated and saved to the user's library. Embed it in your reply with exactly this Markdown on its own line:\n` +
      `![${prompt.slice(0, 80).replace(/[[\]\\]/g, '')}](${stored.url})\n` +
      `Then confirm briefly in the user's language. Do not describe the image as a link, do not embed any other image URL, and do not claim the generation failed.`;
    /* Registered in the same shape code_interpreter artifacts use, so the
       transcript renders the rich file tile (lightbox, preview) instead of
       depending on the model copying the Markdown exactly. */
    const artifact = { id: stored.id, name: stored.name, mimeType: 'image/png' };
    return finish(
      { status: 'completed', output, retryable: false, artifactFileIds: [artifact] },
      [artifact],
    );
  } catch (error) {
    if (error instanceof ImageProviderError) {
      const transient = error.status === 429 || error.status >= 500;
      return fail(
        'image_provider_error',
        `The image provider rejected the request (${error.message}). ${transient ? 'You may retry once with a simpler prompt.' : 'Do not retry the same prompt; adjust it or tell the user the provider refused it.'}`,
        transient,
      );
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return fail(
        'image_generation_cancelled',
        'The image generation was cancelled by the user. Do not retry it on your own; wait for what they ask next.',
      );
    }
    console.warn('[generate_image] generation failed', { turnId: ctx.turnId });
    return fail(
      'image_generation_failed',
      'Image generation failed unexpectedly. Apologize briefly and offer alternatives instead of embedding an image.',
      true,
    );
  }
  };
  return execute;
}

export const executeGenerateImage = createGenerateImageExecutor();
