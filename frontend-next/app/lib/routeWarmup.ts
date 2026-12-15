import type { QueryClient } from '@tanstack/react-query';
import type { ShouldRevalidateFunction } from 'react-router';
import { accountQuery, type Account } from '../features/auth/session';
import { appQueryClient } from './appQueryClient';

const navigationBudget = 180;

export async function warmRoute(
  request: Request,
  start: (client: QueryClient, account: Account) => Promise<unknown> | undefined,
) {
  if (request.signal.aborted) return null;
  const client = appQueryClient();
  const account = client.getQueryData(accountQuery.queryKey);
  if (!account) return null;
  const work = start(client, account);
  if (!work) return null;

  // Keep the current page only while useful data is close. On a slow network
  // commit the target's own skeleton; its query resumes the same fetch.
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, navigationBudget);
    request.signal.addEventListener('abort', finish, { once: true });
    if (request.signal.aborted) finish();
    void work.then(finish, finish);
  });
  return null;
}

// Search parameters in these routes describe the view, not the shared list.
export const ignoreViewOnlySearch: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}) => {
  const mutation = formMethod && formMethod.toUpperCase() !== 'GET';
  return !mutation &&
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.search !== nextUrl.search
    ? false
    : defaultShouldRevalidate;
};
