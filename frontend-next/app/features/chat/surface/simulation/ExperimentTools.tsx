import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { FilePicker } from '../../../../ui/BrowserActions';
import { Typography } from '@heroui/react/typography';

import { TextInput } from '../../../../ui/Fields';
import { Button } from '../../../../ui/Button';

import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useQueryClient } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { ApiError, api } from '../../../../lib/api';
import { useCopyFeedback } from '../../../../lib/clipboard';
import { downloadFile } from '../../../../lib/download';
import { useLanguage } from '../../../../lib/language';
import { LIBRARY_QUERY_KEY } from '../../../library/api';
import panel from '../../chat.module.css';
import { SessionIdContext } from '../../sessionContext';
import {
  EXPERIMENT_ARTIFACT_TYPE,
  experimentFitsModel,
  exportSimulation,
  extractExperimentShareToken,
  parseExperimentText,
  sameSource,
  type ExperimentFile,
} from './experimentFile';
import ParameterScan from './ParameterScan';
import type {
  RawSource,
  Scan2DInput,
  ScanInput,
  ScanMetric,
  ScanMode,
  SimulationFrame,
  SolverControls,
} from './protocol';
import styles from './simulationExperiment.module.css';
import settingsStyles from './simulationSettings.module.css';

type Notice = { tone: 'status' | 'error'; text: string };

