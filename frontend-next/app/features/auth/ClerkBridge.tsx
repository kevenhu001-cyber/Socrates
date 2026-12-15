import { ClerkProvider, SignIn, useAuth } from '@clerk/react';
import { Button } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { accountQuery, type Account } from './session';

/* Clerk is opt-in per deployment: this module is only imported (lazily)
   when VITE_CLERK_PUBLISHABLE_KEY was present at build time, so default
   deployments never download the Clerk SDK. The bridge exchanges the
   Clerk session token for a Socrates sid cookie via
   POST /api/v2/auth/clerk/session (server verifies against Clerk and
   requires the primary email to be verified there). */

function ClerkSessionBridge() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const client = useQueryClient();
  const exchanged = useRef(false);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || exchanged.current) return;
    exchanged.current = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const result = await api<{ user?: Account }>('/api/v2/auth/clerk/session', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        if (result.user) client.setQueryData(accountQuery.queryKey, result.user);
      } catch {
        exchanged.current = false;
      }
    })();
  }, [client, getToken, isLoaded, isSignedIn]);

  return null;
}

export default function ClerkSignInOption({
  publishableKey,
  redirectTo,
}: {
  publishableKey: string;
  redirectTo: string;
}) {
  const t = useLanguage();
  const [opened, setOpened] = useState(false);
  if (!opened) {
    return (
      <Button size="md" radius="xl" variant="default" onClick={() => setOpened(true)}>
        {t({ en: 'Continue with Clerk', zh: '使用 Clerk 继续' })}
      </Button>
    );
  }
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkSessionBridge />
      <SignIn
        routing="hash"
        withSignUp
        forceRedirectUrl={redirectTo}
        signUpForceRedirectUrl={redirectTo}
      />
    </ClerkProvider>
  );
}
