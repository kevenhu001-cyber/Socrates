import { Field, FieldGroup, FieldLabel } from '../ui/v3/form';
import { Input as ShadcnInput } from '../ui/v3/input';
import { Button as UiButton } from '../ui/v3/button';
import { t } from '../../i18n/index';
import { SectionCard } from '../ui/page/SectionCard';
import type { SyntheticEvent } from 'react';

import type { EmbeddingProviderConfig } from './types';

interface EmbeddingProviderSectionProps {
  form: EmbeddingProviderConfig | null;
  apiKey: string;
  saving: boolean;
  onFormChange: (form: EmbeddingProviderConfig) => void;
  onApiKeyChange: (key: string) => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  onRemove: () => void;
}

interface EmbeddingProviderFormProps {
  form: EmbeddingProviderConfig;
  apiKey: string;
  saving: boolean;
  onFormChange: (form: EmbeddingProviderConfig) => void;
  onApiKeyChange: (key: string) => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  onRemove: () => void;
}

function EmbeddingProviderForm({
  form,
  apiKey,
  saving,
  onFormChange,
  onApiKeyChange,
  onSubmit,
  onRemove,
}: EmbeddingProviderFormProps) {
  return (
    <form onSubmit={onSubmit}>
      <FieldGroup className="admin-config-fields">
        <Field>
          <FieldLabel htmlFor="admin-embeddingprovidersection-1">{t('provider.label')}</FieldLabel>
          <ShadcnInput
            id="admin-embeddingprovidersection-1"
            type="text"
            value={form.label}
            onChange={(event) => onFormChange({ ...form, label: event.target.value })}
            maxLength={200}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-embeddingprovidersection-2">
            {t('admin.compatibleUrl')}
          </FieldLabel>
          <ShadcnInput
            id="admin-embeddingprovidersection-2"
            type="url"
            value={form.url}
            onChange={(event) => onFormChange({ ...form, url: event.target.value })}
            placeholder="https://api.openai.com/v1"
            maxLength={2048}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-embeddingprovidersection-3">{t('provider.model')}</FieldLabel>
          <ShadcnInput
            id="admin-embeddingprovidersection-3"
            type="text"
            value={form.model}
            onChange={(event) => onFormChange({ ...form, model: event.target.value })}
            placeholder="text-embedding-3-small"
            maxLength={200}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-embeddingprovidersection-4">
            {t('admin.dimensions')}
          </FieldLabel>
          <ShadcnInput
            id="admin-embeddingprovidersection-4"
            type="number"
            value={form.dimensions}
            onChange={(event) =>
              onFormChange({
                ...form,
                dimensions: Number.parseInt(event.target.value, 10) || 1536,
              })
            }
            min={64}
            max={4096}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="admin-embeddingprovidersection-5">
            {t('provider.key')}
            {form.hasKey && (
              <span className="admin-key-present">
                ({t('admin.configured')}
                {form.keyHint ? `: ${form.keyHint}…` : ''})
              </span>
            )}
          </FieldLabel>
          <ShadcnInput
            id="admin-embeddingprovidersection-5"
            type="password"
            value={apiKey}
            onChange={(event) => onApiKeyChange(event.target.value)}
            placeholder={form.hasKey ? t('admin.keepKey') : t('admin.pasteKey')}
            autoComplete="off"
          />
        </Field>
        <div className="admin-actions">
          <UiButton variant="default" type="submit" className="admin-save" disabled={saving}>
            {saving ? t('common.saving') : t('admin.saveEmbedding')}
          </UiButton>
          {form.id && (
            <UiButton
              variant="destructive"
              type="button"
              className="admin-remove"
              onClick={onRemove}
              disabled={saving}
            >
              {t('tag.remove')}
            </UiButton>
          )}
        </div>
      </FieldGroup>
    </form>
  );
}

export function EmbeddingProviderSection({
  form,
  apiKey,
  saving,
  onFormChange,
  onApiKeyChange,
  onSubmit,
  onRemove,
}: EmbeddingProviderSectionProps) {
  return (
    <SectionCard
      className="admin-section"
      title={t('admin.embeddingTitle')}
      description={t('admin.embeddingDescription')}
    >
      {!form ? (
        <UiButton
          variant="default"
          type="button"
          className="admin-save"
          onClick={() =>
            onFormChange({
              id: '',
              label: 'Embedding',
              url: '',
              model: '',
              keyHint: null,
              dimensions: 1536,
              isActive: true,
              hasKey: false,
            })
          }
        >
          {t('admin.configureEmbedding')}
        </UiButton>
      ) : (
        <EmbeddingProviderForm
          form={form}
          apiKey={apiKey}
          saving={saving}
          onFormChange={onFormChange}
          onApiKeyChange={onApiKeyChange}
          onSubmit={onSubmit}
          onRemove={onRemove}
        />
      )}
    </SectionCard>
  );
}
