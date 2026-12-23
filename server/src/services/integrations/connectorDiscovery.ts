/**
 * Connector discovery tools.
 *
 * The model sees these two small tools instead of every connected app action.
 * `search_connectors` ranks the connected catalog against the request, returns
 * each match with an argument summary, and activates the matches so they are
 * callable on the next hop. `get_connector_spec` returns one tool's full schema,
 * example and usage guidance, and (re)activates it.
 */

import { canonicalToolExampleJson, describeToolSchema } from '../tools/toolCorrectionMessage.js';
import { TOOL_NAMES } from '../tools/toolNames.js';
import type {
  ConnectorCatalog,
  ConnectorCatalogEntry,
  ConnectorMatch,
} from './connectorCatalog.js';

export const SEARCH_CONNECTORS_TOOL = {
  type: 'function' as const,
  function: {
    name: TOOL_NAMES.searchConnectors,
    description:
      'Search the connected-app actions available to this user (for example calendar events, mail search, repos, notes). Use it proactively before asking the user to paste or export data when the request depends on connected-account information or actions. Returns matching exact tool names, a short description and a compact argument summary. Matching tools become callable on the next step. Call get_connector_spec with an exact result name when you need the full schema or a verified example.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 300,
          description:
            'What the user wants to do, using the app name and action in English when possible, e.g. "calendar events", "gmail search", "github repos", "notion pages". Common Chinese app names are also matched.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum matches to return (default 8).',
        },
      },
    },
  },
};

export const GET_CONNECTOR_SPEC_TOOL = {
  type: 'function' as const,
  function: {
    name: TOOL_NAMES.getConnectorSpec,
    description:
      'Read the exact argument schema, usage guidance and verified example for one connected-app tool returned by search_connectors. Optional when the argument summary already makes the call clear; the tool is callable on the next step.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['tool'],
      properties: {
        tool: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'Exact tool name from search_connectors.',
        },
      },
    },
  },
};

function shortDescription(description: string): string {
  const text = String(description || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 320) return text;
  return `${text.slice(0, 317)}...`;
}

/** Compact one-line argument summary for search results, e.g. `query (required), limit`. */
function argumentSummary(parameters: Record<string, unknown>): string {
  const properties =
    parameters?.properties && typeof parameters.properties === 'object'
      ? Object.keys(parameters.properties as Record<string, unknown>)
      : [];
  if (!properties.length) return 'no arguments';
  const required = new Set(
    Array.isArray(parameters.required)
      ? (parameters.required as unknown[]).filter((key): key is string => typeof key === 'string')
      : [],
  );
  const shown = properties
    .slice(0, 8)
    .map((key) => (required.has(key) ? `${key} (required)` : key));
  return shown.join(', ') + (properties.length > 8 ? ', …' : '');
}

export function formatConnectorSearchResult(
  catalog: ConnectorCatalog,
  query: string,
  matches: ConnectorMatch[],
): string {
  const services = catalog.services.length ? catalog.services.join(', ') : 'none';
  const inventory = [`Connected services: ${services}.`];
  if (!matches.length) {
    return [
      `No connector matched "${query}".`,
      ...inventory,
      'A broader query with the app name and the action may match, for example "gmail search", "calendar events", "github repos", or "notion pages".',
    ].join('\n');
  }
  const lines = matches.flatMap((match, index) => {
    const entry = catalog.byTool.get(match.tool);
    const args = entry ? argumentSummary(entry.parameters) : '';
    return [
      `${index + 1}. ${match.tool} (${match.service}) - ${shortDescription(match.description)}`,
      ...(args ? [`   args: ${args}`] : []),
    ];
  });
  return [
    `Matching connector tools (${matches.length}):`,
    ...lines,
    '',
    'Matching tools become callable on the next step. Call get_connector_spec with an exact tool name only when you need the full schema or a verified example.',
    ...inventory,
  ].join('\n');
}

export function formatConnectorSpec(entry: ConnectorCatalogEntry): string {
  const schema = describeToolSchema(entry.parameters as never);
  const example = canonicalToolExampleJson(entry.tool, entry.parameters as never);
  return [
    `[connector: ${entry.tool}]`,
    `[service: ${entry.service}]`,
    `[family: ${entry.family}]`,
    shortDescription(entry.description),
    '',
    'Arguments:',
    schema || '(no arguments)',
    ...(example ? ['', `Example: ${example}`] : []),
    '',
    "The tool is now callable on the next step; its exact JSON schema is also supplied in that step's tools list.",
  ].join('\n');
}
