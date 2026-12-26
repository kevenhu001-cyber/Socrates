import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { CopyAction } from '../../ui/BrowserActions';
import { Typography } from '@heroui/react/typography';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Badge } from '../../ui/Status';
import { Alert } from '../../ui/Alert';

import { TextInput } from '../../ui/Fields';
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

export function SessionsModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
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
      setError(
        readErrorMessage(err, t({ en: 'Could not sign out that device.', zh: '未能退出该设备。' })),
      );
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
        readErrorMessage(
          err,
          t({ en: 'Could not sign out other devices.', zh: '未能退出其他设备。' }),
        ),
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
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'Devices currently signed in to your account. Signing out a device ends its session immediately.',
            zh: '当前登录你账户的设备。退出设备会立即结束其会话。',
          })}
        </Typography.Paragraph>
        {sessions.isPending && (
          <Typography.Paragraph size="sm" color="muted">
            {t({ en: 'Loading sessions…', zh: '正在加载会话…' })}
          </Typography.Paragraph>
        )}
        {sessions.isError && (
          <Alert color="red">
            {readErrorMessage(
              sessions.error,
              t({ en: 'Could not load sessions.', zh: '无法加载会话。' }),
            )}
          </Alert>
        )}
        {error && <Alert color="red">{error}</Alert>}
        {list.map((session) => (
          <div
            className="flex items-center"
            style={{ gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
            key={session.id}
          >
            <div className="flex flex-col" style={{ gap: 2, ...{ minWidth: 0 } }}>
              <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
                <Typography.Paragraph size="sm" truncate style={{ fontWeight: 500 }}>
                  {describeUserAgent(session.userAgent)}
                </Typography.Paragraph>
                {session.current && (
                  <Badge size="sm" variant="light" color="green">
                    {t({ en: 'This device', zh: '当前设备' })}
                  </Badge>
                )}
              </div>
              <Typography.Paragraph size="xs" color="muted">
                {session.ip ? `${session.ip} · ` : ''}
                {t({ en: 'Last active ', zh: '最近活跃 ' })}
                {session.lastSeenAt ? new Date(session.lastSeenAt).toLocaleString() : '—'}
              </Typography.Paragraph>
            </div>
            {!session.current && (
              <HeroButton
                variant="danger-soft"
                size="sm"
                isPending={pendingId === session.id}
                onPress={() => void revoke(session.id)}
              >
                {pendingId === session.id ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Sign out', zh: '退出' })}
              </HeroButton>
            )}
          </div>
        ))}
        {others.length > 0 && (
          <HeroButton
            variant="danger-soft"
            isPending={revokingOthers}
            onPress={() => void revokeOthers()}
          >
            {revokingOthers ? <HeroSpinner size="sm" color="current" /> : null}
            {t({
              en: `Sign out ${others.length} other device${others.length === 1 ? '' : 's'}`,
              zh: `退出其他 ${others.length} 台设备`,
            })}
          </HeroButton>
        )}
      </div>
    </Modal>
  );
}

/* ─── Passkeys ─── */

export function PasskeysModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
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
      setError(
        readErrorMessage(err, t({ en: 'Could not remove the passkey.', zh: '无法移除通行密钥。' })),
      );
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
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'Passkeys sign you in with your device’s biometrics or PIN — phishing-resistant and faster than a password.',
            zh: '通行密钥使用设备的生物识别或 PIN 码登录——抗钓鱼且比密码更快。',
          })}
        </Typography.Paragraph>
        {!supported && (
          <Alert color="yellow">
            {t({
              en: 'This browser does not support passkeys.',
              zh: '此浏览器不支持通行密钥。',
            })}
          </Alert>
        )}
        {passkeys.isPending && (
          <Typography.Paragraph size="sm" color="muted">
            {t({ en: 'Loading passkeys…', zh: '正在加载通行密钥…' })}
          </Typography.Paragraph>
        )}
        {passkeys.isError && (
          <Alert color="red">
            {readErrorMessage(
              passkeys.error,
              t({ en: 'Could not load passkeys.', zh: '无法加载通行密钥。' }),
            )}
          </Alert>
        )}
        {error && <Alert color="red">{error}</Alert>}
        {notice && <Alert color="green">{notice}</Alert>}
        {list.map((passkey) => (
          <div
            className="flex items-center"
            style={{ gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
            key={passkey.id}
          >
            <div className="flex flex-col" style={{ gap: 2, ...{ minWidth: 0 } }}>
              <Typography.Paragraph size="sm" truncate style={{ fontWeight: 500 }}>
                {passkey.deviceName || t({ en: 'Passkey', zh: '通行密钥' })}
              </Typography.Paragraph>
              <Typography.Paragraph size="xs" color="muted">
                {passkey.backedUp
                  ? t({ en: 'Synced passkey', zh: '已同步通行密钥' })
                  : t({ en: 'Device-bound passkey', zh: '设备绑定通行密钥' })}
                {' · '}
                {t({ en: 'Added ', zh: '添加于 ' })}
                {new Date(passkey.createdAt).toLocaleDateString()}
              </Typography.Paragraph>
            </div>
            <HeroButton
              variant="danger-soft"
              size="sm"
              isPending={pendingDelete === passkey.id}
              onPress={() => void remove(passkey.id)}
            >
              {pendingDelete === passkey.id ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Remove', zh: '移除' })}
            </HeroButton>
          </div>
        ))}
        {list.length === 0 && !passkeys.isPending && !passkeys.isError && (
          <Typography.Paragraph size="sm" color="muted">
            {t({ en: 'No passkeys yet.', zh: '还没有通行密钥。' })}
          </Typography.Paragraph>
        )}
        {supported && (
          <HeroButton isPending={adding} onPress={() => void add()}>
            {adding ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Add a passkey', zh: '添加通行密钥' })}
          </HeroButton>
        )}
      </div>
    </Modal>
  );
}

/* ─── TOTP two-factor ─── */

type TotpStatus = { enabled: boolean };
type EnrollResult = { secret: string; otpauthUrl: string };
type ConfirmResult = { recoveryCodes: string[] };

export function TotpModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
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
      setError(readErrorMessage(err, t({ en: 'Could not start setup.', zh: '无法开始设置。' })));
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
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'Add a second step at sign-in using an authenticator app (TOTP).',
            zh: '使用验证器应用（TOTP）在登录时增加第二重验证。',
          })}
        </Typography.Paragraph>
        {status.isPending && (
          <Typography.Paragraph size="sm" color="muted">
            {t({ en: 'Loading…', zh: '正在加载…' })}
          </Typography.Paragraph>
        )}
        {status.isError && (
          <Alert color="red">
            {readErrorMessage(
              status.error,
              t({ en: 'Could not load status.', zh: '无法加载状态。' }),
            )}
          </Alert>
        )}
        {error && <Alert color="red">{error}</Alert>}

        {recoveryCodes && (
          <Alert color="yellow" title={t({ en: 'Save your recovery codes', zh: '保存你的恢复码' })}>
            <div className="flex flex-col" style={{ gap: '0.5rem' }}>
              <Typography.Paragraph size="sm">
                {t({
                  en: 'Each code works once if you lose your authenticator. Store them somewhere safe — they are shown only now.',
                  zh: '如果验证器丢失，每个恢复码可使用一次。请妥善保存——它们只显示这一次。',
                })}
              </Typography.Paragraph>
              <Typography.Code className="block whitespace-pre-wrap">
                {recoveryCodes.join('\n')}
              </Typography.Code>
              <CopyAction value={recoveryCodes.join('\n')}>
                {({ copied, copy }) => (
                  <HeroButton variant="ghost" size="sm" onPress={copy}>
                    {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                    {copied
                      ? t({ en: 'Copied', zh: '已复制' })
                      : t({ en: 'Copy codes', zh: '复制恢复码' })}
                  </HeroButton>
                )}
              </CopyAction>
              <HeroButton size="sm" onPress={() => setRecoveryCodes(null)}>
                {t({ en: 'Done', zh: '完成' })}
              </HeroButton>
            </div>
          </Alert>
        )}

        {!recoveryCodes && !enabled && !enroll && (
          <HeroButton isPending={pending} onPress={() => void startEnroll()}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Set up authenticator app', zh: '设置验证器应用' })}
          </HeroButton>
        )}

        {!recoveryCodes && !enabled && enroll && (
          <div className="flex flex-col" style={{ gap: '0.75rem' }}>
            <Typography.Paragraph size="sm">
              {t({
                en: 'Add this account to your authenticator app, then enter the 6-digit code it shows.',
                zh: '将此账户添加到验证器应用，然后输入它显示的 6 位验证码。',
              })}
            </Typography.Paragraph>
            <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
              <Typography.Code style={{ ...{ wordBreak: 'break-all' } }}>
                {enroll.secret}
              </Typography.Code>
              <CopyAction value={enroll.secret}>
                {({ copied, copy }) => (
                  <HeroButton variant="ghost" size="sm" onPress={copy}>
                    {copied ? t({ en: 'Copied', zh: '已复制' }) : t({ en: 'Copy', zh: '复制' })}
                  </HeroButton>
                )}
              </CopyAction>
            </div>
            <Typography.Paragraph size="xs" color="muted">
              {t({
                en: 'Or open this link on the device with your authenticator:',
                zh: '或在已安装验证器的设备上打开此链接：',
              })}
            </Typography.Paragraph>
            <Typography.Code
              className="block whitespace-pre-wrap"
              style={{ ...{ wordBreak: 'break-all' } }}
            >
              {enroll.otpauthUrl}
            </Typography.Code>
            <TextInput
              variant="filled"
              label={t({ en: 'Authentication code', zh: '验证码' })}
              value={code}
              onChange={(event) => setCode(event.currentTarget.value.replace(/\s/g, ''))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ justifyContent: 'flex-end' }}
            >
              <HeroButton
                variant="ghost"
                onPress={() => {
                  setEnroll(null);
                  setCode('');
                }}
              >
                {t({ en: 'Cancel', zh: '取消' })}
              </HeroButton>
              <HeroButton
                isPending={pending}
                isDisabled={code.trim().length !== 6}
                onPress={() => void confirmEnroll()}
              >
                {pending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Verify and enable', zh: '验证并启用' })}
              </HeroButton>
            </div>
          </div>
        )}

        {!recoveryCodes && enabled && (
          <div className="flex flex-col" style={{ gap: '0.75rem' }}>
            <Alert color="green">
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
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ justifyContent: 'flex-end' }}
            >
              <HeroButton
                variant="danger-soft"
                isPending={pending}
                isDisabled={!disableCode.trim()}
                onPress={() => void disable()}
              >
                {pending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Turn off', zh: '关闭' })}
              </HeroButton>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
