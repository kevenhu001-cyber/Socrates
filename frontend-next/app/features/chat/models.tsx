import { Avatar, Button, Menu, Popover, Slider, Text, TextInput, UnstyledButton } from '@mantine/core';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { useQuery } from '@tanstack/react-query';
import { ProviderMark } from '../../ui/ProviderMark';
import { Link } from 'react-router';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChevronDownIcon, ChevronRightIcon, CheckIcon, HelpIcon, SearchIcon } from '../../ui/icons';
import styles from './chat.module.css';
import { api, apiData } from '../../lib/api';
import { consumeBootstrap } from '../../lib/bootstrap';
import { useLanguage } from '../../lib/language';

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

/* One-line explanation of what each effort level does, shown under the
   picker rows (legacy effortHint copy, extended to auto/none). */
const effortHints: Record<ReasoningLevel, { en: string; zh: string }> = {
  auto: { en: 'Balances speed and reasoning depth', zh: '自动平衡速度与推理深度' },
  none: { en: 'Answers immediately, without extra reasoning', zh: '即时作答，不进行额外推理' },
  low: { en: 'Quick reasoning for straightforward questions', zh: '快速推理，适合直接的问题' },
  medium: { en: 'A balance of speed and reasoning depth', zh: '速度与推理深度的平衡' },
  high: { en: 'Deeper reasoning for complex questions', zh: '更深入的推理，适合复杂问题' },
};

function modelMatches(item: Model, needle: string) {
  return `${item.label} ${item.model ?? ''} ${item.providerId ?? ''}`.toLowerCase().includes(needle);
}

/* The persist middleware hydrates in an effect, so anything read from it —
   the selected model, the chat/tutor mode — used to flip one paint after
   mount. Reading the same storage key synchronously for the initial state
   makes the first render correct; the later rehydration then writes the
   values it already had. */
function readPersistedChatOptions() {
  const fallback = { modelId: null, mode: 'chat' as const, reasoning: 'auto' as const, speed: 'standard' as const, directive: null };
  try {
    const raw = localStorage.getItem('socrates-web-chat-options');
    if (!raw) return fallback;
    const state = (JSON.parse(raw) as {
      state?: { modelId?: unknown; mode?: unknown; reasoning?: unknown; speed?: unknown; directive?: unknown };
    })?.state;
    if (!state || typeof state !== 'object') return fallback;
    return {
      modelId: typeof state.modelId === 'string' ? state.modelId : null,
      mode: state.mode === 'tutor' ? 'tutor' as const : 'chat' as const,
      reasoning: ['auto', 'none', 'low', 'medium', 'high'].includes(state.reasoning as string) ? (state.reasoning as ReasoningLevel) : 'auto' as const,
      speed: state.speed === 'fast' ? 'fast' as const : 'standard' as const,
      directive: typeof state.directive === 'string' ? state.directive : null,
    };
  } catch {
    return fallback;
  }
}

export const useChatOptions = create<{
  modelId: string | null;
  mode: 'chat' | 'tutor';
  reasoning: ReasoningLevel;
  speed: 'standard' | 'fast';
  directive: string | null;
  setModel: (modelId: string) => void;
  setMode: (mode: 'chat' | 'tutor') => void;
  setReasoning: (reasoning: ReasoningLevel) => void;
  setSpeed: (speed: 'standard' | 'fast') => void;
  setDirective: (directive: string | null) => void;
}>()(
  persist(
    (set) => ({
      ...readPersistedChatOptions(),
      setModel: (modelId) => set({ modelId }),
      setMode: (mode) => set({ mode }),
      setReasoning: (reasoning) => set({ reasoning }),
      setSpeed: (speed) => set({ speed }),
      setDirective: (directive) => set({ directive }),
    }),
    { name: 'socrates-web-chat-options', skipHydration: true },
  ),
);

