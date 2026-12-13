import type { Connector, Translate } from './types';

function serviceKey(connector: Connector): string {
  return (connector.service || connector.id || '')
    .toLowerCase()
    .replace(/^oc_?/, '')
    .replace(/[^a-z0-9]/g, '');
}

function nameKey(connector: Connector): string {
  return (connector.name || '').toLowerCase().replace(/\s+/g, '');
}

function connectorKeys(connector: Connector): string[] {
  const keys: string[] = [];
  const service = serviceKey(connector);
  const name = nameKey(connector);
  if (service) keys.push(`service:${service}`);
  if (name) keys.push(`name:${name}`);
  return keys;
}

/**
 * The connector endpoint merges the curated gateway catalog with the
 * OpenConnector inventory. Several inventory entries can point at the same
 * service, so the directory keeps the first reviewed entry and copies a live
 * connection onto it when the duplicate already has one.
 */
export function dedupeConnectors(connectors: Connector[]): Connector[] {
  const seen = new Set<string>();
  const result: Connector[] = [];
  for (const connector of connectors) {
    const keys = connectorKeys(connector);
    const existingIndex = result.findIndex((item) =>
      connectorKeys(item).some((key) => keys.includes(key)),
    );
    if (keys.some((key) => seen.has(key)) || existingIndex >= 0) {
      if (existingIndex >= 0) {
        const existing = result[existingIndex];
        if (existing && !existing.connection?.status && connector.connection?.status) {
          result[existingIndex] = { ...existing, connection: connector.connection };
        }
      }
      continue;
    }
    keys.forEach((key) => seen.add(key));
    result.push({ ...connector });
  }
  return result;
}

export function isRecoverableStatus(status: string | undefined): boolean {
  return status === 'expired' || status === 'failed' || status === 'error';
}

export function hasConnection(connector: Connector): boolean {
  return Boolean(connector.connection?.status);
}

// Older gateways omit chatActions. Only an explicit empty list means no tools.
export function hasChatActions(connector: Connector): boolean {
  return connector.chatActions?.length !== 0;
}

export function isConnected(connector: Connector): boolean {
  return connector.connection?.status === 'connected';
}

export function isAwaitingAuthorization(connector: Connector): boolean {
  return connector.connection?.status === 'initiated';
}

export function connectionBadge(
  connector: Connector,
  t: Translate,
): { label: string; color: string } | null {
  const status = connector.connection?.status;
  if (status === 'connected')
    return { label: t({ en: 'Connected', zh: '已连接' }), color: 'green' };
  if (status === 'initiated')
    return { label: t({ en: 'Waiting for authorization', zh: '等待授权' }), color: 'blue' };
  if (status === 'expired') return { label: t({ en: 'Expired', zh: '已过期' }), color: 'orange' };
  if (isRecoverableStatus(status))
    return { label: t({ en: 'Connection failed', zh: '连接失败' }), color: 'red' };
  return null;
}

export function authMethodLabel(connector: Connector, t: Translate): string {
  switch (connector.authType) {
    case 'oauth':
      return 'OAuth 2.0';
    case 'api_key':
      return t({ en: 'API key', zh: 'API 密钥' });
    case 'custom_credential':
      return t({ en: 'Custom credentials', zh: '自定义凭据' });
    case 'no_auth':
      return t({ en: 'No sign-in required', zh: '无需登录' });
    default:
      return t({ en: 'Authorization required', zh: '需要授权' });
  }
}

export function authMethodDescription(connector: Connector, t: Translate): string {
  switch (connector.authType) {
    case 'oauth':
      return t({
        en: 'You will sign in with the service and review its authorization screen before access is granted.',
        zh: '你将登录该服务，并在授权页面确认权限后才会获得访问权。',
      });
    case 'api_key':
      return t({
        en: 'Paste a key issued by the service. Socrates stores the connection, not the key.',
        zh: '粘贴服务提供方签发的密钥。Socrates 只保存连接，不保存密钥。',
      });
    case 'custom_credential':
      return t({
        en: 'Enter the credential fields required by this service. Values are sent only to the connector gateway.',
        zh: '填写此服务要求的凭据字段。这些值只会发送到连接网关。',
      });
    case 'no_auth':
      return t({
        en: 'This service does not require an account authorization step.',
        zh: '此服务无需账户授权步骤。',
      });
    default:
      return t({
        en: 'The server did not describe this connector’s authorization method.',
        zh: '服务器未说明此连接器的授权方式。',
      });
  }
}

export function connectorAccount(connector: Connector): string {
  const connection = connector.connection;
  return (
    connection?.displayName || connection?.connectionName || connection?.connectedAccountId || ''
  );
}

export function formatConnectionDate(value: string | null | undefined, t: Translate): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(t({ en: 'en-US', zh: 'zh-CN' }), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function actionTitle(name: string): string {
  const tail = name.split('.').pop() ?? name;
  const words = tail.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}
