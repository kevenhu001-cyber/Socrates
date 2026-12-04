import type { ReasoningEffort, ResponseSpeed } from '../../config/chatPreferences';
import type { ProviderCapabilities, ProviderPresetId } from '@socrates/contracts';

export interface ChatProviderOption {
  id: string;
  providerId?: ProviderPresetId | null;
  label?: string;
  model?: string;
  url?: string;
  isBuiltIn?: boolean;
  /* What the server says this model supports. Absent = nothing known. */
  capabilities?: ProviderCapabilities;
}

export interface ChatConfigurationAnchor {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type ChatConfigurationView = 'main' | 'settings' | 'effort' | 'speed';

export interface ChatConfigurationSnapshot {
  open: boolean;
  providers: ChatProviderOption[];
  activeId: string;
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  anchorRect: ChatConfigurationAnchor | null;
  triggerId: string | null;
  /** Which panel the next open should land on. The model list is the default. */
  initialView: ChatConfigurationView;
  revision: number;
}

export interface ChatConfigurationBridge {
  getSnapshot: () => ChatConfigurationSnapshot;
  publish: (snapshot: Omit<ChatConfigurationSnapshot, 'revision'>) => void;
  subscribe: (listener: () => void) => () => void;
}
