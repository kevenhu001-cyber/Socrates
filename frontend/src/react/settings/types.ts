import type {
  ProviderConfig,
  ProviderConfigErrors,
  ProviderField,
} from '../../config/providerConfig.types';

export type SettingsProviderField = ProviderField;
export type SettingsProviderSnapshot = ProviderConfig & { isActive: boolean };
export type SettingsProviderErrors = ProviderConfigErrors;