export default function ExperimentTools({
  source,
  snapshot,
  frame,
  parameters,
  metrics,
  solverControls,
  title,
  initialScan,
  initialScan2D,
  initialMode,
  readOnly = false,
  onRestore,
  onOpenForeign,
  onScan,
}: {
  source: RawSource;
  snapshot: ExperimentFile;
  frame?: SimulationFrame;
  parameters: DemonstrationParameter[];
  metrics: ScanMetric[];
  solverControls?: SolverControls;
  title: string;
  initialScan?: ScanInput;
  initialScan2D?: Scan2DInput;
  initialMode?: ScanMode;
  readOnly?: boolean;
  onRestore: (experiment: ExperimentFile) => void;
  onOpenForeign: (experiment: ExperimentFile, title?: string, link?: string) => void;
  onScan: (mode: ScanMode, scan: ScanInput | Scan2DInput) => void;
}) {
  const t = useLanguage();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState<'file' | 'save' | 'share' | 'import'>();
  const [opened, setOpened] = useState(false);
  const [importText, setImportText] = useState('');
  const [artifactId, setArtifactId] = useState<string>();
  const [shareToken, setShareToken] = useState<string>();
  const { copy, status: copyStatus } = useCopyFeedback();
  const queryClient = useQueryClient();
  const sessionId = useContext(SessionIdContext);
  const artifactTitle = t({ en: `${title} experiment`, zh: `${title}实验` });
  const shareHref = shareToken ? `/a/${encodeURIComponent(shareToken)}` : undefined;

  const invalidMessage = () =>
    t({
      en: 'This is not a valid Socrates experiment.',
      zh: '这不是有效的 Socrates 实验。',
    });

  const restoreParsed = (
    parsed: ExperimentFile,
    options: { title?: string; link?: string } = {},
  ) => {
    if (sameSource(parsed.source, source)) {
      if (!experimentFitsModel(parsed, parameters, metrics, solverControls)) {
        setNotice({
          tone: 'error',
          text: t({
            en: 'This experiment does not fit the current simulation settings.',
            zh: '此实验与当前仿真的参数或求解设置不匹配。',
          }),
        });
        return false;
      }
      onRestore(parsed);
      setNotice({
        tone: 'status',
        text: t({ en: 'Experiment restored.', zh: '已恢复实验。' }),
      });
      return true;
    }
    onOpenForeign(parsed, options.title, options.link);
    setNotice({
      tone: 'status',
      text: t({ en: 'Imported experiment opened.', zh: '已打开导入的实验。' }),
    });
    return true;
  };

  const read = async (file: File | null) => {
    if (!file) return;
    setNotice(undefined);
    setBusy('file');
    try {
      if (file.size > 400_000) throw new Error();
      const parsed = parseExperimentText(await file.text());
      if (!parsed) throw new Error();
      restoreParsed(parsed);
    } catch {
      setNotice({
        tone: 'error',
        text: t({
          en: 'This file is not a valid Socrates experiment.',
          zh: '此文件不是有效的 Socrates 实验。',
        }),
      });
    } finally {
      setBusy(undefined);
    }
  };

  const storageError = (error: unknown) => {
    const status = error instanceof ApiError ? error.status : 0;
    if (status === 401 || status === 403)
      return t({
        en: 'Sign in to save or share experiments.',
        zh: '请登录后保存或分享实验。',
      });
    return t({
      en: 'Could not save the experiment. Try again.',
      zh: '无法保存实验，请重试。',
    });
  };

  const persistArtifact = async () => {
    const payload = {
      title: artifactTitle,
      source: JSON.stringify(snapshot),
      language: 'json',
    };
    if (artifactId) {
      try {
        return await api<{ id: string }>(`/api/v2/artifacts/${encodeURIComponent(artifactId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        setArtifactId(undefined);
        setShareToken(undefined);
      }
    }
    const created = await api<{ id: string }>('/api/v2/artifacts', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        type: EXPERIMENT_ARTIFACT_TYPE,
        ...(sessionId ? { sessionId } : {}),
      }),
    });
    setArtifactId(created.id);
    return created;
  };

  const saveToLibrary = async () => {
    if (busy) return;
    setBusy('save');
    setNotice(undefined);
    try {
      await persistArtifact();
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setNotice({
        tone: 'status',
        text: t({ en: 'Saved to Library.', zh: '已保存到资料库。' }),
      });
    } catch (error) {
      setNotice({ tone: 'error', text: storageError(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const shareExperiment = async () => {
    if (busy) return;
    setBusy('share');
    setNotice(undefined);
    try {
      const saved = await persistArtifact();
      let token = shareToken;
      if (!token) {
        const shared = await api<{ token: string }>(
          `/api/v2/artifacts/${encodeURIComponent(saved.id)}/share`,
          {
            method: 'POST',
            body: JSON.stringify({ visibility: 'unlisted' }),
          },
        );
        token = shared.token;
        setShareToken(token);
      }
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      await copy(new URL(`/a/${encodeURIComponent(token)}`, window.location.href).href);
      setNotice({
        tone: 'status',
        text: t({ en: 'Share link ready to paste.', zh: '分享链接已生成，可粘贴复用。' }),
      });
    } catch (error) {
      setNotice({ tone: 'error', text: storageError(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const importExperiment = async () => {
    const raw = importText.trim();
    if (!raw) {
      setNotice({
        tone: 'error',
        text: t({
          en: 'Paste an experiment link or JSON first.',
          zh: '请先粘贴实验链接或 JSON。',
        }),
      });
      return;
    }
    if (busy) return;
    setBusy('import');
    setNotice(undefined);
    try {
      let parsed: ExperimentFile | null = null;
      let importedTitle: string | undefined;
      let link: string | undefined;
      if (raw.startsWith('{')) {
        parsed = parseExperimentText(raw);
      } else {
        const token = extractExperimentShareToken(raw);
        if (!token) {
          setNotice({
            tone: 'error',
            text: t({
              en: 'That does not look like a Socrates experiment link or JSON.',
              zh: '这不是有效的 Socrates 实验链接或 JSON。',
            }),
          });
          return;
        }
        link = `/a/${encodeURIComponent(token)}`;
        let artifact: { type?: string; title?: string; source?: string };
        try {
          artifact = await api<{ type?: string; title?: string; source?: string }>(
            `/api/v2/public/artifacts/${encodeURIComponent(token)}`,
          );
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 0;
          setNotice({
            tone: 'error',
            text:
              status === 404
                ? t({
                    en: 'This experiment link is unavailable or private.',
                    zh: '此实验链接不可用或未公开。',
                  })
                : t({
                    en: 'Could not load the experiment link. Check the link and try again.',
                    zh: '无法加载实验链接，请检查链接后重试。',
                  }),
          });
          return;
        }
        if (artifact.type !== EXPERIMENT_ARTIFACT_TYPE || typeof artifact.source !== 'string') {
          setNotice({ tone: 'error', text: invalidMessage() });
          return;
        }
        parsed = parseExperimentText(artifact.source);
        importedTitle = artifact.title;
      }
      if (!parsed) {
        setNotice({ tone: 'error', text: invalidMessage() });
        return;
      }
      if (restoreParsed(parsed, { title: importedTitle, link })) setImportText('');
    } finally {
      setBusy(undefined);
    }
  };

  const canExport = frame?.views.some((view) => view.kind === 'plot' || view.kind === 'metrics');
  const defaults = solverControls?.defaults;
  let copyLabel = t({ en: 'Copy share link', zh: '复制分享链接' });
  if (busy === 'share') copyLabel = t({ en: 'Preparing link…', zh: '正在生成链接…' });
  else if (copyStatus === 'copied') copyLabel = t({ en: 'Link copied', zh: '链接已复制' });
  else if (copyStatus === 'failed') copyLabel = t({ en: 'Copy failed', zh: '复制失败' });

  return (
    <details
      className={`${panel.surfaceAccordionItem} ${settingsStyles.settings}`}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>{t({ en: 'Experiment tools', zh: '实验工具' })}</summary>
      <div
        className={['flex flex-col', panel.surfaceAccordionBody].filter(Boolean).join(' ')}
        style={{ gap: '0.75rem' }}
      >
        <div className="flex items-center" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <HeroButton
            variant="ghost"
            size="sm"
            type="button"
            onPress={() =>
              downloadFile(
                new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }),
                `${title}-experiment`,
                'json',
              )
            }
          >
            {t({ en: 'Save experiment', zh: '保存实验' })}
          </HeroButton>
          <FilePicker onChange={read} accept=".json,application/json">
            {(props) => (
              <Button
                {...props}
                type="button"
                size="sm"
                variant="ghost"
                color="secondary"
                disabled={Boolean(busy)}
              >
                {t({ en: 'Restore experiment', zh: '恢复实验' })}
              </Button>
            )}
          </FilePicker>
          {frame && canExport && (
            <HeroButton
              variant="ghost"
              size="sm"
              type="button"
              onPress={() =>
                exportSimulation(`${title}-results`, frame, {
                  ...snapshot,
                  solver: snapshot.solver ?? defaults,
                  comparisons: snapshot.comparisons.map((entry) => ({
                    ...entry,
                    solver: entry.solver ?? defaults,
                  })),
                })
              }
            >
              {t({ en: 'Export results CSV', zh: '导出结果 CSV' })}
            </HeroButton>
          )}
        </div>
        {notice && (
          <Typography.Paragraph size="sm" role={notice.tone === 'error' ? 'alert' : 'status'}>
            {notice.text}
          </Typography.Paragraph>
        )}
        {opened &&
          parameters.some((parameter) => parameter.max > parameter.min) &&
          metrics.length > 0 && (
            <ParameterScan
              source={source}
              title={title}
              parameters={parameters}
              metrics={metrics}
              input={{ values: snapshot.values, solver: snapshot.solver, time: snapshot.time }}
              initialScan={initialScan}
              initialScan2D={initialScan2D}
              initialMode={initialMode}
              onSnapshot={onScan}
            />
          )}
        <div className={styles.section}>
          <Typography.Paragraph size="xs" color="muted" style={{ fontWeight: 500 }}>
            {t({ en: 'Share & reuse', zh: '分享与复用' })}
          </Typography.Paragraph>
          {!readOnly && (
            <div className="flex items-center" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <HeroButton
                variant="ghost"
                size="sm"
                type="button"
                isDisabled={Boolean(busy)}
                onPress={() => void saveToLibrary()}
              >
                {busy === 'save'
                  ? t({ en: 'Saving…', zh: '正在保存…' })
                  : artifactId
                    ? t({ en: 'Update in Library', zh: '更新资料库副本' })
                    : t({ en: 'Save to Library', zh: '保存到资料库' })}
              </HeroButton>
              <HeroButton
                variant="ghost"
                size="sm"
                type="button"
                isDisabled={Boolean(busy)}
                onPress={() => void shareExperiment()}
              >
                {copyLabel}
              </HeroButton>
              {shareHref && (
                <HeroLink
                  className={['text-sm', undefined].filter(Boolean).join(' ')}
                  href={shareHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t({ en: 'Open share page', zh: '打开分享页' })}
                </HeroLink>
              )}
            </div>
          )}
          <div className={styles.importRow}>
            <TextInput
              variant="filled"
              className={styles.importField}
              label={t({ en: 'Experiment link or JSON', zh: '实验链接或 JSON' })}
              placeholder="https://…/a/…"
              value={importText}
              disabled={Boolean(busy)}
              onChange={(event) => setImportText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void importExperiment();
                }
              }}
            />
            <HeroButton
              variant="ghost"
              size="sm"
              type="button"
              isDisabled={Boolean(busy) || !importText.trim()}
              onPress={() => void importExperiment()}
            >
              {busy === 'import'
                ? t({ en: 'Importing…', zh: '正在导入…' })
                : t({ en: 'Import', zh: '导入' })}
            </HeroButton>
          </div>
        </div>
      </div>
    </details>
  );
}
