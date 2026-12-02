import { useEffect, useState } from 'react';
import type { StoredFile } from '@socrates/contracts';
import { addLibraryAttachment } from '../../attachments/index.ts';
import { dispatchSession, sessionStore } from '../../store/index.ts';
import { apiFetch } from '../../util/api/index.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { PageSearchField } from '../ui/page/PageSearchField';
import { getCurrentUser, getLegacyActions } from '../legacy/gateway.ts';
import { closeDetailSurface, openDetailSurface } from '../detailSurface/controller.ts';
import { i18n } from './composerToolsMenuData';

type ContextAction = 'libraryAttachment' | 'projectChat';
type ContextItem = StoredFile | { id: string; name: string };
const OWNER = 'composer-context';

async function loadContextPage(action: ContextAction, cursor: string | null, signal: AbortSignal) {
  if (action === 'projectChat') {
    const result = await apiFetch<{ projects?: ContextItem[] }>('/api/projects', { signal });
    return { items: result.projects ?? [], nextCursor: null };
  }
  const params = new URLSearchParams({ limit: '50' });
  if (cursor) params.set('cursor', cursor);
  const result = await apiFetch<{ files?: StoredFile[]; nextCursor?: string }>(
    `/api/files?${params}`,
    { signal },
  );
  return { items: result.files ?? [], nextCursor: result.nextCursor ?? null };
}

function ComposerContextPicker({
  action,
  accountId,
  onPick,
}: {
  action: ContextAction;
  accountId: string;
  onPick: (item: ContextItem) => void;
}) {
  const library = action === 'libraryAttachment';
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ContextItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [request, setRequest] = useState<{ cursor: string | null }>({ cursor: null });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void loadContextPage(action, request.cursor, controller.signal)
      .then((page) => {
        if (controller.signal.aborted || getCurrentUser()?.id !== accountId) return;
        setItems((previous) => (request.cursor ? [...previous, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, [accountId, action, request]);

  const requestPage = (cursor: string | null) => {
    setLoading(true);
    setFailed(false);
    setRequest({ cursor });
  };
  const needle = query.trim().toLocaleLowerCase();
  const matches = items.filter((item) => item.name.toLocaleLowerCase().includes(needle));
  const searchLabel = library
    ? i18n('composer.context.searchFiles', 'Search files')
    : i18n('projects.search', 'Search projects');

  return (
    <div className="artifact-preview-body composer-context-picker">
      <PageSearchField label={searchLabel} query={query} onQuery={setQuery} />
      <ul className="composer-context-list">
        {matches.map((item) => (
          <li key={item.id}>
            <Button type="button" variant="ghost" onClick={() => onPick(item)}>
              <Icon name={library ? 'document' : 'folder'} size={18} />
              <span>{item.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      {loading ? <p role="status">{i18n('common.loading', 'Loading…')}</p> : null}
      {failed ? (
        <div>
          <p role="alert">{i18n('composer.context.loadFailed', 'Could not load items')}</p>
          <Button type="button" variant="outline" onClick={() => requestPage(request.cursor)}>
            {i18n('common.retry', 'Retry')}
          </Button>
        </div>
      ) : null}
      {!loading && !failed && !matches.length ? (
        <p role="status">
          {needle
            ? i18n('composer.context.noMatch', 'No matches in the loaded items.')
            : library
              ? i18n('composer.context.noFiles', 'Your library has no files yet.')
              : i18n('composer.context.noProjects', 'Create a project to start a chat in it.')}
        </p>
      ) : null}
      {!loading && !failed && nextCursor ? (
        <Button type="button" variant="outline" onClick={() => requestPage(nextCursor)}>
          {i18n('composer.context.moreFiles', 'Load more files')}
        </Button>
      ) : null}
    </div>
  );
}

export function openComposerContextPicker(action: ContextAction, trigger: HTMLElement): void {
  const actions = getLegacyActions();
  const toast = actions.messages.showToast;
  const accountId = getCurrentUser<{ id?: string }>()?.id;
  if (!accountId) {
    toast?.(i18n('composer.context.signIn', 'Sign in to use your saved files and projects.'));
    return;
  }
  const session = sessionStore.getState();
  const doc = trigger.ownerDocument;
  const library = action === 'libraryAttachment';
  const title = library
    ? i18n('composer.tools.library', 'Add from library')
    : i18n('composer.tools.projectChat', 'Chat in a project');
  const pick = async (item: ContextItem) => {
    const current = sessionStore.getState();
    if (
      getCurrentUser()?.id !== accountId ||
      session.currentSessionId !== current.currentSessionId ||
      session.phase !== current.phase
    ) {
      closeDetailSurface(OWNER, doc);
      return;
    }
    if ('kind' in item) {
      const error = addLibraryAttachment(item);
      if (error) toast?.(error);
      else closeDetailSurface(OWNER, doc);
      return;
    }
    closeDetailSurface(OWNER, doc);
    if (current.currentSessionId || current.phase !== 'topic') {
      if (!(await actions.navigation.resetApp({ projectId: item.id }))) return;
    } else {
      dispatchSession({ type: 'session/set', key: 'currentProjectId', value: item.id });
    }
    toast?.(`${i18n('composer.context.projectSelected', 'Selected project')} · ${item.name}`);
  };
  trigger.focus({ preventScroll: true });
  void openDetailSurface(
    {
      owner: OWNER,
      title,
      closeLabel: i18n('dialog.close', 'Close'),
      content: (
        <ComposerContextPicker
          action={action}
          accountId={accountId}
          onPick={(item) => {
            void pick(item).catch((error) => {
              reportSwallow(error, 'composer.contextPicker.select');
              toast?.(i18n('composer.context.selectFailed', 'Could not apply your selection.'));
            });
          }}
        />
      ),
    },
    doc,
  );
}
