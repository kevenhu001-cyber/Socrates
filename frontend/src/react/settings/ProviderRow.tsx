import { Icon } from '../icons/Icon';
import { Checkbox } from '../ui/v3/checkbox';
import { Input as ShadcnInput } from '../ui/v3/input';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { Button } from '../ui/v3/button';
import { Field, FieldGroup, FieldLabel } from '../ui/v3/form';
import { i18n } from '../../ui/legacyI18n.ts';
import { ProviderTextField } from './ProviderTextField';
import { PreferenceSelect } from './PreferenceSelect';
import { getProviderPreset } from '@socrates/contracts';
import { ProviderMark } from '../providers/ProviderMark';
import { isProviderSelectable } from '../../config/providerConfig.service';
import { INSTANT_ENCODING_OPTIONS } from '../../config/providerConfig.types.ts';
import type { ProviderListProps, SettingsProviderErrors, SettingsProviderSnapshot } from './types';

interface ProviderRowProps {
  provider: SettingsProviderSnapshot;
  errors: SettingsProviderErrors[string];
  language: 'zh' | 'en';
  onFieldChange: ProviderListProps['onFieldChange'];
  onKeyRef: ProviderListProps['onKeyRef'];
  onLabelRef: ProviderListProps['onLabelRef'];
  onRemove: ProviderListProps['onRemove'];
}

type ProviderPreset = ReturnType<typeof getProviderPreset>;

function ProviderActiveButton({ active, id }: Readonly<{ active: boolean; id: string }>) {
  const label = active
    ? i18n('settings.activeModel', 'Active model')
    : i18n('settings.setActiveModel', 'Set as active');
  return (
    <RadioGroup.Item className="provider-active-btn shrink-0" value={id}>
      {label}
    </RadioGroup.Item>
  );
}

function providerKeyPlaceholder(provider: SettingsProviderSnapshot): string {
  return provider.hasKey && !provider.id.startsWith('new-')
    ? '••••••••'
    : i18n('provider.placeholderKey', 'sk-...');
}

function keyStatusLabel(hasKey: boolean, language: 'zh' | 'en'): string {
  if (hasKey) return language === 'zh' ? '已保存密钥' : 'Key saved';
  return language === 'zh' ? '未配置密钥' : 'Key not configured';
}

function providerTitle(provider: SettingsProviderSnapshot, preset: ProviderPreset): string {
  return provider.label || preset?.label || i18n('provider.label', 'Display name');
}

function ProviderHead({
  provider,
  preset,
  language,
}: Readonly<{
  provider: SettingsProviderSnapshot;
  preset: ProviderPreset;
  language: 'zh' | 'en';
}>) {
  return (
    <div className="provider-row-head">
      <span className="settings-model-mark">
        <ProviderMark providerId={provider.providerId} size={22} />
      </span>
      <div className="provider-row-copy">
        <strong>{providerTitle(provider, preset)}</strong>
        <span className="provider-row-meta">
          {preset && provider.label !== preset.label ? <>{preset.label} · </> : null}
          {preset ? (
            <span className="provider-row-status" data-state={provider.hasKey ? 'ready' : 'empty'}>
              <span className="provider-status-dot" aria-hidden="true" />
              {keyStatusLabel(provider.hasKey, language)}
            </span>
          ) : null}
        </span>
      </div>
      {isProviderSelectable(provider) ? (
        <ProviderActiveButton active={provider.isActive} id={provider.id} />
      ) : null}
    </div>
  );
}

/* The per-provider statement of how this endpoint encodes "no thinking".
 * "Automatic" leaves the decision to the server's capability registry; the
 * other values are the four encodings the server accepts. */