export function useModels() {
  const selected = useChatOptions((state) => state.modelId);
  /* Neither endpoint needs the account object — the cookie authenticates
     them. Firing immediately instead of chaining behind `/auth/me` removes
     one full round trip from the cold-boot waterfall; a signed-out visitor
     simply gets a fast 401 for the user-specific keys. */
  const config = useQuery({
    queryKey: ['publicConfig'],
    queryFn: async ({ signal }) => {
      const bootstrapped = consumeBootstrap('config');
      const response = bootstrapped ? await bootstrapped : undefined;
      if (response) return apiData<{ hasBeagleKey: boolean }>(response);
      return api<{ hasBeagleKey: boolean }>('/api/v2/config', { signal });
    },
  });
  const providers = useQuery({
    queryKey: ['settings', 'api-keys'],
    queryFn: async ({ signal }) => {
      const bootstrapped = consumeBootstrap('apiKeys');
      const response = bootstrapped ? await bootstrapped : undefined;
      if (response) return apiData<{ providers: Model[] }>(response);
      return api<{ providers: Model[] }>('/api/v2/api-keys', { signal });
    },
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
    /* Only the first resolution gates the button label. `isFetching` would
       also spin for background refetches, replacing a perfectly good label
       with a loader it does not need to wait for. */
    pending: config.isPending || providers.isPending,
  };
}

export function ChatModeSwitch({ className, block = true }: { className?: string; block?: boolean }) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const setMode = useChatOptions((state) => state.setMode);
  return <SegmentedControl size="md" pill block={block} className={className} value={mode}
    onChange={setMode} aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}>
    <SegmentedControl.Option value="chat">{t({ en: 'Chat', zh: '聊天' })}</SegmentedControl.Option>
    <SegmentedControl.Option value="tutor">{t({ en: 'Tutor', zh: '辅导' })}</SegmentedControl.Option>
  </SegmentedControl>;
}

