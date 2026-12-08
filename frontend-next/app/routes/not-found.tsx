import { Center, Stack, Title, Anchor } from '@mantine/core';
import { Link } from 'react-router';
import { useLanguage } from '../lib/language';

export default function NotFound() {
  const t = useLanguage();
  return <Center mih={280}>
    <Stack align="center">
      <Title order={1} size="h3">{t({ en: 'Page not found', zh: '页面不存在' })}</Title>
      <Anchor component={Link} to="/">{t({ en: 'Back to Socrates', zh: '返回 Socrates' })}</Anchor>
    </Stack>
  </Center>;
}
