import { useLayoutEffect, useRef, useState } from 'react';
import { getProviderPreset, type ProviderPresetId } from '@socrates/contracts';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import type { ProviderConfig } from '../../config/providerConfig.types';
import { Icon } from '../icons/Icon';
import { ModelMark, ProviderMark } from '../providers/ProviderMark';
import { copyText } from '../ui/clipboard';
import { GroupRow } from '../ui/page/GroupRow';
import { PageIconButton } from '../ui/page/PageIconAction';
import { Button } from '../ui/v3/button';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import {
  ClearProviderSettings,
  ImageVoiceSettingsSection,
  SettingsModelActions,
} from './ModelsPreferenceSections';
import { ProviderCatalogue } from './ProviderCatalogue';
import { ProviderList } from './ProviderList';
import { ProviderRow } from './ProviderRow';
import { SettingsSection } from './SettingsSection';
import type { SettingsLabel, SaveSettingsPreference } from './settings.types';
import type { ProviderSearchRequest } from './settingsProviderSearch';
import { useProviderListState } from './useProviderListState';

function ActiveModelSummary({
  active,
  label,
}: Readonly<{ active: ProviderConfig; label: SettingsLabel }>) {
  const name =
    active.label && active.label !== 'Default' ? active.label : active.model || active.label;
  const providerName = active.isBuiltIn
    ? label('内置模型', 'Built-in')
    : getProviderPreset(active.providerId)?.label || label('未识别服务商', 'Unknown provider');
  const caps = active.capabilities;
  const summary = [
    providerName,
    caps?.supportsEffort && label('思考强度', 'Adjustable effort'),
    caps?.supportsInstant && label('即时回答', 'Instant'),
    caps?.isReasoning && label('推理', 'Reasoning'),
    active.vision && label('视觉', 'Vision'),
  ]
    .filter(Boolean)
    .join(' · ');
  const { copy, state } = useCopyFeedback(() => copyText(active.model), active.model);
  const copyLabel =
    state === 'copied'
      ? label('已复制', 'Copied')
      : state === 'failed'
        ? label('复制失败', 'Copy failed')
        : label('复制模型 ID', 'Copy model ID');

  return (
    <div className="settings-model-hero">
      <ModelMark model={active.model} label={active.label} size={24} isBuiltIn={active.isBuiltIn} />
      <div className="settings-model-summary">
        <strong>{name}</strong>
        <p>{summary}</p>
        {active.model && active.model !== name && (
          <code aria-label={label('模型 ID', 'Model ID')}>{active.model}</code>
        )}
      </div>
      {active.model ? (
        <PageIconButton aria-label={copyLabel} title={copyLabel} onClick={() => void copy()}>
          <Icon name={state === 'copied' ? 'check' : 'copy'} size={16} aria-hidden />
        </PageIconButton>
      ) : null}
      <output aria-live="polite" className="sr-only">
        {state !== 'idle' ? copyLabel : null}
      </output>
    </div>
  );
}

type ModelsView =
  | { kind: 'overview'; returnTo?: string | null }
  | { kind: 'catalogue'; preset?: ProviderPresetId }
  | { kind: 'editor'; id: string; focus: 'back' | 'key' | 'error' };

interface ModelsSettingsPaneProps {
  providerRequest?: ProviderSearchRequest | null;
  hidden: boolean;
  label: SettingsLabel;
  savePreference: SaveSettingsPreference;
}

