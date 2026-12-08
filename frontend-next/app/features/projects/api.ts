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
export function fetchRecentSessions(): Promise<SessionsResponse> {
  return api<SessionsResponse>(`${SESSIONS_PATH}?limit=200`);
}

export function createProjectChat(projectId: string): Promise<CreatedSession> {
  return api<CreatedSession>(SESSIONS_PATH, {
    method: 'POST',
    body: JSON.stringify({ topic: '', projectId }),
  });
}
