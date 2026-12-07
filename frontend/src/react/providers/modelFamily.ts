// Model identity is independent of the API endpoint serving it. Prefer the
// actual configured model identifier, then an explicit display name.
const families = {
  deepseek: /(?:^|[^a-z0-9])deep[\s_-]?seek/i,
  claude: /(?:^|[^a-z0-9])(?:claude|anthropic)/i,
  openai: /(?:^|[^a-z0-9])(?:openai|chatgpt|gpt(?:[-_.\s]|\d)|(?:o[134])(?:$|[-_.\s]))/i,
  gemini: /(?:^|[^a-z0-9])(?:gemini|google)(?:$|[^a-z0-9]|\d)/i,
  gemma: /(?:^|[^a-z0-9])gemma/i,
  qwen: /(?:^|[^a-z0-9])(?:qwen|qwq|qvq|tongyi)/i,
  zai: /(?:^|[^a-z0-9])(?:glm(?:$|[^a-z]|\d)|chatglm|zhipu|z-ai)/i,
  kimi: /(?:^|[^a-z0-9])(?:kimi|moonshot)/i,
  xai: /(?:^|[^a-z0-9])(?:grok|x-ai|xai)(?:$|[^a-z0-9]|\d)/i,
  mistral: /(?:^|[^a-z0-9])(?:mistral|mixtral|codestral|ministral|magistral|devstral|pixtral)/i,
  minimax: /(?:^|[^a-z0-9])mini[\s_-]?max/i,
  meta: /(?:^|[^a-z0-9])(?:llama|meta-llama)/i,
  doubao: /(?:^|[^a-z0-9])(?:doubao|seedance|seedream|seed-)/i,
  cohere: /(?:^|[^a-z0-9])(?:cohere|command-r|command-a)/i,
  perplexity: /(?:^|[^a-z0-9])(?:perplexity|sonar)(?:$|[^a-z0-9]|\d)/i,
  hunyuan: /(?:^|[^a-z0-9])hunyuan/i,
  stepfun: /(?:^|[^a-z0-9])(?:stepfun|step-\d)/i,
  yi: /(?:^|[^a-z0-9])yi(?:-\d|[-_]lightning)/i,
} as const;

export type ModelFamily = keyof typeof families;

export function resolveModelFamily(
  model?: string | null,
  label?: string | null,
): ModelFamily | null {
  // Check the final model segment first: e.g. google/gemma or an aggregator
  // prefix must not override the actual model family.
  for (const candidate of [model?.split('/').pop(), model, label]) {
    if (!candidate) continue;
    for (const [family, pattern] of Object.entries(families)) {
      if (pattern.test(candidate)) return family as ModelFamily;
    }
    if (/智谱|通义|千问|豆包|混元|阶跃/.test(candidate)) {
      if (/智谱/.test(candidate)) return 'zai';
      if (/通义|千问/.test(candidate)) return 'qwen';
      if (/豆包/.test(candidate)) return 'doubao';
      if (/混元/.test(candidate)) return 'hunyuan';
      if (/阶跃/.test(candidate)) return 'stepfun';
    }
  }
  return null;
}
