import { describe, expect, it } from 'vitest';
import {
  workInvocationLabel,
  workJsonLanguage,
  workOutputDetail,
  workRawToolOutput,
} from './workResult';

describe('workOutputDetail', () => {
  it('keeps ordinary connector output as plaintext', () => {
    expect(workOutputDetail('socrates/helpers')).toEqual({
      raw: 'socrates/helpers',
      rawLanguage: 'plaintext',
      blocks: [{ type: 'snippet', language: 'plaintext', text: 'socrates/helpers' }],
    });
  });

  it('pretty-prints a JSON output string like the reference JSON card', () => {
    expect(workOutputDetail('{"login":"kevenhu001-cyber"}')).toEqual({
      raw: '{"login":"kevenhu001-cyber"}',
      rawLanguage: 'json',
      blocks: [{ type: 'snippet', language: 'json', text: '{\n  "login": "kevenhu001-cyber"\n}' }],
    });
  });

  it('keeps scalar JSON-looking plaintext as plaintext unless it is an object or array', () => {
    expect(workOutputDetail('true')?.blocks).toEqual([
      { type: 'snippet', language: 'plaintext', text: 'true' },
    ]);
    expect(workOutputDetail('[1,2]')?.blocks).toEqual([
      { type: 'snippet', language: 'json', text: '[\n  1,\n  2\n]' },
    ]);
  });

  it('uses structured MCP content instead of duplicating its JSON text', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'text', text: '{"ok":true}' }],
        structuredContent: { ok: true },
      })?.blocks,
    ).toEqual([{ type: 'snippet', language: 'json', text: '{\n  "ok": true\n}' }]);
  });

  it('renders multiple MCP text blocks separately as plaintext', () => {
    expect(
      workOutputDetail({
        content: [
          { type: 'text', text: 'first' },
          { type: 'text', text: 'second' },
        ],
      })?.blocks,
    ).toEqual([
      { type: 'snippet', language: 'plaintext', text: 'first' },
      { type: 'snippet', language: 'plaintext', text: 'second' },
    ]);
  });

  it('uses structured JSON as the canonical block and hides transport text', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'text', text: 'Read the release notes.' }],
        structuredContent: { ok: true },
      })?.blocks,
    ).toEqual([{ type: 'snippet', language: 'json', text: '{\n  "ok": true\n}' }]);
  });

  it('keeps non-text MCP blocks beside structured JSON', () => {
    expect(
      workOutputDetail({
        content: [
          { type: 'text', text: 'model-facing prose' },
          { type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=' },
        ],
        structuredContent: { ok: true },
      })?.blocks,
    ).toEqual([
      { type: 'image', src: 'data:image/png;base64,aW1hZ2U=', alt: 'Image returned by tool' },
      { type: 'snippet', language: 'json', text: '{\n  "ok": true\n}' },
    ]);
  });

  it('falls back to a lone JSON text block when structured content is null', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'text', text: '{"ok":true}' }],
        structuredContent: null,
      })?.blocks,
    ).toEqual([{ type: 'snippet', language: 'json', text: '{\n  "ok": true\n}' }]);
  });

  it('preserves image, audio, resource-link, and embedded-resource blocks', () => {
    expect(
      workOutputDetail({
        content: [
          { type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=' },
          { type: 'audio', mimeType: 'audio/mpeg', data: 'YXVkaW8=' },
          { type: 'resource_link', uri: 'file:///spec.pdf', name: 'spec.pdf' },
          {
            type: 'embedded_resource',
            resource: { uri: 'file:///notes.txt', mimeType: 'text/plain', text: 'notes' },
          },
        ],
      })?.blocks,
    ).toEqual([
      { type: 'image', src: 'data:image/png;base64,aW1hZ2U=', alt: 'Image returned by tool' },
      { type: 'audio', src: 'data:audio/mpeg;base64,YXVkaW8=' },
      { type: 'resource-link', label: 'spec.pdf' },
      {
        type: 'embedded-resource',
        uri: 'file:///notes.txt',
        mimeType: 'text/plain',
        text: 'notes',
      },
    ]);
  });

  it('keeps media and embedded-resource annotations outside their content payload', () => {
    expect(
      workOutputDetail({
        content: [
          {
            type: 'image',
            mimeType: 'image/png',
            data: 'aW1hZ2U=',
            annotations: { audience: ['user'], priority: 1 },
          },
          {
            type: 'embedded_resource',
            resource: {
              uri: 'file:///notes.txt',
              text: 'notes',
              annotations: { lastModified: '2026-01-01' },
            },
          },
        ],
      })?.blocks,
    ).toEqual([
      {
        type: 'image',
        src: 'data:image/png;base64,aW1hZ2U=',
        alt: 'Image returned by tool',
        annotations: 'Annotations: audience=user; priority=1',
      },
      {
        type: 'embedded-resource',
        uri: 'file:///notes.txt',
        mimeType: undefined,
        text: 'notes',
        annotations: 'Annotations: lastModified=2026-01-01',
      },
    ]);
  });

  it('appends MCP annotations to their text block', () => {
    expect(
      workOutputDetail({
        content: [
          {
            type: 'text',
            text: 'readable',
            annotations: { audience: ['user'], priority: 0.8, lastModified: '2026-01-01' },
          },
        ],
      })?.blocks,
    ).toEqual([
      {
        type: 'snippet',
        language: 'plaintext',
        text: 'readable\nAnnotations: audience=user; priority=0.8; lastModified=2026-01-01',
      },
    ]);
  });

  it('unwraps the reference legacy image-only structured result', () => {
    expect(
      workOutputDetail({
        content: [],
        structuredContent: {
          content: [{ type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=' }],
          structuredContent: null,
        },
      })?.blocks,
    ).toEqual([
      { type: 'image', src: 'data:image/png;base64,aW1hZ2U=', alt: 'Image returned by tool' },
    ]);
  });

  it('shows malformed known MCP blocks as raw JSON like the reference validator', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'image', mimeType: 'image/png' }],
      })?.blocks,
    ).toEqual([
      {
        type: 'snippet',
        language: 'json',
        text: '{\n  "type": "image",\n  "mimeType": "image/png"\n}',
      },
    ]);
  });

  it('shows unrecognized MCP content blocks as raw JSON instead of dropping them', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'video', mimeType: 'video/mp4', data: 'dmlkZW8=' }],
      })?.blocks,
    ).toEqual([
      {
        type: 'snippet',
        language: 'json',
        text: '{\n  "type": "video",\n  "mimeType": "video/mp4",\n  "data": "dmlkZW8="\n}',
      },
    ]);
  });

  it('preserves even whitespace-only MCP text blocks as content', () => {
    expect(
      workOutputDetail({
        content: [{ type: 'text', text: '  ' }],
      })?.blocks,
    ).toEqual([{ type: 'snippet', language: 'plaintext', text: '  ' }]);
  });

  it('accepts the MCP resource alias used by the reference schema', () => {
    expect(
      workOutputDetail({
        content: [
          {
            type: 'resource',
            resource: { uri: 'file:///notes.txt', mimeType: 'text/plain', text: 'notes' },
          },
        ],
      })?.blocks,
    ).toEqual([
      {
        type: 'embedded-resource',
        uri: 'file:///notes.txt',
        mimeType: 'text/plain',
        text: 'notes',
      },
    ]);
  });

  it('keeps empty returned results inspectable like the reference no-content state', () => {
    expect(workOutputDetail(undefined)).toBeUndefined();
    expect(workOutputDetail(null)).toBeUndefined();
    expect(workOutputDetail('  ')).toEqual({
      raw: '  ',
      rawLanguage: 'plaintext',
      blocks: [{ type: 'empty' }],
    });
    expect(workOutputDetail({ content: [] })).toEqual({
      raw: '{\n  "content": []\n}',
      rawLanguage: 'json',
      blocks: [{ type: 'empty' }],
    });
  });
});

