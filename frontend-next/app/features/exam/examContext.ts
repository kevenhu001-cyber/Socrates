const MAX_INSTRUCTIONS = 2000;
const MAX_TOPIC = 500;

export type ExamContext = {
  source: 'draft' | 'reply' | 'review';
  topic: string;
  instructions: string;
  shortened: boolean;
};

export function makeExamContext(source: ExamContext['source'], value: string): ExamContext {
  const text = value.trim();
  if (source === 'draft' && !text.includes('\n') && text.length <= 100) {
    return { source, topic: text, instructions: '', shortened: false };
  }
  return {
    source,
    topic: '',
    instructions: text.slice(0, MAX_INSTRUCTIONS),
    shortened: text.length > MAX_INSTRUCTIONS,
  };
}

export function readExamContext(state: unknown): ExamContext | undefined {
  if (!state || typeof state !== 'object' || !('examContext' in state)) return;
  const context = state.examContext;
  if (
    !context ||
    typeof context !== 'object' ||
    !('source' in context) ||
    (context.source !== 'draft' && context.source !== 'reply' && context.source !== 'review')
  )
    return;
  const topic =
    'topic' in context && typeof context.topic === 'string'
      ? context.topic.trim().slice(0, MAX_TOPIC)
      : '';
  const text =
    'instructions' in context && typeof context.instructions === 'string'
      ? context.instructions.trim()
      : '';
  if (!topic && !text) return;
  return {
    source: context.source,
    topic,
    instructions: text.slice(0, MAX_INSTRUCTIONS),
    shortened:
      text.length > MAX_INSTRUCTIONS || ('shortened' in context && context.shortened === true),
  };
}
