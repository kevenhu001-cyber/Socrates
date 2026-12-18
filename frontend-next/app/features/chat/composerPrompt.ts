/** Insert a widget-authored prompt without discarding an in-progress draft. */
export function composerPromptInsertion(existing: string, prompt: string): string {
  const draft = existing.trim() ? existing.replace(/\s+$/, '') : '';
  if (!draft) return prompt;
  return draft === prompt || draft.endsWith(`\n\n${prompt}`) ? draft : `${draft}\n\n${prompt}`;
}
