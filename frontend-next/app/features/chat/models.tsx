import { Avatar, Button, Menu, Popover, Slider, Text, TextInput, UnstyledButton } from '@mantine/core';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { useQuery } from '@tanstack/react-query';
import { ProviderMark } from '../../ui/ProviderMark';
import { Link } from 'react-router';
import { useRef, useState, type KeyboardEvent } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChevronLeftIcon, ChevronDownIcon, ChevronRightIcon, CheckIcon, SearchIcon } from '../../ui/icons';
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

function modelName(item: Model) {
  const name = item.label.trim();
  return item.model && (!name || name === 'Default' || name.toLowerCase() === item.providerId?.toLowerCase())
    ? item.model : name;
}

function ModelOptionLabel({ item, models, needle }: { item: Model; models: Model[]; needle: string }) {
  const name = modelName(item);
  const duplicate = models.some((other) => other.id !== item.id && modelName(other) === name);
  const detail = [item.model, item.providerId].filter((value) => value && value !== name).join(' · ');
  return <span className={styles.menuColumn} title={detail ? name + ' · ' + detail : name}>
    <span className={styles.menuColumnTitle}>{name}</span>
    {detail && (duplicate || (needle && !name.toLowerCase().includes(needle))) &&
      <span className={styles.menuColumnSub}>{detail}</span>}
  </span>;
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

export function ChatModeSwitch({ className }: { className: string }) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  const setMode = useChatOptions((state) => state.setMode);
  return <SegmentedControl size="md" pill block className={className} value={mode}
    onChange={(next) => { if (next === 'chat' || next === 'tutor') setMode(next); }}
    aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}>
    <SegmentedControl.Option value="chat">{t({ en: 'Chat', zh: '对话' })}</SegmentedControl.Option>
    <SegmentedControl.Option value="tutor">{t({ en: 'Tutor', zh: '辅导' })}</SegmentedControl.Option>
  </SegmentedControl>;
}

