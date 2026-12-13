export const writingInstruction = {
  en: 'Write the response as a polished, self-contained document with clear headings. Prefer prose over bullet lists unless the content is genuinely list-shaped.',
  zh: '请以结构清晰的标题写成一篇完整润色的文档，散文优先，不要把所有内容都拆成列表。',
};

// Like research reports, mark the reply itself. Never infer an old turn’s
// output type from the current composer mode or from model-authored text.
export function isWritingReply(id: string) {
  return /^writing-[0-9a-f-]{36}$/i.test(id);
}

export function isWritingDirective(directive: string | null) {
  return directive === writingInstruction.en || directive === writingInstruction.zh;
}
