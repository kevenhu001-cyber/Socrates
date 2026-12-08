import {
  Alert,
  Anchor,
  Button,
  Center,
  Group,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import logo from '../../../../frontend/public/logo.png?url';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { accountQuery, useAccount, type Account } from './session';

type AuthMode = 'password' | 'code' | 'register' | 'forgot' | 'reset';

export default function AuthPage() {
  const t = useLanguage();
  const account = useAccount();
  const client = useQueryClient();
  const [parameters, setParameters] = useSearchParams();
  const resetToken = parameters.get('reset_token');
  const verifyToken = parameters.get('token');
  const oauthError = parameters.get('oauth_error') ?? parameters.get('error');
  const target = safeReturnPath(parameters.get('next'));
  const [mode, setMode] = useState<AuthMode>(resetToken ? 'reset' : 'password');
  const [notice, setNotice] = useState('');
  const verification = useQuery({
    queryKey: ['verify-email', verifyToken],
    queryFn: async () => {
      const result = await api<{ user?: Account }>(`/api/v2/auth/verify?token=${encodeURIComponent(verifyToken ?? '')}`);
      if (result.user) client.setQueryData(accountQuery.queryKey, result.user);
      return result;
    },
    enabled: Boolean(verifyToken),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const action = useMutation({
    mutationFn: ({ route, data }: { route: string; data: Record<string, string> }) =>
      api<{ user?: Account }>(`/api/v2/auth/${route}`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: (result, { route }) => {
      if (result.user) {
        client.setQueryData(accountQuery.queryKey, result.user);
        return;
      }
      if (route === 'reset-password') {
        setMode('password');
        setParameters({}, { replace: true });
        setNotice(
          t({
            en: 'Password updated. Sign in with your new password.',
            zh: '密码已更新，请使用新密码登录。',
          }),
        );
      } else {
        setNotice(t({ en: 'Check your email for the next step.', zh: '请查收邮件，继续下一步。' }));
      }
    },
  });

  const headings = {
    password: t({ en: 'Sign in', zh: '登录' }),
    code: t({ en: 'Sign in with email code', zh: '使用邮箱验证码登录' }),
    register: t({ en: 'Create an account', zh: '创建账户' }),
    forgot: t({ en: 'Recover your password', zh: '找回密码' }),
    reset: t({ en: 'Set a new password', zh: '设置新密码' }),
  };

  if (account.data && !verifyToken && !resetToken) return <Navigate to={target} replace />;

  function changeMode(next: AuthMode) {
    setNotice('');
    action.reset();
    setMode(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(Array.from(form, ([key, value]) => [key, String(value)]));
    const routes: Record<AuthMode, string> = {
      password: 'login',
      code: 'login-with-code',
      register: 'register',
      forgot: 'forgot-password',
      reset: 'reset-password',
    };
    if (resetToken) data.token = resetToken;
    setNotice('');
    action.mutate({ route: routes[mode], data });
  }

  return (
    <Center mih="100dvh" p="md">
      <Paper component="main" w="100%" maw={440} p="xl" withBorder bg="var(--sc-panel)">
        <Stack gap="lg">
          <Group gap="sm">
            <img src={logo} width={28} height={28} alt="" />
            <Text fw={600}>Socrates</Text>
          </Group>
          {verifyToken ? (
            <>
              <Title order={1} size="h3">
                {t({ en: 'Email verification', zh: '邮箱验证' })}
              </Title>
              <Text>
                {verification.isPending
                  ? t({ en: 'Verifying your email…', zh: '正在验证邮箱…' })
                  : (verification.error?.message ??
                    t({ en: 'Email verified.', zh: '邮箱已验证。' }))}
              </Text>
              <Anchor component={Link} to="/sign-in">
                {headings.password}
              </Anchor>
            </>
          ) : (
            <>
              <Title order={1} size="h2">
                {headings[mode]}
              </Title>
              {(oauthError || action.error) && (
                <Alert color="red" role="alert">
                  {action.error?.message ?? oauthError}
                </Alert>
              )}
              {notice && <Alert role="status">{notice}</Alert>}
              <form onSubmit={submit}>
                <Stack>
                  {mode !== 'reset' && <TextInput name="email" label={t({ en: 'Email', zh: '邮箱' })} type="email" required autoComplete="email" />}
                  {(mode === 'password' || mode === 'register' || mode === 'reset') && (
                    <PasswordInput name="password" label={t({ en: 'Password', zh: '密码' })} required autoComplete={mode === 'password' ? 'current-password' : 'new-password'} />
                  )}
                  {mode === 'code' && (
                    <Group align="end" wrap="nowrap">
                      <TextInput flex={1} name="code" label={t({ en: 'Email code', zh: '邮箱验证码' })} required inputMode="numeric" autoComplete="one-time-code" />
                      <Button variant="light" type="button" loading={action.isPending} onClick={(event) => {
                        const email = event.currentTarget.form?.elements.namedItem('email');
                        if (email instanceof HTMLInputElement && email.reportValidity()) {
                          action.mutate({ route: 'send-code', data: { email: email.value } });
                        }
                      }}>{t({ en: 'Send code', zh: '发送验证码' })}</Button>
                    </Group>
                  )}
                  <Button type="submit" loading={action.isPending}>{headings[mode]}</Button>
                </Stack>
              </form>
              {mode === 'password' && (
                <Stack gap="xs">
                  <Button component="a" href="/api/v2/auth/oauth/github/start" variant="default" leftSection={<ExternalLink size={16} />}>
                    {t({ en: 'Continue with GitHub', zh: '使用 GitHub 继续' })}
                  </Button>
                  <Group gap="sm">
                    <Anchor component="button" type="button" onClick={() => changeMode('code')}>{headings.code}</Anchor>
                    <Anchor component="button" type="button" onClick={() => changeMode('register')}>{headings.register}</Anchor>
                    <Anchor component="button" type="button" onClick={() => changeMode('forgot')}>{headings.forgot}</Anchor>
                  </Group>
                </Stack>
              )}
              {mode !== 'password' && mode !== 'reset' && (
                <Anchor component="button" type="button" onClick={() => changeMode('password')}>{headings.password}</Anchor>
              )}
            </>
          )}
        </Stack>
      </Paper>
    </Center>
  );
}

function safeReturnPath(path: string | null) {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  return path;
}
