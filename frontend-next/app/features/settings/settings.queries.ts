import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { accountQuery } from '../auth/session';
import type {
  AccountUser,
  AccountUsageResponse,
  AgentKeyCreateInput,
  AgentKeyCreateResponse,
  AgentKeyListResponse,
  ApiKeyCreateInput,
  ApiKeyListResponse,
  ApiKeyUpdateInput,
  MemoryListResponse,
  PreferencesPatch,
  PreferencesResponse,
  ProfilePatch,
  ProfileUpdateResponse,
} from './settings.types';

export const settingsKeys = {
  account: accountQuery.queryKey,
  usage: ['settings', 'usage'] as const,
  apiKeys: ['settings', 'api-keys'] as const,
  memories: ['settings', 'memories'] as const,
  agentKeys: ['settings', 'agent-keys'] as const,
};

export function useAccountQuery() {
  return useQuery({
    ...accountQuery,
    select: (user) => (user ? { user } : null),
  });
}

export function useAccountUsageQuery(enabled: boolean) {
  return useQuery({
    queryKey: settingsKeys.usage,
    queryFn: () => api<AccountUsageResponse>('/api/v2/account/usage'),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

export function usePatchPreferencesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: PreferencesPatch) =>
      api<PreferencesResponse>('/api/v2/users/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<AccountUser | null>(settingsKeys.account, (current) =>
        current
          ? { ...current, preferences: { ...current.preferences, ...data.preferences } }
          : current,
      );
    },
  });
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) =>
      api<ProfileUpdateResponse>('/api/v2/users/me', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData<AccountUser | null>(settingsKeys.account, (current) =>
        current
          ? {
              ...current,
              displayName: data.displayName,
              customInstructions: data.customInstructions,
              preferences: data.preferences ?? current.preferences,
              defaultModel: data.defaultModel ?? current.defaultModel,
              tier: data.tier ?? current.tier,
              isGuest: data.isGuest,
            }
          : current,
      );
    },
  });
}

export function useApiKeysQuery(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.apiKeys,
    queryFn: () => api<ApiKeyListResponse>('/api/v2/api-keys'),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

export function useCreateApiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ApiKeyCreateInput) =>
      api('/api/v2/api-keys', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.apiKeys }),
  });
}

export function useUpdateApiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ApiKeyUpdateInput }) =>
      api(`/api/v2/api-keys/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.apiKeys }),
  });
}

export function useDeleteApiKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/api/v2/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.apiKeys }),
  });
}

export function useMemoriesQuery(enabled = true) {
  return useInfiniteQuery({
    queryKey: settingsKeys.memories,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '50', includeDisabled: 'true' });
      if (typeof pageParam === 'string' && pageParam) params.set('cursor', pageParam);
      return api<MemoryListResponse>(`/api/v2/memory?${params.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled,
    retry: false,
  });
}

export function useAddMemoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) =>
      api('/api/v2/memory', {
        method: 'POST',
        body: JSON.stringify({ text }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.memories }),
  });
}

export function useSetMemoryEnabledMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api(`/api/v2/memory/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}`, {
        method: 'POST',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.memories }),
  });
}

export function useDeleteMemoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/api/v2/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.memories }),
  });
}

export function useClearAllMemoriesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      for (;;) {
        const page = await api<MemoryListResponse>('/api/v2/memory?limit=200&includeDisabled=true');
        if (page.memories.length === 0) return;
        await Promise.all(
          page.memories.map((memory) =>
            api<void>(`/api/v2/memory/${encodeURIComponent(memory.id)}`, { method: 'DELETE' }),
          ),
        );
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.memories }),
  });
}

export function useAgentKeysQuery(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.agentKeys,
    queryFn: () => api<AgentKeyListResponse>('/api/v2/account/agent-keys'),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

export function useCreateAgentKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AgentKeyCreateInput) =>
      api<AgentKeyCreateResponse>('/api/v2/account/agent-keys', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.agentKeys }),
  });
}

export function useRevokeAgentKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<{ ok: boolean }>(`/api/v2/account/agent-keys/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.agentKeys }),
  });
}
