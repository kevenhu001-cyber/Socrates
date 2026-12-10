import { infiniteQueryOptions } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface SessionRow {
  id: string;
  title?: string | null;
  topic?: string | null;
  mode?: string;
  kind?: string;
  pinned?: boolean;
  projectId?: string | null;
  tags?: string[];
  createdAt?: string | null;
  updatedAt?: string | null;
}

export function recentSessions(user: string) {
  return infiniteQueryOptions({
    queryKey: ['sessions', user],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ limit: '40', cursorVersion: '2' });
      if (pageParam) query.set('cursor', pageParam);
      return api<{ sessions: SessionRow[]; nextCursor?: string }>(`/api/v2/sessions?${query}`, {
        signal,
      });
    },
    getNextPageParam: (page) => page.nextCursor || undefined,
  });
}
