import { queryOptions, useQuery } from '@tanstack/react-query';
import { api, apiData, ApiError } from '../../lib/api';
import { consumeBootstrap } from '../../lib/bootstrap';

import type { AccountResponse, AccountUser } from '../settings/settings.types';

export type Account = AccountUser;

export const accountQuery = queryOptions({
  queryKey: ['account'],
  // A paused query would leave the entire workspace covered while offline.
  networkMode: 'always',
  refetchOnReconnect: true,
  queryFn: async ({ signal }) => {
    // One deadline covers the early request, any network fallback and the
    // response body. Start it when the workspace needs the result so slow
    // downloads of the app itself do not exhaust the account budget.
    const boot = consumeBootstrap('me');
    const controller = boot?.controller ?? new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 15_000);
    try {
      const response = await boot?.response;
      const result = response
        ? await apiData<AccountResponse>(response)
        : await api<AccountResponse>('/api/v2/auth/me', { signal: controller.signal });
      return result.user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      // Don't silently spend another two full timeouts on automatic retries.
      if (controller.signal.aborted && !signal.aborted)
        throw new ApiError(408, 'Account request timed out');
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  },
});

export function useAccount() {
  return useQuery(accountQuery);
}
