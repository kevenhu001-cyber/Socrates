import { apiFetch } from '../util/api/index.ts';
import { showToast } from '../ui/toast.js';
import { getCurrentUser } from '../auth/sessionIdentity.ts';
import { i18n } from '../ui/legacyI18n.ts';
import {
  findProviderPresetByUrl,
  getProviderPreset,
  type ProviderCapabilities,
  type ProviderPresetId,
} from '@socrates/contracts';
import {
  getProviderConfigSnapshot,
  publishProviderConfig,
  resetProviderConfig,
  subscribeToProviderConfig,
} from './providerConfig.store.ts';
import type {
  ProviderConfig,
  ProviderConfigErrors,
  ProviderConfigSnapshot,
  ProviderErrorField,
  ProviderField,
  ProviderFieldValue,
  ProviderSaveResult,
  InstantEncoding,
} from './providerConfig.types.ts';
import { INSTANT_ENCODING_OPTIONS } from './providerConfig.types.ts';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';

declare global {
  interface Window {
    TIER_KEY_LIMITS?: Record<string, number>;
  }
}

export const LAST_ACTIVE_ID_KEY = 'socrates-last-active-id';
let serverBuiltInKeyAvailable = false;

export function setServerBuiltInKeyAvailable(available: boolean): void {
  serverBuiltInKeyAvailable = available;
}

/* Save and activation failures surface as toasts in the middle of an action,
   so they follow the UI language like every other string. `i18n` is the
   shared window.t + fallback helper; the `{name}` fill keeps the sentence
   whole per locale instead of concatenating fragments. */
function toast(key: string, fallback: string, vars?: Record<string, string | number>): string {
  const text = i18n(key, fallback);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

const BUILT_IN_ID = 'beagle-built-in';
const BUILT_IN_BASE: ProviderConfig = Object.freeze({
  id: BUILT_IN_ID,
  label: 'Beagle',
  providerId: null,
  url: '/api/minimax/v1',
  model: '',
  vision: true,
  isBuiltIn: true,
  hasKey: true,
  instantEncoding: null,
});

/* Input credentials live only in this service closure. Provider snapshots and
   React subscriptions carry the configured flag, never plaintext keys. */
const credentialDrafts = new Map<string, string>();
let builtInModel = '';

export { getProviderConfigSnapshot, subscribeToProviderConfig };

export function saveLastActiveId(id: string | null | undefined): void {
  try {
    if (!id || id === 'null' || id === 'undefined') localStorage.removeItem(LAST_ACTIVE_ID_KEY);
    else localStorage.setItem(LAST_ACTIVE_ID_KEY, String(id));
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: config/providerConfig.service.ts', 'expected');
    /* Storage is optional; the in-memory selection remains authoritative. */
  }
}

export function loadLastActiveId(): string | null {
  try {
    const value = localStorage.getItem(LAST_ACTIVE_ID_KEY);
    return value && value !== 'null' && value !== 'undefined' ? value : null;
  } catch {
    return null;
  }
}

export function setBuiltInProviderModel(model: string | null | undefined): void {
  if (typeof model === 'string' && model.trim()) builtInModel = model.trim();
  const current = getProviderConfigSnapshot();
  const providers = current.providers.map((provider) =>
    provider.id === BUILT_IN_ID ? { ...provider, model: builtInModel } : provider,
  );
  publishProviderConfig({ providers });
}

export function resetProviderConfigForUser(): void {
  credentialDrafts.clear();
  resetProviderConfig();
}

/** Capability summary as the server publishes it. Every field is coerced to
 * a strict boolean: a forged or malformed value must not be able to look
 * like "supported" through truthiness. */
function normalizeCapabilities(raw: unknown): ProviderCapabilities | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const source = raw as Record<string, unknown>;
  const out: ProviderCapabilities = {};
  if (typeof source.isReasoning === 'boolean') out.isReasoning = source.isReasoning;
  if (typeof source.supportsInstant === 'boolean') out.supportsInstant = source.supportsInstant;
  if (typeof source.supportsEffort === 'boolean') out.supportsEffort = source.supportsEffort;
  return Object.keys(out).length ? out : undefined;
}

/* only the four encodings the server
 * accepts are kept; anything else is treated as "no override" so a
 * malformed row cannot make the browser send an unknown encoding. */
function normalizeInstantEncoding(raw: unknown): InstantEncoding | null {
  if (typeof raw !== 'string') return null;
  return (INSTANT_ENCODING_OPTIONS as readonly string[]).includes(raw)
    ? (raw as InstantEncoding)
    : null;
}

