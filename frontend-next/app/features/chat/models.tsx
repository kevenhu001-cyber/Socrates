import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Link as HeroLink } from '@heroui/react/link';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Avatar } from '@heroui/react/avatar';
import { Popover } from '../../ui/Popover';
import { Button } from '@heroui/react/button';
import { TextInput } from '../../ui/Fields';
import { ToggleButton } from '@heroui/react/toggle-button';
import { ToggleButtonGroup } from '@heroui/react/toggle-button-group';

import { useQuery } from '@tanstack/react-query';
import { ProviderMark } from '../../ui/ProviderMark';
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { shouldReduceMotion } from '../../lib/motionPreference';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CheckIcon,
  GearIcon,
  ImageIcon,
  SearchIcon,
  ThinkingIcon,
} from '../../ui/icons';
import styles from './chat.module.css';
import menuStyles from './composerMenus.module.css';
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

type ReasoningLevel = 'auto' | 'none' | 'low' | 'medium' | 'high';

/* Four user-facing choices fold the old instant/fast-response split into one
   "Fast" concept. Each maps onto the existing wire fields so the provider
   contract stays unchanged. */
const effortOptions = [
  {
    id: 'auto',
    label: { en: 'Auto', zh: '自动' },
    hint: { en: 'Use the model default', zh: '跟随模型默认设置' },
  },
  {
    id: 'fast',
    label: { en: 'Fast', zh: '快速' },
    hint: { en: 'Quick answer, minimal reasoning', zh: '快速回答，减少思考' },
  },
  {
    id: 'balanced',
    label: { en: 'Balanced', zh: '均衡' },
    hint: { en: 'Balance speed and depth', zh: '平衡速度与深度' },
  },
  {
    id: 'deep',
    label: { en: 'Deep', zh: '深入' },
    hint: { en: 'More reasoning for complex questions', zh: '适合复杂问题，深入推理' },
  },
] as const;

type EffortOptionId = (typeof effortOptions)[number]['id'];

function effortOptionId(reasoning: ReasoningLevel, speed: 'standard' | 'fast'): EffortOptionId {
  if (speed === 'fast' || reasoning === 'none') return 'fast';
  if (reasoning === 'high') return 'deep';
  if (reasoning === 'medium' || reasoning === 'low') return 'balanced';
  return 'auto';
}

function applyEffortOption(
  id: EffortOptionId,
  setReasoning: (level: ReasoningLevel) => void,
  setSpeed: (speed: 'standard' | 'fast') => void,
) {
  if (id === 'fast') {
    setReasoning('none');
    setSpeed('fast');
    return;
  }
  setSpeed('standard');
  setReasoning(id === 'auto' ? 'auto' : id === 'balanced' ? 'medium' : 'high');
}

