/* Successful connector results arrive through several transports: Socrates
   normally stores one JSON/plain output string, while MCP-shaped integrations
   carry content blocks and optional structured content. The reference work UI
   renders the useful representation, not the transport envelope. */
export type WorkOutputBlock =
  | {
      type: 'empty';
    }
  | {
      type: 'snippet';
      language: 'plaintext' | 'json';
      text: string;
      title?: string;
    }
  | {
      type: 'image';
      src: string;
      alt: string;
      annotations?: string;
    }
  | {
      type: 'audio';
      src: string;
      annotations?: string;
    }
  | {
      type: 'resource-link';
      label: string;
      annotations?: string;
    }
  | {
      type: 'embedded-resource';
      uri: string;
      mimeType?: string;
      text?: string;
      annotations?: string;
    };

export type WorkOutputDetail = {
  blocks: WorkOutputBlock[];
  raw: string;
  rawLanguage: 'plaintext' | 'json';
};

const JSON_HIGHLIGHT_LIMIT = 65_536;

/** The reference keeps the `json` title but stops highlighting very large
 *  payloads so expansion stays responsive. */
export function workJsonLanguage(value: string): 'plaintext' | 'json' {
  return value.length <= JSON_HIGHLIGHT_LIMIT ? 'json' : 'plaintext';
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : '';
}

