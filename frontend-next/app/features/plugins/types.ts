export type ConnectorAuthType = 'oauth' | 'api_key' | 'custom_credential' | 'no_auth' | string;

export interface ConnectorConnection {
  status?: string;
  connectionName?: string | null;
  requestId?: string | null;
  connectedAccountId?: string | null;
  displayName?: string | null;
  updatedAt?: string | null;
  lastError?: string | null;
}

export interface ConnectorAction {
  name: string;
  description: string;
}

export interface CredentialField {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  help?: string;
}

export interface Connector {
  id: string;
  service?: string;
  name: string;
  description?: string;
  capabilities?: string[];
  chatActions?: ConnectorAction[];
  authType?: ConnectorAuthType;
  available?: boolean;
  credentialInput?: { fields: CredentialField[] };
  connection?: ConnectorConnection | null;
}

export interface ConnectorsResponse {
  mode?: string;
  configured?: boolean;
  openConnector?: { available?: boolean; cloud?: boolean };
  connectors?: Connector[];
}

export interface ConnectResponse {
  status?: string;
  connectedAccountId?: string | null;
  displayName?: string | null;
  requestId?: string;
  authorizationUrl?: string;
  expiresAt?: string;
  error?: string;
  code?: string;
}

export interface StatusResponse {
  connection?: ConnectorConnection | null;
  error?: string;
}

export type Translate = (text: { en: string; zh: string }) => string;
