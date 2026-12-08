import { getProviderPreset } from '@socrates/contracts';
import type { ReactNode } from 'react';
import { isProviderSelectable } from '../../config/providerConfig.service';
import { INSTANT_ENCODING_OPTIONS } from '../../config/providerConfig.types';
import { i18n } from '../../ui/legacyI18n.ts';
import { Icon } from '../icons/Icon';
import { ProviderMark } from '../providers/ProviderMark';
import { Button } from '../ui/v3/button';
import { Checkbox } from '../ui/v3/checkbox';
import { Field, FieldGroup, FieldLabel } from '../ui/v3/form';
import { Input } from '../ui/v3/input';
import { PreferenceSelect } from './PreferenceSelect';
import { ProviderTextField } from './ProviderTextField';
import type { SettingsLabel } from './settings.types';
import type {
  SettingsProviderErrors,
  SettingsProviderField,
  SettingsProviderSnapshot,
} from './types';

interface ProviderRowProps {
  provider: SettingsProviderSnapshot;
  errors: SettingsProviderErrors[string];
  label: SettingsLabel;
  onFieldChange: (id: string, field: SettingsProviderField, value: string | boolean) => void;
  onKeyRef: (id: string, element: HTMLInputElement | null) => void;
  onSetActive: (id: string) => void;
  onRemove: (id: string) => void;
  saveAction?: ReactNode;
}

function ProviderAdvancedFields({
  provider,
  label,
  onFieldChange,
}: Readonly<Pick<ProviderRowProps, 'provider' | 'label' | 'onFieldChange'>>) {
  const visionId = `provider-${provider.id}-vision`;
  return (
    <details className="provider-advanced">
      <summary>
        {label('高级设置', 'Advanced settings')}
        <Icon name="chevronDown" size={16} aria-hidden />
      </summary>
      <div className="provider-advanced-fields">
        <Field
          orientation="horizontal"
          title={i18n('provider.multimodalHint', 'Multimodal (vision-capable)')}
        >
          <Checkbox
            id={visionId}
            data-field="vision"
            checked={provider.vision}
            onCheckedChange={(checked) => onFieldChange(provider.id, 'vision', checked)}
          />
          <FieldLabel htmlFor={visionId}>
            {i18n('provider.multimodal', 'Multimodal (vision-capable)')}
          </FieldLabel>
        </Field>
        <PreferenceSelect
          id={`provider-${provider.id}-instant`}
          label={i18n('provider.instantEncoding', 'Instant encoding')}
          value={provider.instantEncoding ?? 'auto'}
          options={[
            { value: 'auto', label: i18n('provider.instantEncodingAuto', 'Automatic') },
            ...INSTANT_ENCODING_OPTIONS.map((encoding) => ({ value: encoding, label: encoding })),
          ]}
          onValueChange={(value) =>
            onFieldChange(provider.id, 'instantEncoding', value === 'auto' ? '' : value)
          }
        />
      </div>
    </details>
  );
}

export function ProviderRow({
  provider,
  errors,
  label,
  onFieldChange,
  onKeyRef,
  onSetActive,
  onRemove,
  saveAction,
}: Readonly<ProviderRowProps>) {
  const { id, providerId, hasKey, isActive, model } = provider;
  const preset = getProviderPreset(providerId);
  const title = provider.label || preset?.label || model || label('模型服务商', 'Model provider');
  return (
    <div className={`provider-row${isActive ? ' is-active' : ''}`} data-id={id}>
      <header className="provider-row-head">
        <ProviderMark providerId={providerId} size={26} />
        <div className="provider-screen-heading">
          <h2>{title}</h2>
          {preset && preset.label !== title ? <p>{preset.label}</p> : null}
        </div>
        {isProviderSelectable(provider) ? (
          <Button
            variant={isActive ? 'ghost' : 'outline'}
            size="sm"
            className="provider-active-btn"
            aria-pressed={isActive}
            onClick={() => {
              if (!isActive) onSetActive(id);
            }}
          >
            {isActive ? <Icon name="check" size={16} aria-hidden /> : null}
            {isActive
              ? i18n('settings.activeModel', 'Active model')
              : i18n('settings.setActiveModel', 'Set as active')}
          </Button>
        ) : null}
      </header>
      {preset ? (
        <>
          <FieldGroup className="provider-fields">
            <form onSubmit={(event) => event.preventDefault()}>
              <Input type="text" name="username" autoComplete="username" hidden />
              <ProviderTextField
                id={id}
                field="key"
                label={i18n('provider.key', 'API key')}
                placeholder={hasKey ? '••••••••' : i18n('provider.placeholderKey', 'sk-...')}
                defaultValue=""
                error={errors.key}
                description={
                  hasKey
                    ? label('留空可保留已保存的密钥。', 'Leave blank to keep your saved key.')
                    : undefined
                }
                type="password"
                autoComplete="new-password"
                inputRef={(element) => onKeyRef(id, element)}
                onChange={(value) => onFieldChange(id, 'key', value)}
              />
            </form>
            <ProviderTextField
              id={id}
              field="model"
              label={i18n('provider.model', 'Model ID')}
              placeholder={i18n('provider.placeholderModel', 'Model ID')}
              value={model}
              error={errors.model}
              onChange={(value) => onFieldChange(id, 'model', value)}
            />
            <ProviderTextField
              id={id}
              field="label"
              label={i18n('provider.label', 'Display name')}
              placeholder={preset.label}
              value={provider.label}
              error={errors.label}
              onChange={(value) => onFieldChange(id, 'label', value)}
            />
          </FieldGroup>
          <ProviderAdvancedFields provider={provider} label={label} onFieldChange={onFieldChange} />
        </>
      ) : (
        <p className="provider-empty">
          {i18n(
            'provider.legacyUnavailable',
            'This endpoint is no longer supported. Add a preset provider with a new key, or remove this old connection.',
          )}
        </p>
      )}
      <div className="provider-row-actions">
        <Button
          variant="ghost"
          size="sm"
          className="provider-del settings-danger-text"
          onClick={() => onRemove(id)}
        >
          {label('移除', 'Remove')}
        </Button>
        {saveAction}
      </div>
    </div>
  );
}
