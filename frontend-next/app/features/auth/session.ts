import { queryOptions, useQuery } from '@tanstack/react-query';
import { api, apiData, ApiError } from '../../lib/api';
import { consumeBootstrap } from '../../lib/bootstrap';

import type { AccountResponse, AccountUser } from '../settings/settings.types';

export type Account = AccountUser;

export const accountQuery = queryOptions({
  queryKey: ['account'],
  queryFn: async ({ signal }) => {
    try {
      const bootstrapped = consumeBootstrap('me');
      const response = bootstrapped ? await bootstrapped : undefined;
      const result = response
        ? await apiData<AccountResponse>(response)
        : await api<AccountResponse>('/api/v2/auth/me', { signal });
      return result.user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
});

export function useAccount() {
  return useQuery(accountQuery);
}
