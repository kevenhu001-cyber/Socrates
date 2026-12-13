import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { GlobeIcon } from '../../ui/icons';
import { toArtifactEntry } from '../library/entries';
import type { ArtifactItem, LibraryEntry } from '../library/types';
import styles from './researchExperience.module.css';

const FilePreview = lazy(() => import('../library/FilePreviewModal').then((mod) => ({ default: mod.FilePreviewModal })));

export function siteArtifact(result: unknown) {
  let value = result;
  if (typeof value === 'string') {
    try { value = JSON.parse(value) as unknown; } catch { return null; }
  }
  if (!value || typeof value !== 'object' || !('id' in value) || !('title' in value)) return null;
  const { id, title } = value;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
    || typeof title !== 'string' || !title.trim()) return null;
  return { id, title: title.trim().slice(0, 120) };
}

export function SiteResult({ site }: { site: NonNullable<ReturnType<typeof siteArtifact>> }) {
  const t = useLanguage();
  const [entry, setEntry] = useState<LibraryEntry | null>(null);
  const preview = useMutation({
    mutationFn: async () => {
      // Fetch the owned artifact on demand. Never render markup or use a
      // preview URL supplied in the tool's display payload.
      const artifact = await api<ArtifactItem>('/api/v2/artifacts/' + encodeURIComponent(site.id));
      if (artifact.id !== site.id || artifact.type !== 'site' || artifact.language !== 'html') {
        throw new Error('Unexpected site artifact');
      }
      return toArtifactEntry(artifact, t);
    },
    onSuccess: setEntry,
  });
  return <div className={styles.card} data-site-result>
    <div className={styles.summary}>
      <span className={styles.mark}><GlobeIcon size={18} /></span>
      <span className={styles.headline}>
        <strong>{site.title}</strong>
        <span>{t({ en: 'Website · Saved to Library', zh: '站点 · 已存入资料空间' })}</span>
      </span>
      <Button size="sm" color="secondary" variant="soft" pill loading={preview.isPending} onClick={() => preview.mutate()}>
        {t({ en: 'Preview', zh: '预览' })}
      </Button>
    </div>
    {preview.isError && <p className={styles.body} role="alert">
      {t({ en: 'Could not open the preview. Try again.', zh: '无法打开预览，请重试。' })}
    </p>}
    {entry && <Suspense fallback={null}><FilePreview entry={entry} opened t={t} onClose={() => setEntry(null)} /></Suspense>}
  </div>;
}
