/** Canonicalize and validate a model-emitted batch before scheduling it.
 * This is the single boundary for native names, schemas, activation and
 * call reservations. Neither the wire protocol nor executors repair again.
 */
import {
  MAX_TOOL_ARGUMENT_CHARS,
  repairToolArguments,
  resolveToolName,
  looksTruncatedToolArguments,
  TOOL_ARGUMENT_ERRORS,
  truncatedArgumentsHint,
  validateToolArguments,
} from '../../../services/tools/toolCallSafety.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import { normalizeSummary } from '../../../services/turnSummary.js';
import type { JsonSchemaNode } from '../../../services/tools/toolCallSafety.js';
import { toolArgumentPolicy } from '../../../services/tools/toolArgumentPolicy.js';
import { hashToolArguments } from '../../../services/tools/toolTurnPolicy.js';
import type { StreamToolContext } from './toolContext.js';
import type { PreparedCall, ToolCall } from './types.js';

const captionedTools = new Set<string>([
  TOOL_NAMES.webSearch,
  TOOL_NAMES.webFetch,
  TOOL_NAMES.codeInterpreter,
  TOOL_NAMES.readAttachment,
  TOOL_NAMES.imageSearch,
  TOOL_NAMES.imageGeneration,
]);

// The model supplies a public caption alongside the executable arguments.
// Keep the registry and executor schemas unchanged, including duplicate identity.
function captionSchema(schema: JsonSchemaNode, description: string): JsonSchemaNode {
  return {
    ...schema,
    properties: {
      activitySummary: { type: 'string', description },
      ...schema.properties,
    },
  };
}

export function withActivityCaptions(
  definitions: StreamToolContext['toolDefs'],
  description: string | null,
): StreamToolContext['toolDefs'] {
  if (!description) return definitions;
  return definitions.map((definition) => {
    const fn = definition.function;
    if (!fn?.name || !captionedTools.has(fn.name) || !fn.parameters) return definition;
    return { ...definition, function: { ...fn, parameters: captionSchema(fn.parameters, description) } };
  });
}

