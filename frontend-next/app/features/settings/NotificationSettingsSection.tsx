import { settingFields } from './settingFields';
import { useEffect, useRef, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { NotificationIcon, NotificationOffIcon } from '../../ui/icons';
import { MutationStatus, PreferenceRow, QueryBoundary, SettingsSection } from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import styles from './settings.module.css';

const PUSH_ENDPOINT_KEY = 'socrates-push-endpoint';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

type BrowserPermission = NotificationPermission | 'unsupported';

function readPermission(): BrowserPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export function NotificationSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const patchPreferences = usePatchPreferencesMutation();
  const [permission, setPermission] = useState<BrowserPermission>(readPermission);
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [pushKey, setPushKey] = useState<string | null>(null);
  const [pushKeyChecked, setPushKeyChecked] = useState(false);
  const [pushState, setPushState] = useState<'idle' | 'working' | 'subscribed' | 'unavailable'>(
    'idle',
  );
  const pushAttemptedFor = useRef<string | null>(null);

  /* The server reports its VAPID public key (or null when push delivery is
     not configured); the subscribe affordance only appears with a key. */
  useEffect(() => {
    let cancelled = false;
    api<{ publicKey: string | null }>('/api/v2/notifications/public-key')
      .then((data) => {
        if (!cancelled) setPushKey(data.publicKey);
      })
      .catch(() => {
        if (!cancelled) setPushKey(null);
      })
      .finally(() => {
        if (!cancelled) setPushKeyChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const subscribePush = async () => {
    if (!pushKey || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushState('unavailable');
      return;
    }
    setPushState('working');
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushKey) as BufferSource,
        }));
      const endpoint = subscription.endpoint;
      let registered: string | null = null;
      try {
        registered = localStorage.getItem(PUSH_ENDPOINT_KEY);
      } catch {
        registered = null;
      }
      if (registered !== endpoint) {
        await api('/api/v2/notifications/register', {
          method: 'POST',
          body: JSON.stringify({ token: JSON.stringify(subscription.toJSON()), platform: 'web' }),
        });
        try {
          localStorage.setItem(PUSH_ENDPOINT_KEY, endpoint);
        } catch {
          /* empty-catch: intentional — endpoint persistence is best-effort */
        }
      }
      pushAttemptedFor.current = endpoint;
      setPushState('subscribed');
    } catch {
      setPushState('unavailable');
      setRequestError(
        t({
          en: 'Push subscription failed in this browser.',
          zh: '此浏览器中推送订阅失败。',
        }),
      );
    }
  };

  const unsubscribePush = async () => {
    setPushState('working');
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe();
      await api('/api/v2/notifications/unregister', { method: 'DELETE' });
      try {
        localStorage.removeItem(PUSH_ENDPOINT_KEY);
      } catch {
        /* empty-catch: intentional — endpoint persistence is best-effort */
      }
      pushAttemptedFor.current = null;
      setPushState('idle');
    } catch {
      setPushState('idle');
    }
  };

  useEffect(() => {
    const refresh = () => setPermission(readPermission());
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const requestPermission = async () => {
    if (typeof Notification === 'undefined') return;
    setRequesting(true);
    setRequestError(null);
    try {
      const next = await Notification.requestPermission();
      setPermission(next);
    } catch {
      setRequestError(
        t({
          en: 'The browser refused the permission request.',
          zh: '浏览器拒绝了权限请求。',
        }),
      );
    } finally {
      setRequesting(false);
    }
  };

  const permissionLabel =
    permission === 'granted'
      ? t({ en: 'Allowed by browser', zh: '浏览器已允许' })
      : permission === 'denied'
        ? t({ en: 'Blocked by browser', zh: '浏览器已阻止' })
        : permission === 'default'
          ? t({ en: 'Not granted yet', zh: '尚未授权' })
          : t({ en: 'Unavailable in this browser', zh: '当前浏览器不支持通知' });

  const permissionColor =
    permission === 'granted' ? 'success' : permission === 'denied' ? 'danger' : 'secondary';

  const notificationsEnabled = Boolean(
    account.data && account.data.user.preferences.notifications !== false,
  );

  const saveNotifications = (enabled: boolean) => {
    patchPreferences.mutate(
      { notifications: enabled },
      {
        onSuccess: () => {
          if (!enabled) void unsubscribePush();
        },
      },
    );
  };

  /* Already-granted permission + enabled preference: make sure this
     browser actually holds a subscription (idempotent per endpoint). */
  useEffect(() => {
    if (permission !== 'granted' || !notificationsEnabled || !pushKey || pushAttemptedFor.current)
      return;
    void subscribePush();
    // subscribePush reads pushKey/permission from closure state at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permission, notificationsEnabled, pushKey]);

  return (
    <Stack gap="md">
      <SettingsSection
        title={t(settingFields.browserPermission.label)}
        action={
          <Badge color={permissionColor} pill>
            {permissionLabel}
          </Badge>
        }
      >
        <Stack gap="md">
          <Group>
            {permission === 'denied' ? <NotificationOffIcon /> : <NotificationIcon />}
            <Text size="sm" style={{ flex: 1 }}>
              {permission === 'unsupported'
                ? t({
                    en: 'Use a browser that supports website notifications to receive them.',
                    zh: '请使用支持站点通知的浏览器接收通知。',
                  })
                : permission === 'denied'
                  ? t({
                      en: 'To change this, manage notifications in the site controls in your address bar or in your device settings.',
                      zh: '如需更改，请在地址栏的网站设置或设备设置中管理通知。',
                    })
                  : permission === 'granted'
                    ? t({
                        en: 'This browser allows notifications from this site.',
                        zh: '此浏览器已允许本站发送通知。',
                      })
                    : t({
                        en: 'Ask the browser for permission to show notifications.',
                        zh: '向浏览器申请显示通知的权限。',
                      })}
            </Text>
            {permission === 'default' ? (
              <Button
                color="secondary"
                variant="soft"
                loading={requesting}
                onClick={() => void requestPermission()}
              >
                {t(settingFields.allowNotifications.label)}
              </Button>
            ) : null}
          </Group>
          {requestError ? <Alert color="danger" variant="soft" description={requestError} /> : null}
        </Stack>
      </SettingsSection>

      <SettingsSection title={t(settingFields.notificationPreference.label)}>
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading notification preference', zh: '正在加载通知偏好' })}
        >
          {account.data ? (
            <Stack gap="md">
              <div className={styles.preferenceGroup} data-slot="settings-preference-group">
                <PreferenceRow
                  title={t(settingFields.allowNotifications.label)}
                  htmlFor="settings-notifications"
                  description={t({
                    en: 'Updates about scheduled tasks and your account. Browser permission is also required.',
                    zh: '接收任务和账户通知。还需在浏览器中允许通知。',
                  })}
                >
                  <Switch
                    id="settings-notifications"
                    checked={notificationsEnabled}
                    disabled={patchPreferences.isPending}
                    onCheckedChange={saveNotifications}
                  />
                </PreferenceRow>
              </div>
              {pushKeyChecked && !pushKey && permission === 'granted' && (
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Browser permission is granted, but push delivery is not configured on this server yet (no VAPID key), so nothing will be sent.',
                    zh: '浏览器已授权，但服务器尚未配置推送（无 VAPID 密钥），暂不会发送任何通知。',
                  })}
                </Text>
              )}
              {pushState === 'subscribed' && (
                <Text size="xs" className="scTextSuccess">
                  {t({
                    en: 'This browser is subscribed to push notifications.',
                    zh: '此浏览器已订阅推送通知。',
                  })}
                </Text>
              )}
              {pushState === 'unavailable' && pushKey && (
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Push is unavailable in this browser context (a secure context is required).',
                    zh: '此浏览器上下文不支持推送（需要安全上下文）。',
                  })}
                </Text>
              )}
              <MutationStatus
                {...patchPreferences}
                onRetry={() => {
                  const enabled = patchPreferences.variables?.notifications;
                  if (enabled !== undefined) saveNotifications(enabled);
                }}
                savedLabel={t({ en: 'Notification preference saved.', zh: '通知偏好已保存。' })}
              />
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              {t({
                en: 'Sign in to save a notification preference.',
                zh: '登录后可保存通知偏好。',
              })}
            </Text>
          )}
        </QueryBoundary>
      </SettingsSection>
    </Stack>
  );
}
