import {
  findProviderPresetByUrl,
  getProviderPreset,
} from '@socrates/contracts/provider-presets';
import { BadRequest } from './errors.js';
import { isAllowedProviderUrl } from './providerUrl.js';

const ENDPOINT_INVALID =
  'Enter a supported provider preset or a public https endpoint for a custom provider.';

/** A user-entered OpenAI-compatible endpoint, either a known preset or a custom base URL. */
export interface UserProviderEndpoint {
  /** Preset id when the endpoint matches the catalog; 'custom' otherwise. */
  id: string;
  /** Display name — the preset label, or the custom host. */
  label: string;
  /** Canonical base URL actually persisted and proxied. */
  baseUrl: string;
}

/* Custom providers are identified by their normalized base URL rather than a
 * catalog id: no `providerId` exists for them. The URL is normalized the same
 * way presets are matched — trailing slash and a pasted `/chat/completions`
 * suffix are dropped — so the stored value is always the API base. */
export function normalizeCustomProviderUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (!isAllowedProviderUrl(trimmed)) return null;
  return trimmed.replace(/\/+$/, '');
}

function customEndpoint(url: string): UserProviderEndpoint {
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    host = url;
  }
  return { id: 'custom', label: host, baseUrl: url };
}

/**
 * Resolve a create/update payload to the endpoint it points at.
 * - `{ providerId }` selects a catalog preset (the legacy wire form).
 * - `{ providerId: 'custom', url }` or a bare `{ url }` that is not a preset
 *   selects a custom OpenAI-compatible endpoint, subject to the SSRF guard.
 * - A `{ url }` that exactly matches a preset still resolves to that preset,
 *   so old clients keep working unchanged.
 */
export function resolveUserProviderEndpoint(input: {
  providerId?: unknown;
  url?: unknown;
}): UserProviderEndpoint {
  if (input.providerId !== undefined && input.providerId !== 'custom') {
    const selected = getProviderPreset(input.providerId);
    if (
      !selected ||
      (input.url !== undefined && findProviderPresetByUrl(input.url)?.id !== selected.id)
    ) {
      throw new BadRequest(ENDPOINT_INVALID);
    }
    return selected;
  }
  const normalized = typeof input.url === 'string' ? normalizeCustomProviderUrl(input.url) : null;
  if (!normalized) throw new BadRequest(ENDPOINT_INVALID);
  const preset = findProviderPresetByUrl(normalized);
  if (preset) return preset;
  /* `providerId: 'custom'` (or no providerId at all) with a non-preset URL:
     this is the custom-provider path. */
  return customEndpoint(normalized);
}

/** Back-compat shim for the migrate route: resolve the endpoint, whatever its kind. */
export function resolveUserProviderPreset(input: {
  providerId?: unknown;
  url?: unknown;
}): UserProviderEndpoint {
  return resolveUserProviderEndpoint(input);
}

export function validateUserProviderPatch(existingUrl: string, input: Record<string, unknown>) {
  if (input.providerId !== undefined || input.url !== undefined) {
    const next = resolveUserProviderEndpoint(input);
    const storedBase =
      findProviderPresetByUrl(existingUrl)?.baseUrl ?? normalizeCustomProviderUrl(existingUrl);
    if (!storedBase || next.baseUrl !== storedBase) {
      throw new BadRequest(
        'A saved provider cannot change endpoints. Add a new connection instead.',
      );
    }
    return;
  }
  if (!findProviderPresetByUrl(existingUrl) && !normalizeCustomProviderUrl(existingUrl)) {
    /* Truly retired rows (neither preset nor valid custom endpoint) may only
       be deactivated; anything else would resurrect an endpoint the guard
       rejects today. */
    if (input.isActive === false && Object.keys(input).length === 1) return;
    throw new BadRequest(
      'This legacy provider is unsupported. Remove it or add a new connection with its own API key.',
    );
  }
}
