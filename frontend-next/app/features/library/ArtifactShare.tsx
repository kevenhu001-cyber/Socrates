import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';

import { Alert } from '../../ui/Alert';

import { Modal } from '../../ui/Modal';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { LIBRARY_QUERY_KEY } from './api';
import type { LibraryEntry } from './types';

/**
 * Publish or revoke an artifact link. The public reader (`/a/:token`) serves
 * public and unlisted artifacts; a private row has no readable link, so a
 * stale private token is treated as unpublished.
 */
export function ArtifactShare({ entry, onClose }: { entry: LibraryEntry; onClose: () => void }) {
  const t = useLanguage();
  const client = useQueryClient();
  const { copy, status } = useCopyFeedback();
  const [token, setToken] = useState<string | null>(
    entry.visibility === 'private' ? null : (entry.shareToken ?? null),
  );
  const route = `/api/v2/artifacts/${encodeURIComponent(entry.id)}/share`;
  const change = useMutation({
    mutationFn: async (publish: boolean) => {
      if (publish) {
        return api<{ token: string; visibility: string }>(route, {
          method: 'POST',
          body: JSON.stringify({ visibility: 'unlisted' }),
        });
      }
      await api(route, { method: 'DELETE' });
      return { token: null, visibility: 'private' };
    },
    onSuccess: (record) => {
      setToken(record.token);
      void client.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
    },
  });
  const title = t({ en: 'Share artifact', zh: '分享产物' });
  const href = token ? `/a/${encodeURIComponent(token)}` : null;

  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      aria-label={title}
      size={420}
      padding={24}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        {change.error && <Alert color="red">{change.error.message}</Alert>}
        {href ? (
          <>
            <Typography.Paragraph size="sm">
              {t({
                en: 'Anyone with the link can view this artifact. Experiments stay interactive; HTML, SVG, Mermaid and Markdown render read-only; other types show their source.',
                zh: '任何拥有链接的人都可以查看此产物。实验可继续交互；HTML、SVG、Mermaid 和 Markdown 以只读方式渲染，其他类型显示源码。',
              })}
            </Typography.Paragraph>
            <HeroLink href={href} target="_blank" rel="noopener noreferrer">
              {t({ en: 'Open published link', zh: '打开发布链接' })}
            </HeroLink>
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ justifyContent: 'space-between' }}
            >
              <HeroButton
                variant="danger-soft"
                size="sm"
                isPending={change.isPending}
                onPress={() => change.mutate(false)}
              >
                {change.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Revoke link', zh: '撤销链接' })}
              </HeroButton>
              <HeroButton
                size="sm"
                onPress={() => void copy(new URL(href, window.location.href).href)}
              >
                {status === 'copied'
                  ? t({ en: 'Copied', zh: '已复制' })
                  : status === 'failed'
                    ? t({ en: 'Copy failed', zh: '复制失败' })
                    : t({ en: 'Copy link', zh: '复制链接' })}
              </HeroButton>
            </div>
          </>
        ) : (
          <>
            <Typography.Paragraph size="sm">
              {t({
                en: 'Publish a read-only link for this artifact. Anyone who has the link can open it without signing in.',
                zh: '为此产物发布一个只读链接。任何拥有链接的人无需登录即可打开。',
              })}
            </Typography.Paragraph>
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ justifyContent: 'flex-end' }}
            >
              <HeroButton
                size="sm"
                isPending={change.isPending}
                onPress={() => change.mutate(true)}
              >
                {change.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Create link', zh: '创建链接' })}
              </HeroButton>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
