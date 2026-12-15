import styles from './auth.module.css';
import {
  Alert,
  Anchor,
  Button,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BrandMark } from '../../ui/BrandMark';
import { ArrowLeftIcon, KeyIcon, MailIcon } from '../../ui/icons';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';

const ClerkSignInOption = lazy(() => import('./ClerkBridge'));
const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim() || '';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { accountQuery, useAccount, type Account } from './session';
import {
  ANDROID_CALLBACK_PATH,
  nativeLoginRequestExpired,
  parseNativeLoginRequest,
  validAndroidHandoff,
  validServerHandoffExpiry,
  type NativeLoginRequest,
} from './nativeHandoff';

type AuthMode = 'password' | 'code' | 'register' | 'forgot' | 'reset';

export default function AuthPage() {
  const t = useLanguage();
  const account = useAccount();
  const client = useQueryClient();
  const [parameters, setParameters] = useSearchParams();
  const location = useLocation();
  const androidCallback = location.pathname === ANDROID_CALLBACK_PATH;
  const resetToken = parameters.get('reset_token');
  const verifyToken = parameters.get('token');
  const oauthError = parameters.get('oauth_error') ?? parameters.get('error');
  const target = safeReturnPath(parameters.get('next'));
  const nativeRequest = parseNativeLoginRequest(parameters);
  const nativeLogin = nativeRequest !== null;
  const oauthReturn = nativeLogin ? `/?${parameters}` : target;
  const githubStart = `/api/v2/auth/oauth/github/start?return_to=${encodeURIComponent(oauthReturn)}`;
  const [mode, setMode] = useState<AuthMode>(resetToken ? 'reset' : 'password');
  const [notice, setNotice] = useState('');
  const [choosingMethod, setChoosingMethod] = useState(!resetToken);
  const methodStep = choosingMethod && !verifyToken && !resetToken;
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const focusHeadingOnChange = useRef(false);
  useEffect(() => {
    if (!focusHeadingOnChange.current) return;
    stepHeading.current?.focus();
    focusHeadingOnChange.current = false;
  }, [methodStep, mode]);
  const verification = useQuery({
    queryKey: ['verify-email', verifyToken],
    queryFn: async () => {
      const result = await api<{ user?: Account }>(
        `/api/v2/auth/verify?token=${encodeURIComponent(verifyToken ?? '')}`,
      );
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
  const androidHandoff = useMutation({
    mutationFn: async (request: NativeLoginRequest) => {
      if (nativeLoginRequestExpired(request)) {
        throw new Error('Android sign-in request expired');
      }
      const result = await api<{ url: string; expiresAt?: string }>(
        '/api/v2/auth/mobile/browser/authorize',
        {
          method: 'POST',
          body: JSON.stringify({ state: request.state, codeChallenge: request.codeChallenge }),
        },
      );
      const callback = validAndroidHandoff(result.url, request.state);
      if (!callback || !validServerHandoffExpiry(result.expiresAt)) {
        throw new Error('Invalid Android sign-in handoff');
      }
      return callback;
    },
    onSuccess: (url) => {
      window.location.assign(url);
    },
  });

  const switchNativeAccount = useMutation({
    mutationFn: () => api('/api/v2/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      client.setQueryData(accountQuery.queryKey, null);
    },
  });

  useEffect(() => {
    if (androidCallback) window.history.replaceState(null, '', ANDROID_CALLBACK_PATH);
  }, [androidCallback]);

  const headings = {
    password: t({ en: 'Sign in', zh: '登录' }),
    code: t({ en: 'Sign in with email code', zh: '使用邮箱验证码登录' }),
    register: t({ en: 'Create an account', zh: '创建账户' }),
    forgot: t({ en: 'Recover your password', zh: '找回密码' }),
    reset: t({ en: 'Set a new password', zh: '设置新密码' }),
  };

  if (androidCallback) {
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

  if (account.data && nativeLogin) {
    return (
      <div className={styles.page}>
        <header className={styles.header}>
          <span className={styles.brand}>
            <BrandMark size={28} />
            Socrates
          </span>
        </header>
        <main className={styles.form}>
          <Stack gap="md" role="status" aria-live="polite">
            <Title order={1} className={styles.title}>
              {t({ en: 'Sign in to Socrates Android', zh: '登录 Socrates Android' })}
            </Title>
            <Text>
              {t({
                en: `Use the current web account (${account.data.email}) to sign in to the Android app. Continue only if you just started sign-in from that app.`,
                zh: `将使用当前网页账号（${account.data.email}）登录 Android 应用。仅当你刚从该应用发起登录时才继续。`,
              })}
            </Text>
            {androidHandoff.error && (
              <Alert color="red" role="alert">
                {t({
                  en: 'Could not return to the Android app. Start sign-in again from Android.',
                  zh: '无法返回 Android 应用。请从 Android 应用重新发起登录。',
                })}
              </Alert>
            )}
            <Button
              radius="xl"
              loading={androidHandoff.isPending}
              onClick={() => androidHandoff.mutate(nativeRequest)}
            >
              {t({ en: 'Continue in Android', zh: '继续登录 Android' })}
            </Button>
            <Button
              radius="xl"
              variant="default"
              loading={switchNativeAccount.isPending}
              onClick={() => switchNativeAccount.mutate()}
            >
              {t({ en: 'Use another account', zh: '使用其他账号' })}
            </Button>
            {switchNativeAccount.error && (
              <Alert color="red" role="alert">
                {switchNativeAccount.error.message}
              </Alert>
            )}
          </Stack>
        </main>
      </div>
    );
  }

  if (account.data && !verifyToken && !resetToken) return <Navigate to={target} replace />;

  function changeMode(next: AuthMode) {
    focusHeadingOnChange.current = true;
    setChoosingMethod(false);
    setNotice('');
    action.reset();
    setMode(next);
  }

  function backToMethods() {
    focusHeadingOnChange.current = true;
    setNotice('');
    action.reset();
    setChoosingMethod(true);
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
    <div className={styles.page}>
      <header className={styles.header}>
        <Link
          className={styles.brand}
          to="/"
          aria-label={t({ en: 'Socrates home', zh: 'Socrates 主页' })}
        >
          <BrandMark size={28} />
          Socrates
        </Link>
        {!methodStep && !verifyToken && mode !== 'reset' && (
          <Button
            type="button"
            size="sm"
            radius="xl"
            variant="subtle"
            leftSection={<ArrowLeftIcon size={16} />}
            onClick={backToMethods}
          >
            {t({ en: 'Back', zh: '返回' })}
          </Button>
        )}
      </header>
      <main className={methodStep ? styles.methodPage : styles.form}>
        {methodStep ? (
          <>
            <div className={styles.methodIntro}>
              <Title order={1} ref={stepHeading} tabIndex={-1} className={styles.title}>
                {t({ en: 'Sign in to your account', zh: '登录您的账户' })}
              </Title>
              <Text className={styles.methodAgreement} size="sm">
                {t({ en: 'Read our ', zh: '请阅读 Socrates 的' })}
                <Anchor href="https://topodrive.top/terms" inherit>
                  {t({ en: 'Terms of service', zh: '服务条款' })}
                </Anchor>
                {t({ en: ' and ', zh: '与' })}
                <Anchor href="https://topodrive.top/privacy" inherit>
                  {t({ en: 'Privacy policy', zh: '隐私政策' })}
                </Anchor>
                {t({ en: '.', zh: '。' })}
              </Text>
            </div>
            {oauthError && (
              <Alert color="red" role="alert">
                {oauthError}
              </Alert>
            )}
            <Stack gap="var(--sc-space-2-5)" className={styles.methodList}>
              <Button
                component="a"
                href={githubStart}
                size="md"
                radius="xl"
                variant="default"
                className={styles.signInAction}
                leftSection={<span className={styles.githubMark} aria-hidden="true" />}
              >
                {t({ en: 'Continue with GitHub', zh: '使用 GitHub 登录' })}
              </Button>
              <Button
                type="button"
                size="md"
                radius="xl"
                variant="default"
                className={styles.signInAction}
                leftSection={<MailIcon size={18} />}
                onClick={() => changeMode('code')}
              >
                {headings.code}
              </Button>
              <Button
                type="button"
                size="md"
                radius="xl"
                variant="default"
                className={styles.signInAction}
                leftSection={<KeyIcon size={18} />}
                onClick={() => changeMode('password')}
              >
                {t({ en: 'Sign in with a password', zh: '使用密码登录' })}
              </Button>
              {clerkPublishableKey && (
                <Suspense fallback={null}>
                  <ClerkSignInOption
                    publishableKey={clerkPublishableKey}
                    redirectTo={oauthReturn}
                  />
                </Suspense>
              )}
            </Stack>
            <Text size="sm" className={styles.methodRegistration}>
              {t({ en: "Don't have an account? ", zh: '没有账户？' })}
              <Anchor
                component="button"
                type="button"
                inherit
                onClick={() => changeMode('register')}
              >
                {t({ en: 'Create an account', zh: '注册' })}
              </Anchor>
            </Text>
          </>
        ) : (
          <Stack gap="lg">
            {verifyToken ? (
              <>
                <Title order={1} className={styles.title}>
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
                <Title order={1} ref={stepHeading} tabIndex={-1} className={styles.title}>
                  {mode === 'password'
                    ? t({ en: 'Sign in with email', zh: '使用邮箱登录' })
                    : headings[mode]}
                </Title>
                {(oauthError || action.error) && (
                  <Alert color="red" role="alert">
                    {action.error?.message ?? oauthError}
                  </Alert>
                )}
                {notice && <Alert role="status">{notice}</Alert>}
                <form onSubmit={submit} className={styles.credentials}>
                  <Stack>
                    {mode !== 'reset' && (
                      <TextInput
                        size="md"
                        name="email"
                        label={t({ en: 'Email', zh: '邮箱' })}
                        type="email"
                        required
                        autoComplete="email"
                      />
                    )}
                    {(mode === 'password' || mode === 'register' || mode === 'reset') && (
                      <PasswordInput
                        size="md"
                        name="password"
                        label={t({ en: 'Password', zh: '密码' })}
                        required
                        autoComplete={mode === 'password' ? 'current-password' : 'new-password'}
                      />
                    )}
                    {mode === 'password' && (
                      <Group justify="flex-end" className={styles.recovery}>
                        <Anchor
                          component="button"
                          type="button"
                          data-auth-link
                          onClick={() => changeMode('forgot')}
                        >
                          {headings.forgot}
                        </Anchor>
                      </Group>
                    )}
                    {mode === 'code' && (
                      <Group align="end" wrap="nowrap">
                        <TextInput
                          flex={1}
                          name="code"
                          label={t({ en: 'Email code', zh: '邮箱验证码' })}
                          required
                          inputMode="text"
                          autoCapitalize="characters"
                          spellCheck={false}
                          maxLength={8}
                          autoComplete="one-time-code"
                        />
                        <Button
                          variant="light"
                          type="button"
                          loading={action.isPending}
                          onClick={(event) => {
                            const email = event.currentTarget.form?.elements.namedItem('email');
                            if (email instanceof HTMLInputElement && email.reportValidity()) {
                              action.mutate({ route: 'send-code', data: { email: email.value } });
                            }
                          }}
                        >
                          {t({ en: 'Send code', zh: '发送验证码' })}
                        </Button>
                      </Group>
                    )}
                    <Button
                      radius="xl"
                      className={styles.signInAction}
                      type="submit"
                      loading={action.isPending}
                    >
                      {headings[mode]}
                    </Button>
                  </Stack>
                </form>
                {mode === 'password' && (
                  <Button
                    type="button"
                    size="md"
                    radius="xl"
                    variant="default"
                    className={styles.signInAction}
                    onClick={() => changeMode('code')}
                  >
                    {headings.code}
                  </Button>
                )}
                {mode !== 'password' && mode !== 'reset' && (
                  <Anchor
                    component="button"
                    data-auth-link
                    type="button"
                    onClick={() => changeMode('password')}
                  >
                    {headings.password}
                  </Anchor>
                )}
              </>
            )}
          </Stack>
        )}
      </main>
    </div>
  );
}

function safeReturnPath(path: string | null) {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  return path;
}