function normalizeProvider(row: Record<string, unknown>): ProviderConfig {
  const id = String(row.id || '');
  const preset =
    row.providerId === undefined
      ? findProviderPresetByUrl(row.url)
      : getProviderPreset(row.providerId);
  return {
    id,
    label: String(row.label || preset?.label || '').trim(),
    providerId: preset?.id ?? null,
    url: preset?.baseUrl ?? '',
    model: String(row.model || '').trim(),
    vision: row.vision === true || row.isMultimodal === true,
    isBuiltIn: row.isBuiltIn === true || id === BUILT_IN_ID,
    hasKey: row.hasKey === true || Boolean(row.key),
    serverIsActive: row.isActive === true,
    instantEncoding: normalizeInstantEncoding(row.instantEncoding),
    capabilities: normalizeCapabilities(row.capabilities),
  };
}

function publishSelectionAndProviders(
  providers: readonly ProviderConfig[],
  activeId: string | null,
  fetched = true,
): void {
  publishProviderConfig({ providers, activeId, fetched });
}

function resolveActiveProviderId(
  lastId: string | null,
  customProviders: ProviderConfig[],
  hasBuiltIn: boolean,
): string | null {
  if (lastId === BUILT_IN_ID && hasBuiltIn) return lastId;
  if (lastId && customProviders.some((provider) => provider.id === lastId)) return lastId;
  const serverActiveId = customProviders.find((provider) => provider.serverIsActive)?.id || null;
  if (serverActiveId) return serverActiveId;
  if (hasBuiltIn) return BUILT_IN_ID;
  return customProviders[0]?.id || null;
}

export async function refreshProviderConfig(): Promise<ProviderConfigSnapshot> {
  if (!getCurrentUser()) {
    credentialDrafts.clear();
    publishSelectionAndProviders([], null);
    return getProviderConfigSnapshot();
  }

  try {
    const result = await apiFetch<{ providers?: unknown; builtInCapabilities?: unknown }>(
      '/api/api-key',
    );
    const rows = Array.isArray(result?.providers)
      ? (result.providers as Record<string, unknown>[]).map(normalizeProvider)
      : [];
    const serverBuiltIn = rows.find((provider) => provider.id === BUILT_IN_ID);
    if (serverBuiltIn?.model) builtInModel = serverBuiltIn.model;
    const customProviders = rows.filter((provider) => provider.id !== BUILT_IN_ID);
    const hasBuiltIn = serverBuiltInKeyAvailable;
    const builtIn: ProviderConfig = {
      ...BUILT_IN_BASE,
      model: builtInModel,
      hasKey: hasBuiltIn,
      /* The built-in provider is a system row: it never appears in the
         caller's provider list, so its capability summary travels beside
         the list. */
      capabilities: normalizeCapabilities(result?.builtInCapabilities),
    };
    const lastId = loadLastActiveId();
    // Preserve selection precedence: local preference, server active row,
    // configured Beagle, then first user-configured provider.
    const activeId = resolveActiveProviderId(
      lastId,
      customProviders.filter(isProviderSelectable),
      hasBuiltIn,
    );

    const providers = hasBuiltIn ? [builtIn, ...customProviders] : customProviders;
    credentialDrafts.clear();
    publishSelectionAndProviders(providers, activeId);
    return getProviderConfigSnapshot();
  } catch {
    credentialDrafts.clear();
    publishSelectionAndProviders([], null);
    return getProviderConfigSnapshot();
  }
}

function clearProviderError(id: string, field?: ProviderErrorField): void {
  const errors = { ...getProviderConfigSnapshot().errors };
  if (!field) delete errors[id];
  else if (errors[id]) {
    const next = { ...errors[id] };
    delete next[field];
    if (Object.keys(next).length) errors[id] = next;
    else delete errors[id];
  }
  publishProviderConfig({ errors });
}

export function updateProviderField(
  id: string,
  field: ProviderField,
  value: ProviderFieldValue,
): void {
  const state = getProviderConfigSnapshot();
  const provider = state.providers.find((item) => item.id === id);
  if (!provider?.providerId) return;

  if (field === 'key') {
    const key = String(value);
    if (key === '') credentialDrafts.delete(id);
    else credentialDrafts.set(id, key);
  } else {
    const providers = state.providers.map((item) =>
      item.id !== id
        ? item
        : {
            ...item,
            [field]:
              field === 'vision'
                ? Boolean(value)
                : field === 'instantEncoding'
                  ? /* the empty string is the UI's
                     * "Automatic" choice and means "no override". */
                    normalizeInstantEncoding(value === '' ? null : value)
                  : String(value),
          },
    );
    publishProviderConfig({ providers });
  }
  if (field !== 'vision' && field !== 'key' && field !== 'instantEncoding')
    clearProviderError(id, field);
  if (field === 'key') clearProviderError(id, 'key');
}

