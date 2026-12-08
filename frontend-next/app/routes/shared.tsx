import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react';
import { Alert, Center, Container, Loader, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { useParams } from 'react-router';
import { Transcript } from '../features/chat/Transcript';
import { isVisibleMessage, toThreadMessage, type SessionDetail } from '../features/chat/messages';
import { api } from '../lib/api';
import { useLanguage } from '../lib/language';

const ExamSheet = lazy(() => import('../features/exam/ExamSheet').then(({ ExamSheet }) => ({ default: ExamSheet })));

export default function SharedRoute() {
  const { token } = useParams();
  const t = useLanguage();
  const query = useQuery({
    queryKey: ['share', token],
    queryFn: ({ signal }) => api<SessionDetail>(`/api/v2/shares/${encodeURIComponent(token ?? '')}`, { signal }),
  });
  if (query.isPending) return <Center mih="50dvh"><Loader aria-label={t({ en: 'Loading', zh: '加载中' })} /></Center>;
  if (query.error || !query.data) return <Center mih="50dvh" p="md"><Alert color="red">{query.error?.message}</Alert></Center>;
  if (query.data.kind === 'exam' && query.data.examData) {
    return <Suspense fallback={<Center mih="50dvh"><Loader /></Center>}><ExamSheet exam={query.data.examData} /></Suspense>;
  }
  return <SharedConversation session={query.data} />;
}

function SharedConversation({ session }: { session: SessionDetail }) {
  const t = useLanguage();
  const runtime = useExternalStoreRuntime({
    isDisabled: true,
    messages: session.messages.filter(isVisibleMessage),
    convertMessage: toThreadMessage,
    onNew: async () => {},
  });
  return <Container size="md" py="xl">
    <Stack>
      <Text size="sm" c="dimmed">Socrates</Text>
      <Title order={1}>{session.title || session.topic || t({ en: 'Shared conversation', zh: '分享的对话' })}</Title>
      <AssistantRuntimeProvider runtime={runtime}><Transcript readOnly /></AssistantRuntimeProvider>
    </Stack>
  </Container>;
}