describe('workJsonLanguage', () => {
  it('uses the reference 64 KiB highlighting cutoff', () => {
    expect(workJsonLanguage('x'.repeat(65_536))).toBe('json');
    expect(workJsonLanguage('x'.repeat(65_537))).toBe('plaintext');
  });
});

describe('workInvocationLabel', () => {
  it('uses the reference server.tool form for connector output headings', () => {
    expect(workInvocationLabel('github_list_repos')).toBe('GitHub.list_repos');
    expect(workInvocationLabel('google_calendar_list_events')).toBe('Google Calendar.list_events');
  });
});

describe('workRawToolOutput', () => {
  it('shows the reference call envelope while preserving the transport result', () => {
    const raw = workRawToolOutput({
      callId: 'call-1',
      name: 'github_list_repos',
      input: { per_page: 10 },
      result: 'socrates/helpers',
      durationMs: 1234,
    });
    expect(JSON.parse(raw)).toEqual({
      callId: 'call-1',
      invocation: {
        server: 'GitHub',
        tool: 'list_repos',
        arguments: { per_page: 10 },
      },
      durationMs: 1234,
      result: {
        type: 'success',
        content: [{ type: 'text', text: 'socrates/helpers' }],
        structuredContent: null,
        raw: 'socrates/helpers',
      },
    });
  });

  it('marks failed calls as error envelopes', () => {
    const raw = workRawToolOutput({
      callId: 'call-2',
      name: 'gmail_search',
      input: {},
      result: 'not connected',
      isError: true,
    });
    expect(JSON.parse(raw)).toEqual({
      callId: 'call-2',
      invocation: {
        server: 'Gmail',
        tool: 'search',
        arguments: {},
      },
      durationMs: null,
      result: {
        type: 'error',
        kind: 'tool',
        raw: 'not connected',
      },
    });
  });
});