export function isProviderSelectable(provider: ProviderConfig): boolean {
  return (
    provider.isBuiltIn ||
    Boolean(provider.providerId && provider.hasKey && !provider.id.startsWith('new-'))
  );
}

export function addProvider(providerId: ProviderPresetId): string | null {
  const preset = getProviderPreset(providerId);
  if (!preset) return null;
  const user = getCurrentUser() as { tier?: string } | null;
  const limits = window.TIER_KEY_LIMITS || {};
  const limit = limits[user?.tier || 'diophantus'] || 2;
  const current = getProviderConfigSnapshot();
  const custom = current.providers.filter((provider) => !provider.isBuiltIn && provider.providerId);
  if (custom.length >= limit) {
    showToast(
      toast('toast.providerLimit', 'API provider limit reached ({limit}) for your plan.', {
        limit,
      }),
    );
    return null;
  }
  const id = `new-${crypto.randomUUID()}`;
  publishProviderConfig({
    providers: [
      ...current.providers,
      {
        id,
        label: preset.label,
        providerId: preset.id,
        url: preset.baseUrl,
        model: '',
        vision: false,
        isBuiltIn: false,
        hasKey: false,
        instantEncoding: null,
      },
    ],
  });
  return id;
}

export async function removeProvider(id: string): Promise<boolean> {
  if (!id.startsWith('new-')) {
    try {
      await apiFetch(`/api/api-key/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'server error';
      showToast(
        toast('toast.providerRemoveFailed', 'Failed to remove provider: {message}. Try again.', {
          message,
        }),
      );
      return false;
    }
  }
  credentialDrafts.delete(id);
  const state = getProviderConfigSnapshot();
  const providers = state.providers.filter((provider) => provider.id !== id);
  publishSelectionAndProviders(providers, state.activeId === id ? null : state.activeId);
  clearProviderError(id);
  return true;
}

export async function setActiveProvider(id: string): Promise<void> {
  const state = getProviderConfigSnapshot();
  const previous = state.activeId;
  if (!state.providers.some((provider) => provider.id === id && isProviderSelectable(provider)))
    return;
  publishProviderConfig({ activeId: id });
  saveLastActiveId(id);

  if (id === BUILT_IN_ID) {
    if (previous && previous !== BUILT_IN_ID) {
      try {
        await apiFetch(`/api/api-key/${encodeURIComponent(previous)}`, {
          method: 'PATCH',
          body: { isActive: false },
        });
      } catch (error) {
        reportEmptyCatch(error, 'empty catch: config/providerConfig.service.ts');
        /* non-critical; next refresh reconciles the server flag */
      }
    }
    return;
  }

  try {
    await apiFetch(`/api/api-key/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { isActive: true },
    });
  } catch {
    publishProviderConfig({ activeId: previous });
    saveLastActiveId(previous);
    showToast(
      toast(
        'toast.providerActivateFailed',
        'Failed to activate provider on server. Changes reverted.',
      ),
    );
  }
}

function collectErrors(providers: readonly ProviderConfig[]): ProviderConfigErrors {
  const errors: ProviderConfigErrors = {};
  providers.forEach((provider) => {
    const providerErrors: Partial<Record<ProviderErrorField, string>> = {};
    const key = credentialDrafts.get(provider.id) || '';
    if (!provider.model.trim()) {
      providerErrors.model = i18n('provider.modelRequired', 'Enter a model ID.');
    }
    if ((key.trim() || provider.id.startsWith('new-')) && key.trim().length < 8) {
      providerErrors.key = i18n(
        'provider.keyTooShort',
        'Enter an API key of at least 8 characters.',
      );
    }
    if (Object.keys(providerErrors).length) errors[provider.id] = providerErrors;
  });
  return errors;
}

export function setSaving(saving: boolean): void {
  publishProviderConfig({ saving });
}

async function persistProvider(
  provider: ProviderConfig,
): Promise<{ originalId: string; id: string; label: string }> {
  const key = credentialDrafts.get(provider.id) || '';
  if (provider.id.startsWith('new-')) {
    const response = await apiFetch<{ id?: unknown }>('/api/api-key', {
      method: 'POST',
      body: {
        label: provider.label || '',
        providerId: provider.providerId,
        key,
        model: provider.model || '',
        isMultimodal: provider.vision,
        /* null clears the override. */
        instantEncoding: provider.instantEncoding,
      },
    });
    const id = response?.id ? String(response.id) : provider.id;
    return { originalId: provider.id, id, label: provider.label || provider.model || id };
  }
  const update: Record<string, unknown> = {
    label: provider.label,
    model: provider.model,
    isMultimodal: provider.vision,
    instantEncoding: provider.instantEncoding,
  };
  if (key.trim()) update.key = key;
  await apiFetch(`/api/api-key/${encodeURIComponent(provider.id)}`, {
    method: 'PATCH',
    body: update,
  });
  return {
    originalId: provider.id,
    id: provider.id,
    label: provider.label || provider.model || provider.id,
  };
}

