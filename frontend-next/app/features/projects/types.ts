export type ProjectMemoryMode = 'default' | 'project-only';

export interface Project {
  id: string;
  userId?: string;
  name: string;
  description?: string | null;
  color?: string | null;
  icon?: string | null;
  systemPrompt?: string | null;
  memoryMode?: ProjectMemoryMode | string | null;
  workspaceId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectsResponse {
  projects: Project[];
}

export interface ProjectInput {
  name: string;
  description: string | null;
  color: string | null;
  systemPrompt: string | null;
  memoryMode: ProjectMemoryMode;
}

export interface SessionSummary {
  id: string;
  title?: string | null;
  topic?: string | null;
  preview?: string | null;
  projectId?: string | null;
  updatedAt?: string;
  createdAt?: string;
  archivedAt?: string | null;
}

export interface SessionsResponse {
  sessions: SessionSummary[];
  nextCursor?: string | null;
}

export interface CreatedSession {
  id: string;
  projectId?: string | null;
}

export type Translate = (text: { en: string; zh: string }) => string;
