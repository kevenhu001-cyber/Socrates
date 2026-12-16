import { Avatar, Button, Popover, Switch, Text, TextInput, UnstyledButton } from '@mantine/core';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { useQuery } from '@tanstack/react-query';
import { ProviderMark } from '../../ui/ProviderMark';
import { Link } from 'react-router';
import { useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { shouldReduceMotion } from '../../lib/motionPreference';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  MemoryIcon,
  ScheduledIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CheckIcon,
  GearIcon,
  ImageIcon,
  SearchIcon,
} from '../../ui/icons';
import styles from './chat.module.css';
import composerUi from './composerUi.module.css';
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
  dropdown: {
    backgroundColor: 'var(--sc-desktop-menu, var(--sc-float))',
    borderColor: 'var(--sc-line-soft)',
  },
};

function modelName(item: Model) {
  const name = item.label.trim();
  return item.model &&
    (!name || name === 'Default' || name.toLowerCase() === item.providerId?.toLowerCase())
    ? item.model
    : name;
}

type ModelRetry = { retry: () => void; retrying: boolean };

export function ModelLookupNotice({ action }: { action: ModelRetry }) {
  const t = useLanguage();
  return (
    <>
      <Text component="span" size="sm" role="status" c="dimmed">
        {action.retrying
          ? t({ en: 'Loading models…', zh: '正在加载模型…' })
          : t({ en: 'Couldn’t load models.', zh: '无法加载模型。' })}
      </Text>{' '}
      <SdkButton
        type="button"
        color="secondary"
        variant="ghost"
        size="sm"
        disabled={action.retrying}
        onClick={action.retry}
      >
        {t({ en: 'Retry', zh: '重试' })}
      </SdkButton>
    </>
  );
}