export async function saveProviderConfig(): Promise<ProviderSaveResult> {
  const state = getProviderConfigSnapshot();
  if (state.saving) return { savedIds: [], failedIds: [] };
  const rows = state.providers.filter((provider) => !provider.isBuiltIn && provider.providerId);
  if (!rows.length) {
    showToast(
      state.providers.some((provider) => provider.isBuiltIn)
        ? toast('toast.providerBuiltInActive', 'Built-in AI is already active.')
        : toast('toast.providerAddOne', 'Add at least one provider'),
    );
    return { savedIds: [], failedIds: [] };
  }

  const validationErrors = collectErrors(rows);
  const invalidIds = Object.keys(validationErrors);
  if (invalidIds.length) {
    publishProviderConfig({ errors: validationErrors });
    showToast(toast('toast.providerFixErrors', 'Please fix the highlighted errors before saving.'));
    return { savedIds: [], failedIds: invalidIds };
  }

  publishProviderConfig({ errors: {}, saving: true });
  const lastSuccessful: { value: { originalId: string; id: string; label: string } | null } = {
    value: null,
  };
  const settled = await Promise.allSettled(
    rows.map(async (provider) => {
      const result = await persistProvider(provider);
      lastSuccessful.value = result;
      return result;
    }),
  );
  const saved: Array<{ originalId: string; id: string; label: string }> = [];
  const failedIds: string[] = [];
  let lastError: unknown = null;
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') saved.push(result.value);
    else {
      failedIds.push(rows[index].id);
      lastError = result.reason;
    }
  });

  const current = getProviderConfigSnapshot();
  const idMap = new Map(saved.map((item) => [item.originalId, item.id]));
  const nextProviders = current.providers.map((provider) => {
    const id = idMap.get(provider.id);
    return id
      ? { ...provider, id, hasKey: provider.hasKey || Boolean(credentialDrafts.get(provider.id)) }
      : provider;
  });
  saved.forEach((item) => {
    const key = credentialDrafts.get(item.originalId);
    credentialDrafts.delete(item.originalId);
    if (key) credentialDrafts.delete(item.id);
  });
  const nextActiveId = lastSuccessful.value?.id || null;
  publishProviderConfig({
    providers: nextProviders,
    activeId: nextActiveId,
    saving: false,
  });
  saveLastActiveId(nextActiveId);

  const savedIds = saved.map((item) => item.originalId);
  const result = { savedIds, failedIds };
  if (failedIds.length && saved.length) {
    const message = lastError instanceof Error ? lastError.message : 'unknown error';
    showToast(
      toast(
        'toast.providerPartialSave',
        'Saved {saved} provider(s), but {failed} failed: {message}. Try saving again.',
        {
          saved: saved.length,
          failed: failedIds.length,
          message,
        },
      ),
    );
  } else if (failedIds.length) {
    showToast(
      toast('toast.providerSaveFailed', 'Save failed: {message}', {
        message: lastError instanceof Error ? lastError.message : 'unknown error',
      }),
    );
  } else if (nextActiveId) {
    const activeLabel = lastSuccessful.value?.label || nextActiveId;
    showToast(toast('toast.providerSaved', 'Saved — {label}', { label: activeLabel }));
  }
  return result;
}

export async function clearProviderConfig(): Promise<void> {
  if (!getCurrentUser()) return;
  const state = getProviderConfigSnapshot();
  const savedProviders = state.providers.filter(
    (provider) => !provider.isBuiltIn && !provider.id.startsWith('new-'),
  );
  await Promise.all(
    savedProviders.map((provider) =>
      apiFetch(`/api/api-key/${encodeURIComponent(provider.id)}`, { method: 'DELETE' }).catch(
        () => undefined,
      ),
    ),
  );
  credentialDrafts.clear();
  try {
    localStorage.removeItem('socrates-provider-keys');
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: config/providerConfig.service.ts');
    /* legacy preference may not exist */
  }
  saveLastActiveId(null);
  const hasBuiltIn = serverBuiltInKeyAvailable;
  publishSelectionAndProviders(hasBuiltIn ? [{ ...BUILT_IN_BASE, model: builtInModel }] : [], null);
}

export function getActiveProvider(): ProviderConfig | null {
  const state = getProviderConfigSnapshot();
  return state.providers.find((provider) => provider.id === state.activeId) || null;
}

export function setActiveProviderLocal(id: string | null): void {
  publishProviderConfig({ activeId: id });
}

export type {
  ProviderConfig,
  ProviderConfigSnapshot,
  ProviderField,
  ProviderFieldValue,
  ProviderErrorField,
  ProviderSaveResult,
};
