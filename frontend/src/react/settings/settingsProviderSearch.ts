import { PROVIDER_PRESETS, type ProviderPresetId } from '@socrates/contracts';
import type { SettingsLabel } from './settings.types';

type ProviderSummary = {
  id: string;
  providerId?: string | null;
  label: string;
  isBuiltIn?: boolean;
};

export type ProviderSearchTarget =
  { kind: 'saved'; id: string } | { kind: 'preset'; id: ProviderPresetId } | { kind: 'catalogue' };

export type ProviderSearchRequest = { target: ProviderSearchTarget };

export interface ProviderSearchResult {
  key: string;
  title: string;
  description: string;
  presetId?: ProviderPresetId;
  target: ProviderSearchTarget;
}

/** Index names, never credentials. A known provider leads to its existing
 * connection; a new one leads to its preset, not to an automatically created draft. */
export function searchProviderSettings(
  query: string,
  providers: readonly ProviderSummary[],
  label: SettingsLabel,
): ProviderSearchResult[] {
  const term = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (term.length < 2) return [];
  const keySearch = /^(?:api\s*key(?:s)?|keys?|credentials?|(?:api\s*)?密钥)$/.test(term);
  const results: ProviderSearchResult[] = [];
  for (const preset of PROVIDER_PRESETS) {
    const named = (preset.id + ' ' + preset.label).toLowerCase().includes(term);
    const saved = providers.filter((p) => !p.isBuiltIn && p.providerId === preset.id);
    for (const p of saved) {
      if (!(keySearch || named || p.label.toLowerCase().includes(term))) continue;
      results.push({
        key: 'saved:' + p.id,
        title: p.label || preset.label,
        presetId: preset.id,
        description: preset.label + ' · ' + label('编辑 API 密钥', 'Edit API key'),
        target: { kind: 'saved', id: p.id },
      });
    }
    if (named && !saved.length) {
      results.push({
        key: 'preset:' + preset.id,
        title: preset.label,
        presetId: preset.id,
        description: label('模型与语音 · 添加服务商', 'Models & voice · Add provider'),
        target: { kind: 'preset', id: preset.id },
      });
    }
  }
  if (keySearch)
    results.push({
      key: 'catalogue',
      title: label('添加服务商密钥', 'Add a provider key'),
      description: label('选择预置服务商', 'Choose a preset provider'),
      target: { kind: 'catalogue' },
    });
  return results;
}
