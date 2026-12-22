import type { TurnSource, TurnCitation, TurnClaim, TurnRuntime } from '@socrates/contracts';
export function normalizeTurnSource(value: unknown): TurnSource | null;
export function normalizeTurnCitation(value: unknown): TurnCitation | null;
export function normalizeTurnClaim(value: unknown): TurnClaim | null;
export function isCitableTurnRange(text: string, start: number, end: number): boolean;
export function annotateTurnProse(
  text: string,
  start: number,
  runtime?: TurnRuntime | null,
): string;

export interface CitableTurnMatch {
  start: number;
  end: number;
  /** true when the quote matched the prose byte-for-byte; false when the
   *  match came through the case/width/whitespace/punctuation fold and
   *  start/end describe the canonical prose span (not the quote's length). */
  exact: boolean;
}
export function citableTurnMatches(text: string, quote: string): CitableTurnMatch[];
