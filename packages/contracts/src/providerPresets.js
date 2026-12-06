// Canonical BYOK Chat Completions endpoints. IDs are stable wire values.
// Keep different service origins separate: credentials are region-bound.
const presets = [
  ['openai', 'OpenAI', 'https://api.openai.com/v1'],
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1'],
  ['gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  ['groq', 'Groq', 'https://api.groq.com/openai/v1'],
  ['mistral', 'Mistral AI', 'https://api.mistral.ai/openai/v1'],
  ['xai', 'xAI (Grok)', 'https://api.x.ai/v1'],
  ['qwen', 'Qwen (China)', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
  ['qwen-intl', 'Qwen (Singapore)', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'],
  ['kimi', 'Kimi (China)', 'https://api.moonshot.cn/v1'],
  ['kimi-intl', 'Kimi (International)', 'https://api.moonshot.ai/v1'],
  ['siliconflow', 'SiliconFlow (China)', 'https://api.siliconflow.cn/v1'],
  ['siliconflow-intl', 'SiliconFlow (International)', 'https://api.siliconflow.com/v1'],
  ['zai', 'Z.ai (GLM)', 'https://api.z.ai/api/paas/v4'],
  ['minimax', 'MiniMax (China)', 'https://api.minimax.cn/v1'],
  ['minimax-intl', 'MiniMax (International)', 'https://api.minimax.io/v1'],
  ['together', 'Together AI', 'https://api.together.ai/v1'],
  ['fireworks', 'Fireworks AI', 'https://api.fireworks.ai/inference/v1'],
  ['cerebras', 'Cerebras', 'https://api.cerebras.ai/v1'],
];

export const PROVIDER_PRESETS = Object.freeze(
  presets.map(([id, label, baseUrl]) => Object.freeze({ id, label, baseUrl })),
);

const byId = new Map(PROVIDER_PRESETS.map((preset) => [preset.id, preset]));
const byUrl = new Map(PROVIDER_PRESETS.map((preset) => [preset.baseUrl, preset]));
// Only equivalent request paths on the exact same origin may be aliases.
byUrl.set('https://api.deepseek.com', byId.get('deepseek'));
byUrl.set('https://api.mistral.ai/v1', byId.get('mistral'));

export function getProviderPreset(id) {
  return typeof id === 'string' ? byId.get(id) : undefined;
}

export function findProviderPresetByUrl(url) {
  if (typeof url !== 'string') return undefined;
  // Do not accept browser-normalized authorities, escaped paths, redirects,
  // credentials, query parameters, or lookalike hosts. Only exact matches.
  const normalized = url
    .trim()
    .replace(/\/$/, '')
    .replace(/\/chat\/completions$/, '');
  return byUrl.get(normalized);
}
