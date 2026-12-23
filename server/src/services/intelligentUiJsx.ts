import { transformSync } from 'esbuild';
import { parseExpression, parse } from '@babel/parser';
import type { Node, JSXElement } from '@babel/types';

type Row = Record<string, unknown>;
const operators = new Map(
  Object.entries({
    '+': 'add',
    '-': 'sub',
    '*': 'mul',
    '/': 'div',
    '**': 'pow',
    '===': 'eq',
    '!==': 'neq',
    '>': 'gt',
    '<': 'lt',
    '>=': 'gte',
    '<=': 'lte',
    '&&': 'and',
    '||': 'or',
  }),
);
function invalid(): never {
  throw new Error('Unsupported UI expression');
}

// Compile only. Script blocks execute exclusively in a client isolate.
// One line per declaration, opening/closing layout or complete component.
export function createUiCompiler() {
  const state: Row = Object.create(null);
  const setters = new Map<string, string>();
  const parents: { name: string; id: string }[] = [];
  const nodes: Row[] = [];
  let script: string[] | undefined;
  let scripts = 0;
  let photos = 0;
  let budget = 1000;
  let remaining = 16000;
  function value(n: Node, depth = 0): unknown {
    if (depth > 10 || --budget < 0) invalid();
    const child = (x: Node) => value(x, depth + 1);
    switch (n.type) {
      case 'StringLiteral':
      case 'BooleanLiteral':
        return n.value;
      case 'NumericLiteral':
        return Number.isFinite(n.value) ? n.value : invalid();
      case 'Identifier':
        return Object.hasOwn(state, n.name) ? { state: n.name } : invalid();
      case 'UnaryExpression':
        if (n.operator === '!') return { op: 'not', args: [child(n.argument)] };
        if (n.operator === '-' && n.argument.type === 'NumericLiteral') return -n.argument.value;
        return invalid();
      case 'ConditionalExpression':
        return { op: 'if', args: [child(n.test), child(n.consequent), child(n.alternate)] };
      case 'BinaryExpression':
      case 'LogicalExpression': {
        const op = operators.get(n.operator);
        if (!op) invalid();
        return { op, args: [child(n.left), child(n.right)] };
      }
      default:
        return invalid();
    }
  }
  function declare(line: string) {
    if (nodes.length || setters.size >= 24) invalid();
    const body = parse(line).program.body;
    const statement = body[0];
    if (
      body.length !== 1 ||
      statement?.type !== 'VariableDeclaration' ||
      statement.kind !== 'const' ||
      statement.declarations.length !== 1
    )
      invalid();
    const { id, init } = statement.declarations[0];
    if (
      id.type !== 'ArrayPattern' ||
      id.elements.length !== 2 ||
      init?.type !== 'CallExpression' ||
      init.callee.type !== 'Identifier' ||
      init.callee.name !== 'useState' ||
      init.arguments.length !== 1
    )
      invalid();
    const [key, set] = id.elements;
    if (key?.type !== 'Identifier' || set?.type !== 'Identifier' || key.name === set.name)
      invalid();
    for (const name of [key.name, set.name]) {
      if (
        !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name) ||
        name in Object.prototype ||
        name === 'prototype' ||
        setters.has(name) ||
        Object.hasOwn(state, name)
      )
        invalid();
    }
    const initial = value(init.arguments[0]);
    if (typeof initial === 'object') invalid();
    setters.set(set.name, key.name);
    state[key.name] = initial;
  }
  function element(el: JSXElement, open = false) {
    if (
      nodes.length >= 80 ||
      parents.length >= 10 ||
      el.openingElement.name.type !== 'JSXIdentifier'
    )
      invalid();
    const name = el.openingElement.name.name;
    if (name === 'image') {
      const [attr] = el.openingElement.attributes;
      if (
        ++photos > 4 ||
        !el.openingElement.selfClosing ||
        el.openingElement.attributes.length !== 1 ||
        attr?.type !== 'JSXAttribute' ||
        attr.name.name !== 'query' ||
        attr.value?.type !== 'StringLiteral'
      )
        invalid();
      const query = attr.value.value.trim().replace(/\s+/g, ' ');
      if (query.length < 2 || query.length > 200) invalid();
      const parent = parents.at(-1);
      nodes.push({
        id: 'jsx_' + nodes.length,
        type: 'image-gallery',
        ...(parent ? { parent: parent.id } : {}),
        photoQuery: query,
        images: [],
        columns: 1,
      });
      return;
    }
    const layout = ['box', 'panel', 'grid', 'stack'].includes(name);
    if (
      !layout &&
      !['text', 'button', 'slider', 'checkbox', 'metric', 'divider', 'progress', 'badge'].includes(
        name,
      )
    )
      invalid();
    const id = 'jsx_' + nodes.length;
    const type = name === 'box' ? 'stack' : name === 'checkbox' ? 'toggle' : name;
    const row: Row = { id, type };
    const parent = parents.at(-1);
    if (parent) row.parent = parent.id;
    else if (nodes.length && !scripts) invalid();
    else row.state = state;
    const allowed = layout
      ? ['title', 'columns']
      : type === 'button'
        ? ['onClick']
        : type === 'slider'
          ? ['bind', 'min', 'max', 'step', 'label']
          : type === 'toggle'
            ? ['bind', 'label']
            : ['value', 'label', 'max', 'unit'];
    const seen = new Set<string>();
    for (const attr of el.openingElement.attributes) {
      if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier' || !attr.value)
        invalid();
      const key = attr.name.name;
      if (!allowed.includes(key) || seen.has(key)) invalid();
      seen.add(key);
      const arg = attr.value.type === 'JSXExpressionContainer' ? attr.value.expression : attr.value;
      if (key === 'onClick') {
        if (
          arg.type !== 'ArrowFunctionExpression' ||
          arg.async ||
          arg.params.length ||
          arg.body.type !== 'CallExpression' ||
          arg.body.callee.type !== 'Identifier' ||
          arg.body.arguments.length !== 1
        )
          invalid();
        const target = setters.get(arg.body.callee.name);
        if (!target) invalid();
        row.action = { type: 'set', key: target, value: value(arg.body.arguments[0]) };
      } else if (key === 'bind') {
        if (
          arg.type !== 'Identifier' ||
          typeof state[arg.name] !== (type === 'slider' ? 'number' : 'boolean')
        )
          invalid();
        row.bind = arg.name;
      } else row[key] = value(arg);
    }
    if (
      ((type === 'slider' || type === 'toggle') && !row.bind) ||
      (type === 'button' && !row.action)
    )
      invalid();
    nodes.push(row);
    if (layout) {
      parents.push({ id, name });
      for (const child of el.children) {
        if (child.type === 'JSXText' && !child.value.trim()) continue;
        if (child.type !== 'JSXElement') invalid();
        element(child);
      }
      if (!open) parents.pop();
    } else {
      const args = el.children.map((c) =>
        c.type === 'JSXText'
          ? c.value
          : c.type === 'JSXExpressionContainer'
            ? value(c.expression)
            : invalid(),
      );
      if (args.length) {
        if (type !== 'text' && type !== 'button') invalid();
        row[type === 'text' ? 'text' : 'label'] =
          args.length === 1 ? args[0] : { op: 'concat', args };
      } else if (type === 'button' || type === 'text') invalid();
    }
  }
  return {
    line(raw: string) {
      remaining -= raw.length;
      if (remaining < 0) invalid();
      const line = raw.trim();
      if (script) {
        if (line !== '</script>') {
          script.push(raw);
          return;
        }
        const code = script.join('\n');
        if (!code.trim()) invalid();
        // No bundling, imports, filesystem resolution or execution on the server.
        const result = transformSync(code, {
          loader: 'jsx',
          jsxFactory: 'h',
          jsxFragment: 'Fragment',
          target: 'es2020',
          legalComments: 'none',
          logLevel: 'silent',
          minifyWhitespace: true,
        });
        if (!result.code || result.code.length > 24000) invalid();
        const parent = parents.at(-1);
        nodes.push({
          id: 'jsx_' + nodes.length,
          type: 'ui-program',
          source: result.code,
          ...(parent ? { parent: parent.id } : {}),
        });
        script = undefined;
        return;
      }
      if (!line) return;
      if (line === '<script>') {
        if (++scripts > 4 || nodes.length >= 80) invalid();
        script = [];
        return;
      }
      if (line.startsWith('const ')) return declare(line);
      if (line.startsWith('</')) {
        const parent = parents.pop();
        if (!parent || line !== '</' + parent.name + '>') invalid();
        return;
      }
      const tag = /^<(box|panel|grid|stack)(?:\s|>)/.exec(line)?.[1];
      const open =
        !!tag && line.endsWith('>') && !line.endsWith('/>') && !line.endsWith('</' + tag + '>');
      const el = parseExpression(open ? line + '</' + tag + '>' : line, { plugins: ['jsx'] });
      if (el.type !== 'JSXElement' || (open && el.children.length)) invalid();
      element(el, open);
    },
    nodes,
    get inScript() {
      return Boolean(script);
    },
    finish() {
      if (script || parents.length || !nodes.length) invalid();
      return nodes;
    },
  };
}

export function compileUiSource(source: string) {
  if (source.length > 16000) invalid();
  const compiler = createUiCompiler();
  for (const line of source.split('\n')) compiler.line(line);
  return compiler.finish();
}
