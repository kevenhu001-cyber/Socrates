export const writingInstruction = {
  en: 'Write the response as a polished, self-contained document. Put the document title alone on the first line, then clear headings where useful. Prefer prose over bullet lists unless the content is genuinely list-shaped. Bold 3–6 key phrases in the body — key terms or conclusions only, never whole sentences.',
  zh: '请写成一篇完整润色的文档。第一行只写文档标题，正文按需使用清晰的小标题，散文优先，不要把所有内容都拆成列表。正文中用 **加粗** 标出 3–6 处关键短语，只标记关键术语或结论，不要整句加粗。',
};

// Like research reports, mark the reply itself. Never infer an old turn’s
// output type from the current composer mode or from model-authored text.
export function isWritingReply(id: string) {
  return /^writing-[0-9a-f-]{36}$/i.test(id);
}

export function isWritingDirective(directive: string | null) {
  return directive === writingInstruction.en || directive === writingInstruction.zh;
}
