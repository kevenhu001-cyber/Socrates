import {
  intelligentUiControlIssues,
  normalizeIntelligentUiControl,
} from './intelligentUiControls.js';
import { normalizeLearningUiNode, learningUiIssues } from './learningUi.js';
import { validateDemonstration } from './simulation/compiler/validate.js';
import { physicsParametersError } from './physicsModelRegistry.js';
import {
  initialStateForNodes,
  normalizeIntelligentUiArgs,
  numberLike,
} from './intelligentUiNormalize.js';
import { VISUALIZATION_TEMPLATES } from './visualizationTemplates.js';

const TYPES = [
  'panel',
  'stack',
  'grid',
  'text',
  'metric',
  'progress',
  'divider',
  'callout',
  'slider',
  'choice',
  'toggle',
  'button',
  'table',
  'chart',
  'tabs',
  'entity',
  'image',
  'image-gallery',
  'accordion',
  'steps',
  'badge',
  'physics',
  'demonstration',
  'learning',
  'visualization',
  'ui-program',
  'openui',
];

/** Bound complexity and reject unsafe data before it is stored or rendered. */
export function validateIntelligentUi(value) {
  if (!value || typeof value !== 'object')
    return { ok: false, error: 'Expected version and nodes', kind: 'document' };
  const spec = normalizeIntelligentUiArgs(value);
  if (
    spec.version !== 1 ||
    !Array.isArray(spec.nodes) ||
    !spec.nodes.length ||
    spec.nodes.length > 80
  )
    return { ok: false, error: 'Expected version 1 and 1–80 nodes', kind: 'document' };
  let budget = 10000;
  const unsafe = (data, depth = 0) => {
    /* Depth 24 (was 16): a bound widget's derived quantities legitimately
       nest arithmetic expressions ~20 deep (sqrt of a sum of products of a
       state reference). The 10000-entry budget above still bounds total
       work, so depth alone is not the resource risk. */
    if (--budget < 0 || depth > 24) return true;
    if (typeof data === 'number' && !Number.isFinite(data)) return true;
    if (!data || typeof data !== 'object') return false;
    return Object.entries(data).some(([key, item]) => {
      if (
        ['__proto__', 'prototype', 'constructor', 'html', 'css', 'javascript', 'onClick'].includes(
          key,
        )
      )
        return true;
      if (
        ['src', 'url', 'image', 'href'].includes(key) &&
        typeof item === 'string' &&
        !safeUiUrl(item)
      )
        return true;
      return unsafe(item, depth + 1);
    });
  };
  if (unsafe(spec.nodes))
    return { ok: false, error: 'Unsafe or overly complex UI data', kind: 'document' };
  if (JSON.stringify(spec.nodes).length > 60000)
    return { ok: false, error: 'UI document too large', kind: 'document' };
  const nodes = spec.nodes;
  const defaults = initialStateForNodes(nodes);
  let programs = 0;
  const ids = new Set();
  for (const node of nodes) {
    const id =
      node && typeof node === 'object' && typeof node.id === 'string'
        ? node.id.slice(0, 80)
        : '(missing)';
    if (
      !node ||
      typeof node !== 'object' ||
      Array.isArray(node) ||
      typeof node.id !== 'string' ||
      !safeId(node.id) ||
      typeof node.type !== 'string' ||
      !TYPES.includes(node.type) ||
      ids.has(node.id) ||
      (node.parent !== undefined && (typeof node.parent !== 'string' || !safeId(node.parent)))
    ) {
      const reason =
        !node || typeof node !== 'object' || Array.isArray(node)
          ? 'Node must be an object'
          : typeof node.id !== 'string' || !safeId(node.id)
            ? 'Invalid node id'
            : typeof node.type !== 'string' || !TYPES.includes(node.type)
              ? `Unsupported node type "${String(node.type).slice(0, 40)}"`
              : ids.has(node.id)
                ? 'Duplicate node id'
                : 'Invalid parent id';
      return {
        ok: false,
        error: `${reason}: "${id}"`,
        nodeId: id === '(missing)' ? null : id,
        kind: 'node',
        issues: [{ path: `nodes.${id}`, message: `${reason}: "${id}"` }],
      };
    }
    if (
      node.type === 'ui-program' &&
      (++programs > 4 ||
        typeof node.source !== 'string' ||
        !node.source.trim() ||
        node.source.length > 24000)
    ) {
      return {
        ok: false,
        error: 'Invalid or oversized isolated program',
        kind: 'node',
        nodeId: id,
      };
    }
    const controlIssues = intelligentUiControlIssues(node).map((issue) => ({
      path: `nodes.${id}.${issue.path}`,
      message: issue.message,
    }));
    if (node.type === 'slider' && !controlIssues.length) {
      const key = node.bind;
      const initial = numberLike(defaults[key]);
      const min = node.min ?? 0,
        max = node.max ?? 100;
      if (
        Object.hasOwn(defaults, key) &&
        (!Number.isFinite(initial) ||
          (typeof min === 'number' && initial < min) ||
          (typeof max === 'number' && initial > max))
      ) {
        controlIssues.push({
          path: `nodes.${id}.bind`,
          message: 'Initialize the bound state with a finite number in the slider range',
        });
      } else if (
        !Object.hasOwn(defaults, key) &&
        node.value !== undefined &&
        (node.value === null || typeof node.value !== 'object' || Array.isArray(node.value))
      ) {
        controlIssues.push({
          path: `nodes.${id}.value`,
          message: 'Expected a finite slider initial value',
        });
      }
    }
    if (controlIssues.length)
      return {
        ok: false,
        error: controlIssues.map((issue) => `${issue.path}: ${issue.message}`).join('; '),
        nodeId: id,
        kind: 'control',
        issues: controlIssues,
      };
    if (node.type === 'visualization') {
      if (typeof node.template !== 'string' || !node.template.trim() || node.template.length > 80) {
        return {
          ok: false,
          error: `Visualization node "${id}" needs a string template`,
          nodeId: id,
          kind: 'visualization',
          issues: [{ path: `nodes.${id}.template`, message: 'needs a string template' }],
        };
      }
      if (!VISUALIZATION_TEMPLATES.includes(node.template.trim())) {
        return {
          ok: false,
          error: `Visualization node "${id}": unknown template "${node.template}"`,
          nodeId: id,
          kind: 'visualization',
          issues: [
            { path: `nodes.${id}.template`, message: `unknown template "${node.template}"` },
          ],
        };
      }
      if (!node.payload || typeof node.payload !== 'object' || Array.isArray(node.payload)) {
        return {
          ok: false,
          error: `Visualization node "${id}" needs an object payload`,
          nodeId: id,
          kind: 'visualization',
          issues: [{ path: `nodes.${id}.payload`, message: 'needs an object payload' }],
        };
      }
    }
    if (
      node.type === 'openui' &&
      (typeof node.source !== 'string' || !node.source.trim() || node.source.length > 50000)
    ) {
      return {
        ok: false,
        error: `OpenUI node "${id}" needs 1–50000 characters of source`,
        nodeId: id,
        kind: 'openui',
      };
    }
    if (node.type === 'learning') {
      const issues = learningUiIssues(node).map((issue) => ({
        path: `nodes.${id}.${issue.path}`,
        message: issue.message,
      }));
      if (issues.length)
        return {
          ok: false,
          error: issues.map((issue) => `${issue.path}: ${issue.message}`).join('; '),
          nodeId: id,
          kind: 'learning',
          issues,
        };
    }
    if (node.type === 'demonstration') {
      const result = validateDemonstration(node.program);
      if (!result.ok)
        return {
          ok: false,
          error: `Demonstration node "${id}": ${result.error}`,
          nodeId: id,
          kind: 'demonstration',
          ...(Array.isArray(result.issues) && result.issues.length
            ? { issues: result.issues }
            : {}),
        };
    }
    if (node.type === 'physics') {
      const error = physicsParametersError(node.scene, node.parameters);
      if (error)
        return { ok: false, error: `Physics node "${id}": ${error}`, nodeId: id, kind: 'physics' };
      for (const [key, min, max] of [
        ['separation', 0.2, 3],
        ['wavelength', 380, 750],
        ['aperture', 10, 300],
      ]) {
        if (
          node[key] !== undefined &&
          (typeof node[key] !== 'number' ||
            !Number.isFinite(node[key]) ||
            node[key] < min ||
            node[key] > max)
        ) {
          return {
            ok: false,
            error: `Physics node "${id}": ${key} must be between ${min} and ${max}`,
            nodeId: id,
            kind: 'physics',
          };
        }
      }
    }
    ids.add(node.id);
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const node of nodes) {
    if (
      node.parent &&
      byId.has(node.parent) &&
      !['panel', 'stack', 'grid', 'metric', 'tabs'].includes(byId.get(node.parent).type)
    )
      return {
        ok: false,
        error: 'Parent does not render children',
        nodeId: node.id,
        kind: 'control',
        issues: [{ path: `nodes.${node.id}.parent`, message: 'Expected a container parent' }],
      };
    if (
      node.tab !== undefined &&
      (!node.parent ||
        byId.get(node.parent)?.type !== 'tabs' ||
        !byId.get(node.parent).tabs?.some((tab) => tab.id === node.tab))
    )
      return {
        ok: false,
        error: 'Unknown tab reference',
        nodeId: node.id,
        kind: 'control',
        issues: [{ path: `nodes.${node.id}.tab`, message: 'Expected a tab id on the tabs parent' }],
      };
    const seen = new Set([node.id]);
    let parent = node.parent;
    while (parent) {
      if (typeof parent !== 'string' || !byId.has(parent) || seen.has(parent)) {
        return {
          ok: false,
          error: `Invalid or cyclic parent "${String(parent).slice(0, 80)}" on node "${node.id}"`,
          nodeId: node.id,
          kind: 'node',
        };
      }
      seen.add(parent);
      parent = byId.get(parent)?.parent;
    }
  }
  return { ok: true };
}

function safeId(value) {
  return (
    value.length > 0 &&
    value.length <= 80 &&
    /^[A-Za-z0-9._:-]+$/.test(value) &&
    !['__proto__', 'prototype', 'constructor'].includes(value)
  );
}

function safeUiUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  if (value.startsWith('/api/v2/intelligent-ui/') || value.startsWith('/api/intelligent-ui/')) {
    return true;
  }
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}
