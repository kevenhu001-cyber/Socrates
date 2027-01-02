/** Public observations only; never excerpts of provider scratch work. */
export type PublicTurnActivity =
  | { type: 'thinking' }
  | { type: 'tool'; toolCallId: string; toolName: string }
  | { type: 'synthesizing' }
  | { type: 'public_reasoning_summary'; text: string; summarySource?: 'answer' | 'activity' }
  | { type: 'done'; durationMs?: number };
