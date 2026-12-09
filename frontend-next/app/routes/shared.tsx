import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { Button, Center, Loader, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router';
import { Transcript } from '../features/chat/Transcript';
import { isVisibleMessage, toThreadMessage, type SessionDetail } from '../features/chat/messages';
import { api } from '../lib/api';
import { useLanguage } from '../lib/language';
import styles from './public.module.css';

const ExamSheet = lazy(() => import('../features/exam/ExamSheet').then(({ ExamSheet }) => ({ default: ExamSheet })));

export default function SharedRoute() {
  const { token } = useParams();
  const t = useLanguage();
  const query = useQuery({
    queryKey: ['share', token],
    queryFn: ({ signal }) => api<SessionDetail>(`/api/v2/shares/${encodeURIComponent(token ?? '')}`, { signal }),
  });
  const loading = <Center className={styles.state}>
    <Loader size="sm" aria-label={t({ en: 'Loading', zh: '加载中' })} />
  </Center>;

  return <div className={styles.readingPage}>
    <header className={styles.readingBar}>
      <Link to="/" className={styles.wordmark}>Socrates</Link>
      <Button component={Link} to="/" variant="default" radius="xl" size="sm">
        {t({ en: 'New chat', zh: '新对话' })}
      </Button>
    </header>
    <main className={styles.reader}>
      {query.isPending ? loading : query.error || !query.data ? (
        <Center className={styles.state}>
          <Stack align="center" gap="sm">
            <Title order={1} size="h3">{t({ en: 'This share couldn’t open', zh: '无法打开此分享' })}</Title>
            {query.error?.message && <Text c="dimmed" size="sm" className={styles.stateDetails}>{query.error.message}</Text>}
            <Button variant="default" radius="xl" size="sm" onClick={() => void query.refetch()}>
              {t({ en: 'Try again', zh: '重试' })}
            </Button>
          </Stack>
        </Center>
      ) : query.data.kind === 'exam' && query.data.examData ? (
        <Suspense fallback={loading}><ExamSheet exam={query.data.examData} /></Suspense>
      ) : <SharedConversation session={query.data} />}
    </main>
  </div>;
}

function SharedConversation({ session }: { session: SessionDetail }) {
  const t = useLanguage();
  const runtime = useExternalStoreRuntime({
    isDisabled: true,
    messages: session.messages.filter(isVisibleMessage),
    convertMessage: toThreadMessage,
    onNew: async () => {},
  });
  return <>
    <header className={styles.readingHeader}>
      <Title order={1}>{session.title || session.topic || t({ en: 'Shared conversation', zh: '分享的对话' })}</Title>
    </header>
    <AssistantRuntimeProvider runtime={runtime}>
      <Transcript readOnly storedMessages={session.messages} />
    </AssistantRuntimeProvider>
  </>;
}
