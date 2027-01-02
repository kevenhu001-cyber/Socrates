import { Card } from '@heroui/react/card';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import styles from './auth.module.css';
import { AuthScene, type SceneState } from './AuthScene';

import { Alert } from '../../ui/Alert';
import { ButtonLink } from '../../ui/Button';
import { Input } from '../../ui/Fields';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BrandMark } from '../../ui/BrandMark';
import { useEffect, useRef, useState, type RefObject, type SubmitEvent } from 'react';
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

type OAuthProviders = { github: boolean; google: boolean };

const GATED_ROUTES = new Set([
  'login',
  'login-with-code',
  'register',
  'forgot-password',
  'send-code',
]);

function focusTargetFor(
  mode: AuthMode,
  hasEmail: boolean,
  refs: {
    email: HTMLInputElement | null;
    password: HTMLInputElement | null;
    emailCode: HTMLInputElement | null;
    mfaCode: HTMLInputElement | null;
  },
) {
  switch (mode) {
    case 'password':
    case 'register':
      return hasEmail ? (refs.password ?? refs.email) : refs.email;
    case 'code':
      return hasEmail ? (refs.emailCode ?? refs.email) : refs.email;
    case 'reset':
      return refs.password;
    case 'mfa':
      return refs.mfaCode;
    default:
      return refs.email;
  }
}

