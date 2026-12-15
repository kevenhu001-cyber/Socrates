import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { isPublicArtifact, loadShared } from './publicShare';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const artifact = {
  kind: 'artifact' as const,
  id: 'artifact-1',
  type: 'html',
  title: 'Orbit demo',
  source: '<canvas></canvas>',
  language: 'html',
  version: 2,
  visibility: 'unlisted',
  updatedAt: '2026-12-02T00:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public share resolution', () => {
  it('returns a conversation share without a second request', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ id: 's1', messages: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const payload = await loadShared('tok', new AbortController().signal);
    expect(isPublicArtifact(payload)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v2/shares/tok');
  });

  it('falls through to the artifact reader when no share exists', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ code: 'NOT_FOUND', message: 'Share not found' }, 404))
      .mockResolvedValueOnce(jsonResponse(artifact));
    vi.stubGlobal('fetch', fetchMock);
    const payload = await loadShared('tok', new AbortController().signal);
    expect(isPublicArtifact(payload)).toBe(true);
    expect(payload).toMatchObject({ title: 'Orbit demo', version: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v2/public/artifacts/tok');
  });

  it('never falls through for a private share', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ code: 'PRIVATE', message: 'This share is private' }, 403),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadShared('tok', new AbortController().signal)).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
