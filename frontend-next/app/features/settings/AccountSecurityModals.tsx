import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { AlertIcon } from '../../ui/icons';
import { api } from '../../lib/api';
import { detachPushSubscription } from '../../lib/pushSubscription';
import { useLanguage } from '../../lib/language';
import { readErrorMessage } from './settings.utils';

function reloadAfterAccountChange(): void {
  window.location.reload();
}

export function ChangePasswordModal({
  opened,
  onClose,
  onSaved,
}: {
  opened: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useLanguage();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (pending) return;
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    setError(null);
    if (!oldPassword) {
      setError(t({ en: 'Enter your current password.', zh: '请输入当前密码。' }));
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 64) {
      setError(
        t({
          en: 'The new password must be 8–64 characters long.',
          zh: '新密码长度必须为 8–64 个字符。',
        }),
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t({ en: 'The new passwords do not match.', zh: '两次输入的新密码不一致。' }));
      return;
    }
    setPending(true);
    try {
      await api<{ ok: boolean }>('/api/v2/auth/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSaved();
      onClose();
    } catch (submitError) {
      setError(
        readErrorMessage(
          submitError,
          t({ en: 'Could not change the password.', zh: '未能更改密码。' }),
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t({ en: 'Change password', zh: '更改密码' })}
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t({
              en: 'Changing your password signs out every other device.',
              zh: '更改密码后，其他设备会被退出登录。',
            })}
          </Text>
          <PasswordInput
            variant="filled"
            label={t({ en: 'Current password', zh: '当前密码' })}
            value={oldPassword}
            autoComplete="current-password"
            required
            onChange={(event) => setOldPassword(event.currentTarget.value)}
          />
          <PasswordInput
            variant="filled"
            label={t({ en: 'New password', zh: '新密码' })}
            description={t({ en: '8–64 characters.', zh: '8–64 个字符。' })}
            value={newPassword}
            autoComplete="new-password"
            required
            onChange={(event) => setNewPassword(event.currentTarget.value)}
          />
          <PasswordInput
            variant="filled"
            label={t({ en: 'Confirm new password', zh: '确认新密码' })}
            value={confirmPassword}
            autoComplete="new-password"
            required
            onChange={(event) => setConfirmPassword(event.currentTarget.value)}
          />
          {error ? (
            <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
              {error}
            </Alert>
          ) : null}
          <Group justify="flex-end">
            <Button variant="subtle" onClick={close} disabled={pending}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button type="submit" loading={pending} disabled={!oldPassword || !newPassword}>
              {t({ en: 'Change password', zh: '更改密码' })}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function SignOutModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await detachPushSubscription();
      await api<{ ok: boolean }>('/api/v2/auth/logout', { method: 'POST' });
      queryClient.clear();
      reloadAfterAccountChange();
    } catch (submitError) {
      setError(
        readErrorMessage(
          submitError,
          t({ en: 'Could not sign out. Try again.', zh: '未能退出登录，请重试。' }),
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!pending) onClose();
      }}
      title={t({ en: 'Sign out?', zh: '退出登录？' })}
      centered
    >
      <Stack gap="md">
        <Text size="sm">
          {t({
            en: 'You will need to sign in again on this device. Other devices stay signed in.',
            zh: '此设备需要重新登录，其他设备仍保持登录。',
          })}
        </Text>
        {error ? (
          <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
            {error}
          </Alert>
        ) : null}
        <Group justify="flex-end">
          <Button variant="subtle" onClick={onClose} disabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button loading={pending} onClick={() => void submit()}>
            {t({ en: 'Sign out', zh: '退出登录' })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function DeleteAccountModal({
  opened,
  email,
  onClose,
}: {
  opened: boolean;
  email: string;
  onClose: () => void;
}) {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const required = email || 'DELETE';
  const canDelete = confirmation.trim() === required;

  const close = () => {
    if (pending) return;
    setConfirmation('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!canDelete) return;
    setPending(true);
    setError(null);
    try {
      await api<{ ok: boolean }>('/api/v2/auth/account', { method: 'DELETE' });
      queryClient.clear();
      reloadAfterAccountChange();
    } catch (submitError) {
      setError(
        readErrorMessage(
          submitError,
          t({ en: 'Could not delete the account.', zh: '未能删除账户。' }),
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t({ en: 'Delete account permanently?', zh: '永久删除账户？' })}
      centered
    >
      <Stack gap="md">
        <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
          {t({
            en: 'This deletes your account, chats, memories, files, projects, and saved API keys. It cannot be undone.',
            zh: '这会删除你的账户、对话、记忆、文件、项目和已保存的 API 密钥，且无法撤销。',
          })}
        </Alert>
        <TextInput
          variant="filled"
          label={t({ en: `Type ${required} to confirm`, zh: `输入 ${required} 以确认` })}
          value={confirmation}
          autoComplete="off"
          onChange={(event) => setConfirmation(event.currentTarget.value)}
        />
        {error ? (
          <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
            {error}
          </Alert>
        ) : null}
        <Group justify="flex-end">
          <Button variant="subtle" onClick={close} disabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button color="red" loading={pending} disabled={!canDelete} onClick={() => void submit()}>
            {t({ en: 'Delete account', zh: '删除账户' })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
