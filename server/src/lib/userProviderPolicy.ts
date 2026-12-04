import {
  findProviderPresetByUrl,
  getProviderPreset,
  type ProviderPreset,
} from '@socrates/contracts/provider-presets';
import { BadRequest } from './errors.js';

const PRESET_REQUIRED = 'Choose a supported provider preset. Custom provider URLs are not allowed.';

/** For old clients the URL is an identifier only; it is never persisted verbatim. */
export function resolveUserProviderPreset(input: {
  providerId?: unknown;
  url?: unknown;
}): ProviderPreset {
  const selected =
    input.providerId === undefined
      ? findProviderPresetByUrl(input.url)
      : getProviderPreset(input.providerId);
  if (
    !selected ||
    (input.url !== undefined && findProviderPresetByUrl(input.url)?.id !== selected.id)
  ) {
    throw new BadRequest(PRESET_REQUIRED);
  }
  return selected;
}

export function validateUserProviderPatch(existingUrl: string, input: Record<string, unknown>) {
  const stored = findProviderPresetByUrl(existingUrl);
  if (!stored) {
    if (input.isActive === false && Object.keys(input).length === 1) return;
    throw new BadRequest(
      'This legacy provider is unsupported. Remove it or add a new preset with its own API key.',
    );
  }
  if (input.providerId !== undefined || input.url !== undefined) {
    if (resolveUserProviderPreset(input).id !== stored.id) {
      throw new BadRequest('A saved provider cannot change services. Add a new preset instead.');
    }
  }
}