export function ModelSelector({ chatHeader = false }: { chatHeader?: boolean }) {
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
    <Menu width="min(16rem, calc(100vw - 2rem))" position={chatHeader ? 'bottom-end' : 'bottom-start'} offset={6} withinPortal onClose={() => setQuery('')}
      styles={{ dropdown: { backgroundColor: 'var(--sc-desktop-menu, var(--sc-float))' } }}>
      <Menu.Target>
        <Button
          variant={chatHeader ? 'subtle' : 'default'}
          size="sm"
          className={chatHeader ? styles.headerModel : undefined}
          leftSection={!chatHeader && model && <ProviderMark providerId={model.providerId} size={17} />}
          rightSection={<ChevronDownIcon size={14} />}
          loading={pending && !model}
          aria-label={chatHeader ? `${t({ en: 'Model selection', zh: '模型选择' })}: ${model ? modelName(model) : 'Socrates'}` : undefined}
        >
          {model ? modelName(model) : (chatHeader ? 'Socrates' : t({ en: 'Choose a model', zh: '选择模型' }))}
        </Button>
      </Menu.Target>
      <Menu.Dropdown className={styles.modelMenu}>
        {models.length > 4 && <TextInput value={query} size="xs" mb={4} autoFocus aria-label={t({ en: 'Search models', zh: '搜索模型' })}
          onKeyDown={(event) => { if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation(); }}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t({ en: 'Search models', zh: '搜索模型' })}
          leftSection={<SearchIcon size={14} />} />}
        <div className={styles.modelChoices}>
          {visibleModels.map((item) => (
            <Menu.Item
              key={item.id}
              onClick={() => select(item.id)}
              aria-current={item.id === model?.id ? 'true' : undefined}
              rightSection={item.id === model?.id && <CheckIcon size={16} aria-hidden />}
            >
              <ModelOptionLabel item={item} models={models} needle={needle} />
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
        </div>
        {chatHeader && <>
          <Menu.Divider />
          <Menu.Sub position="right-start" width={210}>
            <Menu.Sub.Target>
              <Menu.Sub.Item aria-label={t({ en: 'Reasoning effort', zh: '思考强度' })}
                rightSection={<span className={styles.modelMenuTrail}>{t(effort.label)}<ChevronRightIcon size={13} /></span>}>
                {t({ en: 'Reasoning effort', zh: '思考强度' })}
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
        <Menu.Item component={Link} to="/settings/models" className={styles.modelManageRow}>
          {t({ en: 'Manage models', zh: '管理模型' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export function ComposerModelControls({ mobile = false }: { mobile?: boolean }) {
  const t = useLanguage();
  const { model, models, pending } = useModels();
  const select = useChatOptions((state) => state.setModel);
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const index = Math.max(0, reasoningLevels.findIndex((level) => level.id === reasoning));
  const maxEffort = reasoningLevels.length - 1;
  // A small continuous pull toward each notch, without slowing pointer updates.
  const displayedEffort = scrub === null ? index
    : Math.round((scrub - 0.09 * Math.sin(2 * Math.PI * scrub)) * 100) / 100;
  const effort = reasoningLevels[Math.round(displayedEffort)]!;
  const label = mobile ? effort.label.en : t(effort.label);
  function commitEffort(value: number) {
    const next = Math.max(0, Math.min(maxEffort, Math.round(value)));
    setScrub(null);
    setReasoning(reasoningLevels[next]!.id);
  }
  function handleEffortKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'slider') return;
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const directionalStep = event.shiftKey ? 2 : 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = index + (rtl ? -directionalStep : directionalStep); break;
      case 'ArrowLeft': next = index + (rtl ? directionalStep : -directionalStep); break;
      case 'ArrowUp': next = index + directionalStep; break;
      case 'ArrowDown': next = index - directionalStep; break;
      case 'PageUp': next = index + 2; break;
      case 'PageDown': next = index - 2; break;
      case 'Home': next = 0; break;
      case 'End': next = maxEffort; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    commitEffort(next);
  }
  const effortLabel = t({ en: 'Reasoning effort', zh: '思考强度' });
  const modelLabel = t({ en: 'Model selection', zh: '模型选择' });
  const speedLabel = t({ en: 'Response speed', zh: '响应速度' });
  const needle = query.trim().toLowerCase();
  const visibleModels = needle ? models.filter((item) => modelMatches(item, needle)) : models;
  const currentName = model ? modelName(model) : modelLabel;
  function closeToTrigger() {
    setOpened(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  function toggle(value: boolean) {
    setOpened(value);
    if (value) {
      setScrub(null);
      setChoosing(false);
      setQuery('');
    }
  }
  return <Popover opened={opened} onChange={toggle} onDismiss={() => toggle(false)}
    position={mobile ? 'top-end' : 'bottom-end'} width={255} offset={mobile ? 4 : 8}
    floatingStrategy="fixed" trapFocus closeOnEscape={false}
    middlewares={{ shift: { padding: mobile ? 16 : 8 }, flip: { crossAxis: false, padding: 8 }, size: { padding: 8 } }}
    styles={{ dropdown: {
      backgroundColor: 'var(--picker-surface, var(--sc-desktop-menu, var(--sc-float)))',
      borderColor: 'var(--picker-edge, var(--sc-line-soft))', boxShadow: '0 6px 16px rgb(0 0 0 / 12%)',
    } }}>
    <Popover.Target>
      {mobile
        ? <UnstyledButton ref={trigger} type="button" className={styles.mobileSettingsTrigger} aria-label={`${effortLabel}: ${label}`}
            onClick={() => toggle(!opened)}>
            <span><span className={styles.mobileSettingsValue}>{opened ? effortLabel : label}</span></span>
          </UnstyledButton>
        : <UnstyledButton ref={trigger} type="button" className={styles.effortButton}
            aria-label={`${effortLabel}: ${label}`} onClick={() => toggle(!opened)}>
            {label}
          </UnstyledButton>}
    </Popover.Target>
    <Popover.Dropdown aria-label={choosing ? modelLabel : effortLabel} onKeyDownCapture={(event) => {
      if (event.nativeEvent.isComposing) return;
      const target = event.target;
      if (choosing && (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
        target instanceof HTMLElement && target.matches('input, button[aria-pressed]')) {
        const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[aria-pressed]'));
        if (!rows.length) return;
        event.preventDefault();
        const active = rows.findIndex((row) => row === target);
        const next = event.key === 'ArrowDown' ? active + 1 : (active > 0 ? active : rows.length) - 1;
        rows[next % rows.length]?.focus();
        return;
      }
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeToTrigger();
    }} className={styles.modelSettingsPanel} data-composer-popup data-mobile={mobile || undefined} data-effort={mobile && !choosing || undefined}>
      {choosing ? <>
        {mobile && <UnstyledButton autoFocus={models.length <= 4} className={styles.pickerStep} onClick={() => { setQuery(''); setChoosing(false); }}>
          <ChevronLeftIcon size={14} aria-hidden />{effortLabel} · {label}
        </UnstyledButton>}
        {models.length > 4 && <TextInput value={query} size="xs" mb={4} autoFocus aria-label={t({ en: 'Search models', zh: '搜索模型' })}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t({ en: 'Search models', zh: '搜索模型' })}
          leftSection={<SearchIcon size={14} />} />}
        <div className={styles.modelChoices} role="group" aria-label={modelLabel}>
          {visibleModels.map((item) => (
            <UnstyledButton type="button" key={item.id} className={styles.modelOption} aria-pressed={item.id === model?.id}
              autoFocus={!mobile && models.length <= 4 && item.id === model?.id}
              onClick={() => { select(item.id); closeToTrigger(); }}>
              <ModelOptionLabel item={item} models={models} needle={needle} />
              {item.id === model?.id && <CheckIcon size={16} aria-hidden />}
            </UnstyledButton>
          ))}
          {needle && !visibleModels.length && <Text size="sm" c="dimmed" p="xs" role="status">
            {t({ en: 'No matching models', zh: '没有匹配的模型' })}
          </Text>}
          {!models.length && <Text size="sm" c="dimmed" p="xs" role="status">{pending
            ? t({ en: 'Loading models…', zh: '正在加载模型…' })
            : t({ en: 'No configured model is available', zh: '暂无可用模型' })}</Text>}
        </div>
      </> : (
        <section className={styles.modelSettingsSection} aria-label={effortLabel}>
          <UnstyledButton autoFocus className={styles.pickerStep} aria-label={model ? modelLabel + ' · ' + currentName : modelLabel}
            title={currentName} onClick={() => setChoosing(true)}>
            <span>{mobile ? label : currentName}</span><ChevronRightIcon size={mobile ? 12 : 14} aria-hidden />
          </UnstyledButton>
          {!mobile && <div className={styles.modelSettingsHeader}>
            <span className={styles.modelSettingsLabel}>{effortLabel}</span>
            <span>{label}</span>
          </div>}
          <div onKeyDownCapture={handleEffortKey} onPointerCancel={() => setScrub(null)}>
            <Slider className={styles.effortSlider} min={0} max={maxEffort} step={0.01}
              value={displayedEffort} onChange={setScrub} onChangeEnd={commitEffort}
              marks={reasoningLevels.map((_, value) => ({ value }))}
              color={mobile ? 'var(--picker-blue)' : 'var(--sc-desktop-subtle, var(--sc-dimmed))'}
              size={mobile ? 12 : 6} thumbSize={mobile ? 32 : 16} thumbLabel={effortLabel}
              label={null}
              thumbValueText={(value) => t(reasoningLevels[Math.round(value)]!.label)} />
          </div>
        </section>
      )}
      {(mobile ? choosing : !choosing || !models.length) && <>
        <div className={styles.modelSettingsDivider} role="separator" />
        <section className={styles.modelSettingsSection} aria-label={speedLabel}>
          <div className={styles.modelSettingsHeader}>
            <span className={styles.modelSettingsLabel}>{speedLabel}</span>
          </div>
          <SegmentedControl className={styles.speedSwitch} pill size="sm" block value={speed}
            onChange={(value) => setSpeed(value === 'fast' ? 'fast' : 'standard')}
            aria-label={speedLabel}>
            <SegmentedControl.Option value="standard">{t({ en: 'Standard', zh: '标准' })}</SegmentedControl.Option>
            <SegmentedControl.Option value="fast">{t({ en: 'Fast', zh: '快速' })}</SegmentedControl.Option>
          </SegmentedControl>
        </section>
        <div className={styles.modelSettingsDivider} role="separator" />
        <UnstyledButton component={Link} to="/settings/models" className={styles.modelManageRow} onClick={() => setOpened(false)}>
          {t({ en: 'Manage models', zh: '管理模型' })}<ChevronRightIcon size={14} />
        </UnstyledButton>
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
