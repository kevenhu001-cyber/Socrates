import { createHmac, timingSafeEqual } from 'node:crypto';
import { isCitableTurnRange } from '@socrates/core/turnEvidence';
import { encryptionKey } from './crypto.js';
import { isUuid } from './validate.js';

export function visibleKnowledgeExplanation(text: string): string {
  return text.replace(/<think(?:ing)?\b[^>]*>[\s\S]*?(?:<\/think(?:ing)?>|$)/gi, '').trim();
}

export function containsUniqueEvidence(text: string, quote: string): boolean {
  if (quote.trim().length < 8) return false;
  text = visibleKnowledgeExplanation(text);
  const at = text.indexOf(quote);
  return (
    at >= 0 && text.indexOf(quote, at + 1) < 0 && isCitableTurnRange(text, at, at + quote.length)
  );
}

function sign(owner: string, session: string, name: string, quote: string, id: string) {
  return createHmac('sha256', encryptionKey())
    .update(JSON.stringify(['socrates.tutor-evidence.v1', owner, session, name, quote, id]))
    .digest();
}

export function sealKnowledgeEvidence(
  owner: string,
  session: string,
  name: string,
  quote: string,
  id: string,
) {
  return id + ':' + sign(owner, session, name, quote, id).toString('hex');
}

/** KB JSON also has legacy client-write paths. Only trust a server-bound reference. */
export function knowledgeEvidenceMessageId(value: unknown, owner: string, session: string) {
  if (!value || typeof value !== 'object') return null;
  const { name, lastEvidence, evidenceReference } = value as Record<string, unknown>;
  if (
    typeof name !== 'string' ||
    typeof lastEvidence !== 'string' ||
    typeof evidenceReference !== 'string' ||
    evidenceReference.length !== 101
  )
    return null;
  const [id, proof] = evidenceReference.split(':');
  if (!isUuid(id) || !/^[a-f0-9]{64}$/.test(proof || '')) return null;
  return timingSafeEqual(Buffer.from(proof, 'hex'), sign(owner, session, name, lastEvidence, id))
    ? id
    : null;
}
