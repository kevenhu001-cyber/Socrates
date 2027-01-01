import type { TurnRuntime } from '@socrates/contracts';
export function createToolMarkupFilter(): {
  readonly detected: boolean;
  push(chunk: string): string;
  finish(): string;
};
export function rebaseTurnRuntimeText(
  value: unknown,
  original: string,
  clean: string,
): TurnRuntime | null;

export function inlineUiFenceSpan(text: string, start: unknown): { start: number; end: number } | undefined;
export function hasVisibleAnswerText(
  text: string,
  runtime: TurnRuntime | null | undefined,
  from?: number,
): boolean;
