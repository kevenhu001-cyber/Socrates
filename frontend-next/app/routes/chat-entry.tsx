import { conversationQuery } from '../features/chat/sessionQueries';
import { useIncognito } from '../features/chat/incognito';
import { warmRoute } from '../lib/routeWarmup';

export { ignoreViewOnlySearch as shouldRevalidate } from '../lib/routeWarmup';

export function clientLoader({
  request,
  params,
}: {
  request: Request;
  params: { chatId?: string };
}) {
  const id = params.chatId;
  return warmRoute(request, (client, account) =>
    id && !useIncognito.getState().on
      ? client.prefetchQuery(conversationQuery(account.id, id))
      : undefined,
  );
}

// The shared chat layout renders both entries to keep the live composer mounted.
export default function ChatEntry() {
  return null;
}
