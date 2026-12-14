import { Avatar, Button, Menu, Popover, Slider, Text, TextInput, UnstyledButton } from '@mantine/core';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { useQuery } from '@tanstack/react-query';
import { ProviderMark } from '../../ui/ProviderMark';
import { Link } from 'react-router';
import { useRef, useState, type KeyboardEvent } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ChevronLeftIcon, ChevronDownIcon, ChevronRightIcon, CheckIcon, GearIcon, ImageIcon, SearchIcon } from '../../ui/icons';
import styles from './chat.module.css';
import { api, apiData } from '../../lib/api';
import { consumeBootstrap } from '../../lib/bootstrap';
import { useLanguage } from '../../lib/language';
import type { ApiKeyListResponse } from '../settings/settings.types';

export interface Model {
  id: string;
  label: string;
  model?: string;
  providerId?: string | null;
  providerName?: string;
  isMultimodal?: boolean;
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

const effortHints: Record<ReasoningLevel, { en: string; zh: string }> = {
  auto: { en: 'Use the model default', zh: '跟随模型默认设置' },
  none: { en: 'No extra reasoning', zh: '无需额外推理' },
  low: { en: 'For simple questions', zh: '适合简单问题' },
  medium: { en: 'Balance speed and depth', zh: '平衡速度与深度' },
  high: { en: 'For complex questions', zh: '适合复杂问题' },
};

const pickerStyles = {
  dropdown: { backgroundColor: 'var(--sc-desktop-menu, var(--sc-float))', borderColor: 'var(--sc-line-soft)' },
};

function modelName(item: Model) {
  const name = item.label.trim();
  return item.model && (!name || name === 'Default' || name.toLowerCase() === item.providerId?.toLowerCase())
    ? item.model : name;
}

function ModelChoices({ models, model, pending, menu, onSelect }: {
  models: Model[];
  model?: Model;
  pending: boolean;
  menu?: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useLanguage();
  const [query, setQuery] = useState('');
  const searchable = models.length > 4;
  const needle = searchable ? query.trim().toLowerCase() : '';
  const visible = needle ? models.filter((item) =>
    [item.label, item.model, item.providerName, item.providerId].some((part) => part?.toLowerCase().includes(needle))
  ) : models;
  const Search = menu ? Menu.Search : TextInput;
  const searchLabel = t({ en: 'Search models', zh: '搜索模型' });
  const visionLabel = t({ en: 'Supports image input', zh: '支持图片输入' });
  return <>
    {searchable && <Search type="search" className={styles.modelSearch} size="sm" value={query}
      aria-label={searchLabel} placeholder={searchLabel} leftSection={<SearchIcon size={16} />}
      autoFocus onChange={(event) => setQuery(event.currentTarget.value)} />}
    <div className={styles.modelChoices} role="group" aria-label={t({ en: 'Model selection', zh: '模型选择' })}>
      {visible.map((item) => {
        const name = modelName(item);
        const active = item.id === model?.id;
        const duplicate = models.some((other) => other.id !== item.id && modelName(other) === name);
        const detail = [item.providerName ?? item.providerId, item.model].filter((part) => part && part !== name).join(' · ');
        const showDetail = detail && (duplicate || (needle && !name.toLowerCase().includes(needle)));
        const row = <span className={styles.modelIdentity} title={detail ? name + ' · ' + detail : name}>
          <ProviderMark providerId={item.providerId} size={18} />
          <span className={styles.menuColumn}>
            <span className={styles.menuColumnTitle}>{name}</span>
            {showDetail && <span className={styles.menuColumnSub}>{detail}</span>}
          </span>
          {item.isMultimodal && <span role="img" title={visionLabel} aria-label={visionLabel}><ImageIcon size={15} /></span>}
          {active && <CheckIcon size={16} />}
        </span>;
        return menu
          ? <Menu.Item key={item.id} aria-current={active || undefined} onClick={() => onSelect(item.id)}>{row}</Menu.Item>
          : <UnstyledButton type="button" key={item.id} className={styles.modelOption} aria-pressed={active}
              autoFocus={!searchable && active} onClick={() => onSelect(item.id)}>{row}</UnstyledButton>;
      })}
      {!visible.length && <Text size="sm" c="dimmed" p="xs" role="status">
        {needle ? t({ en: 'No matching models', zh: '没有匹配的模型' })
          : pending ? t({ en: 'Loading models…', zh: '正在加载模型…' })
          : t({ en: 'No configured model is available', zh: '暂无可用模型' })}
      </Text>}
    </div>
  </>;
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
      if (response) return apiData<ApiKeyListResponse>(response);
      return api<ApiKeyListResponse>('/api/v2/api-keys', { signal });
    },
  });
  const custom: Model[] = (providers.data?.providers ?? []).filter((provider) => provider.hasKey).map((provider) => ({
    ...provider,
    providerName: providers.data?.presets?.find((preset) => preset.id === provider.providerId)?.label,
  }));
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
  return (
    <Menu width="min(16rem, calc(100vw - 2rem))" position={chatHeader ? 'bottom-start' : 'bottom-end'}
      offset={6} withinPortal checkIcon={<CheckIcon size={16} />} styles={pickerStyles}
      withInitialFocusPlaceholder={models.length <= 4}
      middlewares={{ shift: { padding: 8 }, flip: { crossAxis: false, padding: 8 }, size: { padding: 8 } }}>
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
        <ModelChoices menu model={model} models={models} pending={pending} onSelect={select} />
        {chatHeader && <>
          <Menu.Divider />
          <Menu.Sub position="right-start" offset={8} width={210}>
            <Menu.Sub.Target>
              <Menu.Sub.Item aria-label={t({ en: 'Reasoning effort', zh: '思考强度' })}
                rightSection={<span className={styles.modelMenuTrail}>{t(effort.label)}<ChevronRightIcon size={13} /></span>}>
                {t({ en: 'Reasoning effort', zh: '思考强度' })}
              </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown className={styles.modelMenu}>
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
          <Menu.Sub position="right-start" offset={8} width={180}>
            <Menu.Sub.Target>
              <Menu.Sub.Item aria-label={t({ en: 'Response speed', zh: '响应速度' })}
                rightSection={<span className={styles.modelMenuTrail}>{speedLabel}<ChevronRightIcon size={13} /></span>}>
                {t({ en: 'Response speed', zh: '响应速度' })}
              </Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown className={styles.modelMenu}>
              <Menu.RadioGroup value={speed} onChange={(value) => setSpeed(value === 'fast' ? 'fast' : 'standard')}>
                <Menu.RadioItem value="standard">{t({ en: 'Standard', zh: '标准' })}</Menu.RadioItem>
                <Menu.RadioItem value="fast">{t({ en: 'Fast', zh: '快速' })}</Menu.RadioItem>
              </Menu.RadioGroup>
            </Menu.Sub.Dropdown>
          </Menu.Sub>
        </>}
        <Menu.Divider />
        <Menu.Item component={Link} to="/settings/models" leftSection={<GearIcon size={16} />} className={styles.modelManageRow}>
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
  const trigger = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState({ mainAxis: 4, crossAxis: 0 });
  const [choosing, setChoosing] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const index = Math.max(0, reasoningLevels.findIndex((level) => level.id === reasoning));
  const maxEffort = reasoningLevels.length - 1;
  // A small continuous pull toward each notch, without slowing pointer updates.
  const displayedEffort = scrub === null ? index
    : Math.round((scrub - 0.09 * Math.sin(2 * Math.PI * scrub)) * 100) / 100;
  const effort = reasoningLevels[Math.round(displayedEffort)]!;
  const label = t(effort.label);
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
  const currentName = model ? modelName(model) : modelLabel;
  function closeToTrigger() {
    setOpened(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  function toggle(value: boolean) {
    setOpened(value);
    if (value) {
      // Anchor outside the whole composer, including a multiline draft or attachments.
      const button = trigger.current?.getBoundingClientRect();
      const field = trigger.current?.closest('[data-composer-root]')?.getBoundingClientRect();
      if (button && field) setOffset({
        mainAxis: (mobile ? button.top - field.top : field.bottom - button.bottom) + 4,
        crossAxis: mobile ? field.right - button.right : 0,
      });
      setScrub(null);
      setChoosing(false);
    }
  }
  return <Popover opened={opened} onChange={toggle} onDismiss={() => toggle(false)}
    position={mobile ? 'top-end' : 'bottom-end'} width={255} offset={offset}
    floatingStrategy="fixed" trapFocus closeOnEscape={false}
    middlewares={{ shift: { padding: mobile ? 16 : 8 }, flip: { crossAxis: false, padding: 8 }, size: { padding: 8 } }}
    styles={pickerStyles}>
    <Popover.Target>
      {mobile
        ? <UnstyledButton ref={trigger} type="button" className={styles.mobileSettingsTrigger} aria-label={`${effortLabel}: ${label}`} title={`${currentName} · ${effortLabel}: ${label}`}
            onClick={() => toggle(!opened)}>
            <span><span className={styles.mobileSettingsValue}>{label}</span></span>
          </UnstyledButton>
        : <UnstyledButton ref={trigger} type="button" className={styles.effortButton}
            aria-label={`${effortLabel}: ${label}`} title={`${currentName} · ${effortLabel}: ${label}`} onClick={() => toggle(!opened)}>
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
    }} className={styles.modelSettingsPanel} data-composer-popup data-mobile={mobile || undefined}>
      {choosing ? <>
        <UnstyledButton autoFocus={!models.length} className={styles.pickerStep}
          aria-label={t({ en: 'Back to reasoning effort', zh: '返回思考强度' })} onClick={() => setChoosing(false)}>
          <ChevronLeftIcon size={16} />{effortLabel}
        </UnstyledButton>
        <ModelChoices models={models} model={model} pending={pending} onSelect={(id) => { select(id); closeToTrigger(); }} />
      </> : (
        <section className={styles.modelSettingsSection} aria-label={effortLabel}>
          <UnstyledButton autoFocus className={styles.pickerStep} aria-label={model ? modelLabel + ' · ' + currentName : modelLabel}
            title={currentName} onClick={() => setChoosing(true)}>
            <ProviderMark providerId={model?.providerId} size={18} />
            <span>{currentName}</span><ChevronRightIcon size={16} />
          </UnstyledButton>
          <div className={styles.modelSettingsHeader}>
            <span className={styles.modelSettingsLabel}>{effortLabel}</span>
            <span>{label}</span>
          </div>
          <div onKeyDownCapture={handleEffortKey} onPointerCancel={() => setScrub(null)}>
            <Slider className={styles.effortSlider} min={0} max={maxEffort} step={0.01}
              value={displayedEffort} onChange={setScrub} onChangeEnd={commitEffort}
              marks={reasoningLevels.map((_, value) => ({ value }))}
              color={mobile ? 'var(--sc-action)' : 'var(--sc-desktop-subtle, var(--sc-dimmed))'}
              size={mobile ? 12 : 6} thumbSize={mobile ? 32 : 16} thumbLabel={effortLabel}
              label={null}
              thumbValueText={(value) => t(reasoningLevels[Math.round(value)]!.label)} />
          </div>
        </section>
      )}
      {(mobile || !choosing) && <>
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
      </>}
      {(!mobile || choosing) && <>
        <div className={styles.modelSettingsDivider} role="separator" />
        <UnstyledButton component={Link} to="/settings/models" className={styles.modelManageRow} onClick={() => setOpened(false)}>
          <GearIcon size={16} />{t({ en: 'Manage models', zh: '管理模型' })}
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
