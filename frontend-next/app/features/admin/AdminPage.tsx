import {
  Alert,
  Button,
  Center,
  Checkbox,
  Group,
  NumberInput,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useLanguage, type Localized } from '../../lib/language';
import { Spinner } from '../../ui/Spinner';
import styles from './admin.module.css';

/* Admin console, ported from the legacy `react/adminModal` surface. The
   endpoints live outside /api/v2 (`/api/admin-auth`, `/api/system-models`,
   `/api/embedding-config`), so this page talks to them with fetch directly:
   the shared client injects the user CSRF cookie but has no channel for
   the X-Admin-Token header the admin gate checks. */

const TOKEN_KEY = 'socrates_admin_token';

interface SystemModelConfig {
  id: string;
  label: string;
  url: string;
  model: string;
  keyHint: string | null;
  isActive: boolean;
  isMultimodal: boolean;
  hasKey: boolean;
}

interface EmbeddingProviderConfig {
  id: string;
  label: string;
  url: string;
  model: string;
  keyHint: string | null;
  dimensions: number;
  isActive: boolean;
  hasKey: boolean;
}

function storedToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function csrfToken(): string {
  for (const part of document.cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === 'csrf' || name === '__Host-socrates-csrf') return rest.join('=');
  }
  return '';
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = storedToken();
  if (token) headers.set('X-Admin-Token', token);
  if (init.method && init.method !== 'GET') {
    const csrf = csrfToken();
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  return fetch(path, { ...init, headers, credentials: 'same-origin' });
}

async function payload<T>(response: Response, fallback: T): Promise<T> {
  return response.json().catch(() => fallback) as Promise<T>;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = await payload<{ message?: string; error?: string }>(response, {});
  return body.message || body.error || fallback;
}

async function login(password: string): Promise<void> {
  const response = await adminFetch('/api/admin-auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const body = await payload<{ token?: string; error?: string; message?: string }>(response, {});
  if (!response.ok) {
    if (response.status === 403 && body.error === 'admin_ip_not_allowed') {
      throw new Error('This client IP is not on the admin allowlist (ADMIN_IP_ALLOWLIST).');
    }
    if (response.status === 429)
      throw new Error('Too many failed attempts — the console is locked for 15 minutes.');
    throw new Error(body.message || 'Incorrect admin password.');
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, body.token || '');
  } catch {
    /* empty-catch: intentional — session storage may be blocked */
  }
}

async function loadConfiguration(): Promise<{
  systemModel: SystemModelConfig | null;
  embedding: EmbeddingProviderConfig | null;
}> {
  const [systemResponse, embeddingResponse] = await Promise.all([
    adminFetch('/api/system-models'),
    adminFetch('/api/embedding-config'),
  ]);
  if (systemResponse.status === 403 || embeddingResponse.status === 403) {
    throw new Error('unauthorized');
  }
  if (!systemResponse.ok)
    throw new Error(await errorMessage(systemResponse, 'Failed to load admin configuration.'));
  if (!embeddingResponse.ok)
    throw new Error(await errorMessage(embeddingResponse, 'Failed to load admin configuration.'));
  const embeddingPayload = await payload<
    EmbeddingProviderConfig | EmbeddingProviderConfig[] | null
  >(embeddingResponse, null);
  return {
    systemModel: await payload<SystemModelConfig | null>(systemResponse, null),
    embedding: Array.isArray(embeddingPayload) ? (embeddingPayload[0] ?? null) : embeddingPayload,
  };
}

interface ProviderDraft {
  label: string;
  url: string;
  model: string;
  key: string;
  dimensions: number;
  isMultimodal: boolean;
}

function draftOfSystem(config: SystemModelConfig | null | undefined): ProviderDraft {
  return {
    label: config?.label ?? '',
    url: config?.url ?? '',
    model: config?.model ?? '',
    key: '',
    dimensions: 0,
    isMultimodal: Boolean(config?.isMultimodal),
  };
}

function draftOfEmbedding(config: EmbeddingProviderConfig | null | undefined): ProviderDraft {
  return {
    label: config?.label ?? '',
    url: config?.url ?? '',
    model: config?.model ?? '',
    key: '',
    dimensions: config?.dimensions ?? 1536,
    isMultimodal: false,
  };
}

