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

export function inlineUiFenceSpan(text: string, start: unknown): { start: number; end: number; bodyStart: number; bodyEnd: number; closed: boolean } | undefined;
export function unrenderableAbortedInlineSpan(
  text: string,
  surface: { origin?: string; phase?: string; textOffset?: number } | undefined,
  includeOpen?: boolean,
): ReturnType<typeof inlineUiFenceSpan>;
export function hasVisibleAnswerText(
  text: string,
  runtime: { uiSurfaces?: ReadonlyArray<{ origin?: string; phase?: string; textOffset?: number; nodes?: unknown }> } | null | undefined,
  from?: number,
): boolean;
