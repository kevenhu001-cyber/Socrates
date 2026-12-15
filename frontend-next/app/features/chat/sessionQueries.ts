import { infiniteQueryOptions, queryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, apiData } from '../../lib/api';
import { consumeBootstrap, consumeBootstrapChat } from '../../lib/bootstrap';
import type { SessionDetail } from './messages';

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

export interface SessionsPage {
  sessions: SessionRow[];
  nextCursor?: string | null;
}

export type SessionsInfiniteData = InfiniteData<SessionsPage, string>;

export function recentSessions(user: string) {
  return infiniteQueryOptions({
    queryKey: ['sessions', user],
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) => {
      if (!pageParam) {
        const bootstrapped = consumeBootstrap('sessions');
        const response = bootstrapped ? await bootstrapped : undefined;
        if (response) return apiData<SessionsPage>(response);
      }
      const query = new URLSearchParams({ limit: '40', cursorVersion: '2' });
      if (pageParam) query.set('cursor', pageParam);
      return api<SessionsPage>(`/api/v2/sessions?${query}`, {
        signal,
      });
    },
    getNextPageParam: (page) => page.nextCursor || undefined,
  });
}

export function conversationQuery(userId: string, chatId: string) {
  return queryOptions({
    queryKey: ['conversation', userId, chatId],
    queryFn: async ({ signal }) => {
      const bootstrapped = consumeBootstrapChat(chatId);
      const response = bootstrapped ? await bootstrapped : undefined;
      if (response) return apiData<SessionDetail>(response);
      return api<SessionDetail>(`/api/v2/sessions/${encodeURIComponent(chatId)}?tail=40`, {
        signal,
      });
    },
    staleTime: 30_000,
  });
}

function mapRows(
  data: SessionsInfiniteData,
  map: (row: SessionRow) => SessionRow | null,
): SessionsInfiniteData {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      sessions: page.sessions.flatMap((row) => {
        const next = map(row);
        return next ? [next] : [];
      }),
    })),
  };
}

export function insertRow(
  data: SessionsInfiniteData | undefined,
  row: SessionRow,
): SessionsInfiniteData {
  if (!data) return { pages: [{ sessions: [row] }], pageParams: [''] };
  const without = removeRow(data, row.id)!;
  const [first, ...rest] = without?.pages ?? [];
  return {
    ...without,
    pages: [
      { ...(first ?? { sessions: [] }), sessions: [row, ...(first?.sessions ?? [])] },
      ...rest,
    ],
  };
}

export function patchRow(
  data: SessionsInfiniteData | undefined,
  id: string,
  patch: Partial<SessionRow>,
): SessionsInfiniteData | undefined {
  if (!data) return data;
  return mapRows(data, (row) => (row.id === id ? { ...row, ...patch } : row));
}

export function removeRow(
  data: SessionsInfiniteData | undefined,
  id: string,
): SessionsInfiniteData | undefined {
  if (!data) return data;
  return mapRows(data, (row) => (row.id === id ? null : row));
}

export function rekeyRow(
  data: SessionsInfiniteData | undefined,
  id: string,
  nextId: string,
): SessionsInfiniteData | undefined {
  if (!data || id === nextId) return data;
  return mapRows(data, (row) => (row.id === id ? { ...row, id: nextId } : row));
}
