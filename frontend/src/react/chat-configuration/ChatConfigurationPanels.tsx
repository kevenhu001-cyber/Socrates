import { useState, type KeyboardEvent } from 'react';
import { ProviderMark } from '../providers/ProviderMark';
import { Icon } from '../icons/Icon';
import { PageSearchField } from '../ui/page/PageSearchField';
import { GroupCard, GroupHint, GroupLabel } from '../ui/page/GroupCard';
import { GroupRow } from '../ui/page/GroupRow';
import { QuietSegmented } from '../ui/page/QuietSegmented';
import { effortLabel } from './useChatConfigurationLabels';
import type { ReasoningEffort, ResponseSpeed } from '../../config/chatPreferences';
import type { ChatProviderOption } from './types';
import { i18n } from '../../ui/legacyI18n.ts';

const EFFORT_STOPS: ReasoningEffort[] = ['instant', 'low', 'medium', 'high'];

function speedLabel(value: ResponseSpeed): string {
  return i18n(`chatconfig.speed.${value}`, value === 'fast' ? 'Fast' : 'Standard');
}

function effortHint(value: ReasoningEffort): string {
  switch (value) {
    case 'instant':
      return i18n('chatconfig.effortHint.instant', 'Answers immediately, without extra reasoning');
    case 'low':
      return i18n('chatconfig.effortHint.low', 'Quick reasoning for straightforward questions');
    case 'high':
      return i18n('chatconfig.effortHint.high', 'Deeper reasoning for complex questions');
    default:
      return i18n('chatconfig.effortHint.medium', 'A balance of speed and reasoning depth');
  }
}

function providerName(provider: ChatProviderOption): string {
  return provider.label && provider.label !== 'Default'
    ? provider.label
    : provider.model || provider.label || i18n('chatconfig.model', 'Model');
}

/* A short, capability-derived line under the model name — the picker should
   describe what the model does, not print the provider's technical model id.
   Absent capabilities mean "nothing is known", so the row stays single-line. */
function providerHint(provider: ChatProviderOption): string {
  const capabilities = provider.capabilities;
  if (!capabilities) return '';
  if (capabilities.isReasoning) {
    return capabilities.supportsInstant
      ? i18n('chatconfig.modelHint.reasoningInstant', 'Reasons, or answers instantly')
      : i18n('chatconfig.modelHint.reasoning', 'Thinks before answering');
  }
  if (capabilities.supportsEffort) {
    return i18n('chatconfig.modelHint.effort', 'Adjustable reasoning effort');
  }
  return i18n('chatconfig.modelHint.standard', 'Answers directly');
}

interface ModelPickerPanelProps {
  providers: ReadonlyArray<ChatProviderOption>;
  activeId: string;
  onPickModel: (id: string) => void;
}

