import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { MemoryIcon } from '../../ui/icons';
import { useIncognito } from './incognito';
import styles from './chat.module.css';

/* Make cross-session memory visible at the point of writing. It only reports
   the enabled memory count and links to the full editor; the model still
   decides per turn which memories to quote. */
export function MemoryContextChip() {
  const t = useLanguage();
  const incognito = useIncognito((state) => state.on);
  const memories = useQuery({
    queryKey: ['settings', 'memories', 'enabled-count'],
    queryFn: ({ signal }) =>
      api<{ memories: Array<{ enabled?: boolean }> }>('/api/v2/memory?limit=50', { signal }),
    enabled: !incognito,
    staleTime: 60_000,
    retry: false,
  });
  const count = (memories.data?.memories ?? []).filter((item) => item.enabled !== false).length;
  if (incognito || count === 0) return null;
  return (
    <Link
      to="/settings/personalization"
      className={styles.memoryChip}
      aria-label={t({
        en: `Memory is on for this account: ${count} saved. Open memory settings.`,
        zh: `当前账号已开启记忆：共 ${count} 条。打开记忆设置。`,
      })}
    >
      <MemoryIcon size={12} aria-hidden />
      <span>
        {t({ en: `${count} memories`, zh: `记忆 ${count} 条` })}
      </span>
    </Link>
  );
}
