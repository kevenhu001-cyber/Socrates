import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { useAui, useAuiEvent, useAuiState } from '@assistant-ui/react';

import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { XmarkIcon } from '../../ui/icons';
import type { FileItem } from '../library/types';
import type { StoredAttachment } from './messages';

// Keep only owner-scoped Library IDs in this tab. A null records a local
// selection that must be made again, never its name, path, bytes or blob URL.
type Selection = (string | null)[];

function readSelection(key: string): Selection {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((id) => id === null || (typeof id === 'string' && /^[\w-]+$/.test(id)))
      : [];
  } catch {
    return [];
  }
}

// Mount keyed by account + draft, outside incognito. Recovery is opt-in:
// a route can auto-send a prompt and must never pick up an old attachment.
export function DraftAttachmentRecovery({
  scope,
  addLibraryFile,
}: Readonly<{
  scope: string;
  addLibraryFile: (file: StoredAttachment) => Promise<boolean>;
}>) {
  const t = useLanguage();
  const aui = useAui();
  const key = 'socrates-next-attachments:' + scope;
  const [pending, setPending] = useState(() => readSelection(key));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const trackedLocal = useRef(new Set<string>());
  const files = useAuiState((state) => state.composer.attachments);
  const submitting = useAuiState((state) => !!state.composer.submission);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (submitting) return; // assistant-ui temporarily detaches the draft during upload
    const localIds = files.flatMap((file) => (file.status.type === 'complete' ? [] : [file.id]));
    let newLocal = localIds.filter((id) => !trackedLocal.current.has(id)).length;
    trackedLocal.current = new Set(localIds);
    const live = files.map((file) => (file.status.type === 'complete' ? file.id : null));
    const remaining = pending.filter((id) => {
      if (id !== null) return !live.includes(id);
      if (newLocal === 0) return true;
      newLocal -= 1;
      return false;
    });
    if (remaining.length !== pending.length) setPending(remaining);
    const selection = [...remaining, ...live];
    try {
      if (selection.length) sessionStorage.setItem(key, JSON.stringify(selection));
      else sessionStorage.removeItem(key);
    } catch {
      /* empty-catch: intentional — recovery persistence is optional when the browser blocks storage */
    }
  }, [files, key, pending, submitting]);

  function dismiss() {
    request.current?.abort();
    setPending([]);
  }
  useAuiEvent('composer.send', ({ messageId }) => {
    if (!messageId) dismiss();
  });

  if (!pending.length || submitting) return null;
  const ids = pending.filter((id) => id !== null);
  const local = pending.length - ids.length;
  async function restore() {
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    setFailed(false);
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const file = await api<FileItem>('/api/v2/files/' + encodeURIComponent(id), { signal });
        const composer = aui.composer.getState();
        if (signal.aborted || composer.submission || file.id !== id) return false;
        if (composer.attachments.some((item) => item.id === id)) return true;
        return addLibraryFile({
          id,
          fileId: id,
          name: file.name,
          kind: file.kind,
          mime: file.mimeType,
          size: file.size,
        });
      }),
    );
    if (!signal.aborted) {
      setFailed(results.some((result) => result.status === 'rejected' || !result.value));
      setLoading(false);
    }
  }

  return (
    <div
      className="flex flex-wrap"
      style={{ gap: 4, marginBottom: 6, alignItems: 'center' }}
      role="status"
    >
      {local > 0 && (
        <Typography.Paragraph size="xs" color="muted">
          {t({
            en: 'Reselect local attachments (' + local + ')',
            zh: '请重新选择 ' + local + ' 个本地附件',
          })}
        </Typography.Paragraph>
      )}
      {ids.length > 0 && (
        <HeroButton
          variant="secondary"
          size="sm"
          isPending={loading}
          onPress={() => void restore()}
        >
          {loading ? <HeroSpinner size="sm" color="current" /> : null}
          {failed
            ? t({ en: 'Restore failed · retry', zh: '恢复失败 · 重试' })
            : t({
                en: 'Restore from Library (' + ids.length + ')',
                zh: '恢复 ' + ids.length + ' 个资料附件',
              })}
        </HeroButton>
      )}
      <HeroButton
        variant="ghost"
        size="sm"
        isIconOnly
        onPress={dismiss}
        aria-label={t({ en: 'Dismiss attachment recovery', zh: '忽略附件恢复提示' })}
      >
        <XmarkIcon size={15} />
      </HeroButton>
    </div>
  );
}