export function prepareToolBatch(
  calls: ToolCall[],
  context: Pick<
    StreamToolContext,
    | 'toolPolicy'
    | 'toolRegistry'
    | 'toolNames'
    | 'schemaForTool'
    | 'connectorCatalog'
    | 'connectorActivation'
  >,
  activeToolNames: readonly string[],
): PreparedCall[] {
  const {
    toolPolicy,
    toolRegistry,
    toolNames,
    schemaForTool,
    connectorCatalog,
    connectorActivation,
  } = context;
  const active = new Set(activeToolNames);
  return calls.map((call) => {
    const requestedName = call.function?.name || '';
    /* Fuzzy matching is always attempted, then gated on the RESOLVED
     * target: a near-miss name that lands on a side-effecting tool
     * (code_interpreter) must fail closed as unknown_tool, not
     * execute on a guess. The old code gated on the requested
     * name, which let `code_interprete` slide straight into the
     * sandbox. */
    const resolved = resolveToolName(requestedName, toolNames, { allowFuzzy: true });
    if (
      resolved.name &&
      resolved.match === 'fuzzy' &&
      toolRegistry.get(resolved.name)?.pure !== true
    ) {
      resolved.name = null;
      resolved.match = 'none';
    }
    const toolName = resolved.name || requestedName;
    /* Executors and the protocol echo both read call.function.name;
     rewrite it to the canonical name so an aliased or fuzzy call
     (`search` → `web_search`) reaches the right executor instead of
     being routed by the raw model-supplied string. */
    if (resolved.name && call.function) call.function.name = resolved.name;
    if (resolved.name && resolved.match !== 'exact') {
      console.info(
        '[tool-resolve]',
        JSON.stringify({
          requested: requestedName,
          resolved: resolved.name,
          match: resolved.match,
        }),
      );
    }
    const registryEntry = resolved.name ? toolRegistry.get(resolved.name) : null;
    /* Connected-app actions stay out of the first-hop schema list, but a
       model that names one deterministically can still use it: activate it
       for this hop and the next instead of spending a round trip on a
       rejection. A fuzzy guess must not bypass discovery — it only earns
       the correction path like any other unresolved call. */
    if (
      resolved.name &&
      resolved.match !== 'fuzzy' &&
      registryEntry?.enabled &&
      connectorCatalog.byTool.has(resolved.name)
    ) {
      connectorActivation.activate(resolved.name);
      active.add(resolved.name);
    }
    const schema = resolved.name ? schemaForTool(resolved.name) : null;
    /* The policy declares, per tool, whether unknown keys survive repair
     and which validator owns the pre-execution check. Tools with a
     tolerant normalizer keep every key they were sent; tools with a
     tool-specific validator run it here instead of the generic schema
     pass. */
    const argumentPolicy = toolArgumentPolicy(resolved.name);
    const captioned = captionedTools.has(toolName);
    const repairSchema = schema && captioned ? captionSchema(schema, '') : schema;
    const repaired = repairToolArguments(call.function?.arguments, repairSchema || undefined, {
      dropUnknown: argumentPolicy.dropUnknown,
      toolName: resolved.name || undefined,
    });
    if (repaired.ok && repaired.repairs.length > 0) {
      /* Log the repair kinds only — never the argument values. */
      console.info(
        '[tool-repair]',
        JSON.stringify({
          name: toolName,
          repairs: repaired.repairs.slice(0, 12),
        }),
      );
    }
    const args = (repaired.ok ? repaired.value : {}) as Record<string, unknown>;
    const caption = captioned ? args.activitySummary : undefined;
    if (captioned) delete args.activitySummary;
    const summary = typeof caption === 'string' && !/https?:\/\/|`|[<>]/i.test(caption)
      ? normalizeSummary(caption, 80)
      : null;
    /* Persist the repaired arguments back onto the call so the
     assistant-message echo below replays the same canonical JSON the
     executor consumed rather than the raw (possibly malformed)
     provider text. */
    if (repaired.ok && call.function) call.function.arguments = JSON.stringify(args);

    let rejection: PreparedCall['rejection'] = null;
    let registeredArgumentsHash: string | null = null;
    if (!resolved.name) {
      rejection = { code: 'unknown_tool', retryable: false };
    } else if (!registryEntry || !registryEntry.enabled) {
      rejection = { code: 'tool_not_available', retryable: false };
    } else if (toolPolicy.disabledReason(resolved.name)) {
      rejection = {
        code: 'tool_not_available',
        retryable: false,
        hint: `\`${resolved.name}\` was withdrawn for the rest of this turn (${toolPolicy.disabledReason(resolved.name)}).`,
      };
    } else if (!active.has(resolved.name)) {
      rejection = {
        code: 'tool_not_available',
        /* An enabled connector that resolved but was never offered is a
           discovery step, not a tool failure: keep the rejection retryable
           so repeated misspellings cannot spend the connector's failure
           budget before search_connectors/get_connector_spec run.
           patch_intelligent_ui is retryable for the same shape of reason:
           the wire surface is frozen for the whole turn, so the model can
           see the schema before any surface exists — a call that arrives
           ahead of the first commit becomes valid later and must invite
           the correction instead of a dead end. */
        retryable:
          connectorCatalog.byTool.has(resolved.name) || resolved.name === TOOL_NAMES.patchIntelligentUi,
        ...(resolved.name === TOOL_NAMES.patchIntelligentUi
          ? {
              hint: '`patch_intelligent_ui` only accepts a surface committed earlier in this turn. Commit one with `render_intelligent_ui` first, then patch it by its tool-call id.',
            }
          : {}),
      };
    } else if (!repaired.ok) {
      /* Distinct codes: an oversized payload needs a smaller call, a
       parse failure needs the arguments re-emitted as one JSON
       object. One shared code left the model guessing. */
      rejection = {
        code: repaired.error,
        retryable: toolPolicy.remainingRetries(resolved.name) > 1,
        ...(repaired.error === TOOL_ARGUMENT_ERRORS.tooLarge
          ? {
              hint: `The arguments hit the ${Math.floor(MAX_TOOL_ARGUMENT_CHARS / 1024)} KB transport limit and were cut off, so they could not be parsed. Send a smaller payload — split the work across several calls.`,
            }
          : looksTruncatedToolArguments(call.function?.arguments)
            ? {
                hint: truncatedArgumentsHint(resolved.name),
              }
            : {}),
      };
    } else {
      /* Repair coerced the shape; now enforce the declared contract
       * (required fields, bounds, enums) so a malformed call gets the
       * correction package instead of a wasted execution. The policy
       * decides whether the generic schema validator or a tool-specific
       * validator owns this check; `none` means the executor validates. */
      const validation: {
        ok: boolean;
        fieldErrors: string[];
        errorCode?: string;
        userMessage?: string;
      } =
        argumentPolicy.validation === 'schema'
          ? validateToolArguments(args, schema)
          : argumentPolicy.validation === 'tool' && argumentPolicy.validate
            ? argumentPolicy.validate(args)
            : { ok: true, fieldErrors: [] };
      if (!validation.ok) {
        const retryable = toolPolicy.remainingRetries(resolved.name) > 1;
        rejection = {
          code: validation.errorCode || TOOL_ARGUMENT_ERRORS.schema,
          retryable,
          fieldErrors: validation.fieldErrors.join('; '),
          /* The tool-specific card copy describes a correction attempt, so
           only use it while another attempt is actually allowed. */
          ...(retryable && validation.userMessage ? { userMessage: validation.userMessage } : {}),
        };
      } else {
        const argumentsHash = hashToolArguments(args);
        const denied = toolPolicy.registerCall(resolved.name, argumentsHash);
        if (denied) {
          rejection = {
            code: denied.code,
            retryable: denied.code === 'duplicate_tool_call',
            hint: denied.message,
          };
        } else {
          registeredArgumentsHash = argumentsHash;
        }
      }
    }
    return {
      call, toolName, registryEntry, args, rejection, registeredArgumentsHash,
      ...(summary && !rejection ? { summary } : {}),
    };
  });
}
