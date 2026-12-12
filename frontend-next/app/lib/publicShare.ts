import type { SessionDetail } from '../features/chat/messages';
import { ApiError, api } from './api';

/** `GET /api/public/artifacts/:token` — the owner and session identifiers are
 *  stripped server-side; the token is the only credential. */
export interface PublicArtifact {
  kind: 'artifact';
  id: string;
  type: string;
  title: string;
  source: string;
  language: string | null;
  version: number;
  visibility: string;
  updatedAt: string;
}

export type SharedPayload = SessionDetail | PublicArtifact;

export function isPublicArtifact(data: SharedPayload): data is PublicArtifact {
  return data.kind === 'artifact' && !Array.isArray((data as SessionDetail).messages);
}

/**
 * `/a/:token` is shared by conversation shares and published artifacts. The
 * two token tables are separate, so a missing share falls through to the
 * artifact reader; a private share (403) must not.
 */
export async function loadShared(token: string, signal: AbortSignal): Promise<SharedPayload> {
  const path = encodeURIComponent(token);
  try {
    return await api<SessionDetail>(`/api/v2/shares/${path}`, { signal });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    return await api<PublicArtifact>(`/api/v2/public/artifacts/${path}`, { signal });
  }
}
