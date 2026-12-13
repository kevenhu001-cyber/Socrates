import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

let browserClient: QueryClient | undefined;

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) => count < 2 &&
          (!(error instanceof ApiError) || error.status >= 500),
      },
    },
  });
}

// Loader prefetch and mounted queries share one browser cache. The server
// still creates a separate client per render; there is no shared auth cache.
export function appQueryClient() {
  if (typeof window === 'undefined') return createClient();
  return browserClient ??= createClient();
}
