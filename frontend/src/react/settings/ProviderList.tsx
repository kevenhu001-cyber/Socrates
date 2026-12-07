import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { i18n } from '../../ui/legacyI18n.ts';
import { ProviderRow } from './ProviderRow';
import { ProviderMark } from '../providers/ProviderMark';
import type { ProviderListProps, SettingsProviderSnapshot } from './types';

import type { ProviderSearchRequest } from './settingsProviderSearch';

function providerCardState(failed: boolean, active: boolean): 'error' | 'active' | 'idle' {
  if (failed) return 'error';
  return active ? 'active' : 'idle';
}

/* The card's status line states the one thing the row cannot show twice:
 * whether this endpoint needs attention, is in use, or merely has a key. */
function providerStatusLabel({
  failed,
  active,
  hasKey,
  language,
}: Readonly<{
  failed: boolean;
  active: boolean;
  hasKey: boolean;
  language: 'zh' | 'en';
}>): string {
  const zh = language === 'zh';
  if (failed) return zh ? '需要修正' : 'Needs attention';
  if (active) return i18n('settings.activeModel', 'Active model');
  if (hasKey) return zh ? '已保存密钥' : 'Key saved';
  return zh ? '未配置密钥' : 'Key not configured';
}

function ProviderCard({
  provider,
  active,
  failed,
  detailId,
  language,
  onOpen,
}: Readonly<{
  provider: SettingsProviderSnapshot;
  active: boolean;
  failed: boolean;
  detailId: string;
  language: 'zh' | 'en';
  onOpen: (providerId: string, trigger: HTMLButtonElement) => void;
}>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="surface"
      className="provider-card"
      data-provider-id={provider.id}
      aria-controls={detailId}
      onClick={(event) => onOpen(provider.id, event.currentTarget)}
    >
      <span className="provider-card-mark">
        <ProviderMark providerId={provider.providerId} size={24} />
      </span>
      <span className="provider-card-copy">
        <span className="provider-card-name">
          {provider.label || provider.model || i18n('provider.label', 'Display name')}
        </span>
        <span className="provider-card-model">
          {provider.model || i18n('provider.model', 'Model ID')}
        </span>
        <span className="provider-card-status" data-state={providerCardState(failed, active)}>
          <span className="provider-status-dot" aria-hidden="true" />
          {providerStatusLabel({ failed, active, hasKey: provider.hasKey, language })}
        </span>
      </span>
      <Icon name="chevronRight" size={16} className="provider-card-chevron" />
    </Button>
  );
}

export function ProviderList({
  id,
  providers,
  providerErrors,
  language,
  onFieldChange,
  onKeyRef,
  onLabelRef,
  onSetActive,
  onRemove,
  addProvider,
  providerRequest,
  validationAttempt,
}: Readonly<
  ProviderListProps & {
    addProvider?: ReactNode;
    validationAttempt?: readonly string[] | null;
    providerRequest?: ProviderSearchRequest | null;
  }
>) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const previousIds = useRef(new Set(providers.map((provider) => provider.id)));
  const opener = useRef<HTMLButtonElement | null>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const restoringList = useRef(false);
  const focusingEditor = useRef(false);
  const handledAttempt = useRef<readonly string[] | null>(null);
  const detailId = `${id}-detail`;
  const customProviders = providers.filter((provider) => !provider.isBuiltIn);
  const activeId = providers.find((provider) => provider.isActive)?.id;
  const editing = customProviders.some((provider) => provider.id === selectedId);

  useLayoutEffect(() => {
    const ids = new Set(providers.map((provider) => provider.id));
    const drafts = providers.filter(
      (provider) => provider.id.startsWith('new-') && !previousIds.current.has(provider.id),
    );
    const addedDraft = drafts[drafts.length - 1];
    previousIds.current = ids;
    if (addedDraft) opener.current = null;
    setSelectedId((current) => addedDraft?.id ?? (current && ids.has(current) ? current : null));
  }, [providers]);

  useLayoutEffect(() => {
    if (editing && focusingEditor.current) {
      focusingEditor.current = false;
      backButton.current?.focus();
    } else if (!editing && restoringList.current) {
      restoringList.current = false;
      const focusedRow = opener.current?.isConnected
        ? opener.current
        : list.current?.querySelector('button');
      focusedRow?.focus();
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (!providerRequest) return;
    focusingEditor.current = false;
    restoringList.current = false;
    const target = providerRequest.target;
    if (target.kind !== 'saved') {
      setSelectedId(null);
      return;
    }
    setSelectedId(target.id);
    const frame = requestAnimationFrame(() =>
      detail.current
        ?.querySelector<HTMLInputElement>('.provider-editor:not([hidden]) [data-field="key"]')
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [providerRequest]);

  useLayoutEffect(() => {
    if (!validationAttempt?.length || validationAttempt === handledAttempt.current) return;
    // Stay in the current editor when it also needs correction; otherwise
    // reveal the first invalid provider before asking the browser to focus it.
    const target =
      selectedId && validationAttempt.includes(selectedId) ? selectedId : validationAttempt[0];
    if (selectedId !== target) {
      focusingEditor.current = false;
      restoringList.current = false;
      setSelectedId(target);
      return;
    }
    handledAttempt.current = validationAttempt;
    opener.current =
      list.current?.querySelector<HTMLButtonElement>(
        `[data-provider-id="${CSS.escape(target)}"]`,
      ) ?? null;
    detail.current
      ?.querySelector<HTMLInputElement>('.provider-editor:not([hidden]) input[aria-invalid="true"]')
      ?.focus();
  }, [validationAttempt, selectedId]);

  const selectProvider = (id: string, trigger: HTMLButtonElement) => {
    opener.current = trigger;
    focusingEditor.current = true;
    setSelectedId(id);
  };

  return (
    <div className="provider-list provider-workbench" id={id}>
      <nav
        ref={list}
        className="provider-workbench-nav"
        aria-label={language === 'zh' ? '模型服务商' : 'Model providers'}
        hidden={editing}
      >
        {customProviders.length ? (
          <div className="provider-card-grid">
            {customProviders.map((provider) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                active={provider.id === activeId}
                failed={Object.keys(providerErrors[provider.id] || {}).length > 0}
                detailId={detailId}
                language={language}
                onOpen={selectProvider}
              />
            ))}
          </div>
        ) : (
          <p className="provider-empty">
            {i18n('settings.noCustomProviders', 'No personal providers yet.')}
          </p>
        )}
        {addProvider}
      </nav>
      <div ref={detail} id={detailId} className="provider-workbench-detail" hidden={!editing}>
        <Button
          ref={backButton}
          variant="ghost"
          className="provider-editor-back"
          onClick={() => {
            restoringList.current = true;
            setSelectedId(null);
          }}
        >
          <Icon name="chevronLeft" size={16} />
          {language === 'zh' ? '返回服务商列表' : 'Back to providers'}
        </Button>
        <RadioGroup
          direction="col"
          aria-label={i18n('settings.models', 'Models')}
          value={activeId}
          onChange={(next) => {
            if (typeof next === 'string') onSetActive(next);
          }}
        >
          {customProviders.map((provider) => (
            <div key={provider.id} className="provider-editor" hidden={selectedId !== provider.id}>
              <ProviderRow
                provider={provider}
                errors={providerErrors[provider.id] || {}}
                language={language}
                onFieldChange={onFieldChange}
                onKeyRef={onKeyRef}
                onLabelRef={onLabelRef}
                onRemove={onRemove}
              />
            </div>
          ))}
        </RadioGroup>
      </div>
    </div>
  );
}
