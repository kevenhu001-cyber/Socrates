import { Field, FieldGroup, FieldLabel } from '../ui/v3/form';
import { Input as ShadcnInput } from '../ui/v3/input';
import { Checkbox } from '../ui/v3/checkbox';
import { Button as UiButton } from '../ui/v3/button';
import { t } from '../../i18n/index';
import { SectionCard } from '../ui/page/SectionCard';
import type { SyntheticEvent } from 'react';

import type { SystemModelConfig } from './types';

interface SystemModelSectionProps {
  form: SystemModelConfig | null;
  apiKey: string;
  saving: boolean;
  onFormChange: (form: SystemModelConfig) => void;
  onApiKeyChange: (key: string) => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
}

export function SystemModelSection({
  form,
  apiKey,
  saving,
  onFormChange,
  onApiKeyChange,
  onSubmit,
}: SystemModelSectionProps) {
  return (
    <SectionCard
      className="admin-section"
      title={t('admin.systemTitle')}
      description={t('admin.systemDescription')}
    >
      {form ? (
        <form onSubmit={onSubmit}>
          <FieldGroup className="admin-config-fields">
            <Field>
              <FieldLabel htmlFor="admin-systemmodelsection-1">{t('provider.label')}</FieldLabel>
              <ShadcnInput
                id="admin-systemmodelsection-1"
                type="text"
                value={form.label}
                onChange={(event) => onFormChange({ ...form, label: event.target.value })}
                maxLength={200}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="admin-systemmodelsection-2">
                {t('admin.compatibleUrl')}
              </FieldLabel>
              <ShadcnInput
                id="admin-systemmodelsection-2"
                type="url"
                value={form.url}
                onChange={(event) => onFormChange({ ...form, url: event.target.value })}
                placeholder="https://api.minimax.io/v1"
                maxLength={2048}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="admin-systemmodelsection-3">{t('provider.model')}</FieldLabel>
              <ShadcnInput
                id="admin-systemmodelsection-3"
                type="text"
                value={form.model}
                onChange={(event) => onFormChange({ ...form, model: event.target.value })}
                placeholder="MiniMax-M3"
                maxLength={200}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="admin-systemmodelsection-4">
                {t('provider.key')}
                {form.hasKey && (
                  <span className="admin-key-present">
                    ({t('admin.configured')}
                    {form.keyHint ? `: ${form.keyHint}…` : ''})
                  </span>
                )}
              </FieldLabel>
              <ShadcnInput
                id="admin-systemmodelsection-4"
                type="password"
                value={apiKey}
                onChange={(event) => onApiKeyChange(event.target.value)}
                placeholder={form.hasKey ? t('admin.keepKey') : t('admin.pasteKey')}
                autoComplete="off"
                required={!form.id}
              />
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id="admin-system-multimodal"
                checked={form.isMultimodal}
                onCheckedChange={(checked) => onFormChange({ ...form, isMultimodal: checked })}
              />
              <FieldLabel htmlFor="admin-system-multimodal">{t('admin.acceptsImages')}</FieldLabel>
            </Field>
            <UiButton variant="default" type="submit" className="admin-save" disabled={saving}>
              {saving ? t('common.saving') : t('admin.saveSystem')}
            </UiButton>
          </FieldGroup>
        </form>
      ) : (
        <div>
          <p className="admin-empty">{t('admin.systemEmpty')}</p>
          <UiButton
            variant="default"
            type="button"
            className="admin-save"
            onClick={() =>
              onFormChange({
                id: '',
                label: 'Beagle',
                url: '',
                model: '',
                keyHint: null,
                isActive: true,
                isMultimodal: false,
                hasKey: false,
              })
            }
          >
            {t('admin.configureSystem')}
          </UiButton>
        </div>
      )}
    </SectionCard>
  );
}