function ModelChoices({
  models,
  model,
  pending,
  loadFailure,
  onSelect,
}: {
  models: Model[];
  model?: Model;
  pending: boolean;
  loadFailure: ModelRetry | null;
  onSelect: (id: string) => void;
}) {
  const t = useLanguage();
  const [query, setQuery] = useState('');
  const searchable = models.length > 4;
  const needle = searchable ? query.trim().toLowerCase() : '';
  const visible = needle
    ? models.filter((item) =>
        [item.label, item.model, item.providerName, item.providerId].some((part) =>
          part?.toLowerCase().includes(needle),
        ),
      )
    : models;
  const searchLabel = t({ en: 'Search models', zh: '搜索模型' });
  const visionLabel = t({ en: 'Supports image input', zh: '支持图片输入' });
  return (
    <>
      {searchable && (
        <TextInput
          type="search"
          className={styles.modelSearch}
          size="sm"
          value={query}
          aria-label={searchLabel}
          placeholder={searchLabel}
          leftSection={<SearchIcon size={16} />}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}
      <div
        className={styles.modelChoices}
        role="group"
        aria-label={t({ en: 'Model selection', zh: '模型选择' })}
      >
        {visible.map((item) => {
          const name = modelName(item);
          const active = item.id === model?.id;
          const duplicate = models.some(
            (other) => other.id !== item.id && modelName(other) === name,
          );
          const detail = [item.providerName ?? item.providerId, item.model]
            .filter((part) => part && part !== name)
            .join(' · ');
          const showDetail =
            detail && (duplicate || (needle && !name.toLowerCase().includes(needle)));
          return (
            <UnstyledButton
              type="button"
              key={item.id}
              className={styles.modelOption}
              data-picker-choice
              data-autofocus={active || undefined}
              aria-pressed={active}
              onClick={() => onSelect(item.id)}
            >
              <span className={styles.modelIdentity} title={detail ? name + ' · ' + detail : name}>
                <ProviderMark providerId={item.providerId} size={18} />
                <span className={styles.menuColumn}>
                  <span className={styles.menuColumnTitle}>{name}</span>
                  {showDetail && <span className={styles.menuColumnSub}>{detail}</span>}
                </span>
                {item.isMultimodal && (
                  <span role="img" title={visionLabel} aria-label={visionLabel}>
                    <ImageIcon size={15} />
                  </span>
                )}
                {active && <CheckIcon size={16} aria-hidden />}
              </span>
            </UnstyledButton>
          );
        })}
        {!visible.length && !loadFailure && (
          <Text size="sm" c="dimmed" p="xs" role="status">
            {needle
              ? t({ en: 'No matching models', zh: '没有匹配的模型' })
              : pending
                ? t({ en: 'Loading models…', zh: '正在加载模型…' })
                : t({ en: 'No configured model is available', zh: '暂无可用模型' })}
          </Text>
        )}
      </div>
      {loadFailure && (
        <div className={styles.configureModel}>
          <ModelLookupNotice action={loadFailure} />
        </div>
      )}
    </>
  );
}

/* The persist middleware hydrates in an effect, so anything read from it —
   the selected model, the chat/tutor mode — used to flip one paint after
   mount. Reading the same storage key synchronously for the initial state
   makes the first render correct; the later rehydration then writes the
   values it already had. */
function readPersistedChatOptions() {
  const fallback = {
    modelId: null,
    mode: 'chat' as const,
    reasoning: 'auto' as const,
    speed: 'standard' as const,
    directive: null,
  };
  try {
    const raw = localStorage.getItem('socrates-web-chat-options');
    if (!raw) return fallback;
    const state = (
      JSON.parse(raw) as {
        state?: {
          modelId?: unknown;
          mode?: unknown;
          reasoning?: unknown;
          speed?: unknown;
          directive?: unknown;
        };
      }
    )?.state;
    if (!state || typeof state !== 'object') return fallback;
    return {
      modelId: typeof state.modelId === 'string' ? state.modelId : null,
      mode: state.mode === 'tutor' ? ('tutor' as const) : ('chat' as const),
      reasoning: ['auto', 'none', 'low', 'medium', 'high'].includes(state.reasoning as string)
        ? (state.reasoning as ReasoningLevel)
        : ('auto' as const),
      speed: state.speed === 'fast' ? ('fast' as const) : ('standard' as const),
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
  const custom: Model[] = (providers.data?.providers ?? [])
    .filter((provider) => provider.hasKey)
    .map((provider) => ({
      ...provider,
      providerName: providers.data?.presets?.find((preset) => preset.id === provider.providerId)
        ?.label,
    }));
  const builtIn: Model[] = config.data?.hasBeagleKey
    ? [{ id: 'beagle-built-in', label: 'Beagle' }]
    : [];
  const models = [...builtIn, ...custom];
  const loadFailure: ModelRetry | null =
    config.isError || providers.isError
      ? {
          retrying: config.isFetching || providers.isFetching,
          retry: () => {
            if (config.isError) void config.refetch();
            if (providers.isError) void providers.refetch();
          },
        }
      : null;
  return {
    models,
    loadFailure,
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

// Capture the final layout in one commit, including the rail outside the chat tree.
let modeTransition: ViewTransition | undefined;

function changeMode(next: 'chat' | 'tutor') {
  const root = document.documentElement;
  modeTransition?.skipTransition();
  const apply = () => useChatOptions.getState().setMode(next);
  if (!document.startViewTransition || shouldReduceMotion()) {
    apply();
    return;
  }
  root.dataset.chatMotion = next;
  const transition = document.startViewTransition(() => flushSync(apply));
  modeTransition = transition;
  const finish = () => {
    if (modeTransition !== transition) return;
    modeTransition = undefined;
    delete root.dataset.chatMotion;
  };
  void transition.ready.catch(() => undefined);
  void transition.finished.then(finish, finish);
}

export function ChatModeSwitch({ className }: { className: string }) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  return (
    <SegmentedControl
      size="md"
      pill
      block
      className={className}
      value={mode}
      onChange={(next) => {
        if (next === 'chat' || next === 'tutor') changeMode(next);
      }}
      aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}
    >
      <SegmentedControl.Option value="chat">
        {t({ en: 'Chat', zh: '聊天' })}
      </SegmentedControl.Option>
      <SegmentedControl.Option value="tutor">
        {t({ en: 'Tutor', zh: '辅导' })}
      </SegmentedControl.Option>
    </SegmentedControl>
  );
}

type PickerView = 'model' | 'effort';

/* The shadcn Model Selector separates the model and effort choices. Here
   they share one anchored surface rather than stacking popovers on mobile. */
function ModelPicker({
  entry,
  mobile = false,
  compact = false,
}: {
  entry: 'header' | 'composer' | 'exam';
  mobile?: boolean;
  compact?: boolean;
}) {
  const t = useLanguage();
  const { model, models, pending, loadFailure } = useModels();
  const select = useChatOptions((state) => state.setModel);
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const composer = entry === 'composer';
  const header = entry === 'header';
  const initialView: PickerView = composer ? 'effort' : 'model';
  const [view, setView] = useState<PickerView>(initialView);
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ mainAxis: 6, crossAxis: 0 });
  const effort = t(
    (reasoningLevels.find((level) => level.id === reasoning) ?? reasoningLevels[0]).label,
  );
  const effortLabel = t({ en: 'Reasoning effort', zh: '思考强度' });
  const modelLabel = t({ en: 'Model selection', zh: '模型选择' });
  const modelTitle = model
    ? modelName(model)
    : header
      ? 'Socrates'
      : t({ en: 'Choose a model', zh: '选择模型' });

  function toggle(next: boolean) {
    if (next) {
      setView(initialView);
      // Keep menus outside the draft, including on phones with attachments
      // and a multiline input above the action row.
      const button = trigger.current?.getBoundingClientRect();
      const field = composer
        ? trigger.current?.closest('[data-composer-root]')?.getBoundingClientRect()
        : undefined;
      if (button && field)
        setOffset({
          mainAxis: (mobile ? button.top - field.top : field.bottom - button.bottom) + 4,
          crossAxis: mobile ? field.right - button.right : 0,
        });
    }
    setOpened(next);
  }

  function closeToTrigger() {
    setOpened(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function show(next: PickerView) {
    setView(next);
    requestAnimationFrame(() => {
      const target =
        panel.current?.querySelector<HTMLElement>('[data-autofocus]') ??
        panel.current?.querySelector<HTMLElement>('input, button');
      target?.focus({ preventScroll: true });
    });
  }

  function handleTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (opened && event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      closeToTrigger();
    }
  }

  function handlePanelKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeToTrigger();
      return;
    }
    const target = event.target;
    if (
      (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') ||
      !(target instanceof HTMLElement) ||
      !target.matches('input[type="search"], button[data-picker-choice]')
    )
      return;
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-picker-choice]'),
    );
    if (!options.length) return;
    event.preventDefault();
    const active = options.indexOf(target as HTMLButtonElement);
    const next =
      event.key === 'ArrowDown'
        ? (active + 1) % options.length
        : (active > 0 ? active : options.length) - 1;
    options[next]?.focus();
  }

  const triggerLabel = composer ? `${effortLabel}: ${effort}` : `${modelLabel}: ${modelTitle}`;
  const triggerProps = {
    ref: trigger,
    'aria-label': triggerLabel,
    onKeyDown: handleTriggerKey,
    onClick: () => toggle(!opened),
  };
  return (
    <Popover
      opened={opened}
      onChange={toggle}
      onDismiss={() => toggle(false)}
      position={compact ? 'top-start' : mobile ? 'top-end' : header ? 'bottom-start' : 'bottom-end'}
      width={264}
      offset={offset}
      floatingStrategy="fixed"
      trapFocus
      closeOnEscape={false}
      middlewares={{
        shift: { padding: mobile ? 16 : 8 },
        flip: mobile && { crossAxis: false, padding: 8 },
        size: { padding: 8 },
      }}
      styles={pickerStyles}
    >
      <Popover.Target>
        {composer ? (
          <UnstyledButton
            {...triggerProps}
            type="button"
            className={
              compact
                ? styles.compactSettings
                : mobile
                  ? styles.mobileSettingsTrigger
                  : styles.effortButton
            }
            title={`${modelTitle} · ${triggerLabel}`}
          >
            {compact ? (
              <MemoryIcon size={21} aria-hidden />
            ) : mobile ? (
              <span>
                <span className={styles.mobileSettingsValue}>{effort}</span>
                <ChevronDownIcon size={14} aria-hidden />
              </span>
            ) : (
              effort
            )}
          </UnstyledButton>
        ) : (
          <Button
            {...triggerProps}
            variant={header ? 'subtle' : 'default'}
            size="sm"
            className={header ? styles.headerModel : undefined}
            leftSection={
              !header && model && <ProviderMark providerId={model.providerId} size={17} />
            }
            rightSection={<ChevronDownIcon size={14} aria-hidden />}
            loading={pending && !model}
          >
            {modelTitle}
          </Button>
        )}
      </Popover.Target>
      <Popover.Dropdown
        ref={panel}
        aria-label={view === 'model' ? modelLabel : effortLabel}
        onKeyDownCapture={handlePanelKey}
        className={`${styles.modelSettingsPanel} ${composerUi.picker}`}
        data-slot="model-selector"
        data-composer-popup
        data-mobile={mobile || undefined}
      >
        {view === 'model' ? (
          <>
            <ModelChoices
              models={models}
              model={model}
              pending={pending}
              loadFailure={loadFailure}
              onSelect={(id) => {
                select(id);
                closeToTrigger();
              }}
            />
            <UnstyledButton
              component={Link}
              to="/settings/models"
              className={styles.modelManageRow}
              onClick={() => toggle(false)}
            >
              <GearIcon size={16} aria-hidden />
              {t({ en: 'Manage models', zh: '管理模型' })}
            </UnstyledButton>
          </>
        ) : (
          <>
            <div className={styles.modelSettingsLabel}>{effortLabel}</div>
            <div role="group" aria-label={effortLabel}>
              {reasoningLevels.map(({ id, label }) => (
                <UnstyledButton
                  key={id}
                  type="button"
                  className={styles.pickerStep}
                  title={t(effortHints[id])}
                  data-picker-choice
                  data-autofocus={reasoning === id || undefined}
                  aria-pressed={reasoning === id}
                  onClick={() => setReasoning(id)}
                >
                  {id === 'auto' ? (
                    <MemoryIcon size={17} aria-hidden />
                  ) : id === 'none' ? (
                    <ScheduledIcon size={17} aria-hidden />
                  ) : (
                    <span aria-hidden className={styles.effortBars} data-level={id}>
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  <span>{t(label)}</span>
                  {reasoning === id && <CheckIcon size={16} aria-hidden />}
                </UnstyledButton>
              ))}
            </div>
            <Switch
              className={styles.fastSwitch}
              size="xs"
              labelPosition="left"
              label={t({ en: 'Fast response', zh: '快速响应' })}
              checked={speed === 'fast'}
              onChange={(event) => setSpeed(event.currentTarget.checked ? 'fast' : 'standard')}
            />
          </>
        )}
        {entry !== 'exam' && (
          <>
            <div className={composerUi.pickerDivider} />
            <UnstyledButton
              type="button"
              className={`${styles.modelManageRow} ${composerUi.pickerLink}`}
              onClick={() => show(view === 'model' ? 'effort' : 'model')}
            >
              <span>{view === 'model' ? effortLabel : modelLabel}</span>
              <span className={styles.modelMenuTrail}>
                <span className={composerUi.pickerValue}>
                  {view === 'model' ? effort : modelTitle}
                </span>
                <ChevronRightIcon size={13} aria-hidden />
              </span>
            </UnstyledButton>
          </>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

export function ModelSelector({ chatHeader = false }: { chatHeader?: boolean }) {
  return <ModelPicker entry={chatHeader ? 'header' : 'exam'} />;
}

export function ComposerModelControls({
  mobile = false,
  compact = false,
}: {
  mobile?: boolean;
  compact?: boolean;
}) {
  return <ModelPicker entry="composer" mobile={mobile} compact={compact} />;
}

export function ProfileAvatar({ name, size = 'sm' }: { name: string; size?: number | 'sm' }) {
  return (
    <Avatar
      size={size}
      aria-hidden
      styles={{
        root: { background: 'var(--sc-avatar)' },
        placeholder: { background: 'transparent', color: 'var(--sc-avatar-text)' },
      }}
    >
      {name.trim().slice(0, 2).toUpperCase()}
    </Avatar>
  );
}