export default function AuthPage() {
  const t = useLanguage();
  const account = useAccount();
  const client = useQueryClient();
  const [parameters, setParameters] = useSearchParams();
  const location = useLocation();
  const androidCallback = location.pathname === ANDROID_CALLBACK_PATH;
  const resetToken = parameters.get('reset_token');
  const verifyToken = parameters.get('token');
  const oauthError = parameters.get('oauth_error') ?? parameters.get('error') ?? undefined;
  const target = safeReturnPath(parameters.get('next'));
  const nativeRequest = parseNativeLoginRequest(parameters);
  const nativeLogin = nativeRequest !== null;
  const nativeHandoffVisible = Boolean(account.data && nativeLogin);
  const oauthReturn = nativeLogin ? `/?${parameters}` : target;
  const [mode, setMode] = useState<AuthMode>(resetToken ? 'reset' : 'password');
  const [email, setEmail] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const emailCodeInput = useRef<HTMLInputElement>(null);
  const mfaCodeInput = useRef<HTMLInputElement>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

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

  const action = useMutation({
    mutationFn: ({ route, data }: { route: string; data: Record<string, string> }) =>
      api<{ user?: Account; mfaRequired?: boolean; mfaToken?: string }>(`/api/v2/auth/${route}`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: (result, { route }) => {
      turnstileRef.current?.reset();
      if (result.mfaRequired && result.mfaToken) {
        setMfaToken(result.mfaToken);
        setMode('mfa');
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
      } else if (route === 'send-code') {
        setNotice(t({ en: 'Code sent. Check your email.', zh: '验证码已发送，请查收邮件。' }));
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

  const passkeyLogin = async () => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setNotice('');
    try {
      const result = await signInWithPasskey(email.trim() || undefined);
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

  useEffect(() => {
    if (verifyToken) return;
    const frame = window.requestAnimationFrame(() => {
      const hasEmail = Boolean(emailInput.current?.value.trim());
      const target = focusTargetFor(mode, hasEmail, {
        email: emailInput.current,
        password: passwordInput.current,
        emailCode: emailCodeInput.current,
        mfaCode: mfaCodeInput.current,
      });
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, verifyToken, nativeHandoffVisible]);

  const headings: Record<AuthMode, string> = {
    password: t({ en: 'Welcome back', zh: '欢迎回来' }),
    code: t({ en: 'Sign in with email code', zh: '使用邮箱验证码登录' }),
    register: t({ en: 'Create your account', zh: '创建账户' }),
    forgot: t({ en: 'Recover your password', zh: '找回密码' }),
    reset: t({ en: 'Set a new password', zh: '设置新密码' }),
    mfa: t({ en: 'Two-factor verification', zh: '两步验证' }),
  };
  const submitLabels: Record<AuthMode, string> = {
    password: t({ en: 'Continue', zh: '继续' }),
    code: t({ en: 'Verify and sign in', zh: '验证并登录' }),
    register: t({ en: 'Create account', zh: '创建账户' }),
    forgot: t({ en: 'Send recovery email', zh: '发送找回邮件' }),
    reset: t({ en: 'Save new password', zh: '保存新密码' }),
    mfa: t({ en: 'Verify', zh: '验证' }),
  };
  const subtitles: Partial<Record<AuthMode, string>> = {
    password: t({
      en: 'Sign in with your email and password, or continue with a connected provider.',
      zh: '使用邮箱和密码登录，或通过已连接的服务继续。',
    }),
    register: t({
      en: 'One account for conversations, library, learning progress and studio work.',
      zh: '一个账户保存对话、资料空间、学习进度和文稿。',
    }),
    code: t({
      en: 'Enter your email once, request a code, then verify it here.',
      zh: '只需输入一次邮箱，请求验证码后在这里完成验证。',
    }),
    forgot: t({
      en: 'We will send a password recovery link to your email.',
      zh: '我们会把密码找回链接发送到你的邮箱。',
    }),
    mfa: t({
      en: 'Enter the 6-digit code from your authenticator app, or a recovery code.',
      zh: '输入验证器应用中的 6 位验证码，或恢复码。',
    }),
  };

  const sceneState = useRef<SceneState>({ energy: 0, pulse: 0 });
  const sceneFocused = useRef(false);
  const sceneBusy = action.isPending || passkeyBusy;
  useEffect(() => {
    sceneState.current.energy = sceneBusy ? 1 : sceneFocused.current ? 0.35 : 0;
  }, [sceneBusy]);
  const sceneFieldProps = {
    onFocusCapture: () => {
      sceneFocused.current = true;
      if (!sceneBusy) sceneState.current.energy = 0.35;
    },
    onBlurCapture: (e: React.FocusEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        sceneFocused.current = false;
        if (!sceneBusy) sceneState.current.energy = 0;
      }
    },
    onKeyDownCapture: (e: React.KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete';
      if (typing && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        sceneState.current.pulse += 1;
      }
    },
  };

  const githubStart = `/api/v2/auth/oauth/github/start?return_to=${encodeURIComponent(oauthReturn)}`;
  const googleStart = `/api/v2/auth/oauth/google/start?return_to=${encodeURIComponent(oauthReturn)}`;

  if (androidCallback) {
    return (
      <div className={styles.page} data-auth-page="">
        <header className={styles.header}>
          <span className={styles.brand}>
            <BrandMark size={28} />
            Socrates
          </span>
        </header>
        <main className={styles.main}>
          <AuthScene />
          <Card className={styles.authPanel}>
            <div className={styles.intro}>
              <h1 className={styles.title}>
                {t({ en: 'Android sign-in link', zh: 'Android 登录链接' })}
              </h1>
              <p className={styles.subtitle}>
                {t({
                  en: 'The Android app did not open automatically. Allow Socrates to open supported links in system settings, then start sign-in again from the app.',
                  zh: 'Android 应用未能自动打开。请在系统设置中允许 Socrates 打开支持的链接，然后从应用重新发起登录。',
                })}
              </p>
            </div>
            <Link className={styles.textButton} to="/sign-in">
              {t({ en: 'Back to sign in', zh: '返回登录' })}
            </Link>
          </Card>
        </main>
      </div>
    );
  }

  if (account.data && nativeLogin) {
    return (
      <NativeHandoffCard
        email={account.data.email}
        handoffPending={androidHandoff.isPending}
        handoffError={androidHandoff.error}
        onContinue={() => androidHandoff.mutate(nativeRequest)}
        switching={switchNativeAccount.isPending}
        switchError={switchNativeAccount.error}
        onSwitchAccount={() => switchNativeAccount.mutate()}
      />
    );
  }

  if (account.data && !verifyToken && !resetToken) return <Navigate to={target} replace />;

  function openMode(next: AuthMode) {
    setNotice('');
    action.reset();
    if (next !== 'mfa') setMfaToken(null);
    setMode(next);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = Object.fromEntries(
      Array.from(form, ([key, value]) => [key, typeof value === 'string' ? value : value.name]),
    );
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

  function sendEmailCode() {
    if (!emailInput.current?.reportValidity()) return;
    const turnstileToken = turnstileRef.current?.token();
    setNotice('');
    action.mutate({
      route: 'send-code',
      data: {
        email: email.trim(),
        ...(turnstileToken ? { turnstileToken } : {}),
      },
    });
    turnstileRef.current?.reset();
  }

  const errorMessage = action.error?.message ?? oauthError;

  return (
    <div className={styles.page} data-auth-page="">
      <header className={styles.header}>
        <Link
          className={styles.brand}
          to="/"
          aria-label={t({ en: 'Socrates home', zh: 'Socrates 主页' })}
        >
          <BrandMark size={28} />
          Socrates
        </Link>
      </header>
      <main className={styles.main} {...sceneFieldProps}>
        <AuthScene state={sceneState} />
        <Card className={styles.authPanel} aria-labelledby="auth-title">
          {verifyToken ? (
            <VerificationPanel
              pending={verification.isPending}
              errorMessage={verification.error?.message}
            />
          ) : (
            <AuthEntry
              mode={mode}
              heading={headings[mode]}
              subtitle={subtitles[mode]}
              errorMessage={errorMessage}
              notice={notice}
              providers={providers.data}
              githubStart={githubStart}
              googleStart={googleStart}
              email={email}
              onEmailChange={setEmail}
              emailInput={emailInput}
              passwordInput={passwordInput}
              emailCodeInput={emailCodeInput}
              mfaCodeInput={mfaCodeInput}
              turnstileRef={turnstileRef}
              pending={action.isPending}
              submitLabel={submitLabels[mode]}
              onSendEmailCode={sendEmailCode}
              onSubmit={submit}
              passkeyBusy={passkeyBusy}
              onPasskeyLogin={passkeyLogin}
              onOpenMode={openMode}
            />
          )}
        </Card>
      </main>
    </div>
  );
}

function VerificationPanel({
  pending,
  errorMessage,
}: Readonly<{ pending: boolean; errorMessage?: string }>) {
  const t = useLanguage();
  return (
    <>
      <div className={styles.intro}>
        <h1 className={styles.title} id="auth-title">
          {t({ en: 'Email verification', zh: '邮箱验证' })}
        </h1>
        <output className={styles.subtitle}>
          {pending
            ? t({ en: 'Verifying your email…', zh: '正在验证邮箱…' })
            : (errorMessage ?? t({ en: 'Email verified.', zh: '邮箱已验证。' }))}
        </output>
      </div>
      <Link className={styles.textButton} to="/sign-in">
        {t({ en: 'Back to sign in', zh: '返回登录' })}
      </Link>
    </>
  );
}

function NativeHandoffCard({
  email,
  handoffPending,
  handoffError,
  onContinue,
  switching,
  switchError,
  onSwitchAccount,
}: Readonly<{
  email: string;
  handoffPending: boolean;
  handoffError: Error | null;
  onContinue: () => void;
  switching: boolean;
  switchError: Error | null;
  onSwitchAccount: () => void;
}>) {
  const t = useLanguage();
  return (
    <div className={styles.page} data-auth-page="">
      <header className={styles.header}>
        <span className={styles.brand}>
          <BrandMark size={28} />
          Socrates
        </span>
      </header>
      <main className={styles.main}>
        <AuthScene />
        <Card className={styles.authPanel} aria-live="polite">
          <div className={styles.intro}>
            <h1 className={styles.title}>
              {t({ en: 'Sign in to Socrates Android', zh: '登录 Socrates Android' })}
            </h1>
            <p className={styles.subtitle}>
              {t({
                en: `Use the current web account (${email}) to sign in to the Android app. Continue only if you just started sign-in from that app.`,
                zh: `将使用当前网页账号（${email}）登录 Android 应用。仅当你刚从该应用发起登录时才继续。`,
              })}
            </p>
          </div>
          {handoffError && (
            <Alert
              color="danger"
              description={t({
                en: 'Could not return to the Android app. Start sign-in again from Android.',
                zh: '无法返回 Android 应用。请从 Android 应用重新发起登录。',
              })}
            />
          )}
          <HeroButton size="lg" fullWidth isPending={handoffPending} onPress={onContinue}>
            {handoffPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Continue in Android', zh: '继续登录 Android' })}
          </HeroButton>
          <HeroButton
            variant="secondary"
            size="lg"
            fullWidth
            isPending={switching}
            onPress={onSwitchAccount}
          >
            {switching ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Use another account', zh: '使用其他账号' })}
          </HeroButton>
          {switchError && <Alert color="danger" description={switchError.message} />}
        </Card>
      </main>
    </div>
  );
}

function OAuthSection({
  providers,
  githubStart,
  googleStart,
}: Readonly<{
  providers?: OAuthProviders;
  githubStart: string;
  googleStart: string;
}>) {
  const t = useLanguage();
  return (
    <>
      <div className={styles.oauthList}>
        {providers?.github !== false && (
          <ButtonLink href={githubStart} variant="secondary" size="lg" fullWidth>
            <span className={styles.providerIcon} aria-hidden="true">
              <span className={styles.githubMark} />
            </span>
            {t({ en: 'Continue with GitHub', zh: '使用 GitHub 登录' })}
          </ButtonLink>
        )}
        {providers?.google !== false && (
          <ButtonLink href={googleStart} variant="secondary" size="lg" fullWidth>
            <span className={styles.providerIcon} aria-hidden="true">
              <GoogleMark />
            </span>
            {t({ en: 'Continue with Google', zh: '使用 Google 登录' })}
          </ButtonLink>
        )}
      </div>
      <div className={styles.divider} aria-hidden="true">
        <span>{t({ en: 'or', zh: '或' })}</span>
      </div>
    </>
  );
}

function CredentialsForm({
  mode,
  email,
  onEmailChange,
  emailInput,
  passwordInput,
  emailCodeInput,
  mfaCodeInput,
  turnstileRef,
  pending,
  submitLabel,
  onSendEmailCode,
  onSubmit,
}: Readonly<{
  mode: AuthMode;
  email: string;
  onEmailChange: (email: string) => void;
  emailInput: RefObject<HTMLInputElement | null>;
  passwordInput: RefObject<HTMLInputElement | null>;
  emailCodeInput: RefObject<HTMLInputElement | null>;
  mfaCodeInput: RefObject<HTMLInputElement | null>;
  turnstileRef: RefObject<TurnstileHandle | null>;
  pending: boolean;
  submitLabel: string;
  onSendEmailCode: () => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}>) {
  const t = useLanguage();
  const emailVisible = mode !== 'reset' && mode !== 'mfa';
  const passwordVisible = mode === 'password' || mode === 'register' || mode === 'reset';
  return (
    <form onSubmit={onSubmit} className={styles.credentials}>
      {emailVisible && (
        <Input
          label={t({ en: 'Email', zh: '邮箱' })}
          ref={emailInput}
          variant="secondary"
          name="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => onEmailChange(event.currentTarget.value)}
        />
      )}
      {passwordVisible && (
        <Input
          label={t({ en: 'Password', zh: '密码' })}
          ref={passwordInput}
          variant="secondary"
          name="password"
          type="password"
          required
          autoComplete={mode === 'password' ? 'current-password' : 'new-password'}
        />
      )}
      {mode === 'mfa' && (
        <Input
          label={t({ en: 'Authentication code', zh: '验证码' })}
          ref={mfaCodeInput}
          variant="secondary"
          name="code"
          required
          inputMode="text"
          autoComplete="one-time-code"
        />
      )}
      {mode === 'code' && (
        <div className={styles.codeRow}>
          <Input
            label={t({ en: 'Email code', zh: '邮箱验证码' })}
            ref={emailCodeInput}
            variant="secondary"
            name="code"
            required
            inputMode="text"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={8}
            autoComplete="one-time-code"
          />
          <HeroButton
            variant="secondary"
            size="lg"
            type="button"
            isPending={pending}
            onPress={onSendEmailCode}
          >
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Send code', zh: '发送验证码' })}
          </HeroButton>
        </div>
      )}
      {mode !== 'mfa' && mode !== 'reset' && <TurnstileWidget ref={turnstileRef} />}
      <HeroButton
        size="lg"
        fullWidth
        className={styles.primaryAction}
        type="submit"
        isPending={pending}
      >
        {pending ? <HeroSpinner size="sm" color="current" /> : null}
        {submitLabel}
      </HeroButton>
    </form>
  );
}

function SwitchMode({
  mode,
  onOpenMode,
}: Readonly<{ mode: AuthMode; onOpenMode: (mode: AuthMode) => void }>) {
  const t = useLanguage();
  if (mode === 'password') {
    return (
      <p className={styles.switchMode}>
        {t({ en: "Don't have an account? ", zh: '没有账户？' })}
        <HeroButton variant="ghost" type="button" size="sm" onPress={() => onOpenMode('register')}>
          {t({ en: 'Create one', zh: '创建账户' })}
        </HeroButton>
      </p>
    );
  }
  if (mode === 'register') {
    return (
      <p className={styles.switchMode}>
        {t({ en: 'Already have an account? ', zh: '已有账户？' })}
        <HeroButton variant="ghost" type="button" size="sm" onPress={() => onOpenMode('password')}>
          {t({ en: 'Sign in', zh: '登录' })}
        </HeroButton>
      </p>
    );
  }
  return null;
}

function AuthLinks({
  mode,
  headingCode,
  headingForgot,
  onOpenMode,
}: Readonly<{
  mode: AuthMode;
  headingCode: string;
  headingForgot: string;
  onOpenMode: (mode: AuthMode) => void;
}>) {
  const t = useLanguage();
  return (
    <>
      <div className={styles.authLinks}>
        {mode === 'password' && (
          <>
            <HeroButton variant="ghost" type="button" size="sm" onPress={() => onOpenMode('code')}>
              {headingCode}
            </HeroButton>
            <HeroButton
              variant="ghost"
              type="button"
              size="sm"
              onPress={() => onOpenMode('forgot')}
            >
              {headingForgot}
            </HeroButton>
          </>
        )}
        {mode !== 'password' && mode !== 'reset' && mode !== 'mfa' && (
          <HeroButton
            variant="ghost"
            type="button"
            size="sm"
            onPress={() => onOpenMode('password')}
          >
            {t({ en: 'Back to password sign-in', zh: '返回密码登录' })}
          </HeroButton>
        )}
        {mode === 'mfa' && (
          <HeroButton
            variant="ghost"
            type="button"
            size="sm"
            onPress={() => onOpenMode('password')}
          >
            {t({ en: 'Start over', zh: '重新开始' })}
          </HeroButton>
        )}
      </div>
      <SwitchMode mode={mode} onOpenMode={onOpenMode} />
    </>
  );
}

function AuthEntry({
  mode,
  heading,
  subtitle,
  errorMessage,
  notice,
  providers,
  githubStart,
  googleStart,
  email,
  onEmailChange,
  emailInput,
  passwordInput,
  emailCodeInput,
  mfaCodeInput,
  turnstileRef,
  pending,
  submitLabel,
  onSendEmailCode,
  onSubmit,
  passkeyBusy,
  onPasskeyLogin,
  onOpenMode,
}: Readonly<{
  mode: AuthMode;
  heading: string;
  subtitle?: string;
  errorMessage?: string;
  notice: string;
  providers?: OAuthProviders;
  githubStart: string;
  googleStart: string;
  email: string;
  onEmailChange: (email: string) => void;
  emailInput: RefObject<HTMLInputElement | null>;
  passwordInput: RefObject<HTMLInputElement | null>;
  emailCodeInput: RefObject<HTMLInputElement | null>;
  mfaCodeInput: RefObject<HTMLInputElement | null>;
  turnstileRef: RefObject<TurnstileHandle | null>;
  pending: boolean;
  submitLabel: string;
  onSendEmailCode: () => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  passkeyBusy: boolean;
  onPasskeyLogin: () => Promise<void>;
  onOpenMode: (mode: AuthMode) => void;
}>) {
  const t = useLanguage();
  const showOAuth = mode === 'password' || mode === 'register';
  return (
    <>
      <div className={styles.intro}>
        <h1 className={styles.title} id="auth-title">
          {heading}
        </h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>

      {errorMessage && <Alert color="danger" description={errorMessage} />}
      {notice && <Alert color="info" description={notice} />}

      {showOAuth && (
        <OAuthSection providers={providers} githubStart={githubStart} googleStart={googleStart} />
      )}

      <CredentialsForm
        mode={mode}
        email={email}
        onEmailChange={onEmailChange}
        emailInput={emailInput}
        passwordInput={passwordInput}
        emailCodeInput={emailCodeInput}
        mfaCodeInput={mfaCodeInput}
        turnstileRef={turnstileRef}
        pending={pending}
        submitLabel={submitLabel}
        onSendEmailCode={onSendEmailCode}
        onSubmit={onSubmit}
      />

      {mode === 'password' && webauthnSupported() && (
        <HeroButton
          variant="ghost"
          size="lg"
          type="button"
          fullWidth
          isPending={passkeyBusy}
          onPress={() => void onPasskeyLogin()}
        >
          {passkeyBusy ? <HeroSpinner size="sm" color="current" /> : null}
          {t({ en: 'Sign in with a passkey', zh: '使用通行密钥登录' })}
        </HeroButton>
      )}

      <AuthLinks
        mode={mode}
        headingCode={t({ en: 'Sign in with email code', zh: '使用邮箱验证码登录' })}
        headingForgot={t({ en: 'Recover your password', zh: '找回密码' })}
        onOpenMode={onOpenMode}
      />

      <p className={styles.agreement}>
        {t({ en: 'Read our ', zh: '请阅读 Socrates 的' })}
        <a href="https://topodrive.top/terms">{t({ en: 'Terms of service', zh: '服务条款' })}</a>
        {t({ en: ' and ', zh: '与' })}
        <a href="https://topodrive.top/privacy">{t({ en: 'Privacy policy', zh: '隐私政策' })}</a>
        {t({ en: '.', zh: '。' })}
      </p>
    </>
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
