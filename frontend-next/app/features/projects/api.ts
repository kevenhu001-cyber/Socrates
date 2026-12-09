import { api } from '../../lib/api';
import type {
  CreatedSession,
  Project,
  ProjectInput,
  ProjectsResponse,
  SessionsResponse,
} from './types';

const PROJECTS_PATH = '/api/v2/projects';
const SESSIONS_PATH = '/api/v2/sessions';

export function fetchProjects(): Promise<ProjectsResponse> {
  return api<ProjectsResponse>(PROJECTS_PATH);
}

export function saveProject(id: string | null, input: ProjectInput): Promise<Project> {
  const path = id ? `${PROJECTS_PATH}/${encodeURIComponent(id)}` : PROJECTS_PATH;
  return api<Project>(path, {
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteProject(id: string): Promise<void> {
  return api<void>(`${PROJECTS_PATH}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/**
 * The session list endpoint is the only real source of a project's chats: the
 * server does not expose a project-scoped session collection, so the recent
 * window is read and filtered by `projectId` on the client.
 */
export async function fetchRecentSessions(): Promise<SessionsResponse> {
  /* The list endpoint has no project filter, so walk a bounded window of
     cursor pages (5 × 200) and let the caller filter by projectId. */
  const sessions: SessionsResponse['sessions'] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const query = new URLSearchParams({ limit: '200', cursorVersion: '2' });
    if (cursor) query.set('cursor', cursor);
    const result = await api<SessionsResponse>(`${SESSIONS_PATH}?${query}`);
    sessions.push(...(result.sessions ?? []));
    cursor = result.nextCursor ?? null;
    if (!cursor) break;
  }
  return { sessions, nextCursor: cursor };
}

export function createProjectChat(projectId: string): Promise<CreatedSession> {
  return api<CreatedSession>(SESSIONS_PATH, {
    method: 'POST',
    body: JSON.stringify({ topic: '', projectId }),
  });
}
