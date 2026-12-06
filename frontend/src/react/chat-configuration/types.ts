export interface ChatConfigurationAnchor {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export type ChatConfigurationView = 'main' | 'effort';

export interface ChatConfigurationSnapshot {
  open: boolean;
  anchorRect: ChatConfigurationAnchor | null;
  triggerId: string | null;
  /** Which control should receive focus when the panel opens. */
  initialView: ChatConfigurationView;
  compactModels?: boolean;
  revision: number;
}
