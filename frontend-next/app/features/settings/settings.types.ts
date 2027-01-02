/* Wire types for the Settings surface. The shapes mirror the real /api/v2
 * responses rather than a client-side model, so a server field rename shows
 * up as a type error instead of silently rendering an empty row. */

export type SettingsSectionId =
  | 'general'
  | 'display'
  | 'notifications'
  | 'personalization'
  | 'models'
  | 'account'
  | 'data'
  | 'permissions';

export const SETTINGS_SECTIONS: readonly SettingsSectionId[] = [
  'general',
  'display',
  'notifications',
  'personalization',
  'models',
  'account',
  'data',
  'permissions',
];

export function isSettingsSection(value: string | undefined): value is SettingsSectionId {
  return value !== undefined && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

export type AccountTheme = 'system' | 'light' | 'dark';
export type AccountLanguage = 'zh' | 'en';
export type VoiceLanguage = 'auto' | 'zh-CN' | 'en-US';
export type DefaultEffort = 'auto' | 'fast' | 'balanced' | 'deep';
export type ImageSize = '1024x1024' | '1536x1024' | '1024x1536';

export interface AccountPreferences {
  theme?: AccountTheme | string;
  language?: AccountLanguage | string;
  notifications?: boolean;
  imageModel?: string;
  voiceLanguage?: VoiceLanguage | string;
  defaultEffort?: DefaultEffort | string;
  chatTemperature?: number;
  maxOutputTokens?: number;
  imageSize?: ImageSize | string;
  /** Payment metadata and other future server-owned keys travel through here. */
  [key: string]: unknown;
}

export interface AccountUser {
  id: string;
  email: string;
  displayName: string | null;
  tier: string | null;
  plan: string | null;
  isGuest: boolean;
  verifiedAt: string | null;
  createdAt: string | null;
  customInstructions: string | null;
  preferences: AccountPreferences;
  defaultModel: string | null;
  timeZone?: string | null;
}

export interface AccountResponse {
  user: AccountUser;
}

export interface PreferencesResponse {
  preferences: AccountPreferences;
}

export interface PreferencesPatch {
  theme?: AccountTheme;
  language?: AccountLanguage;
  notifications?: boolean;
  imageModel?: string;
  voiceLanguage?: VoiceLanguage;
  defaultEffort?: DefaultEffort;
  chatTemperature?: number;
  maxOutputTokens?: number;
  imageSize?: ImageSize;
}

export interface ProfilePatch {
  displayName?: string;
  customInstructions?: string;
}

export interface ProfileUpdateResponse {
  id: string;
  email: string;
  displayName: string | null;
  tier: string | null;
  isGuest: boolean;
  customInstructions: string | null;
  preferences: AccountPreferences;
  defaultModel: string | null;
}

export interface PlanDefinition {
  name: string;
  price: number;
  rank: number;
  maxSessions: number;
  maxKeys: number;
}

export interface AccountUsageNumbers {
  sessionCount: number;
  providerCount: number;
  graphNodes: number;
  beagleUsed: number;
  beagleLimit: number;
}

export interface AccountUsageResponse {
  user: AccountUser & {
    cancelAtPeriodEnd?: boolean;
    subscriptionEnd?: string | null;
    paymentMethod?: unknown;
  };
  plan: PlanDefinition;
  usage: AccountUsageNumbers;
}

export type InstantEncoding =
  'reasoning_effort_none' | 'thinking_disabled' | 'enable_thinking_false' | 'chat_template_kwargs';

export interface ProviderCapabilities {
  isReasoning: boolean;
  supportsInstant: boolean;
  supportsEffort: boolean;
}

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
}

export interface ApiKeyRow {
  id: string;
  label: string;
  url: string;
  model: string;
  keyHint: string;
  isActive: boolean;
  isBuiltIn: boolean;
  isMultimodal: boolean;
  instantEncoding: string | null;
  hasKey: boolean;
  createdAt: string;
  providerId: string | null;
  capabilities: ProviderCapabilities;
}

export interface ApiKeyListResponse {
  providers: ApiKeyRow[];
  presets: ProviderPreset[];
  builtInCapabilities: ProviderCapabilities | null;
}

export interface ApiKeyCreateInput {
  providerId: string;
  /** Base URL of the endpoint; required when providerId is 'custom'. */
  url?: string;
  label: string;
  model: string;
  key: string;
  isMultimodal: boolean;
  instantEncoding: InstantEncoding | null;
}

export interface ApiKeyUpdateInput {
  label?: string;
  model?: string;
  /** Omitted when the existing key should be kept. */
  key?: string;
  isActive?: boolean;
  isMultimodal?: boolean;
  instantEncoding?: InstantEncoding | null;
}

export interface MemoryRow {
  id: string;
  text: string;
  scope: string;
  projectId: string | null;
  source: string;
  enabled: boolean;
  confidence: number | null;
  createdAt: string;
}

export interface MemoryListResponse {
  memories: MemoryRow[];
  nextCursor: string | null;
}

export interface AgentKeyRow {
  id: string;
  keyId: string;
  label: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface AgentKeyListResponse {
  keys: AgentKeyRow[];
}

export interface AgentKeyCreateInput {
  label: string;
  scopes: string[];
  expiresAt: string | null;
}

export interface AgentKeyCreateResponse {
  ok: boolean;
  id: string;
  keyId: string;
  label: string;
  scopes: string[];
  expiresAt: string | null;
  /** Full bearer credential. Returned exactly once, by this response only. */
  credential: string;
}

export interface CustomInstructionsDraft {
  response: string;
  about: string;
}
