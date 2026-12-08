export type ScheduledTaskStatus = 'pending' | 'active' | 'paused' | 'completed' | 'failed' | string;

export type ScheduledTaskFrequency =
  | 'once'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'custom'
  | string;

export interface TaskNotificationConfig {
  enabled?: boolean;
  channels?: string[];
  [key: string]: unknown;
}

export interface ScheduledTask {
  id: string;
  title: string;
  prompt: string;
  sessionId: string | null;
  projectId: string | null;
  agentKind: string;
  runPolicy: Record<string, unknown> | null;
  notificationConfig: TaskNotificationConfig | null;
  lastRunId: string | null;
  cronExpression: string | null;
  frequency: ScheduledTaskFrequency;
  status: ScheduledTaskStatus;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskListResponse {
  tasks: ScheduledTask[];
}

export interface ProjectRow {
  id: string;
  name: string;
  description?: string | null;
}

export interface ProjectListResponse {
  projects: ProjectRow[];
}

export interface TaskCreateInput {
  title: string;
  prompt: string;
  projectId: string | null;
  frequency: string;
  cronExpression: string | null;
  nextRunAt: string | null;
  notificationConfig: { enabled: boolean; channels?: string[] };
}

export interface TaskUpdateInput extends TaskCreateInput {
  status?: ScheduledTaskStatus;
}
