export type ProviderPresetId =
  | 'openai'
  | 'deepseek'
  | 'openrouter'
  | 'gemini'
  | 'groq'
  | 'mistral'
  | 'xai'
  | 'qwen'
  | 'qwen-intl'
  | 'kimi'
  | 'kimi-intl'
  | 'siliconflow'
  | 'siliconflow-intl'
  | 'zai'
  | 'minimax'
  | 'minimax-intl'
  | 'together'
  | 'fireworks'
  | 'cerebras';

export interface ProviderPreset {
  readonly id: ProviderPresetId;
  readonly label: string;
  readonly baseUrl: string;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[];
export function getProviderPreset(id: unknown): ProviderPreset | undefined;
export function findProviderPresetByUrl(url: unknown): ProviderPreset | undefined;
