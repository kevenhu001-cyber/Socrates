import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import { useEffect, useRef, useState } from 'react';

import { Alert } from '../../ui/Alert';

import { Switch } from '../../ui/ChoiceControls';

import { api } from '../../lib/api';
import { subscribeBrowserPush } from '../../lib/pushSubscription';
import { useLanguage } from '../../lib/language';
import { NotificationIcon, NotificationOffIcon } from '../../ui/icons';
import { MutationStatus, PreferenceRow, QueryBoundary, SettingsSection } from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import styles from './settings.module.css';

type BrowserPermission = NotificationPermission | 'unsupported';
type Translate = (text: { en: string; zh: string }) => string;

function readPermission(): BrowserPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

function permissionLabel(permission: BrowserPermission, t: Translate): string {
  if (permission === 'granted') return t({ en: 'Allowed by browser', zh: '浏览器已允许' });
  if (permission === 'denied') return t({ en: 'Blocked by browser', zh: '浏览器已阻止' });
  if (permission === 'default') return t({ en: 'Not granted yet', zh: '尚未授权' });
  return t({ en: 'Unavailable in this browser', zh: '当前浏览器不支持通知' });
}

function permissionTone(permission: BrowserPermission): 'success' | 'danger' | undefined {
  if (permission === 'granted') return 'success';
  if (permission === 'denied') return 'danger';
  return undefined;
}

function permissionDescription(permission: BrowserPermission, t: Translate): string {
  if (permission === 'unsupported') {
    return t({
      en: 'Use a browser that supports website notifications to receive them.',
      zh: '请使用支持站点通知的浏览器接收通知。',
    });
  }
  if (permission === 'denied') {
    return t({
      en: 'To change this, manage notifications in the site controls in your address bar or in your device settings.',
      zh: '如需更改，请在地址栏的网站设置或设备设置中管理通知。',
    });
  }
  if (permission === 'granted') {
    return t({
      en: 'This browser allows notifications from this site.',
      zh: '此浏览器已允许本站发送通知。',
    });
  }
  return t({
    en: 'Ask the browser for permission to show notifications.',
    zh: '向浏览器申请显示通知的权限。',
  });
}

function BrowserPermissionSection({
  permission,
  requesting,
  requestError,
  onRequest,
}: Readonly<{
  permission: BrowserPermission;
  requesting: boolean;
  requestError: string | null;
  onRequest: () => void;
}>) {
  const t = useLanguage();
  return (
    <SettingsSection
      title={t(settingFields.browserPermission.label)}
      action={
        <span className={styles.statusTag} data-tone={permissionTone(permission)}>
          {permissionLabel(permission, t)}
        </span>
      }
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <div className="flex items-center flex-wrap gap-4">
          {permission === 'denied' ? <NotificationOffIcon /> : <NotificationIcon />}
          <Typography.Paragraph size="sm" style={{ flex: 1 }}>
            {permissionDescription(permission, t)}
          </Typography.Paragraph>
          {permission === 'default' ? (
            <HeroButton variant="ghost" isPending={requesting} onPress={onRequest}>
              {requesting ? <HeroSpinner size="sm" color="current" /> : null}
              {t(settingFields.allowNotifications.label)}
            </HeroButton>
          ) : null}
        </div>
        {requestError ? <Alert color="danger" description={requestError} /> : null}
      </div>
    </SettingsSection>
  );
}

function PushStatusMessages({
  pushKeyChecked,
  pushKey,
  permission,
  pushState,
}: Readonly<{
  pushKeyChecked: boolean;
  pushKey: string | null;
  permission: BrowserPermission;
  pushState: 'idle' | 'working' | 'subscribed' | 'unavailable';
}>) {
  const t = useLanguage();
  return (
    <>
      {pushKeyChecked && !pushKey && permission === 'granted' && (
        <Typography.Paragraph size="xs" color="muted">
          {t({
            en: 'Browser permission is granted, but push delivery is not configured on this server yet (no VAPID key), so nothing will be sent.',
            zh: '浏览器已授权，但服务器尚未配置推送（无 VAPID 密钥），暂不会发送任何通知。',
          })}
        </Typography.Paragraph>
      )}
      {pushState === 'subscribed' && (
        <Typography.Paragraph size="xs" className="text-success">
          {t({
            en: 'This browser is subscribed to push notifications.',
            zh: '此浏览器已订阅推送通知。',
          })}
        </Typography.Paragraph>
      )}
      {pushState === 'unavailable' && pushKey && (
        <Typography.Paragraph size="xs" color="muted">
          {t({
            en: 'Push is unavailable in this browser context (a secure context is required).',
            zh: '此浏览器上下文不支持推送（需要安全上下文）。',
          })}
        </Typography.Paragraph>
      )}
    </>
  );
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
    if (!pushKey) {
      setPushState('unavailable');
      return;
    }
    setPushState('working');
    try {
      const endpoint = await subscribeBrowserPush(pushKey);
      if (!endpoint) throw new Error('unsupported');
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
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <BrowserPermissionSection
        permission={permission}
        requesting={requesting}
        requestError={requestError}
        onRequest={() => void requestPermission()}
      />

      <SettingsSection title={t(settingFields.notificationPreference.label)}>
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading notification preference', zh: '正在加载通知偏好' })}
        >
          {account.data ? (
            <div className="flex flex-col" style={{ gap: '1rem' }}>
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
              <PushStatusMessages
                pushKeyChecked={pushKeyChecked}
                pushKey={pushKey}
                permission={permission}
                pushState={pushState}
              />
              <MutationStatus
                {...patchPreferences}
                onRetry={() => {
                  const enabled = patchPreferences.variables?.notifications;
                  if (enabled !== undefined) saveNotifications(enabled);
                }}
                savedLabel={t({ en: 'Notification preference saved.', zh: '通知偏好已保存。' })}
              />
            </div>
          ) : (
            <Typography.Paragraph size="sm" color="muted">
              {t({
                en: 'Sign in to save a notification preference.',
                zh: '登录后可保存通知偏好。',
              })}
            </Typography.Paragraph>
          )}
        </QueryBoundary>
      </SettingsSection>
    </div>
  );
}
