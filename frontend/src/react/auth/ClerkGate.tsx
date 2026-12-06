import { useEffect, useState } from 'react';
import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { AuthCard } from '../ui/page/AuthCard';
import { Button } from '../ui/v3/button';
import { apiFetch } from '../../util/api/index.ts';
import {
  markAuthSuccess,
  setCurrentUser,
  type UserRecord,
} from '../../auth/sessionIdentity.ts';
import { revealAppAndHydrate } from '../../auth/index.ts';
import { shellHost } from '../../ui/shellHosts.ts';
import { i18n } from '../../ui/legacyI18n.ts';
import {
  acknowledgeClerkSignOut,
  clerkPublishableKey,
  isClerkSignOutPending,
  requestClerkSignOut,
} from '../../auth/clerkSession.ts';

function useGateVisible(): boolean {
  const [visible, setVisible] = useState(
    () => !shellHost('authGate')?.classList.contains('hidden'),
  );
  useEffect(() => {
    const host = shellHost('authGate');
    if (!host) return;
    const sync = () => setVisible(!host.classList.contains('hidden'));
    const observer = new MutationObserver(sync);
    observer.observe(host, { attributes: true, attributeFilter: ['class'] });
    sync();
    return () => observer.disconnect();
  }, []);
  return visible;
}

function ClerkAccess() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const clerk = useClerk();
  const visible = useGateVisible();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (!visible || !isLoaded) return;
    let cancelled = false;
    setError('');
    const complete = async () => {
      if (isClerkSignOutPending()) {
        if (isSignedIn) await clerk.signOut();
        acknowledgeClerkSignOut();
        return;
      }
      if (!isSignedIn) return;
      const token = await getToken({ skipCache: true });
      if (!token) throw new Error('Clerk session unavailable');
      const response = await apiFetch<{ user?: UserRecord }>('/api/auth/clerk/session', {
        method: 'POST',
        _authEndpoint: true,
        body: { token },
      });
      if (!response?.user?.id) throw new Error('Socrates account unavailable');
      const me = await apiFetch<{ user?: UserRecord }>('/api/auth/me', { _authEndpoint: true });
      if (me?.user?.id !== response.user.id) throw new Error('Socrates session cookie unavailable');
      if (cancelled || isClerkSignOutPending()) return;
      markAuthSuccess();
      setCurrentUser(me.user);
      revealAppAndHydrate();
    };
    void complete().catch(() => {
      if (!cancelled)
        setError(
          i18n(
            'auth.clerkBackendError',
            'Unable to connect your account. Check the connection and try again.',
          ),
        );
    });
    return () => {
      cancelled = true;
    };
  }, [visible, isLoaded, isSignedIn, userId, clerk, getToken, retry]);

  const changeAccount = async () => {
    requestClerkSignOut();
    setSwitching(true);
    try {
      await clerk.signOut();
      acknowledgeClerkSignOut();
      setError('');
    } catch {
      setError(i18n('auth.clerkSignOutError', 'Unable to sign out. Please try again.'));
    } finally {
      setSwitching(false);
    }
  };

  if (!isLoaded)
    return (
      <div className="auth-view" role="status">
        {i18n('common.loading', 'Loading…')}
      </div>
    );
  if (isSignedIn || switching) {
    return (
      <div className="auth-view">
        {error ? (
          <div className="auth-error" role="alert">
            {error}
          </div>
        ) : (
          <p role="status">{i18n('auth.signingIn', 'Signing in…')}</p>
        )}
        {error && (
          <Button
            variant="surface"
            className="auth-btn primary"
            type="button"
            onClick={() => setRetry((n) => n + 1)}
          >
            {i18n('error.retry', 'Try again')}
          </Button>
        )}
        <Button
          variant="surface"
          className="auth-btn secondary"
          type="button"
          disabled={switching}
          onClick={() => void changeAccount()}
        >
          {i18n('auth.clerkSwitchAccount', 'Use another account')}
        </Button>
      </div>
    );
  }
  return <SignIn routing="hash" withSignUp forceRedirectUrl="/" signUpForceRedirectUrl="/" />;
}

export default function ClerkGate() {
  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      appearance={{
        variables: {
          colorPrimary: 'var(--ui-text-primary)',
          colorBackground: 'var(--ui-bg-page)',
          colorInput: 'transparent',
          colorForeground: 'var(--ui-text-primary)',
          colorMutedForeground: 'var(--ui-text-secondary)',
          colorInputForeground: 'var(--ui-text-primary)',
          colorPrimaryForeground: 'var(--ui-bg-page)',
          colorNeutral: 'var(--ui-text-primary)',
          colorBorder: 'var(--ui-border-strong)',
          borderRadius: 'var(--ui-radius-control)',
          fontFamily: 'inherit',
        },
        elements: {
          rootBox: { width: '100%' },
          cardBox: { width: '100%', boxShadow: 'none', border: 'none' },
          card: { background: 'transparent', boxShadow: 'none', border: 'none', padding: 0 },
          logoBox: { display: 'none' },
          formFieldInput: {
            borderColor: 'var(--ui-border-strong)',
            minHeight: 'var(--ui-control-touch)',
          },
          socialButtonsBlockButton: { borderColor: 'var(--ui-border-strong)' },
        },
      }}
    >
      <AuthCard>
        <div className="auth-brand">
          <img src="/logo.png" width={32} height={32} alt="" className="logo-img" />
          <span>Socrates</span>
        </div>
        <ClerkAccess />
      </AuthCard>
    </ClerkProvider>
  );
}
