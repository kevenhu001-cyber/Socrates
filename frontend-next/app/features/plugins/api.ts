import { api } from '../../lib/api';
import type { ConnectResponse, Connector, ConnectorsResponse, StatusResponse } from './types';

const CONNECTORS_PATH = '/api/v2/project-connectors';
export const CONNECTORS_QUERY_KEY = ['plugins', 'connectors'] as const;

export function fetchConnectors(): Promise<ConnectorsResponse> {
  return api<ConnectorsResponse>(CONNECTORS_PATH);
}

export function fetchConnectorStatus(id: string): Promise<StatusResponse> {
  return api<StatusResponse>(`${CONNECTORS_PATH}/${encodeURIComponent(id)}/status`);
}

export function connectConnector(
  connector: Connector,
  payload: { apiKey?: string; values?: Record<string, string> },
): Promise<ConnectResponse> {
  const body =
    connector.authType === 'api_key'
      ? { apiKey: payload.apiKey ?? '' }
      : connector.authType === 'custom_credential'
        ? { values: payload.values ?? {} }
        : null;
  return api<ConnectResponse>(`${CONNECTORS_PATH}/${encodeURIComponent(connector.id)}/connect`, {
    method: 'POST',
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

export function disconnectConnector(id: string): Promise<{ status?: string }> {
  return api<{ status?: string }>(`${CONNECTORS_PATH}/${encodeURIComponent(id)}/connection`, {
    method: 'DELETE',
  });
}
