import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type {
  ProjectListResponse,
  ScheduledTask,
  TaskCreateInput,
  TaskListResponse,
  TaskUpdateInput,
} from './tasks.types';

export const taskKeys = {
  list: ['tasks', 'list'] as const,
  projects: ['tasks', 'projects'] as const,
};

async function optimisticTaskUpdate(
  queryClient: QueryClient,
  update: (task: ScheduledTask) => ScheduledTask | null,
) {
  await queryClient.cancelQueries({ queryKey: taskKeys.list });
  const previous = queryClient.getQueryData<TaskListResponse>(taskKeys.list);
  queryClient.setQueryData<TaskListResponse | undefined>(taskKeys.list, (old) => old && {
    ...old,
    tasks: old.tasks.flatMap((task) => {
      const next = update(task);
      return next ? [next] : [];
    }),
  });
  return { previous };
}

function rollbackTaskUpdate(queryClient: QueryClient, previous: TaskListResponse | undefined) {
  if (previous) queryClient.setQueryData(taskKeys.list, previous);
  else queryClient.removeQueries({ queryKey: taskKeys.list, exact: true });
}

export function useTasksQuery() {
  return useQuery({
    queryKey: taskKeys.list,
    queryFn: () => api<TaskListResponse>('/api/v2/scheduled-tasks'),
    retry: false,
  });
}

export function useProjectsQuery(enabled: boolean) {
  return useQuery({
    queryKey: taskKeys.projects,
    queryFn: () => api<ProjectListResponse>('/api/v2/projects'),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

export function useCreateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskCreateInput) =>
      api<ScheduledTask>('/api/v2/scheduled-tasks', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: taskKeys.list }),
  });
}

export function useUpdateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: TaskUpdateInput }) =>
      api<ScheduledTask>(`/api/v2/scheduled-tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onMutate: ({ id, input }) => optimisticTaskUpdate(queryClient, (task) => task.id === id
      ? { ...task, ...input, updatedAt: new Date().toISOString() }
      : task),
    onError: (_error, _input, context) => rollbackTaskUpdate(queryClient, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.list }),
  });
}

export function useRunTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<ScheduledTask>(`/api/v2/scheduled-tasks/${encodeURIComponent(id)}/run`, {
        method: 'POST',
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.list }),
        // A manual run writes a chat session, so keep the shell's recents list
        // in sync with the result the banner points at.
        queryClient.invalidateQueries({ queryKey: ['sessions'] }),
      ]),
  });
}

export function useDeleteTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/api/v2/scheduled-tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onMutate: (id) => optimisticTaskUpdate(queryClient, (task) => task.id === id ? null : task),
    onError: (_error, _id, context) => rollbackTaskUpdate(queryClient, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.list }),
  });
}

export function useSetTaskStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'paused' | 'active' }) =>
      api<ScheduledTask>(`/api/v2/scheduled-tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onMutate: ({ id, status }) => optimisticTaskUpdate(queryClient, (task) => task.id === id
      ? { ...task, status, updatedAt: new Date().toISOString() }
      : task),
    onError: (_error, _input, context) => rollbackTaskUpdate(queryClient, context?.previous),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.list }),
  });
}