function ProviderAdvancedFields({
  provider,
  language,
  onFieldChange,
}: Readonly<{
  provider: SettingsProviderSnapshot;
  language: 'zh' | 'en';
  onFieldChange: ProviderListProps['onFieldChange'];
}>) {
  return (
    <details className="provider-advanced">
      <summary>
        {language === 'zh' ? '高级设置' : 'Advanced settings'}
        <Icon name="chevronDown" size={16} aria-hidden />
      </summary>
      <div className="provider-advanced-fields">
        <Field
          orientation="horizontal"
          className="provider-multimodal"
          title={i18n('provider.multimodalHint', 'Multimodal (vision-capable)')}
        >
          <Checkbox
            id={`provider-${provider.id}-vision`}
            data-field="vision"
            checked={provider.vision}
            onCheckedChange={(checked) => onFieldChange(provider.id, 'vision', checked)}
          />
          <FieldLabel htmlFor={`provider-${provider.id}-vision`}>
            {i18n('provider.multimodal', 'Multimodal (vision-capable)')}
          </FieldLabel>
        </Field>
        <PreferenceSelect
          id={`provider-${provider.id}-instant`}
          label={i18n('provider.instantEncoding', 'Instant encoding')}
          value={provider.instantEncoding ?? 'auto'}
          options={[
            { value: 'auto', label: i18n('provider.instantEncodingAuto', 'Automatic') },
            ...INSTANT_ENCODING_OPTIONS.map((encoding) => ({
              value: encoding,
              label: encoding,
            })),
          ]}
          onValueChange={(value) =>
            onFieldChange(provider.id, 'instantEncoding', value === 'auto' ? '' : value)
          }
        />
      </div>
    </details>
  );
}

function RemoveProviderButton({
  id,
  language,
  onRemove,
}: Readonly<{
  id: string;
  language: 'zh' | 'en';
  onRemove: ProviderListProps['onRemove'];
}>) {
  const removeLabel = language === 'zh' ? '移除' : 'Remove';
  return (
    <Button
      variant="ghost"
      type="button"
      className="provider-del settings-danger-text"
      title={removeLabel}
      aria-label={removeLabel}
      onClick={() => onRemove(id)}
    >
      <Icon name="trash" data-icon="inline-start" aria-hidden />
      {removeLabel}
    </Button>
  );
}

export function ProviderRow({
  provider,
  errors,
  language,
  onFieldChange,
  onKeyRef,
  onLabelRef,
  onRemove,
}: Readonly<ProviderRowProps>) {
  const preset = getProviderPreset(provider.providerId);
  return (
    <div className={`provider-row${provider.isActive ? ' is-active' : ''}`} data-id={provider.id}>
      <ProviderHead provider={provider} preset={preset} language={language} />
      {preset ? (
        <FieldGroup className="provider-fields">
          <ProviderTextField
            id={provider.id}
            field="label"
            label={i18n('provider.label', 'Display name')}
            placeholder={i18n('provider.placeholderLabel', 'Label')}
            value={provider.label}
            error={errors.label}
            inputRef={(element) => onLabelRef(provider.id, element)}
            onChange={(value) => onFieldChange(provider.id, 'label', value)}
          />
          <form style={{ display: 'contents' }} onSubmit={(event) => event.preventDefault()}>
            <ShadcnInput type="text" name="username" autoComplete="username" hidden />
            <ProviderTextField
              id={provider.id}
              field="key"
              label={i18n('provider.key', 'API key')}
              placeholder={providerKeyPlaceholder(provider)}
              defaultValue=""
              error={errors.key}
              type="password"
              autoComplete="new-password"
              inputRef={(element) => onKeyRef(provider.id, element)}
              onChange={(value) => onFieldChange(provider.id, 'key', value)}
            />
          </form>
          <ProviderTextField
            id={provider.id}
            field="model"
            label={i18n('provider.model', 'Model ID')}
            placeholder={i18n('provider.placeholderModel', 'Model ID')}
            value={provider.model}
            error={errors.model}
            onChange={(value) => onFieldChange(provider.id, 'model', value)}
          />
          <ProviderAdvancedFields
            provider={provider}
            language={language}
            onFieldChange={onFieldChange}
          />
        </FieldGroup>
      ) : (
        <p className="provider-empty">
          {i18n(
            'provider.legacyUnavailable',
            'This endpoint is no longer supported. Add a preset provider with a new key, or remove this old connection.',
          )}
        </p>
      )}
      <div className="provider-row-actions">
        <RemoveProviderButton id={provider.id} language={language} onRemove={onRemove} />
      </div>
    </div>
  );
}