function pretty(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

function prettyJsonText(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return '';
  try {
    return pretty(JSON.parse(trimmed));
  } catch {
    return '';
  }
}

function annotationLine(value: unknown) {
  const annotations = record(value);
  if (!annotations) return '';
  const parts: string[] = [];
  if (Array.isArray(annotations.audience) && annotations.audience.length) {
    parts.push(`audience=${annotations.audience.join(', ')}`);
  }
  if (annotations.priority != null) parts.push(`priority=${String(annotations.priority)}`);
  if (typeof annotations.lastModified === 'string' && annotations.lastModified) {
    parts.push(`lastModified=${annotations.lastModified}`);
  }
  return parts.length ? `Annotations: ${parts.join('; ')}` : '';
}

function annotatedText(value: string, annotations: unknown) {
  const line = annotationLine(annotations);
  return line ? `${value}\n${line}` : value;
}

function dataUrl(data: unknown, mimeType: unknown) {
  const payload = text(data);
  const type = text(mimeType) || 'application/octet-stream';
  return payload ? `data:${type};base64,${payload}` : '';
}

function contentBlock(value: unknown): WorkOutputBlock | undefined {
  const item = record(value);
  if (!item) return undefined;
  if (item.type === 'text' && typeof item.text === 'string') {
    return {
      type: 'snippet',
      language: 'plaintext',
      text: annotatedText(item.text, item.annotations),
    };
  }
  if (item.type === 'image') {
    const src = dataUrl(item.data, item.mimeType);
    if (src) {
      return {
        type: 'image',
        src,
        alt: 'Image returned by tool',
        annotations: annotationLine(item.annotations) || undefined,
      };
    }
  }
  if (item.type === 'audio') {
    const src = dataUrl(item.data, item.mimeType);
    if (src) {
      return { type: 'audio', src, annotations: annotationLine(item.annotations) || undefined };
    }
  }
  if (item.type === 'resource_link') {
    const label =
      typeof item.title === 'string'
        ? item.title
        : typeof item.name === 'string'
          ? item.name
          : typeof item.uri === 'string'
            ? item.uri
            : '';
    return {
      type: 'resource-link',
      label,
      annotations: annotationLine(item.annotations) || undefined,
    };
  }
  if (item.type === 'embedded_resource' || item.type === 'resource') {
    const resource = record(item.resource);
    if (resource) {
      const body =
        typeof resource.text === 'string'
          ? resource.text
          : typeof resource.blob === 'string'
            ? resource.blob
            : '';
      return {
        type: 'embedded-resource',
        uri: text(resource.uri),
        mimeType: text(resource.mimeType) || undefined,
        text: body || undefined,
        annotations: annotationLine(resource.annotations) || undefined,
      };
    }
  }
  const unknown = item.type === 'unknown' && item.raw !== undefined ? item.raw : item;
  const json = pretty(unknown);
  if (json) return { type: 'snippet', language: 'json', text: json };
  return undefined;
}

function jsonSnippet(textValue: string): WorkOutputBlock {
  const language = workJsonLanguage(textValue);
  return {
    type: 'snippet',
    language,
    text: textValue,
    ...(language === 'plaintext' ? { title: 'json' } : {}),
  };
}

function detailFromText(value: string): WorkOutputDetail | undefined {
  const json = prettyJsonText(value);
  if (!value.trim()) {
    return { raw: value, rawLanguage: 'plaintext', blocks: [{ type: 'empty' }] };
  }
  return {
    raw: value,
    rawLanguage: json ? 'json' : 'plaintext',
    blocks: [json ? jsonSnippet(json) : { type: 'snippet', language: 'plaintext', text: value }],
  };
}

function legacyImageOnlyResult(value: unknown) {
  const result = record(value);
  if (!result) return undefined;
  const allowedKeys = new Set(['content', 'structuredContent', 'isError', 'meta']);
  if (Object.keys(result).some((key) => !allowedKeys.has(key))) return undefined;
  if (result.isError !== undefined && result.isError !== false) return undefined;
  if (result.meta !== undefined && result.meta !== null) return undefined;
  if (
    result.structuredContent !== undefined &&
    result.structuredContent !== null &&
    !record(result.structuredContent)
  ) {
    return undefined;
  }
  const content = result.content;
  if (!Array.isArray(content) || !content.length) return undefined;
  const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
  const images = content.every((item) => {
    const image = record(item);
    return (
      image?.type === 'image' &&
      (image.mimeType === 'image/png' ||
        image.mimeType === 'image/jpeg' ||
        image.mimeType === 'image/webp') &&
      typeof image.data === 'string' &&
      base64.test(image.data)
    );
  });
  return images ? result : undefined;
}

/** Return the user-inspectable form of a successful tool result. JSON-looking
 *  output gets the reference's JSON card; ordinary text remains plaintext. */
export function workOutputDetail(result: unknown): WorkOutputDetail | undefined {
  if (result == null) return undefined;
  if (typeof result === 'string') return detailFromText(result);
  if (typeof result === 'number' || typeof result === 'boolean') {
    const value = String(result);
    return {
      raw: value,
      rawLanguage: 'plaintext',
      blocks: [{ type: 'snippet', language: 'plaintext', text: value }],
    };
  }

  const value = record(result);
  if (!value) return undefined;
  const raw = pretty(result);
  const content = Array.isArray(value.content) ? value.content : undefined;
  if (!content) {
    return raw
      ? {
          raw,
          rawLanguage: 'json',
          blocks: [{ type: 'snippet', language: 'json', text: raw }],
        }
      : undefined;
  }

  const first = content.length === 1 ? record(content[0]) : undefined;
  const singleText =
    first?.type === 'text' && typeof first.text === 'string' && first.annotations == null
      ? first.text.trim()
      : '';
  const singleJson = singleText ? prettyJsonText(singleText) : '';
  const structured = value.structuredContent != null ? pretty(value.structuredContent) : '';
  const json = structured || singleJson;
  const contentBlocks = (
    structured ? content.filter((item) => record(item)?.type !== 'text') : content
  )
    .map(contentBlock)
    .filter((block): block is WorkOutputBlock => Boolean(block));
  // Structured content is the canonical result in the reference UI: text
  // blocks beside it are transport duplication or model-facing prose. Without
  // structured content, a lone text part whose text is exactly the JSON
  // payload is likewise not a second user-facing block.
  const visibleContent = singleJson && singleJson === json ? [] : contentBlocks;
  const blocks = [...visibleContent];
  if (json) blocks.push(jsonSnippet(json));
  if (!visibleContent.length) {
    const legacy = legacyImageOnlyResult(value.structuredContent);
    if (legacy) {
      const imageBlocks = (legacy.content as unknown[])
        .map(contentBlock)
        .filter((block): block is WorkOutputBlock => Boolean(block));
      const legacyJson = legacy.structuredContent != null ? pretty(legacy.structuredContent) : '';
      if (legacyJson) imageBlocks.push(jsonSnippet(legacyJson));
      return { raw, rawLanguage: 'json', blocks: imageBlocks };
    }
  }
  return blocks.length
    ? { raw, rawLanguage: 'json', blocks }
    : { raw, rawLanguage: 'json', blocks: [{ type: 'empty' }] };
}

function connectorInvocation(name: string) {
  const servers: Array<[string, string]> = [
    ['google_calendar', 'Google Calendar'],
    ['github', 'GitHub'],
    ['gitlab', 'GitLab'],
    ['gitee', 'Gitee'],
    ['gmail', 'Gmail'],
    ['notion', 'Notion'],
    ['qq_mail', 'QQ Mail'],
    ['todoist', 'Todoist'],
  ];
  for (const [prefix, server] of servers) {
    if (name === prefix) return { server, tool: name };
    if (name.startsWith(prefix + '_')) return { server, tool: name.slice(prefix.length + 1) };
  }
  if (name.startsWith('oc_')) return { server: 'Connector', tool: name.slice(3) };
  return { server: 'Socrates', tool: name };
}

export function workInvocationLabel(name: string) {
  const invocation = connectorInvocation(name);
  return `${invocation.server}.${invocation.tool}`;
}

function outputContentBlocks(result: unknown) {
  const value = record(result);
  if (Array.isArray(value?.content)) return value.content;
  if (typeof result === 'string' && result.trim()) return [{ type: 'text', text: result }];
  return [];
}

/** Reference raw-output dialogs inspect the call envelope, not only the
 *  user-facing result text. Socrates transports do not always carry MCP's
 *  normalized success object, so synthesize that shell while preserving the
 *  original transport value under `raw`. */
export function workRawToolOutput({
  callId,
  name,
  input,
  result,
  durationMs,
  isError,
}: Readonly<{
  callId: string;
  name: string;
  input: unknown;
  result: unknown;
  durationMs?: number;
  isError?: boolean;
}>) {
  const value = record(result);
  const invocation = connectorInvocation(name);
  const payload = {
    callId,
    invocation: {
      ...invocation,
      arguments: input ?? {},
    },
    durationMs: typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : null,
    result: isError
      ? {
          type: 'error',
          kind: 'tool',
          raw: result ?? null,
        }
      : {
          type: 'success',
          content: outputContentBlocks(result),
          structuredContent: value?.structuredContent ?? null,
          raw: result ?? null,
        },
  };
  return pretty(payload);
}
