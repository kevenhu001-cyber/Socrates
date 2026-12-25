import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { Transcript } from '../features/chat/Transcript';
import { TranscriptReadOnlyContext } from '../features/chat/sessionContext';
import {
  EXPERIMENT_ARTIFACT_TYPE,
  parseExperimentText,
} from '../features/chat/surface/simulation/experimentFile';
import { isVisibleMessage, toThreadMessage, type SessionDetail } from '../features/chat/messages';
import { useLanguage } from '../lib/language';
import { isPublicArtifact, loadShared, type PublicArtifact } from '../lib/publicShare';
import { BrandMark } from '../ui/BrandMark';
import { Spinner } from '../ui/Spinner';
import styles from './public.module.css';

const ExamSheet = lazy(() =>
  import('../features/exam/ExamSheet').then(({ ExamSheet }) => ({ default: ExamSheet })),
);
const MermaidDiagram = lazy(() => import('../features/chat/Mermaid'));
const RichBlock = lazy(() => import('../features/chat/RichBlock'));
const Simulation = lazy(() => import('../features/chat/surface/simulation/Simulation'));

export default function SharedRoute() {
  const { token } = useParams();
  const t = useLanguage();
  const query = useQuery({
    queryKey: ['share', token],
    queryFn: ({ signal }) => loadShared(token ?? '', signal),
    enabled: Boolean(token),
  });
  const loading = (
    <Center className={styles.state}>
      <Spinner
        size={28}
        label={t({ en: 'Loading shared content', zh: '正在加载分享内容' })}
        delayed={false}
      />
    </Center>
  );

  return (
    <div className={styles.readingPage}>
      <header className={styles.readingBar}>
        <Link to="/" className={styles.wordmark}>
          <BrandMark size={18} />
          <span>Socrates</span>
        </Link>
        <Button component={Link} to="/" variant="light" radius="xl" size="sm">
          {t({ en: 'New chat', zh: '新对话' })}
        </Button>
      </header>
      <main className={styles.reader}>
        {query.isPending ? (
          loading
        ) : query.error || !query.data ? (
          <Center className={styles.state}>
            <Stack align="center" gap="sm">
              <Title order={1} size="h3">
                {t({ en: 'This share couldn’t open', zh: '无法打开此分享' })}
              </Title>
              {query.error?.message && (
                <Text c="dimmed" size="sm" className={styles.stateDetails}>
                  {query.error.message}
                </Text>
              )}
              <Button variant="light" radius="xl" size="sm" onClick={() => void query.refetch()}>
                {t({ en: 'Try again', zh: '重试' })}
              </Button>
            </Stack>
          </Center>
        ) : isPublicArtifact(query.data) ? (
          <SharedArtifact artifact={query.data} />
        ) : query.data.kind === 'exam' && query.data.examData ? (
          <Suspense fallback={loading}>
            <ExamSheet exam={query.data.examData} />
          </Suspense>
        ) : (
          <SharedConversation session={query.data} />
        )}
      </main>
    </div>
  );
}

function SharedConversation({ session }: { session: SessionDetail }) {
  const t = useLanguage();
  const runtime = useExternalStoreRuntime({
    isDisabled: true,
    messages: session.messages.filter(isVisibleMessage),
    convertMessage: toThreadMessage,
    onNew: async () => {},
  });
  return (
    <>
      <header className={styles.readingHeader}>
        <Title order={1}>
          {(() => {
            const title = session.title || session.topic;
            return title ? (
              <Suspense fallback={title}>
                <RichBlock inline text={title} />
              </Suspense>
            ) : (
              t({ en: 'Shared conversation', zh: '分享的对话' })
            );
          })()}
        </Title>
      </header>
      <AssistantRuntimeProvider runtime={runtime}>
        <Transcript readOnly storedMessages={session.messages} />
      </AssistantRuntimeProvider>
    </>
  );
}

function SharedArtifact({ artifact }: { artifact: PublicArtifact }) {
  const t = useLanguage();
  const type = (artifact.language || artifact.type || '').toLowerCase();
  const name = artifact.title || t({ en: 'Published artifact', zh: '已发布产物' });
  const loading = (
    <Center className={styles.state}>
      <Spinner
        size={24}
        label={t({ en: 'Loading artifact', zh: '正在加载产物' })}
        delayed={false}
      />
    </Center>
  );
  const experiment = useMemo(
    () =>
      artifact.type === EXPERIMENT_ARTIFACT_TYPE ? parseExperimentText(artifact.source) : null,
    [artifact.source, artifact.type],
  );
  if (artifact.type === EXPERIMENT_ARTIFACT_TYPE && experiment) {
    return (
      <>
        <header className={styles.readingHeader}>
          <Title order={1}>
            <Suspense fallback={name}>
              <RichBlock inline text={name} />
            </Suspense>
          </Title>
          <Text size="xs" c="dimmed">
            {t({ en: 'Interactive experiment', zh: '交互实验' })} · v{artifact.version}
          </Text>
        </header>
        <div className={styles.artifactBody}>
          <TranscriptReadOnlyContext.Provider value>
            <Suspense fallback={loading}>
              <Simulation source={experiment.source} initialExperiment={experiment} />
            </Suspense>
          </TranscriptReadOnlyContext.Provider>
        </div>
      </>
    );
  }

  const body =
    type === 'mermaid' ? (
      <Suspense fallback={loading}>
        <MermaidDiagram code={artifact.source} />
      </Suspense>
    ) : type === 'html' || type === 'site' ? (
      <iframe
        className={styles.artifactFrame}
        title={name}
        sandbox="allow-scripts"
        srcDoc={artifact.source}
      />
    ) : type === 'svg' ? (
      <iframe
        className={styles.artifactFrame}
        title={name}
        sandbox="allow-scripts"
        srcDoc={`<!doctype html><body style="margin:0;display:grid;place-items:center;min-height:100dvh">${artifact.source}</body>`}
      />
    ) : type === 'markdown' || type === 'md' ? (
      <Suspense fallback={loading}>
        <RichBlock text={artifact.source} />
      </Suspense>
    ) : (
      <pre className={styles.artifactSource} tabIndex={0}>
        <code>{artifact.source}</code>
      </pre>
    );
  return (
    <>
      <header className={styles.readingHeader}>
        <Title order={1}>
          <Suspense fallback={name}>
            <RichBlock inline text={name} />
          </Suspense>
        </Title>
        <Text size="xs" c="dimmed">
          {type || artifact.type} · v{artifact.version}
        </Text>
      </header>
      <div className={styles.artifactBody}>{body}</div>
    </>
  );
}