export default function AdminPage() {
  const t = useLanguage();
  const client = useQueryClient();
  const [password, setPassword] = useState('');
  const [systemDraft, setSystemDraft] = useState<ProviderDraft>(() => draftOfSystem(null));
  const [embeddingDraft, setEmbeddingDraft] = useState<ProviderDraft>(() => draftOfEmbedding(null));

  const status = useQuery({
    queryKey: ['admin-status'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/admin-auth/status', {
        credentials: 'same-origin',
        signal,
      });
      return payload<{ configured: boolean; ipAllowed?: boolean }>(response, { configured: false });
    },
    retry: false,
  });
  const hasToken = Boolean(storedToken());
  const configuration = useQuery({
    queryKey: ['admin-configuration'],
    queryFn: loadConfiguration,
    enabled: hasToken && status.data?.configured === true,
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: () => login(password),
    onSuccess: () => {
      setPassword('');
      void client.invalidateQueries({ queryKey: ['admin-configuration'] });
    },
  });
  const saveSystem = useMutation({
    mutationFn: async () => {
      const response = await adminFetch('/api/system-models', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: systemDraft.label,
          url: systemDraft.url,
          model: systemDraft.model,
          isMultimodal: systemDraft.isMultimodal,
          ...(systemDraft.key ? { key: systemDraft.key } : {}),
        }),
      });
      if (!response.ok) throw new Error(await errorMessage(response, 'Save failed.'));
      return response.json() as Promise<SystemModelConfig>;
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-configuration'] }),
  });
  const saveEmbedding = useMutation({
    mutationFn: async () => {
      const response = await adminFetch('/api/embedding-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: embeddingDraft.label,
          url: embeddingDraft.url,
          model: embeddingDraft.model,
          dimensions: embeddingDraft.dimensions,
          ...(embeddingDraft.key ? { key: embeddingDraft.key } : {}),
        }),
      });
      if (!response.ok) throw new Error(await errorMessage(response, 'Save failed.'));
      return response.json() as Promise<EmbeddingProviderConfig>;
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-configuration'] }),
  });
  const removeEmbedding = useMutation({
    mutationFn: async (id: string) => {
      const response = await adminFetch(`/api/embedding-config/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(await errorMessage(response, 'Delete failed.'));
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin-configuration'] }),
  });
  const logout = () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* empty-catch: intentional — session storage may be blocked */
    }
    void adminFetch('/api/admin-auth/logout', { method: 'POST' }).catch(() => undefined);
    void client.invalidateQueries({ queryKey: ['admin-configuration'] });
  };

  const hydratedFor = useRef<string | null>(null);
  useEffect(() => {
    const data = configuration.data;
    if (
      !data ||
      hydratedFor.current === `${data.systemModel?.id ?? ''}:${data.embedding?.id ?? ''}`
    )
      return;
    hydratedFor.current = `${data.systemModel?.id ?? ''}:${data.embedding?.id ?? ''}`;
    setSystemDraft(draftOfSystem(data.systemModel));
    setEmbeddingDraft(draftOfEmbedding(data.embedding));
  }, [configuration.data]);

  const setSystem = (patch: Partial<ProviderDraft>) => setSystemDraft((d) => ({ ...d, ...patch }));
  const setEmbedding = (patch: Partial<ProviderDraft>) =>
    setEmbeddingDraft((d) => ({ ...d, ...patch }));
  const field = (label: Localized) => ({ label: t(label) });

  if (status.isPending) {
    return (
      <Center className={styles.page}>
        <Spinner
          size={28}
          label={t({ en: 'Loading admin console', zh: '正在加载管理控制台' })}
          delayed={false}
        />
      </Center>
    );
  }
  if (!status.data?.configured) {
    return (
      <Center className={styles.page}>
        <Stack gap="sm" align="center">
          <Title order={2}>
            {t({ en: 'Admin console is not configured', zh: '管理控制台未配置' })}
          </Title>
          <Text c="dimmed">
            {t({
              en: 'Set ADMIN_PASSWORD on the server to enable this console.',
              zh: '请在服务器上设置 ADMIN_PASSWORD 后再启用此控制台。',
            })}
          </Text>
          <Button component={Link} to="/" variant="light">
            {t({ en: 'Back to Socrates', zh: '返回 Socrates' })}
          </Button>
        </Stack>
      </Center>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <Link to="/" className={styles.wordmark}>
          Socrates
        </Link>
        <Group gap="sm">
          <Text size="sm" fw={600}>
            {t({ en: 'Admin console', zh: '管理控制台' })}
          </Text>
          {hasToken && (
            <Button variant="subtle" color="gray" size="compact-sm" onClick={logout}>
              {t({ en: 'Sign out', zh: '退出' })}
            </Button>
          )}
        </Group>
      </header>
      <main className={styles.sheet}>
        {!hasToken ? (
          <form
            className={styles.loginCard}
            onSubmit={(event) => {
              event.preventDefault();
              loginMutation.mutate();
            }}
          >
            <Title order={2}>{t({ en: 'Admin sign in', zh: '管理员登录' })}</Title>
            <PasswordInput
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              {...field({ en: 'Admin password', zh: '管理员密码' })}
              data-autofocus
            />
            {loginMutation.error && <Alert color="red">{loginMutation.error.message}</Alert>}
            <Button type="submit" loading={loginMutation.isPending} disabled={!password}>
              {t({ en: 'Sign in', zh: '登录' })}
            </Button>
          </form>
        ) : configuration.isPending ? (
          <Center>
            <Spinner
              size={22}
              label={t({ en: 'Loading configuration', zh: '正在加载配置' })}
              delayed={false}
            />
          </Center>
        ) : configuration.error ? (
          <Alert color="red">
            {configuration.error.message === 'unauthorized'
              ? t({
                  en: 'Admin session expired. Sign in again.',
                  zh: '管理员会话已过期，请重新登录。',
                })
              : configuration.error.message}
          </Alert>
        ) : (
          <Stack gap="lg">
            <section className={styles.card}>
              <Title order={3}>{t({ en: 'System model', zh: '系统模型' })}</Title>
              <Text size="sm" c="dimmed">
                {configuration.data?.systemModel
                  ? `${configuration.data.systemModel.model} · ${configuration.data.systemModel.hasKey ? t({ en: 'key saved', zh: '密钥已保存' }) : t({ en: 'no key', zh: '无密钥' })}`
                  : t({ en: 'Not configured yet.', zh: '尚未配置。' })}
              </Text>
              <TextInput
                {...field({ en: 'Label', zh: '名称' })}
                value={systemDraft.label}
                onChange={(e) => setSystem({ label: e.currentTarget.value })}
              />
              <TextInput
                {...field({ en: 'Base URL', zh: '基础 URL' })}
                value={systemDraft.url}
                onChange={(e) => setSystem({ url: e.currentTarget.value })}
                placeholder="https://api.example.com/v1"
              />
              <TextInput
                {...field({ en: 'Model', zh: '模型' })}
                value={systemDraft.model}
                onChange={(e) => setSystem({ model: e.currentTarget.value })}
              />
              <PasswordInput
                {...field({ en: 'API key (leave blank to keep)', zh: 'API 密钥（留空保持不变）' })}
                value={systemDraft.key}
                onChange={(e) => setSystem({ key: e.currentTarget.value })}
                autoComplete="new-password"
              />
              <Checkbox
                label={t({ en: 'Multimodal (vision)', zh: '多模态（支持看图）' })}
                checked={systemDraft.isMultimodal}
                onChange={(e) => setSystem({ isMultimodal: e.currentTarget.checked })}
              />
              {saveSystem.error && <Alert color="red">{saveSystem.error.message}</Alert>}
              {saveSystem.isSuccess && (
                <Alert color="teal">{t({ en: 'Saved.', zh: '已保存。' })}</Alert>
              )}
              <Group>
                <Button loading={saveSystem.isPending} onClick={() => saveSystem.mutate()}>
                  {t({ en: 'Save system model', zh: '保存系统模型' })}
                </Button>
              </Group>
            </section>

            <section className={styles.card}>
              <Title order={3}>{t({ en: 'Embedding provider', zh: '嵌入模型提供商' })}</Title>
              <Text size="sm" c="dimmed">
                {configuration.data?.embedding
                  ? `${configuration.data.embedding.model} · ${configuration.data.embedding.dimensions}d`
                  : t({ en: 'Not configured yet.', zh: '尚未配置。' })}
              </Text>
              <TextInput
                {...field({ en: 'Label', zh: '名称' })}
                value={embeddingDraft.label}
                onChange={(e) => setEmbedding({ label: e.currentTarget.value })}
              />
              <TextInput
                {...field({ en: 'Base URL', zh: '基础 URL' })}
                value={embeddingDraft.url}
                onChange={(e) => setEmbedding({ url: e.currentTarget.value })}
                placeholder="https://api.example.com/v1"
              />
              <TextInput
                {...field({ en: 'Model', zh: '模型' })}
                value={embeddingDraft.model}
                onChange={(e) => setEmbedding({ model: e.currentTarget.value })}
              />
              <NumberInput
                {...field({ en: 'Dimensions', zh: '维度' })}
                value={embeddingDraft.dimensions}
                onChange={(value) =>
                  setEmbedding({ dimensions: typeof value === 'number' ? value : 0 })
                }
                min={1}
              />
              <PasswordInput
                {...field({ en: 'API key (leave blank to keep)', zh: 'API 密钥（留空保持不变）' })}
                value={embeddingDraft.key}
                onChange={(e) => setEmbedding({ key: e.currentTarget.value })}
                autoComplete="new-password"
              />
              {saveEmbedding.error && <Alert color="red">{saveEmbedding.error.message}</Alert>}
              {saveEmbedding.isSuccess && (
                <Alert color="teal">{t({ en: 'Saved.', zh: '已保存。' })}</Alert>
              )}
              <Group>
                <Button loading={saveEmbedding.isPending} onClick={() => saveEmbedding.mutate()}>
                  {t({ en: 'Save embedding provider', zh: '保存嵌入提供商' })}
                </Button>
                {configuration.data?.embedding && (
                  <Button
                    color="red"
                    variant="light"
                    loading={removeEmbedding.isPending}
                    onClick={() => removeEmbedding.mutate(configuration.data!.embedding!.id)}
                  >
                    {t({ en: 'Delete', zh: '删除' })}
                  </Button>
                )}
              </Group>
            </section>
          </Stack>
        )}
      </main>
    </div>
  );
}
