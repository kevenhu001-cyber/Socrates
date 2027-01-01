import { normalizeSummary } from '../turnSummary.js';

/** Captions are optional display copy, never tool input. Drop obvious
 * non-public values rather than trimming them into apparently safe text.
 * This is a presentation filter, not a general secret detector. */
export function normalizeToolCaption(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 320) return null;
  const unsuitable = /https?:\/\/|\bwww\.|[<>`]|\S+@\S+\.[\p{L}\p{N}]|(?:^|[\s "'(])[~.]?[/\\][^\s]|\b[A-Z]:[/\\]|\p{Bidi_Control}/iu;
  if (unsuitable.test(value)) {
    return null;
  }
  return normalizeSummary(value, 80);
}
