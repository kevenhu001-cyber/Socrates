import styles from './auth.module.css';
import { Anchor, Stack, Text, Title } from '@mantine/core';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { BrandMark } from '../../ui/BrandMark';
import { useLanguage } from '../../lib/language';

/* Verified App Links normally consume this URL before the SPA loads. If they
 * are disabled, remove the one-time fragment immediately and explain the
 * browser-only fallback without ever rendering the code. */
export default function AndroidCallbackPage() {
  const t = useLanguage();

  useEffect(() => {
    window.history.replaceState(null, '', '/auth/android/callback');
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>
          <BrandMark size={28} />
          Socrates
        </span>
      </header>
      <main className={styles.form}>
        <Stack gap="md">
          <Title order={1} className={styles.title}>
            {t({ en: 'Android sign-in link', zh: 'Android 登录链接' })}
          </Title>
          <Text>
            {t({
              en: 'The Android app did not open automatically. Allow Socrates to open supported links in system settings, then start sign-in again from the app.',
              zh: 'Android 应用未能自动打开。请在系统设置中允许 Socrates 打开支持的链接，然后从应用重新发起登录。',
            })}
          </Text>
          <Anchor component={Link} to="/sign-in">
            {t({ en: 'Back to sign in', zh: '返回登录' })}
          </Anchor>
        </Stack>
      </main>
    </div>
  );
}