export function ModelSelector({ chatHeader = false, compact = false }: { chatHeader?: boolean; compact?: boolean }) {
  const t = useLanguage();
  const { model, models, pending } = useModels();
  const select = useChatOptions((state) => state.setModel);
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const effort = reasoningLevels.find((option) => option.id === reasoning) ?? reasoningLevels[0];
  const speedLabel = speed === 'fast' ? t({ en: 'Fast', zh: '快速' }) : t({ en: 'Standard', zh: '标准' });
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visibleModels = needle ? models.filter((item) => modelMatches(item, needle)) : models;
  return (
    <Menu width={300} position="bottom-start" offset={6} withinPortal onClose={() => setQuery('')}>
      <Menu.Target>
        <Button
          variant={chatHeader ? 'subtle' : 'default'}
          size="sm"
          className={compact ? styles.effortButton : chatHeader ? styles.headerModel : undefined}
          title={compact ? model?.label : undefined}
          leftSection={!chatHeader && model && <ProviderMark providerId={model.providerId} size={17} />}
          rightSection={!compact && <ChevronDownIcon size={14} />}
          loading={pending && !model}
          aria-label={chatHeader ? `${t({ en: 'Model selection', zh: '模型选择' })}: ${model?.label ?? 'Socrates'}` : undefined}
        >
          {compact ? t(effort.label) : model?.label ?? (chatHeader ? 'Socrates' : t({ en: 'Choose a model', zh: '选择模型' }))}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {models.length > 4 && <TextInput value={query} size="xs" mb="xs" autoFocus
          onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation(); }}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t({ en: 'Search models', zh: '搜索模型' })}
          leftSection={<SearchIcon size={14} />} />}
        {visibleModels.map((item) => (
          <Menu.Item
            key={item.id}
            leftSection={<ProviderMark providerId={item.providerId} size={17} />}
            onClick={() => select(item.id)}
            aria-current={item.id === model?.id ? 'true' : undefined}
            rightSection={item.id === model?.id && <CheckIcon size={14} aria-hidden />}
          >
            <span className={styles.menuColumn}>
              <span className={styles.menuColumnTitle}>{item.label}</span>
              {(item.model || item.providerId) && (
                <span className={styles.menuColumnSub}>{item.model ?? item.providerId}</span>
              )}
            </span>
          </Menu.Item>
        ))}
        {needle && !visibleModels.length && (
          <Menu.Label>
            {t({ en: 'No matching models', zh: '没有匹配的模型' })}
          </Menu.Label>
        )}
        {!models.length && (
          <Menu.Label>
            {t({ en: 'No configured model is available', zh: '暂无可用模型' })}
          </Menu.Label>
        )}
        {chatHeader && <>
          <Menu.Divider />
          <Menu.Sub position="right-start" width={210}>
            <Menu.Sub.Target>
              <Menu.Sub.Item aria-label={t({ en: 'Reasoning effort', zh: '推理强度' })}
                rightSection={<span className={styles.modelMenuTrail}>{t(effort.label)}<ChevronRightIcon size={13} /></span>}>
                {t({ en: 'Reasoning effort', zh: '推理强度' })}
              </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown>
              <Menu.RadioGroup value={reasoning} onChange={(value) => {
                const next = reasoningLevels.find((option) => option.id === value);
                if (next) setReasoning(next.id);
              }}>
                {reasoningLevels.map((option) => (
                  <Menu.RadioItem key={option.id} value={option.id}>
                    <span className={styles.menuColumn}>
                      <span className={styles.menuColumnTitle}>{t(option.label)}</span>
                      <span className={styles.menuColumnSub}>{t(effortHints[option.id])}</span>
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Sub.Dropdown>
          </Menu.Sub>
          <Menu.Sub position="right-start" width={180}>
            <Menu.Sub.Target>
              <Menu.Sub.Item aria-label={t({ en: 'Response speed', zh: '响应速度' })}
                rightSection={<span className={styles.modelMenuTrail}>{speedLabel}<ChevronRightIcon size={13} /></span>}>
                {t({ en: 'Response speed', zh: '响应速度' })}
              </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown>
              <Menu.RadioGroup value={speed} onChange={(value) => setSpeed(value === 'fast' ? 'fast' : 'standard')}>
                <Menu.RadioItem value="standard">{t({ en: 'Standard', zh: '标准' })}</Menu.RadioItem>
                <Menu.RadioItem value="fast">{t({ en: 'Fast', zh: '快速' })}</Menu.RadioItem>
              </Menu.RadioGroup>
            </Menu.Sub.Dropdown>
          </Menu.Sub>
        </>}
        <Menu.Divider />
        <Menu.Item component={Link} to="/settings/models" leftSection={<HelpIcon size={16} />}>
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
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const [opened, setOpened] = useState(false);
  const [showModels, setShowModels] = useState(false);
  const [query, setQuery] = useState('');
  const forward = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const index = Math.max(0, reasoningLevels.findIndex((level) => level.id === reasoning));
  const label = t(reasoningLevels[index]!.label);
  const effortLabel = t({ en: 'Reasoning effort', zh: '推理强度' });
  const modelLabel = t({ en: 'Model selection', zh: '模型选择' });
  const needle = query.trim().toLowerCase();
  const visibleModels = needle ? models.filter((item) => modelMatches(item, needle)) : models;
  useEffect(() => {
    if (opened) (showModels ? back : forward).current?.focus({ preventScroll: true });
  }, [opened, showModels]);
  return <Popover opened={opened} onChange={(value) => {
    setOpened(value);
    if (!value) { setShowModels(false); setQuery(''); }
  }} onDismiss={() => setOpened(false)}
    position="top-end" width={264} offset={4} floatingStrategy="fixed"
    middlewares={{ shift: { padding: 16 }, flip: true }} trapFocus returnFocus>
    <Popover.Target>
      <UnstyledButton type="button" className={styles.mobileSettingsTrigger} aria-label={`${effortLabel}: ${label}`}
        onClick={() => {
          if (!opened) setShowModels(false);
          setOpened(!opened);
        }}>
        <span><span className={styles.mobileSettingsValue}>{label}</span><ChevronDownIcon size={14} /></span>
      </UnstyledButton>
    </Popover.Target>
    <Popover.Dropdown className={styles.mobileSettingsPopover} data-composer-popup>
      {showModels ? <>
        <UnstyledButton type="button" ref={back} className={styles.mobileSettingsHeading}
          aria-label={t({ en: 'Back to reasoning effort', zh: '返回推理强度' })}
          onClick={() => { setShowModels(false); setQuery(''); }}>
          <span className={styles.mobileBackGlyph}><ChevronRightIcon size={14} className={styles.settingsBack} /></span>
          <span>{modelLabel}</span>
        </UnstyledButton>
        {models.length > 4 && <TextInput value={query} size="xs" mb="xs" autoFocus
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t({ en: 'Search models', zh: '搜索模型' })}
          leftSection={<SearchIcon size={14} />} />}
        <div role="group" aria-label={modelLabel}>
          {visibleModels.map((item) => (
            <UnstyledButton type="button" key={item.id} className={styles.mobileModelRow} aria-pressed={item.id === model?.id}
              onClick={() => { select(item.id); setOpened(false); }}>
              <span>{item.label}{item.model && item.model !== item.label && <small>{item.model}</small>}</span>
              {item.id === model?.id && <CheckIcon size={16} />}
            </UnstyledButton>
          ))}
          {needle && !visibleModels.length && <Text size="sm" c="dimmed" p="xs" role="status">
            {t({ en: 'No matching models', zh: '没有匹配的模型' })}
          </Text>}
          {!models.length && <Text size="sm" c="dimmed" p="xs" role="status">{pending
            ? t({ en: 'Loading models…', zh: '正在加载模型…' })
            : t({ en: 'No configured model is available', zh: '暂无可用模型' })}</Text>}
        </div>
        <UnstyledButton component={Link} to="/settings/models" className={`${styles.mobileModelRow} ${styles.mobileManageRow}`} onClick={() => setOpened(false)}>
          {t({ en: 'Manage models', zh: '管理模型' })}<ChevronRightIcon size={14} />
        </UnstyledButton>
      </> : <>
        <section className={styles.mobileSettingsSection} aria-label={modelLabel}>
          <div className={styles.mobileSettingsLabel}>{t({ en: 'Model', zh: '模型' })}</div>
          <UnstyledButton type="button" ref={forward} className={styles.mobileModelSelect} data-autofocus
            aria-label={modelLabel} title={model?.label ?? modelLabel} onClick={() => setShowModels(true)}>
            <span>{model?.label ?? modelLabel}</span><ChevronRightIcon size={14} />
          </UnstyledButton>
        </section>
        <section className={styles.mobileSettingsSection} aria-label={effortLabel}>
          <div className={styles.mobileSettingsHeaderRow}>
            <span className={styles.mobileSettingsLabel}>{effortLabel}</span>
            <span className={styles.mobileSettingsCurrent}>{label}</span>
          </div>
          <Slider className={styles.effortSlider} min={0} max={reasoningLevels.length - 1} step={1}
            value={index} onChange={(value) => setReasoning(reasoningLevels[value]!.id)}
            color="var(--sc-accent)" size={4} thumbSize={18} thumbLabel={effortLabel}
            label={(value) => t(reasoningLevels[value]!.label)}
            thumbValueText={(value) => t(reasoningLevels[value]!.label)} />
          <Text className={styles.mobileEffortHint}>{t(effortHints[reasoning])}</Text>
        </section>
        <section className={styles.mobileSettingsSection} aria-label={t({ en: 'Response speed', zh: '响应速度' })}>
          <div className={styles.mobileSettingsLabel}>{t({ en: 'Response speed', zh: '响应速度' })}</div>
          <SegmentedControl pill size="sm" block value={speed}
            onChange={(value) => setSpeed(value === 'fast' ? 'fast' : 'standard')}
            aria-label={t({ en: 'Response speed', zh: '响应速度' })}>
            <SegmentedControl.Option value="standard">{t({ en: 'Standard', zh: '标准' })}</SegmentedControl.Option>
            <SegmentedControl.Option value="fast">{t({ en: 'Fast', zh: '快速' })}</SegmentedControl.Option>
          </SegmentedControl>
        </section>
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
