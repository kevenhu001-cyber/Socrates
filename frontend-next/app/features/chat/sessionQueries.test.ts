import { describe, expect, it } from 'vitest';
import {
  insertRow,
  patchRow,
  removeRow,
  rekeyRow,
  type SessionRow,
  type SessionsInfiniteData,
} from './sessionQueries';

const row = (id: string, extra: Partial<SessionRow> = {}) => ({
  id,
  title: `Chat ${id}`,
  ...extra,
});

function data(): SessionsInfiniteData {
  return {
    pages: [{ sessions: [row('a'), row('b')], nextCursor: 'next' }, { sessions: [row('c')] }],
    pageParams: ['', 'next'],
  };
}

describe('session list cache transforms', () => {
  it('inserts a row at the top of the first page and deduplicates it', () => {
    const next = insertRow(data(), row('b', { title: 'Optimistic' }));
    expect(next?.pages[0]?.sessions.map((item) => item.id)).toEqual(['b', 'a']);
    expect(next?.pages[1]?.sessions.map((item) => item.id)).toEqual(['c']);
  });

  it('creates a first page when the infinite query has no data yet', () => {
    expect(insertRow(undefined, row('new'))).toEqual({
      pages: [{ sessions: [row('new')] }],
      pageParams: [''],
    });
  });

  it('patches only the matching row', () => {
    const next = patchRow(data(), 'c', { pinned: true, title: 'Pinned' });
    expect(next?.pages[1]?.sessions[0]).toMatchObject({ id: 'c', pinned: true, title: 'Pinned' });
    expect(next?.pages[0]?.sessions[0]).toEqual(row('a'));
  });

  it('removes a row from whichever page contains it', () => {
    const next = removeRow(data(), 'c');
    expect(next?.pages.flatMap((page) => page.sessions).map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('swaps an optimistic id for the accepted id', () => {
    const next = rekeyRow(data(), 'b', 'saved');
    expect(next?.pages.flatMap((page) => page.sessions).map((item) => item.id)).toEqual([
      'a',
      'saved',
      'c',
    ]);
  });
});
