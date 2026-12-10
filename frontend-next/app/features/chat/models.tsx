import { Avatar, Button, Group, Menu, Popover, Slider, Text, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { CircleHelp } from 'lucide-react';
import { ProviderMark } from '../../ui/ProviderMark';
import { Link } from 'react-router';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChevronDownIcon, ChevronRightIcon, CheckIcon } from '../../ui/icons';
import styles from './chat.module.css';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';

export interface Model {
  id: string;
  label: string;
  model?: string;
  providerId?: string;
  hasKey?: boolean;
  isActive?: boolean;
}

export const reasoningLevels = [
  { id: 'auto', label: { en: 'Auto', zh: '自动' } },
  { id: 'none', label: { en: 'Instant', zh: '即时' } },
  { id: 'low', label: { en: 'Low', zh: '低' } },
  { id: 'medium', label: { en: 'Medium', zh: '中' } },
  { id: 'high', label: { en: 'High', zh: '高' } },
] as const;

type ReasoningLevel = (typeof reasoningLevels)[number]['id'];

export const useChatOptions = create<{
  modelId: string | null;
  mode: 'chat' | 'tutor';
  reasoning: ReasoningLevel;
  speed: 'standard' | 'fast';
  webSearch: boolean;
  directive: string | null;
  setModel: (modelId: string) => void;
  setMode: (mode: 'chat' | 'tutor') => void;
  setReasoning: (reasoning: ReasoningLevel) => void;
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
          leftSection={!compact && model && <ProviderMark providerId={model.providerId} size={17} />}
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
            leftSection={<ProviderMark providerId={item.providerId} size={17} />}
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

export function MobileModelControls() {
  const t = useLanguage();
  const { model, models, pending } = useModels();
  const select = useChatOptions((state) => state.setModel);
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const [opened, setOpened] = useState(false);
  const [showModels, setShowModels] = useState(false);
  const forward = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const index = Math.max(0, reasoningLevels.findIndex((level) => level.id === reasoning));
  const label = t(reasoningLevels[index]!.label);
  const effortLabel = t({ en: 'Reasoning effort', zh: '推理强度' });
  const modelLabel = t({ en: 'Model selection', zh: '模型选择' });
  useEffect(() => {
    if (opened) (showModels ? back : forward).current?.focus({ preventScroll: true });
  }, [opened, showModels]);
  return <Popover opened={opened} onChange={setOpened} onDismiss={() => setOpened(false)}
    position="top-end" width={248} offset={4} floatingStrategy="fixed"
    middlewares={{ shift: { padding: 16 }, flip: true }} trapFocus returnFocus>
    <Popover.Target>
      <UnstyledButton type="button" className={styles.mobileSettingsTrigger} aria-label={`${effortLabel}: ${label}`}
        onClick={() => {
          if (!opened) setShowModels(false);
          setOpened(!opened);
        }}>
        <span>{label}<ChevronDownIcon size={14} /></span>
      </UnstyledButton>
    </Popover.Target>
    <Popover.Dropdown className={styles.mobileSettingsPopover}>
      {showModels ? <>
        <UnstyledButton type="button" ref={back} className={styles.mobileSettingsHeading}
          aria-label={t({ en: 'Back to reasoning effort', zh: '返回推理强度' })} onClick={() => setShowModels(false)}>
          <ChevronRightIcon size={14} className={styles.settingsBack} />{modelLabel}
        </UnstyledButton>
        <div role="group" aria-label={modelLabel}>
          {models.map((item) => (
            <UnstyledButton type="button" key={item.id} className={styles.mobileModelRow} aria-pressed={item.id === model?.id}
              onClick={() => { select(item.id); setOpened(false); }}>
              <span>{item.label}{item.model && item.model !== item.label && <small>{item.model}</small>}</span>
              {item.id === model?.id && <CheckIcon size={16} />}
            </UnstyledButton>
          ))}
          {!models.length && <Text size="sm" c="dimmed" p="xs" role="status">{pending
            ? t({ en: 'Loading models…', zh: '正在加载模型…' })
            : t({ en: 'No configured model is available', zh: '暂无可用模型' })}</Text>}
        </div>
        <UnstyledButton component={Link} to="/settings/models" className={styles.mobileModelRow} onClick={() => setOpened(false)}>
          {t({ en: 'Manage models', zh: '管理模型' })}<ChevronRightIcon size={14} />
        </UnstyledButton>
      </> : <>
        <UnstyledButton type="button" ref={forward} className={styles.mobileSettingsHeading} data-autofocus
          aria-label={modelLabel} title={model?.label ?? modelLabel} onClick={() => setShowModels(true)}>
          {label}<ChevronRightIcon size={14} />
        </UnstyledButton>
        <Slider className={styles.effortSlider} min={0} max={reasoningLevels.length - 1} step={1}
          value={index} onChange={(value) => setReasoning(reasoningLevels[value]!.id)}
          color="var(--sc-accent)" size={24} thumbSize={28} label={null} thumbLabel={effortLabel}
          thumbValueText={(value) => t(reasoningLevels[value]!.label)} />
      </>}
    </Popover.Dropdown>
  </Popover>;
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
