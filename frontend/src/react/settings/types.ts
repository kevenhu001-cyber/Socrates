import type {
  ProviderConfig,
  ProviderConfigErrors,
  ProviderField,
} from '../../config/providerConfig.types';

export type SettingsProviderField = ProviderField;
export type SettingsProviderSnapshot = ProviderConfig & { isActive: boolean };
export type SettingsProviderErrors = ProviderConfigErrors;

export interface ProviderListProps {
  id: string;
  providers: SettingsProviderSnapshot[];
  providerErrors: SettingsProviderErrors;
  language: 'zh' | 'en';
  onFieldChange: (id: string, field: SettingsProviderField, value: string | boolean) => void;
  onKeyRef: (id: string, element: HTMLInputElement | null) => void;
  onLabelRef: (id: string, element: HTMLInputElement | null) => void;
  onSetActive: (id: string) => void;
  onRemove: (id: string) => void;
}
