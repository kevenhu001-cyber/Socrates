import { Button as HeroButton } from '@heroui/react/button';
import { useAuiState } from '@assistant-ui/react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useLanguage, usePreferences } from '../../lib/language';
import styles from './chat.module.css';

interface Followup {
  id: string;
  prompt: string;
}

/* Must match tailTextHash in server/src/routes/chat/suggestions.ts — the
   server only answers when the hash names the newest assistant row, so a
   replaced regeneration or an older selected version yields no chips
   instead of questions about an answer the user is not looking at. */
function tailTextHash(text: string): string {
  const compacted = text.replace(/\s+/g, '');
  let h1 = 0xdeadbeef ^ compacted.length,
    h2 = 0x41c6ce57 ^ compacted.length;
  for (let i = 0; i < compacted.length; i++) {
    const ch = compacted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function messageText(parts: readonly unknown[] | undefined): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) =>
      part && typeof part === 'object' && (part as { type?: string }).type === 'text'
        ? ((part as { text?: string }).text ?? '')
        : '',
    )
    .join('\n');
}

/* Follow-up suggestions under the completed answer: three chips with the
   questions the user is most likely to want next. The server only returns
   a complete triple or nothing, so the block simply never renders on any
   failure — there is no error state to design because there is nothing
   actionable about it. The query key embeds the last assistant message id,
   so a new turn, an edit branch or a regeneration refetches instead of
   serving questions about a stale answer. */
export function FollowupChips({
  sessionId,
  hidden,
  onPick,
}: {
  sessionId: string | undefined;
  hidden: boolean;
  onPick: (prompt: string) => void;
}) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  /* useAuiState compares snapshots with Object.is, so every selector must
     return a primitive — a fresh object literal here re-renders on every
     store emission and deadlocks the thread view in an infinite loop. */
  const tailId = useAuiState((state) => {
    const last = state.thread.messages.at(-1);
    return last && last.role === 'assistant' ? last.id : null;
  });
  const tailHash = useAuiState((state) => {
    const last = state.thread.messages.at(-1);
    if (!last || last.role !== 'assistant') return null;
    return tailTextHash(messageText(last.content as unknown[]));
  });
  const unsettled = useAuiState((state) => {
    const last = state.thread.messages.at(-1);
    if (!last || last.role !== 'assistant') return false;
    const type = last.status?.type;
    return type === 'running' || type === 'incomplete' || type === 'requires-action';
  });
  const tail = tailId && tailHash ? { id: tailId, hash: tailHash, unsettled } : null;
  const running = useAuiState((state) => state.thread.isRunning);
  /* Stopped and failed answers never mint questions: their text is partial,
     and a retry replaces the reply in place. The key pairs the position id
     with a hash of the displayed text: identical replies in different turns
     key apart, while a replacement under the same position misses instead
     of serving the old answer's questions. */
  const enabled = Boolean(sessionId && tail && !tail.unsettled && !running && !hidden);
  const query = useQuery({
    queryKey: ['followups', sessionId, tail?.id, tail?.hash, language],
    queryFn: () =>
      api<{ suggestions: Followup[] }>(
        `/api/v2/suggestions/followups?sessionId=${sessionId}&lang=${language}&tailHash=${tail?.hash}`,
      ),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
  const suggestions = enabled ? (query.data?.suggestions ?? []) : [];
  if (!suggestions.length) return null;
  return (
    <div
      className={styles.followups}
      role="group"
      aria-label={t({ en: 'Follow-up questions', zh: '追问建议' })}
    >
      {suggestions.map((suggestion) => (
        <HeroButton
          variant="ghost"
          type="button"
          key={suggestion.id}
          className={styles.followup}
          onPress={() => onPick(suggestion.prompt)}
        >
          {suggestion.prompt}
        </HeroButton>
      ))}
    </div>
  );
}