export function ModelPickerPanel({ providers, activeId, onPickModel }: ModelPickerPanelProps) {
  const [query, setQuery] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const search = query.trim().toLocaleLowerCase();
  // Pin the current model on open. This is a derived view only; provider
  // configuration order and persisted IDs remain unchanged.
  const ordered = [
    ...providers.filter((provider) => provider.id === activeId),
    ...providers.filter((provider) => provider.id !== activeId),
  ];
  const matches = search
    ? ordered.filter((provider) =>
        [providerName(provider), provider.model, provider.providerId].some((value) =>
          value?.toLocaleLowerCase().includes(search),
        ),
      )
    : ordered;
  const initialId = providers.find((provider) => provider.id === activeId)?.id ?? providers[0]?.id;
  const tabStop =
    matches.find((provider) => provider.id === focusedId)?.id ??
    matches.find((provider) => provider.id === initialId)?.id ??
    matches[0]?.id;
  const title = i18n('chatconfig.models', 'Models');
  const searchLabel = i18n('chatconfig.searchModels', 'Search models');

  const navigateModels = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.nativeEvent.isComposing ||
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
    )
      return;
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const current = options.findIndex((option) => option === event.target);
    if (current < 0) return;
    event.preventDefault();
    const last = options.length - 1;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowDown'
            ? Math.min(last, current + 1)
            : Math.max(0, current - 1);
    options[next]?.focus();
  };

  return (
    <section className="chat-config-models">
      <GroupLabel as="h2">{title}</GroupLabel>
      <GroupCard className="chat-config-model-card">
        {providers.length > 3 ? (
          <div
            className="chat-config-search-row"
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter' && matches.length === 1) {
                event.preventDefault();
                onPickModel(matches[0].id);
              }
              if (event.key === 'ArrowDown' && matches.length) {
                event.preventDefault();
                const option =
                  event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="option"]');
                option?.focus();
              }
            }}
          >
            <PageSearchField
              className="chat-config-search"
              label={searchLabel}
              query={query}
              onQuery={(value) => {
                setQuery(value);
                setFocusedId(null);
              }}
            />
          </div>
        ) : null}
        <div
          className="chat-config-model-list"
          role="listbox"
          aria-label={title}
          onKeyDown={navigateModels}
        >
          {matches.map((provider) => {
            const name = providerName(provider);
            const hint = providerHint(provider);
            const selected = activeId === provider.id;
            return (
              <GroupRow
                key={provider.id}
                role="option"
                aria-selected={selected}
                aria-label={hint ? `${name}. ${hint}` : name}
                tabIndex={provider.id === tabStop ? 0 : -1}
                data-chat-config-focus={provider.id === initialId ? 'model' : undefined}
                onFocus={() => setFocusedId(provider.id)}
                onClick={() => onPickModel(provider.id)}
                className="chat-config-model-row"
                selected={selected}
                leading={
                  <ProviderMark
                    providerId={provider.providerId}
                    size={20}
                    isBuiltIn={provider.isBuiltIn}
                  />
                }
                title={name}
                description={hint || undefined}
                trailing={
                  <span className="chat-config-selection-mark" aria-hidden="true">
                    {selected ? (
                      <Icon name="check" size={18} className="ui-group-row-check" />
                    ) : null}
                  </span>
                }
              />
            );
          })}
        </div>
        {!matches.length ? (
          <div className="chat-config-empty" role="status">
            {providers.length
              ? i18n('chatconfig.noMatchingModels', 'No matching models.')
              : i18n('chatconfig.noModels', 'No models yet.')}
          </div>
        ) : null}
      </GroupCard>
    </section>
  );
}

const SPEED_OPTIONS: ResponseSpeed[] = ['standard', 'fast'];

export function ResponsePreferences({
  effort,
  speed,
  supportsEffort,
  supportsInstant,
  onEffortChange,
  onSpeedChange,
}: {
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  supportsEffort: boolean;
  supportsInstant: boolean;
  onEffortChange: (effort: ReasoningEffort) => void;
  onSpeedChange: (speed: ResponseSpeed) => void;
}) {
  const effortTitle = i18n('chatconfig.effort', 'Reasoning effort');
  const speedTitle = i18n('chatconfig.speed', 'Speed');
  const effortOptions = supportsInstant
    ? EFFORT_STOPS
    : EFFORT_STOPS.filter((value) => value !== 'instant');

  return (
    <section className="chat-config-preferences">
      <GroupLabel as="h2">
        {i18n('chatconfig.responsePreferences', 'Response preferences')}
      </GroupLabel>
      <GroupCard className="chat-config-preferences-card">
        {supportsEffort ? (
          <GroupRow
            className="chat-config-preference"
            title={effortTitle}
            control={
              <span data-chat-config-focus="effort" className="chat-config-preference-control">
                <QuietSegmented
                  ariaLabel={effortTitle}
                  value={effort}
                  items={effortOptions.map((value) => ({
                    value,
                    label: effortLabel(value),
                  }))}
                  onChange={onEffortChange}
                />
              </span>
            }
          />
        ) : null}
        <GroupRow
          className="chat-config-preference"
          title={speedTitle}
          control={
            <span className="chat-config-preference-control">
              <QuietSegmented
                ariaLabel={speedTitle}
                value={speed}
                items={SPEED_OPTIONS.map((value) => ({ value, label: speedLabel(value) }))}
                onChange={onSpeedChange}
              />
            </span>
          }
        />
      </GroupCard>
      <GroupHint>
        {supportsEffort
          ? effortHint(effort)
          : i18n('chatconfig.speedHint', 'Fast keeps the answer short')}
      </GroupHint>
    </section>
  );
}

export function ManageModelsButton({ onClick }: { onClick: () => void }) {
  return (
    <GroupCard className="chat-config-manage-card">
      <GroupRow
        className="chat-config-action-row"
        data-chat-config-focus="manage"
        leading={<Icon name="gear" size={18} />}
        title={i18n('chatconfig.manageModels', 'Manage models')}
        onClick={onClick}
      />
    </GroupCard>
  );
}
