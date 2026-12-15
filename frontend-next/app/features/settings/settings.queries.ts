import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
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

// These endpoints return complete account snapshots. Serialize a person's edits
// and reconcile only the submitted fields: a late response must not undo a
// newer language, notification choice, or instruction from a different form.
function useAccountPatch<Patch, Response>(
  path: string,
  apply: (user: AccountUser, data: Response, patch: Patch) => AccountUser,
) {
  const client = useQueryClient();
  const owner = useAccountQuery().data?.user.id;
  const t = useLanguage();
  return useMutation({
    mutationKey: ['settings', owner, path],
    scope: { id: `settings-account:${owner}` },
    mutationFn: (patch: Patch) => {
      if (!owner || owner !== client.getQueryData<AccountUser | null>(settingsKeys.account)?.id) {
        throw new Error(
          t({
            en: 'Your account changed. Reopen settings to save.',
            zh: '账户已切换，请重新打开设置后保存。',
          }),
        );
      }
      return api<Response>(path, { method: 'PATCH', body: JSON.stringify(patch) });
    },
    onSuccess: (data, patch) => {
      client.setQueryData<AccountUser | null>(settingsKeys.account, (current) =>
        current && current.id === owner ? apply(current, data, patch) : current,
      );
    },
  });
}

export function usePatchPreferencesMutation() {
  return useAccountPatch<PreferencesPatch, PreferencesResponse>(
    '/api/v2/users/me/preferences',
    (user, data, patch) => {
      const preferences = { ...user.preferences };
      for (const key of Object.keys(patch)) preferences[key] = data.preferences[key];
      return { ...user, preferences };
    },
  );
}

export function useUpdateProfileMutation() {
  return useAccountPatch<ProfilePatch, ProfileUpdateResponse>(
    '/api/v2/users/me',
    (user, data, patch) => ({
      ...user,
      ...(patch.displayName !== undefined && { displayName: data.displayName }),
      ...(patch.customInstructions !== undefined && {
        customInstructions: data.customInstructions,
      }),
    }),
  );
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
