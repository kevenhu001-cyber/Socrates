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
