import { useAuiState } from '@assistant-ui/react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useLanguage, usePreferences } from '../../lib/language';
import styles from './chat.module.css';

interface Followup {
  id: string;
  prompt: string;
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
  const tail = useAuiState((state) => {
    const last = state.thread.messages.at(-1);
    if (!last || last.role !== 'assistant') return null;
    return { id: last.id, running: last.status?.type === 'running' };
  });
  const running = useAuiState((state) => state.thread.isRunning);
  const enabled = Boolean(sessionId && tail && !tail.running && !running && !hidden);
  const query = useQuery({
    queryKey: ['followups', sessionId, tail?.id, language],
    queryFn: () =>
      api<{ suggestions: Followup[] }>(
        `/api/suggestions/followups?sessionId=${sessionId}&lang=${language}`,
      ),
    enabled,
    /* The answer cannot change under a stable message id, so the result is
       cache-complete for the session's lifetime. */
    staleTime: Infinity,
    retry: false,
  });
  const suggestions = enabled ? (query.data?.suggestions ?? []) : [];
  if (!suggestions.length) return null;
  return (
    <div className={styles.followups} role="group" aria-label={t({ en: 'Follow-up questions', zh: '追问建议' })}>
      {suggestions.map((suggestion) => (
        <button
          type="button"
          key={suggestion.id}
          className={styles.followup}
          onClick={() => onPick(suggestion.prompt)}
        >
          {suggestion.prompt}
        </button>
      ))}
    </div>
  );
}
