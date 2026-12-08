import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Group, Stack, Switch, Text } from '@mantine/core';
import { Bell, BellOff, BellRing, Info } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { MutationStatus, QueryBoundary, SettingsSectionCard } from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';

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
    permission === 'granted' ? 'teal' : permission === 'denied' ? 'red' : 'gray';

  const notificationsEnabled = account.data?.user.preferences.notifications !== false;

  return (
    <Stack gap="md">
      <SettingsSectionCard
        title={t({ en: 'Browser permission', zh: '浏览器权限' })}
        description={t({
          en: 'Socrates can only show notifications after the browser grants permission.',
          zh: '只有浏览器授权后，Socrates 才能显示通知。',
        })}
        action={<Badge color={permissionColor}>{permissionLabel}</Badge>}
      >
        <Stack gap="md">
          <Group>
            {permission === 'granted' ? (
              <BellRing size={20} />
            ) : permission === 'denied' ? (
              <BellOff size={20} />
            ) : (
              <Bell size={20} />
            )}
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
              <Button variant="light" loading={requesting} onClick={() => void requestPermission()}>
                {t({ en: 'Allow notifications', zh: '允许通知' })}
              </Button>
            ) : null}
          </Group>
          {requestError ? (
            <Alert color="red" variant="light" icon={<Info size={18} />}>
              {requestError}
            </Alert>
          ) : null}
        </Stack>
      </SettingsSectionCard>

      <SettingsSectionCard
        title={t({ en: 'Notification preference', zh: '通知偏好' })}
        description={t({
          en: 'Store whether scheduled tasks and account updates may notify you.',
          zh: '保存是否允许计划任务和账户动态通知你。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading notification preference', zh: '正在加载通知偏好' })}
        >
          {account.data ? (
            <Stack gap="md">
              <Switch
                label={t({ en: 'Allow notifications', zh: '允许通知' })}
                description={t({
                  en: 'This account preference is separate from the browser permission above.',
                  zh: '此账户偏好与上方的浏览器权限相互独立。',
                })}
                checked={notificationsEnabled}
                onChange={(event) =>
                  patchPreferences.mutate({ notifications: event.currentTarget.checked })
                }
              />
              <MutationStatus
                isPending={patchPreferences.isPending}
                isError={patchPreferences.isError}
                isSuccess={patchPreferences.isSuccess}
                error={patchPreferences.error}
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
      </SettingsSectionCard>
    </Stack>
  );
}
