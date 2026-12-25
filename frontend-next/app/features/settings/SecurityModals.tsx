import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { CheckIcon, CopyIcon } from '../../ui/icons';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { registerPasskey, webauthnSupported } from '../auth/passkeys';
import { readErrorMessage } from './settings.utils';

type BrowserSession = {
  id: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
  current: boolean;
};

type Passkey = {
  id: string;
  deviceName: string | null;
  deviceType: string | null;
  backedUp: boolean | null;
  createdAt: string;
  lastUsedAt: string | null;
};

function useSecurityQuery<T>(key: string, path: string, enabled = true) {
  return useQuery({
    queryKey: ['settings', 'security', key],
    queryFn: () => api<T>(path),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

function describeUserAgent(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

/* ─── Signed-in devices ─── */

export function SessionsModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const sessions = useSecurityQuery<{ sessions: BrowserSession[] }>(
    'sessions',
    '/api/v2/auth/sessions',
    opened,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['settings', 'security', 'sessions'] });

  const revoke = async (id: string) => {
    setPendingId(id);
    setError(null);
    try {
      await api(`/api/v2/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
    } catch (err) {
      setError(readErrorMessage(err, t({ en: 'Could not sign out that device.', zh: '未能退出该设备。' })));
    } finally {
      setPendingId(null);
    }
  };

  const revokeOthers = async () => {
    setRevokingOthers(true);
    setError(null);
    try {
      await api('/api/v2/auth/sessions', { method: 'DELETE' });
      await refresh();
    } catch (err) {
      setError(
        readErrorMessage(err, t({ en: 'Could not sign out other devices.', zh: '未能退出其他设备。' })),
      );
    } finally {
      setRevokingOthers(false);
    }
  };

  const list = sessions.data?.sessions ?? [];
  const others = list.filter((session) => !session.current);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t({ en: 'Signed-in devices', zh: '已登录设备' })}
      centered
      size="lg"
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t({
            en: 'Devices currently signed in to your account. Signing out a device ends its session immediately.',
            zh: '当前登录你账户的设备。退出设备会立即结束其会话。',
          })}
        </Text>
        {sessions.isPending && (
          <Text size="sm" c="dimmed">
            {t({ en: 'Loading sessions…', zh: '正在加载会话…' })}
          </Text>
        )}
        {sessions.isError && (
          <Alert color="red" variant="light">
            {readErrorMessage(sessions.error, t({ en: 'Could not load sessions.', zh: '无法加载会话。' }))}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {list.map((session) => (
          <Group key={session.id} justify="space-between" wrap="nowrap" gap="sm">
            <Stack gap={2} style={{ minWidth: 0 }}>
              <Group gap="xs">
                <Text size="sm" fw={500} truncate>
                  {describeUserAgent(session.userAgent)}
                </Text>
                {session.current && (
                  <Badge size="sm" variant="light" color="green">
                    {t({ en: 'This device', zh: '当前设备' })}
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                {session.ip ? `${session.ip} · ` : ''}
                {t({ en: 'Last active ', zh: '最近活跃 ' })}
                {session.lastSeenAt ? new Date(session.lastSeenAt).toLocaleString() : '—'}
              </Text>
            </Stack>
            {!session.current && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                loading={pendingId === session.id}
                onClick={() => void revoke(session.id)}
              >
                {t({ en: 'Sign out', zh: '退出' })}
              </Button>
            )}
          </Group>
        ))}
        {others.length > 0 && (
          <Button
            variant="subtle"
            color="red"
            loading={revokingOthers}
            onClick={() => void revokeOthers()}
          >
            {t({ en: `Sign out ${others.length} other device${others.length === 1 ? '' : 's'}`, zh: `退出其他 ${others.length} 台设备` })}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

/* ─── Passkeys ─── */

export function PasskeysModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const passkeys = useSecurityQuery<{ passkeys: Passkey[] }>(
    'passkeys',
    '/api/v2/auth/passkeys',
    opened,
  );
  const [adding, setAdding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const supported = webauthnSupported();

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['settings', 'security', 'passkeys'] });

  const add = async () => {
    setAdding(true);
    setError(null);
    setNotice(null);
    try {
      await registerPasskey();
      setNotice(t({ en: 'Passkey added.', zh: '通行密钥已添加。' }));
      await refresh();
    } catch (err) {
      const cancelled =
        (err instanceof DOMException && err.name === 'NotAllowedError') ||
        (err instanceof Error && err.message.includes('cancelled'));
      if (!cancelled) {
        setError(
          readErrorMessage(err, t({ en: 'Could not add the passkey.', zh: '无法添加通行密钥。' })),
        );
      }
    } finally {
      setAdding(false);
    }
  };

  const remove = async (id: string) => {
    setPendingDelete(id);
    setError(null);
    try {
      await api(`/api/v2/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refresh();
    } catch (err) {
      setError(readErrorMessage(err, t({ en: 'Could not remove the passkey.', zh: '无法移除通行密钥。' })));
    } finally {
      setPendingDelete(null);
    }
  };

  const list = passkeys.data?.passkeys ?? [];

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t({ en: 'Passkeys', zh: '通行密钥' })}
      centered
      size="lg"
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t({
            en: 'Passkeys sign you in with your device’s biometrics or PIN — phishing-resistant and faster than a password.',
            zh: '通行密钥使用设备的生物识别或 PIN 码登录——抗钓鱼且比密码更快。',
          })}
        </Text>
        {!supported && (
          <Alert color="yellow" variant="light">
            {t({
              en: 'This browser does not support passkeys.',
              zh: '此浏览器不支持通行密钥。',
            })}
          </Alert>
        )}
        {passkeys.isPending && (
          <Text size="sm" c="dimmed">
            {t({ en: 'Loading passkeys…', zh: '正在加载通行密钥…' })}
          </Text>
        )}
        {passkeys.isError && (
          <Alert color="red" variant="light">
            {readErrorMessage(passkeys.error, t({ en: 'Could not load passkeys.', zh: '无法加载通行密钥。' }))}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {notice && (
          <Alert color="green" variant="light">
            {notice}
          </Alert>
        )}
        {list.map((passkey) => (
          <Group key={passkey.id} justify="space-between" wrap="nowrap" gap="sm">
            <Stack gap={2} style={{ minWidth: 0 }}>
              <Text size="sm" fw={500} truncate>
                {passkey.deviceName || t({ en: 'Passkey', zh: '通行密钥' })}
              </Text>
              <Text size="xs" c="dimmed">
                {passkey.backedUp
                  ? t({ en: 'Synced passkey', zh: '已同步通行密钥' })
                  : t({ en: 'Device-bound passkey', zh: '设备绑定通行密钥' })}
                {' · '}
                {t({ en: 'Added ', zh: '添加于 ' })}
                {new Date(passkey.createdAt).toLocaleDateString()}
              </Text>
            </Stack>
            <Button
              size="xs"
              variant="subtle"
              color="red"
              loading={pendingDelete === passkey.id}
              onClick={() => void remove(passkey.id)}
            >
              {t({ en: 'Remove', zh: '移除' })}
            </Button>
          </Group>
        ))}
        {list.length === 0 && !passkeys.isPending && !passkeys.isError && (
          <Text size="sm" c="dimmed">
            {t({ en: 'No passkeys yet.', zh: '还没有通行密钥。' })}
          </Text>
        )}
        {supported && (
          <Button loading={adding} onClick={() => void add()}>
            {t({ en: 'Add a passkey', zh: '添加通行密钥' })}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

/* ─── TOTP two-factor ─── */

type TotpStatus = { enabled: boolean };
type EnrollResult = { secret: string; otpauthUrl: string };
type ConfirmResult = { recoveryCodes: string[] };

export function TotpModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  const t = useLanguage();
  const status = useSecurityQuery<TotpStatus>('totp-status', '/api/v2/auth/mfa/status', opened);
  const [enroll, setEnroll] = useState<EnrollResult | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = status.data?.enabled ?? false;

  const reset = () => {
    setEnroll(null);
    setRecoveryCodes(null);
    setCode('');
    setDisableCode('');
    setError(null);
    setPending(false);
  };

  const close = () => {
    if (pending) return;
    reset();
    onClose();
  };

  const startEnroll = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await api<EnrollResult>('/api/v2/auth/mfa/totp/enroll', { method: 'POST' });
      setEnroll(result);
    } catch (err) {
      setError(
        readErrorMessage(err, t({ en: 'Could not start setup.', zh: '无法开始设置。' })),
      );
    } finally {
      setPending(false);
    }
  };

  const confirmEnroll = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await api<ConfirmResult>('/api/v2/auth/mfa/totp/confirm', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      setRecoveryCodes(result.recoveryCodes);
      setEnroll(null);
      setCode('');
      void status.refetch();
    } catch (err) {
      setError(
        readErrorMessage(err, t({ en: 'Invalid code. Try again.', zh: '验证码无效，请重试。' })),
      );
    } finally {
      setPending(false);
    }
  };

  const disable = async () => {
    setPending(true);
    setError(null);
    try {
      await api('/api/v2/auth/mfa/totp', {
        method: 'DELETE',
        body: JSON.stringify({ code: disableCode.trim() }),
      });
      setDisableCode('');
      void status.refetch();
    } catch (err) {
      setError(
        readErrorMessage(err, t({ en: 'Invalid code. Try again.', zh: '验证码无效，请重试。' })),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t({ en: 'Two-factor authentication', zh: '两步验证' })}
      centered
      size="lg"
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t({
            en: 'Add a second step at sign-in using an authenticator app (TOTP).',
            zh: '使用验证器应用（TOTP）在登录时增加第二重验证。',
          })}
        </Text>
        {status.isPending && (
          <Text size="sm" c="dimmed">
            {t({ en: 'Loading…', zh: '正在加载…' })}
          </Text>
        )}
        {status.isError && (
          <Alert color="red" variant="light">
            {readErrorMessage(status.error, t({ en: 'Could not load status.', zh: '无法加载状态。' }))}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}

        {recoveryCodes && (
          <Alert color="yellow" variant="light" title={t({ en: 'Save your recovery codes', zh: '保存你的恢复码' })}>
            <Stack gap="xs">
              <Text size="sm">
                {t({
                  en: 'Each code works once if you lose your authenticator. Store them somewhere safe — they are shown only now.',
                  zh: '如果验证器丢失，每个恢复码可使用一次。请妥善保存——它们只显示这一次。',
                })}
              </Text>
              <Code block>{recoveryCodes.join('\n')}</Code>
              <CopyButton value={recoveryCodes.join('\n')}>
                {({ copied, copy }) => (
                  <Button size="xs" variant="subtle" onClick={copy} leftSection={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}>
                    {copied ? t({ en: 'Copied', zh: '已复制' }) : t({ en: 'Copy codes', zh: '复制恢复码' })}
                  </Button>
                )}
              </CopyButton>
              <Button size="sm" onClick={() => setRecoveryCodes(null)}>
                {t({ en: 'Done', zh: '完成' })}
              </Button>
            </Stack>
          </Alert>
        )}

        {!recoveryCodes && !enabled && !enroll && (
          <Button loading={pending} onClick={() => void startEnroll()}>
            {t({ en: 'Set up authenticator app', zh: '设置验证器应用' })}
          </Button>
        )}

        {!recoveryCodes && !enabled && enroll && (
          <Stack gap="sm">
            <Text size="sm">
              {t({
                en: 'Add this account to your authenticator app, then enter the 6-digit code it shows.',
                zh: '将此账户添加到验证器应用，然后输入它显示的 6 位验证码。',
              })}
            </Text>
            <Group gap="xs">
              <Code style={{ wordBreak: 'break-all' }}>{enroll.secret}</Code>
              <CopyButton value={enroll.secret}>
                {({ copied, copy }) => (
                  <Button size="xs" variant="subtle" onClick={copy}>
                    {copied ? t({ en: 'Copied', zh: '已复制' }) : t({ en: 'Copy', zh: '复制' })}
                  </Button>
                )}
              </CopyButton>
            </Group>
            <Text size="xs" c="dimmed">
              {t({ en: 'Or open this link on the device with your authenticator:', zh: '或在已安装验证器的设备上打开此链接：' })}
            </Text>
            <Code block style={{ wordBreak: 'break-all' }}>{enroll.otpauthUrl}</Code>
            <TextInput
              variant="filled"
              label={t({ en: 'Authentication code', zh: '验证码' })}
              value={code}
              onChange={(event) => setCode(event.currentTarget.value.replace(/\s/g, ''))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <Group justify="flex-end">
              <Button variant="subtle" onClick={() => { setEnroll(null); setCode(''); }}>
                {t({ en: 'Cancel', zh: '取消' })}
              </Button>
              <Button loading={pending} disabled={code.trim().length !== 6} onClick={() => void confirmEnroll()}>
                {t({ en: 'Verify and enable', zh: '验证并启用' })}
              </Button>
            </Group>
          </Stack>
        )}

        {!recoveryCodes && enabled && (
          <Stack gap="sm">
            <Alert color="green" variant="light">
              {t({ en: 'Two-factor authentication is on.', zh: '两步验证已开启。' })}
            </Alert>
            <TextInput
              variant="filled"
              label={t({ en: 'Authentication or recovery code', zh: '验证码或恢复码' })}
              description={t({
                en: 'Enter a current code to turn two-factor off.',
                zh: '输入当前验证码以关闭两步验证。',
              })}
              value={disableCode}
              onChange={(event) => setDisableCode(event.currentTarget.value)}
              autoComplete="one-time-code"
            />
            <Group justify="flex-end">
              <Button
                color="red"
                variant="subtle"
                loading={pending}
                disabled={!disableCode.trim()}
                onClick={() => void disable()}
              >
                {t({ en: 'Turn off', zh: '关闭' })}
              </Button>
            </Group>
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
