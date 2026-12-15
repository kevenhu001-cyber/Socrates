import { Button, Center, Stack, Title } from '@mantine/core';
import { Link } from 'react-router';
import { useLanguage } from '../lib/language';
import styles from './public.module.css';

export default function NotFound() {
  const t = useLanguage();
  return (
    <Center className={styles.state}>
      <Stack align="center" gap="md">
        <Title order={1} size="h3">
          {t({ en: 'Page not found', zh: '页面不存在' })}
        </Title>
        <Button component={Link} to="/" variant="default" size="sm" radius="xl">
          {t({ en: 'Back to Socrates', zh: '返回 Socrates' })}
        </Button>
      </Stack>
    </Center>
  );
}