/* Elevated picker surface with the dialog radius rather than a compact menu box. */
const pickerStyles = {
  dropdown: {
    backgroundColor: 'var(--overlay)',
    border: 'none',
    borderColor: 'transparent',
    borderRadius: 'var(--radius-xl)',
    boxShadow: 'var(--overlay-shadow)',
  },
};
const PICKER_WIDTH = 280;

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
      <span className="text-sm text-muted" role="status">
        {action.retrying
          ? t({ en: 'Loading models…', zh: '正在加载模型…' })
          : t({ en: 'Couldn’t load models.', zh: '无法加载模型。' })}
      </span>{' '}
      <HeroButton
        variant="ghost"
        size="sm"
        type="button"
        isDisabled={action.retrying}
        onPress={action.retry}
      >
        {t({ en: 'Retry', zh: '重试' })}
      </HeroButton>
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
          className={menuStyles.modelSearch}
          value={query}
          aria-label={searchLabel}
          placeholder={searchLabel}
          leftSection={<SearchIcon size={16} />}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}
      <div
        className={menuStyles.modelChoices}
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
            <HeroButton
              variant="ghost"
              type="button"
              key={item.id}
              className={menuStyles.modelOption}
              data-picker-choice
              data-autofocus={active || undefined}
              aria-pressed={active}
              onClick={() => onSelect(item.id)}
            >
              <span
                className={menuStyles.modelIdentity}
                title={detail ? name + ' · ' + detail : name}
              >
                <span className={menuStyles.menuColumn}>
                  <span className={menuStyles.menuColumnTitle}>{name}</span>
                  {showDetail && <span className={menuStyles.menuColumnSub}>{detail}</span>}
                </span>
                {item.isMultimodal && (
                  <span role="img" title={visionLabel} aria-label={visionLabel}>
                    <ImageIcon size={15} />
                  </span>
                )}
                {active && <CheckIcon size={16} aria-hidden />}
              </span>
            </HeroButton>
          );
        })}
        {!visible.length && !loadFailure && (
          <Typography.Paragraph size="sm" color="muted" style={{ padding: '0.5rem' }} role="status">
            {needle
              ? t({ en: 'No matching models', zh: '没有匹配的模型' })
              : pending
                ? t({ en: 'Loading models…', zh: '正在加载模型…' })
                : t({ en: 'No configured model is available', zh: '暂无可用模型' })}
          </Typography.Paragraph>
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

/* Web lookup is a baseline capability rather than a composer mode. Retire
   the old forced-search directive when it is read from existing profiles. */
export function normalizeRetiredDirective(directive: unknown): string | null {
  if (typeof directive !== 'string') return null;
  return directive.startsWith('[web_search]\n') ? null : directive;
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
      directive: normalizeRetiredDirective(state.directive),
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

// A menu selection closes a portal over the workspace. The inline switch
// already moves its own thumb and the new heading has a local CSS entrance.
let modeTransition: ViewTransition | undefined;

export function changeMode(next: 'chat' | 'tutor', source: 'menu' | 'inline') {
  const root = document.documentElement;
  modeTransition?.skipTransition();
  const apply = () => useChatOptions.getState().setMode(next);
  if (source === 'inline' || !document.startViewTransition || shouldReduceMotion()) {
    modeTransition = undefined;
    delete root.dataset.chatMotion;
    apply();
    return;
  }
  root.dataset.chatMotion = next;
  const transition = document.startViewTransition(() => {
    // A skipped transition can still run its update after a newer selection.
    if (modeTransition === transition) flushSync(apply);
  });
  modeTransition = transition;
  const finish = () => {
    if (modeTransition !== transition) return;
    modeTransition = undefined;
    delete root.dataset.chatMotion;
  };
  void transition.ready.catch(() => undefined);
  void transition.finished.then(finish, finish);
}

export function ChatModeSwitch({
  className,
  onSelect,
}: {
  className: string;
  onSelect?: () => void;
}) {
  const t = useLanguage();
  const mode = useChatOptions((state) => state.mode);
  function selectMode(next: 'chat' | 'tutor') {
    if (next === mode) return;
    changeMode(next, 'inline');
    onSelect?.();
  }
  function handleModeKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const next = mode === 'chat' ? 'tutor' : 'chat';
    event.preventDefault();
    event.stopPropagation();
    selectMode(next);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-chat-mode-option="${next}"]`)
      ?.focus();
  }
  return (
    <ToggleButtonGroup
      size="md"
      fullWidth
      className={className}
      data-chat-mode-switch
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[mode]}
      render={(attributes) => <div {...attributes} onKeyDownCapture={handleModeKey} />}
      onSelectionChange={(keys) => {
        const next = keys.values().next().value;
        if (next === 'chat' || next === 'tutor') selectMode(next);
      }}
      aria-label={t({ en: 'Conversation mode', zh: '对话模式' })}
    >
      <ToggleButton id="chat" data-chat-mode-option="chat">
        {t({ en: 'Chat', zh: '聊天' })}
      </ToggleButton>
      <ToggleButton id="tutor" data-chat-mode-option="tutor">
        {t({ en: 'Tutor', zh: '辅导' })}
      </ToggleButton>
    </ToggleButtonGroup>
  );
}

type PickerView = 'model' | 'effort';

/* The model entry sits inside the message box as a unified
   composer: the trigger opens a thinking-effort slider card whose value pill
   switches to the model list. Exam entry keeps the direct model menu. */
function ModelPicker({
  entry,
  mobile = false,
  docked = false,
}: {
  entry: 'composer' | 'exam';
  mobile?: boolean;
  docked?: boolean;
}) {
  const t = useLanguage();
  const { model, models, pending, loadFailure } = useModels();
  const selectedModelId = useChatOptions((state) => state.modelId);
  const select = useChatOptions((state) => state.setModel);
  const reasoning = useChatOptions((state) => state.reasoning);
  const setReasoning = useChatOptions((state) => state.setReasoning);
  const speed = useChatOptions((state) => state.speed);
  const setSpeed = useChatOptions((state) => state.setSpeed);
  const composer = entry === 'composer';
  const withEffort = entry !== 'exam';
  const above = mobile || (composer && docked);
  const initialView: PickerView = composer ? 'effort' : 'model';
  const [view, setView] = useState<PickerView>(initialView);
  const [opened, setOpened] = useState(false);
  const openedAt = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ mainAxis: 6, crossAxis: 0 });
  const activeEffort = effortOptionId(reasoning, speed);
  const activeEffortIndex = effortOptions.findIndex((option) => option.id === activeEffort);
  const selectedEffort = effortOptions[activeEffortIndex]!;
  const effort = t(selectedEffort.label);
  const triggerEffort = activeEffort === 'auto' ? t({ en: 'Think', zh: '思考' }) : effort;
  const effortLabel = t({ en: 'Reasoning effort', zh: '思考强度' });
  const modelLabel = t({ en: 'Model selection', zh: '模型选择' });
  const modelTitle = model ? modelName(model) : t({ en: 'Choose a model', zh: '选择模型' });

  function toggle(next: boolean) {
    if (next) openedAt.current = performance.now();
    // Playwright and pointer activation can scroll a sticky composer trigger's
    // layout position into view before the first frame. React Aria treats that
    // automatic scroll as dismissal, so ignore only an instantaneous close.
    if (!next && composer && performance.now() - openedAt.current < 100) return;
    if (next) {
      setView(initialView);
      // Clear the entire field, including a multiline draft above the trigger.
      const element = trigger.current;
      const button = element?.getBoundingClientRect();
      const field = composer
        ? element?.closest('[data-composer-root]')?.getBoundingClientRect()
        : undefined;
      if (element && button && field) {
        /* The pressed state scales the button; measure its layout box so the
           popover aligns with the expanded trigger once it opens. */
        const width = element.offsetWidth || button.width;
        const height = element.offsetHeight || button.height;
        const centerX = button.left + button.width / 2;
        const centerY = button.top + button.height / 2;
        const left = centerX - width / 2;
        const right = centerX + width / 2;
        const top = centerY - height / 2;
        const bottom = centerY + height / 2;
        setOffset({
          mainAxis: above ? top - field.top + 8 : field.bottom - bottom,
          crossAxis: right - PICKER_WIDTH - left,
        });
      }
    }
    setOpened(next);
  }

  function closeToTrigger() {
    setOpened(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function show(next: PickerView) {
    /* flushSync commits the next view before focus moves, so a fast keypress
       can never land in the gap where the removed row still owned focus. */
    flushSync(() => setView(next));
    const target =
      panel.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      panel.current?.querySelector<HTMLElement>('input, button');
    target?.focus({ preventScroll: true });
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

  const triggerLabel = withEffort
    ? `${modelLabel}: ${modelTitle} · ${effortLabel}: ${effort}`
    : `${modelLabel}: ${modelTitle}`;
  const triggerTitle = `${modelTitle} · ${effortLabel}: ${effort}`;
  const triggerProps = {
    ref: trigger,
    'aria-label': triggerLabel,
    onKeyDown: handleTriggerKey,
  };
  return (
    <Popover
      opened={opened}
      onChange={toggle}
      onDismiss={() => toggle(false)}
      position={above ? 'top-start' : entry === 'composer' ? 'bottom-start' : 'bottom-end'}
      width={PICKER_WIDTH}
      offset={offset}
      closeOnEscape={false}
      styles={pickerStyles}
    >
      <Popover.Target>
        {composer ? (
          <HeroButton
            variant="ghost"
            {...triggerProps}
            type="button"
            className={`${mobile ? styles.mobileSettingsTrigger : styles.effortButton} ${styles.composerModelTrigger}`}
            data-selected-model={(model && model.id === selectedModelId) || undefined}
            render={(attributes) => <button {...attributes} title={triggerTitle} />}
          >
            <span className={styles.composerModelText}>
              <ThinkingIcon className={styles.composerModelThinking} size={20} />
              <span className={styles.composerModelName}>{modelTitle}</span>
              <span className={styles.composerModelMode}>{triggerEffort}</span>
              <ChevronDownIcon className={styles.composerModelChevron} size={14} />
            </span>
          </HeroButton>
        ) : (
          <Button {...triggerProps} variant="tertiary" size="sm" isPending={pending && !model}>
            {pending && !model ? (
              <HeroSpinner size="sm" color="current" />
            ) : (
              model && <ProviderMark providerId={model.providerId} size={17} />
            )}
            {modelTitle}
            {<ChevronDownIcon size={14} aria-hidden />}
          </Button>
        )}
      </Popover.Target>
      <Popover.Dropdown
        ref={panel}
        aria-label={view === 'model' ? modelLabel : effortLabel}
        onKeyDownCapture={handlePanelKey}
        className={`${menuStyles.modelSettingsPanel} ${composerUi.picker}`}
        data-slot="model-selector"
        data-composer-popup
        data-view={view}
        data-mobile={mobile || undefined}
      >
        {view === 'model' ? (
          <>
            {!mobile && (
              <div className={styles.modelPickerHeading}>
                {t({ en: 'Select model', zh: '选择模型' })}
              </div>
            )}
            <ModelChoices
              models={models}
              model={model}
              pending={pending}
              loadFailure={loadFailure}
              onSelect={(id) => {
                select(id);
                if (withEffort) show('effort');
                else closeToTrigger();
              }}
            />
            {withEffort && (
              <HeroButton
                variant="ghost"
                type="button"
                className={`${menuStyles.modelManageRow} ${styles.pickerModelRow}`}
                data-picker-choice
                onClick={() => show('effort')}
              >
                <span>{effortLabel}</span>
                <span className={menuStyles.modelMenuTrail}>
                  {effort}
                  <ChevronRightIcon size={13} aria-hidden />
                </span>
              </HeroButton>
            )}
            <HeroLink
              href="/settings/models"
              className={menuStyles.modelManageRow}
              onClick={() => toggle(false)}
            >
              <GearIcon size={16} aria-hidden />
              {t({ en: 'Manage models', zh: '管理模型' })}
            </HeroLink>
          </>
        ) : (
          <>
            <HeroButton
              variant="ghost"
              type="button"
              className={menuStyles.effortValuePill}
              render={(attributes) => <button {...attributes} title={triggerTitle} />}
              aria-label={`${modelLabel}: ${modelTitle}`}
              data-picker-choice
              onClick={() => show('model')}
            >
              <span className={styles.effortValueLabel}>{modelTitle}</span>
              <ChevronRightIcon size={12} aria-hidden />
            </HeroButton>
            <div className={styles.effortHeading}>{effortLabel}</div>
            <div
              className={menuStyles.effortSlider}
              style={
                {
                  '--effort-ratio': activeEffortIndex / (effortOptions.length - 1),
                } as CSSProperties
              }
            >
              <div className={styles.effortTrack} aria-hidden="true">
                <span className={menuStyles.effortFill} />
                <span className={menuStyles.effortThumb} />
              </div>
              <div className={styles.effortLabels} aria-hidden="true">
                {effortOptions.map((option) => (
                  <span key={option.id} data-active={option.id === activeEffort || undefined}>
                    {t(option.label)}
                  </span>
                ))}
              </div>
              <input
                type="range"
                className={menuStyles.effortInput}
                min={0}
                max={effortOptions.length - 1}
                step={1}
                value={activeEffortIndex}
                aria-label={effortLabel}
                aria-valuetext={effort}
                title={t(selectedEffort.hint)}
                data-autofocus
                onChange={(event) => {
                  const option = effortOptions[Number(event.currentTarget.value)];
                  if (option) applyEffortOption(option.id, setReasoning, setSpeed);
                }}
              />
            </div>
          </>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

export function ModelSelector() {
  return <ModelPicker entry="exam" />;
}

export function ComposerModelControls({
  mobile = false,
  docked = false,
}: {
  mobile?: boolean;
  docked?: boolean;
}) {
  return <ModelPicker entry="composer" mobile={mobile} docked={docked} />;
}

export function ProfileAvatar({ name, size = 'sm' }: { name: string; size?: number | 'sm' }) {
  return (
    <Avatar
      size="sm"
      aria-hidden
      style={typeof size === 'number' ? { width: size, height: size } : undefined}
    >
      <Avatar.Fallback>{name.trim().slice(0, 2).toUpperCase()}</Avatar.Fallback>
    </Avatar>
  );
}
