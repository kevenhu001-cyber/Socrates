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
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { detachPushSubscription } from '../../lib/pushSubscription';
import { useLanguage } from '../../lib/language';
import { accountQuery, useAccount, type Account } from './session';
import { signInWithPasskey, webauthnSupported } from './passkeys';
import { TurnstileWidget, type TurnstileHandle } from './Turnstile';
import {
  ANDROID_CALLBACK_PATH,
  nativeLoginRequestExpired,
  parseNativeLoginRequest,
  validAndroidHandoff,
  validServerHandoffExpiry,
  type NativeLoginRequest,
} from './nativeHandoff';

type AuthMode = 'password' | 'code' | 'register' | 'forgot' | 'reset' | 'mfa';
type Stage = 'identifier' | 'methods' | 'form';

type LoginMethods = {
  exists: boolean;
  methods: {
    password: boolean;
    emailCode: boolean;
    passkey: boolean;
    providers: string[];
    totp: boolean;
  };
};

type OAuthProviders = { github: boolean; google: boolean };

const GATED_ROUTES = new Set(['login', 'login-with-code', 'register', 'forgot-password', 'send-code']);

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
  const [mode, setMode] = useState<AuthMode>(resetToken ? 'reset' : 'password');
  const [stage, setStage] = useState<Stage>(resetToken || verifyToken ? 'form' : 'identifier');
  const [identifierEmail, setIdentifierEmail] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [methodsInfo, setMethodsInfo] = useState<LoginMethods | null>(null);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);
  const focusHeadingOnChange = useRef(false);
  useEffect(() => {
    if (!focusHeadingOnChange.current) return;
    stepHeading.current?.focus();
    focusHeadingOnChange.current = false;
  }, [stage, mode]);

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

  const providers = useQuery({
    queryKey: ['oauth-providers'],
    queryFn: () => api<OAuthProviders>('/api/v2/auth/providers'),
    staleTime: Infinity,
    retry: false,
  });

  const methodsLookup = useMutation({
    mutationFn: (email: string) =>
      api<LoginMethods>('/api/v2/auth/methods', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  });

  const action = useMutation({
    mutationFn: ({ route, data }: { route: string; data: Record<string, string> }) =>
      api<{ user?: Account; mfaRequired?: boolean; mfaToken?: string }>(
        `/api/v2/auth/${route}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      ),
    onSuccess: (result, { route }) => {
      turnstileRef.current?.reset();
      if (result.mfaRequired && result.mfaToken) {
        setMfaToken(result.mfaToken);
        setMode('mfa');
        setStage('form');
        setNotice('');
        return;
      }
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
    onError: () => turnstileRef.current?.reset(),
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
    mutationFn: async () => {
      await detachPushSubscription();
      return api('/api/v2/auth/logout', { method: 'POST' });
    },
    onSuccess: () => {
      client.setQueryData(accountQuery.queryKey, null);
    },
  });

  const passkeyLogin = async (email?: string) => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setNotice('');
    try {
      const result = await signInWithPasskey(email);
      if (result.user) client.setQueryData(accountQuery.queryKey, result.user as Account);
    } catch (error) {
      const cancelled =
        (error instanceof DOMException && error.name === 'NotAllowedError') ||
        (error instanceof Error && error.message.includes('cancelled'));
      if (!cancelled) {
        setNotice(
          t({
            en: 'Passkey sign-in failed. Try another method.',
            zh: '通行密钥登录失败，请尝试其他方式。',
          }),
        );
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  useEffect(() => {
    if (androidCallback) window.history.replaceState(null, '', ANDROID_CALLBACK_PATH);
  }, [androidCallback]);

  const headings: Record<AuthMode, string> = {
    password: t({ en: 'Sign in', zh: '登录' }),
    code: t({ en: 'Sign in with email code', zh: '使用邮箱验证码登录' }),
    register: t({ en: 'Create an account', zh: '创建账户' }),
    forgot: t({ en: 'Recover your password', zh: '找回密码' }),
    reset: t({ en: 'Set a new password', zh: '设置新密码' }),
    mfa: t({ en: 'Two-factor verification', zh: '两步验证' }),
  };

  const githubStart = `/api/v2/auth/oauth/github/start?return_to=${encodeURIComponent(oauthReturn)}`;
  const googleStart = `/api/v2/auth/oauth/google/start?return_to=${encodeURIComponent(oauthReturn)}`;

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
              variant="light"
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

  function goToMethods(email: string) {
    focusHeadingOnChange.current = true;
    setNotice('');
    action.reset();
    methodsLookup.mutate(email, {
      onSuccess: (result) => {
        setMethodsInfo(result);
        setIdentifierEmail(email);
        if (!result.exists) {
          setMode('register');
          setStage('form');
        } else {
          setStage('methods');
        }
      },
    });
  }

  function openMode(next: AuthMode, email?: string) {
    focusHeadingOnChange.current = true;
    setNotice('');
    action.reset();
    setMfaToken(null);
    if (email) setIdentifierEmail(email);
    setMode(next);
    setStage('form');
  }

  function backToIdentifier() {
    focusHeadingOnChange.current = true;
    setNotice('');
    action.reset();
    methodsLookup.reset();
    setMethodsInfo(null);
    setMfaToken(null);
    setStage('identifier');
  }

  function backFromForm() {
    if (methodsInfo) {
      focusHeadingOnChange.current = true;
      setNotice('');
      action.reset();
      setMfaToken(null);
      setStage('methods');
    } else {
      backToIdentifier();
    }
  }

  function submitIdentifier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    if (email) {
      setEmailDraft(email);
      goToMethods(email);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const data = Object.fromEntries(Array.from(form, ([key, value]) => [key, String(value)]));
    const routes: Record<AuthMode, string> = {
      password: 'login',
      code: 'login-with-code',
      register: 'register',
      forgot: 'forgot-password',
      reset: 'reset-password',
      mfa: 'mfa/verify',
    };
    if (mode === 'mfa') {
      if (!mfaToken) return;
      data.mfaToken = mfaToken;
    }
    if (resetToken) data.token = resetToken;
    if (GATED_ROUTES.has(routes[mode])) {
      const turnstileToken = turnstileRef.current?.token();
      if (turnstileToken) data.turnstileToken = turnstileToken;
    }
    setNotice('');
    action.mutate({ route: routes[mode], data });
  }

  const methodButtons = methodsInfo?.methods;
  const hasOAuth = (providers.data?.github ?? true) || (providers.data?.google ?? true);
  const showPassword = methodButtons?.password ?? true;
  const showEmailCode = methodButtons?.emailCode ?? true;
  const showPasskey = (methodButtons?.passkey ?? false) && webauthnSupported();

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
        {stage !== 'identifier' && !verifyToken && mode !== 'reset' && (
          <Button
            type="button"
            size="sm"
            radius="xl"
            variant="subtle"
            leftSection={<ArrowLeftIcon size={16} />}
            onClick={backFromForm}
          >
            {t({ en: 'Back', zh: '返回' })}
          </Button>
        )}
      </header>
      <main className={stage === 'identifier' || stage === 'methods' ? styles.methodPage : styles.form}>
        {stage === 'identifier' ? (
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
            {methodsLookup.error && (
              <Alert color="red" role="alert">
                {methodsLookup.error.message}
              </Alert>
            )}
            <form onSubmit={submitIdentifier} className={styles.credentials}>
              <Stack>
                <TextInput
                  size="md"
                  name="email"
                  label={t({ en: 'Email', zh: '邮箱' })}
                  type="email"
                  required
                  autoComplete="email"
                  autoFocus
                  value={emailDraft}
                  onChange={(event) => setEmailDraft(event.currentTarget.value)}
                />
                <Button radius="xl" className={styles.signInAction} type="submit" loading={methodsLookup.isPending}>
                  {t({ en: 'Continue', zh: '继续' })}
                </Button>
              </Stack>
            </form>
            {webauthnSupported() && (
              <Button
                type="button"
                size="md"
                radius="xl"
                variant="light"
                className={styles.signInAction}
                loading={passkeyBusy}
                onClick={() => void passkeyLogin()}
              >
                {t({ en: 'Sign in with a passkey', zh: '使用通行密钥登录' })}
              </Button>
            )}
            <Text size="sm" className={styles.methodRegistration}>
              {t({ en: "Don't have an account? ", zh: '没有账户？' })}
              <Anchor
                component="button"
                type="button"
                inherit
                onClick={() => openMode('register', emailDraft.trim() || undefined)}
              >
                {t({ en: 'Create an account', zh: '注册' })}
              </Anchor>
            </Text>
          </>
        ) : stage === 'methods' && methodsInfo ? (
          <>
            <div className={styles.methodIntro}>
              <Title order={1} ref={stepHeading} tabIndex={-1} className={styles.title}>
                {t({ en: 'Choose a sign-in method', zh: '选择登录方式' })}
              </Title>
              <Text size="sm" c="dimmed">
                {identifierEmail}
              </Text>
            </div>
            {oauthError && (
              <Alert color="red" role="alert">
                {oauthError}
              </Alert>
            )}
            {notice && <Alert role="status">{notice}</Alert>}
            <Stack gap="var(--sc-sp-2-5)" className={styles.methodList}>
              {providers.data?.github !== false && (
                <Button
                  component="a"
                  href={githubStart}
                  size="md"
                  radius="xl"
                  variant="light"
                  className={styles.signInAction}
                  leftSection={<span className={styles.githubMark} aria-hidden="true" />}
                >
                  {t({ en: 'Continue with GitHub', zh: '使用 GitHub 登录' })}
                </Button>
              )}
              {providers.data?.google !== false && (
                <Button
                  component="a"
                  href={googleStart}
                  size="md"
                  radius="xl"
                  variant="light"
                  className={styles.signInAction}
                  leftSection={<GoogleMark />}
                >
                  {t({ en: 'Continue with Google', zh: '使用 Google 登录' })}
                </Button>
              )}
              {showPasskey && (
                <Button
                  type="button"
                  size="md"
                  radius="xl"
                  variant="light"
                  className={styles.signInAction}
                  loading={passkeyBusy}
                  onClick={() => void passkeyLogin(identifierEmail)}
                >
                  {t({ en: 'Sign in with a passkey', zh: '使用通行密钥登录' })}
                </Button>
              )}
              {showPassword && (
                <Button
                  type="button"
                  size="md"
                  radius="xl"
                  variant="light"
                  className={styles.signInAction}
                  leftSection={<KeyIcon size={18} />}
                  onClick={() => openMode('password', identifierEmail)}
                >
                  {t({ en: 'Sign in with a password', zh: '使用密码登录' })}
                </Button>
              )}
              {showEmailCode && (
                <Button
                  type="button"
                  size="md"
                  radius="xl"
                  variant="light"
                  className={styles.signInAction}
                  leftSection={<MailIcon size={18} />}
                  onClick={() => openMode('code', identifierEmail)}
                >
                  {headings.code}
                </Button>
              )}
            </Stack>
            {!hasOAuth && !showPasskey && !showPassword && !showEmailCode && (
              <Alert color="yellow" role="alert">
                {t({
                  en: 'No sign-in methods are available for this account. Try a different email or contact support.',
                  zh: '此账户没有可用的登录方式。请尝试其他邮箱或联系支持。',
                })}
              </Alert>
            )}
            <Text size="sm" className={styles.methodRegistration}>
              {t({ en: 'Forgot which email you used? ', zh: '忘记使用的邮箱？' })}
              <Anchor
                component="button"
                type="button"
                inherit
                onClick={backToIdentifier}
              >
                {t({ en: 'Start over', zh: '重新开始' })}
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
                        defaultValue={identifierEmail || undefined}
                        key={identifierEmail}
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
                    {mode === 'mfa' && (
                      <TextInput
                        size="md"
                        name="code"
                        label={t({ en: 'Authentication code', zh: '验证码' })}
                        description={t({
                          en: 'Enter the 6-digit code from your authenticator app, or a recovery code.',
                          zh: '输入验证器应用中的 6 位验证码，或恢复码。',
                        })}
                        required
                        inputMode="text"
                        autoComplete="one-time-code"
                      />
                    )}
                    {mode === 'password' && (
                      <Group justify="flex-end" className={styles.recovery}>
                        <Anchor
                          component="button"
                          type="button"
                          data-auth-link
                          onClick={() => openMode('forgot', identifierEmail)}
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
                            const emailInput = event.currentTarget.form?.elements.namedItem('email');
                            if (emailInput instanceof HTMLInputElement && emailInput.reportValidity()) {
                              const turnstileToken = turnstileRef.current?.token();
                              action.mutate({
                                route: 'send-code',
                                data: {
                                  email: emailInput.value,
                                  ...(turnstileToken ? { turnstileToken } : {}),
                                },
                              });
                              turnstileRef.current?.reset();
                            }
                          }}
                        >
                          {t({ en: 'Send code', zh: '发送验证码' })}
                        </Button>
                      </Group>
                    )}
                    {mode !== 'mfa' && mode !== 'reset' && <TurnstileWidget ref={turnstileRef} />}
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
                    variant="light"
                    className={styles.signInAction}
                    onClick={() => openMode('code', identifierEmail)}
                  >
                    {headings.code}
                  </Button>
                )}
                {mode !== 'password' && mode !== 'reset' && mode !== 'mfa' && (
                  <Anchor
                    component="button"
                    data-auth-link
                    type="button"
                    onClick={() => openMode('password', identifierEmail)}
                  >
                    {headings.password}
                  </Anchor>
                )}
                {mode === 'mfa' && (
                  <Anchor
                    component="button"
                    data-auth-link
                    type="button"
                    onClick={backToIdentifier}
                  >
                    {t({ en: 'Start over', zh: '重新开始' })}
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

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

function safeReturnPath(path: string | null) {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  return path;
}
