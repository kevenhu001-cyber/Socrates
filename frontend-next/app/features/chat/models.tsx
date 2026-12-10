import { Avatar, Button, Group, Menu, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { CircleHelp, Cpu } from 'lucide-react';
import { Link } from 'react-router';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChevronDownIcon, CheckIcon } from '../../ui/icons';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';

const marks = import.meta.glob<string>('../../../../frontend/public/provider-marks/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});

export interface Model {
  id: string;
  label: string;
  model?: string;
  providerId?: string;
  hasKey?: boolean;
  isActive?: boolean;
}

export const useChatOptions = create<{
  modelId: string | null;
  mode: 'chat' | 'tutor';
  reasoning: 'auto' | 'none' | 'low' | 'medium' | 'high';
  speed: 'standard' | 'fast';
  webSearch: boolean;
  directive: string | null;
  setModel: (modelId: string) => void;
  setMode: (mode: 'chat' | 'tutor') => void;
  setReasoning: (reasoning: 'auto' | 'none' | 'low' | 'medium' | 'high') => void;
  setSpeed: (speed: 'standard' | 'fast') => void;
  setWebSearch: (webSearch: boolean) => void;
  setDirective: (directive: string | null) => void;
}>()(
  persist(
    (set) => ({
      modelId: null,
      mode: 'chat',
      reasoning: 'auto',
      speed: 'standard',
      webSearch: true,
      directive: null,
      setModel: (modelId) => set({ modelId }),
      setMode: (mode) => set({ mode }),
      setReasoning: (reasoning) => set({ reasoning }),
      setSpeed: (speed) => set({ speed }),
      setWebSearch: (webSearch) => set({ webSearch }),
      setDirective: (directive) => set({ directive }),
    }),
    { name: 'socrates-web-chat-options', skipHydration: true },
  ),
);

export function useModels() {
  const account = useAccount();
  const selected = useChatOptions((state) => state.modelId);
  const config = useQuery({
    queryKey: ['publicConfig'],
    queryFn: ({ signal }) => api<{ hasBeagleKey: boolean }>('/api/v2/config', { signal }),
    enabled: Boolean(account.data),
  });
  const providers = useQuery({
    queryKey: ['settings', 'api-keys'],
    queryFn: ({ signal }) => api<{ providers: Model[] }>('/api/v2/api-keys', { signal }),
    enabled: Boolean(account.data),
  });
  const custom = (providers.data?.providers ?? []).filter((provider) => provider.hasKey);
  const builtIn: Model[] = config.data?.hasBeagleKey
    ? [{ id: 'beagle-built-in', label: 'Beagle' }]
    : [];
  const models = [...builtIn, ...custom];
  return {
    models,
    model:
      models.find((item) => item.id === selected) ??
      custom.find((item) => item.isActive) ??
      models[0],
    pending: config.isFetching || providers.isFetching,
  };
}

function ModelMark({ model }: { model: Model }) {
  const mark =
    model.providerId && marks[`../../../../frontend/public/provider-marks/${model.providerId}.svg`];
  return mark ? <img src={mark} width={17} height={17} alt="" /> : <Cpu size={17} />;
}

export function ModelSelector({ compact = false, className }: { compact?: boolean; className?: string }) {
  const t = useLanguage();
  const { model, models, pending } = useModels();
  const select = useChatOptions((state) => state.setModel);
  return (
    <Menu width={compact ? 240 : 280} position={compact ? 'bottom-end' : 'bottom-start'} shadow="md" withinPortal={compact}>
      <Menu.Target>
        <Button
          variant={compact ? 'subtle' : 'default'}
          color={compact ? 'gray' : undefined}
          size={compact ? 'compact-sm' : 'sm'}
          className={className}
          leftSection={!compact && model && <ModelMark model={model} />}
          rightSection={<ChevronDownIcon size={compact ? 12 : 13} aria-hidden />}
          loading={pending && !model}
          aria-label={compact ? t({ en: 'Model selection', zh: '模型选择' }) : undefined}
        >
          {model?.label ?? t({ en: 'Choose a model', zh: '选择模型' })}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {models.map((item) => (
          <Menu.Item
            key={item.id}
            leftSection={<ModelMark model={item} />}
            onClick={() => select(item.id)}
            aria-current={item.id === model?.id ? 'true' : undefined}
            rightSection={item.id === model?.id && <CheckIcon size={14} aria-hidden />}
          >
            <Group gap="xs" wrap="nowrap">
              <Text size="sm" truncate>
                {item.label}
              </Text>
              {item.model && (
                <Text size="xs" c="dimmed" truncate>
                  {item.model}
                </Text>
              )}
            </Group>
          </Menu.Item>
        ))}
        {!models.length && (
          <Menu.Label>
            {t({ en: 'No configured model is available', zh: '暂无可用模型' })}
          </Menu.Label>
        )}
        <Menu.Divider />
        <Menu.Item component={Link} to="/settings/models" leftSection={<CircleHelp size={16} />}>
          {t({ en: 'Manage models', zh: '管理模型' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export function ProfileAvatar({ name, size = 'sm' }: { name: string; size?: number | 'sm' }) {
  return (
    <Avatar size={size} aria-hidden styles={{
      root: { background: 'var(--sc-avatar)' },
      placeholder: { background: 'transparent', color: 'var(--sc-avatar-text)' },
    }}>
      {name.trim().slice(0, 2).toUpperCase()}
    </Avatar>
  );
}