export function ModelsSettingsPane({
  hidden,
  label,
  savePreference,
  providerRequest,
}: Readonly<ModelsSettingsPaneProps>) {
  const { providers, activeId, errors, saving } = useProviderConfigStore((state) => state);
  const providerState = useProviderListState();
  const [view, setView] = useState<ModelsView>({ kind: 'overview' });
  const providerList = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const focusedView = useRef<ModelsView | null>(null);
  const builtIn = providers.find((provider) => provider.isBuiltIn);
  const active = activeId ? providers.find((provider) => provider.id === activeId) : builtIn;
  const personal = providers
    .filter((provider) => !provider.isBuiltIn)
    .map((provider) => ({ ...provider, isActive: provider.id === activeId }));
  const selected =
    view.kind === 'editor' ? personal.find((provider) => provider.id === view.id) : undefined;
  const showOverview = view.kind === 'overview' || (view.kind === 'editor' && !selected);
  const hasSavableProviders = personal.some((provider) => provider.providerId);
  const { validationAttempt } = providerState;

  useLayoutEffect(() => {
    const target = providerRequest?.target;
    if (!target) return;
    setView(
      target.kind === 'saved'
        ? { kind: 'editor', id: target.id, focus: 'key' }
        : { kind: 'catalogue', preset: target.kind === 'preset' ? target.id : undefined },
    );
  }, [providerRequest]);

  useLayoutEffect(() => {
    if (!validationAttempt?.length) return;
    setView((current) => ({
      kind: 'editor',
      id:
        current.kind === 'editor' && validationAttempt.includes(current.id)
          ? current.id
          : validationAttempt[0],
      focus: 'error',
    }));
  }, [validationAttempt]);

  useLayoutEffect(() => {
    if (view.kind === 'editor' && !selected) {
      setView({ kind: 'overview', returnTo: activeId });
      return;
    }
    if (hidden || focusedView.current === view) return;
    focusedView.current = view;
    if (view.kind === 'overview' && view.returnTo !== undefined) {
      const row = view.returnTo
        ? providerList.current?.querySelector<HTMLButtonElement>(
            `[data-provider-id="${CSS.escape(view.returnTo)}"]`,
          )
        : null;
      (row ?? addButton.current)?.focus();
    }
    if (view.kind === 'editor') {
      const target =
        view.focus === 'back'
          ? null
          : editor.current?.querySelector<HTMLInputElement>(
              view.focus === 'error' ? 'input[aria-invalid="true"]' : '[data-field="key"]',
            );
      (target ?? backButton.current)?.focus();
    }
  }, [activeId, hidden, selected, view]);

  return (
    <div className="settings-pane settings-pane--models" hidden={hidden}>
      <div id="providerList" className="provider-workbench">
        <div className="provider-workbench-nav" hidden={!showOverview}>
          {active ? (
            <SettingsSection title={label('当前模型', 'Active model')}>
              <ActiveModelSummary active={active} label={label} />
              {builtIn && builtIn.id !== active.id ? (
                <GroupRow
                  title={label('切换到内置模型', 'Switch to built-in model')}
                  leading={<ProviderMark providerId={builtIn.providerId} size={20} isBuiltIn />}
                  onClick={() => providerState.onSetActive(builtIn.id)}
                />
              ) : null}
            </SettingsSection>
          ) : null}
          <SettingsSection
            title={label('模型服务商', 'Model providers')}
            className="settings-model-providers"
            actions={
              <Button
                ref={addButton}
                id="addProviderBtn"
                className="provider-add-button"
                size="sm"
                disabled={saving}
                onClick={() => setView({ kind: 'catalogue' })}
              >
                <Icon name="plus" size={16} aria-hidden />
                {label('添加服务商', 'Add provider')}
              </Button>
            }
          >
            <ProviderList
              listRef={providerList}
              providers={personal}
              errors={errors}
              label={label}
              onOpen={(id) => setView({ kind: 'editor', id, focus: 'back' })}
            />
            {showOverview && hasSavableProviders ? (
              <div className="provider-overview-actions">
                <SettingsModelActions
                  label={label}
                  saving={saving}
                  onSave={providerState.saveProviders}
                />
              </div>
            ) : null}
          </SettingsSection>
          <ImageVoiceSettingsSection label={label} savePreference={savePreference} />
          {personal.length ? (
            <SettingsSection>
              <ClearProviderSettings label={label} disabled={saving} />
            </SettingsSection>
          ) : null}
        </div>

        {view.kind === 'catalogue' ? (
          <ProviderCatalogue
            entry={view}
            label={label}
            onPick={(id) => {
              const added = providerState.addProvider(id);
              if (added) setView({ kind: 'editor', id: added, focus: 'key' });
            }}
            onClose={() => setView({ kind: 'overview', returnTo: null })}
          />
        ) : null}

        <div className="provider-workbench-detail" hidden={!selected}>
          <Button
            ref={backButton}
            className="provider-editor-back"
            variant="ghost"
            onClick={() => setView({ kind: 'overview', returnTo: selected?.id })}
          >
            <Icon name="chevronLeft" size={16} aria-hidden />
            {label('返回服务商列表', 'Back to providers')}
          </Button>
          {/* Keep mounted password inputs through navigation; credentials never enter React or the snapshot. */}
          {personal.map((provider) => (
            <div
              key={provider.id}
              className="provider-editor"
              hidden={selected?.id !== provider.id}
              ref={selected?.id === provider.id ? editor : undefined}
            >
              <ProviderRow
                provider={provider}
                errors={errors[provider.id] ?? {}}
                label={label}
                onFieldChange={providerState.onFieldChange}
                onKeyRef={providerState.onKeyRef}
                onSetActive={providerState.onSetActive}
                onRemove={providerState.onRemove}
                saveAction={
                  selected?.id === provider.id && provider.providerId ? (
                    <SettingsModelActions
                      label={label}
                      saving={saving}
                      onSave={providerState.saveProviders}
                      primary
                    />
                  ) : undefined
                }
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
