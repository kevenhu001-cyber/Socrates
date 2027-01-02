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

const layouts = ['box', 'panel', 'grid', 'stack'];
const leaves = [
  'text',
  'button',
  'slider',
  'checkbox',
  'choice',
  'chart',
  'metric',
  'divider',
  'progress',
  'badge',
];
const attributes = new Map<string, string[]>([
  ['button', ['onClick', 'followUp']],
  ['slider', ['bind', 'min', 'max', 'step', 'label', 'unit']],
  ['toggle', ['bind', 'label', 'description']],
  ['choice', ['bind', 'label', 'options']],
  ['chart', ['kind', 'title', 'points']],
  ['metric', ['value', 'label', 'unit', 'highlight', 'max']],
]);

/** Find the end of a JSX opening tag while skipping quoted strings and attribute braces. */
function scanTagEnd(source: string, start: number): number {
  let quote = '';
  let brace = 0;
  for (let i = start + 1; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '{') brace++;
    else if (c === '}' && brace > 0) brace--;
    else if (c === '>' && brace === 0) return i;
  }
  return -1;
}

/** Close incomplete JSX expression containers inside a leaf line. */
function closeJsxContent(content: string): string | undefined {
  let quote = '';
  let escaped = false;
  const stack: string[] = [];
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === '\\') {
        escaped = true;
        continue;
      }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    if (stack.length === 0) {
      if (c === '{') stack.push('{');
      continue;
    }
    if (c === '{' || c === '(' || c === '[') {
      stack.push(c);
      continue;
    }
    if (c === '}' || c === ')' || c === ']') {
      const open = stack.pop();
      const expected = open === '{' ? '}' : open === '(' ? ')' : ']';
      if (c !== expected) return undefined;
    }
  }
  let out = content;
  if (quote) out += quote;
  for (let i = stack.length - 1; i >= 0; i--) {
    const open = stack[i];
    out += open === '{' ? '}' : open === '(' ? ')' : ']';
  }
  return out;
}

/** Supply implicit end tags for a partially written declarative line. */
function autoCloseJsxLine(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('<')) return undefined;
  const match = /^<([A-Za-z][A-Za-z0-9]*)/.exec(trimmed);
  if (!match) return undefined;
  const name = match[1];
  const end = scanTagEnd(trimmed, 0);
  if (end < 0) return undefined;
  const opening = trimmed.slice(0, end + 1);
  if (/\/\s*>$/.test(opening)) return trimmed === opening ? trimmed : undefined;
  if (layouts.includes(name)) return end === trimmed.length - 1 ? trimmed : undefined;
  if (!leaves.includes(name)) return undefined;
  const close = '</' + name + '>';
  if (trimmed.endsWith(close)) return trimmed;
  if (name !== 'text' && name !== 'button') return undefined;
  const closed = closeJsxContent(trimmed.slice(end + 1));
  if (closed === undefined) return undefined;
  return opening + closed + close;
}

const jsxTagName = /^[A-Za-z_$][A-Za-z0-9_$]*(?:[.:][A-Za-z_$][A-Za-z0-9_$]*)*/;
const jsxClosingTag = /^<\/([A-Za-z_$][A-Za-z0-9_$]*(?:[.:][A-Za-z_$][A-Za-z0-9_$]*)*)?\s*>/;

function scanJsxTag(source: string, start: number) {
  let i = start + 1;
  if (source[i] === '>') return { name: '', end: i + 1, selfClosing: false };
  const match = jsxTagName.exec(source.slice(i));
  if (!match) return undefined;
  const name = match[0];
  i += name.length;
  let quote = '';
  let brace = 0;
  for (; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    if (c === '{') {
      brace++;
      continue;
    }
    if (c === '}' && brace > 0) {
      brace--;
      continue;
    }
    if (c === '>' && brace === 0) {
      return { name, end: i + 1, selfClosing: /\/\s*$/.test(source.slice(start, i)) };
    }
  }
  return undefined;
}

/** Auto-close JSX tags and JS delimiters while a script is still streaming. */
function autoCloseJs(source: string): string | undefined {
  const stack: Array<{ kind: '(' | '[' | '{' | 'tag'; name?: string }> = [];
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  let i = 0;
  const isJsxStart = (position: number) => {
    if (stack.at(-1)?.kind === 'tag') return true;
    let j = position - 1;
    while (j >= 0 && /\s/.test(source[j])) j--;
    if (j < 0) return true;
    if ('(,=:?{[;>&|!'.includes(source[j])) return true;
    return (
      source[j] === 'n' && /\breturn\s*$/.test(source.slice(Math.max(0, position - 12), position))
    );
  };
  while (i < source.length) {
    const c = source[i];
    if (lineComment) {
      if (c === '\n') lineComment = false;
      i++;
      continue;
    }
    if (blockComment) {
      if (c === '*' && source[i + 1] === '/') {
        blockComment = false;
        i += 2;
      } else i++;
      continue;
    }
    const top = stack.at(-1);
    if (quote) {
      if (escaped) {
        escaped = false;
        i++;
        continue;
      }
      if (c === '\\') {
        escaped = true;
        i++;
        continue;
      }
      if (c === quote) quote = '';
      i++;
      continue;
    }
    if (top?.kind === 'tag') {
      if (c === '<') {
        if (source[i + 1] === '/') {
          const closing = jsxClosingTag.exec(source.slice(i));
          if (!closing) return undefined;
          const name = closing[1] ?? '';
          let found = -1;
          for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].kind === 'tag' && stack[k].name === name) {
              found = k;
              break;
            }
          }
          if (found < 0) return undefined;
          stack.length = found;
          i += closing[0].length;
          continue;
        }
        if (source[i + 1] === '>') {
          stack.push({ kind: 'tag', name: '' });
          i += 2;
          continue;
        }
        if (/[A-Za-z_$]/.test(source[i + 1] ?? '')) {
          const tag = scanJsxTag(source, i);
          if (!tag) return undefined;
          if (!tag.selfClosing) stack.push({ kind: 'tag', name: tag.name });
          i = tag.end;
          continue;
        }
      }
      if (c === '{') stack.push({ kind: '{' });
      i++;
      continue;
    }
    if (c === '/' && source[i + 1] === '/') {
      lineComment = true;
      i += 2;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      blockComment = true;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      i++;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      stack.push({ kind: c });
      i++;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      const expected = c === ')' ? '(' : c === ']' ? '[' : '{';
      if (stack.pop()?.kind !== expected) return undefined;
      i++;
      continue;
    }
    if (c === '<' && isJsxStart(i)) {
      if (source[i + 1] === '/') return undefined;
      const tag = scanJsxTag(source, i);
      if (!tag) return undefined;
      if (!tag.selfClosing) stack.push({ kind: 'tag', name: tag.name });
      i = tag.end;
      continue;
    }
    i++;
  }
  if (blockComment) return undefined;
  let out = source;
  if (quote) out += quote;
  if (lineComment) out += '\n';
  for (let k = stack.length - 1; k >= 0; k--) {
    const frame = stack[k];
    out +=
      frame.kind === 'tag'
        ? '</' + frame.name + '>'
        : frame.kind === '('
          ? ')'
          : frame.kind === '['
            ? ']'
            : '}';
  }
  return out;
}

const moduleSyntaxHint = /(?:^|[;{}\n])\s*(?:import|export)\b|\bimport\s*\(/;

/** Guest programs are a single function body: module syntax and dynamic
 * imports can never resolve in the isolate, so fail them at compile time. */
function hasModuleSyntax(code: string) {
  if (!moduleSyntaxHint.test(code)) return false;
  try {
    const ast = parse(code, {
      sourceType: 'script',
      allowReturnOutsideFunction: true,
      plugins: ['jsx'],
    });
    let found = false;
    const visit = (value: unknown) => {
      if (found || !value || typeof value !== 'object') return;
      const node = value as { type?: unknown; children?: unknown };
      if (
        node.type === 'ImportDeclaration' ||
        node.type === 'ExportNamedDeclaration' ||
        node.type === 'ExportDefaultDeclaration' ||
        node.type === 'ExportAllDeclaration' ||
        node.type === 'ImportExpression' ||
        node.type === 'Import'
      ) {
        found = true;
        return;
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) child.forEach(visit);
        else if (child && typeof child === 'object') visit(child);
      }
    };
    visit(ast);
    return found;
  } catch {
    return true;
  }
}

function compileProgram(code: string): string | undefined {
  if (hasModuleSyntax(code)) return undefined;
  try {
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
    if (!result.code || result.code.length > 24000) return undefined;
    return result.code;
  } catch {
    return undefined;
  }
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
  let lastCompile: { code: string; result: string | undefined } | undefined;
  function compile(code: string) {
    if (lastCompile?.code === code) return lastCompile.result;
    const result = compileProgram(code);
    lastCompile = { code, result };
    return result;
  }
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
  // Keep arrays local to these properties. Expressions, actions and state
  // never acquire arbitrary array/object construction or property access.
  function labeledValues(arg: Node, choice: boolean) {
    if (
      arg.type !== 'ArrayExpression' ||
      !arg.elements.length ||
      arg.elements.length > (choice ? 8 : 50)
    )
      invalid();
    const seen = new Set<unknown>();
    return arg.elements.map((entry) => {
      if (!entry) invalid();
      let item: unknown;
      let label: string;
      if (entry.type === 'ArrayExpression') {
        const [key, expression] = entry.elements;
        if (entry.elements.length !== 2 || key?.type !== 'StringLiteral' || !expression) invalid();
        label = key.value.trim();
        // Missing observations are data gaps, not a numeric zero. Only a
        // chart pair may use a literal null; the value grammar is unchanged.
        item = !choice && expression.type === 'NullLiteral' ? null : value(expression);
      } else {
        if (!choice) invalid();
        item = value(entry);
        label = String(item).trim();
      }
      if (!label) invalid();
      if (choice) {
        if (typeof item === 'object' || seen.has(item)) invalid();
        seen.add(item);
      } else if (typeof item !== 'number' && typeof item !== 'object') invalid();
      return { label, value: item };
    });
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
    const layout = layouts.includes(name);
    if (!layout && !leaves.includes(name)) invalid();
    const id = 'jsx_' + nodes.length;
    const type = name === 'box' ? 'stack' : name === 'checkbox' ? 'toggle' : name;
    const row: Row = { id, type };
    const parent = parents.at(-1);
    if (parent) row.parent = parent.id;
    else if (nodes.length && !scripts) invalid();
    else row.state = state;
    const allowed = layout
      ? ['title', 'description', 'columns']
      : (attributes.get(type) ?? ['value', 'label', 'max', 'unit']);
    const seen = new Set<string>();
    for (const attr of el.openingElement.attributes) {
      if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier' || !attr.value)
        invalid();
      const key = attr.name.name;
      if ((key !== 'when' && !allowed.includes(key)) || seen.has(key)) invalid();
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
      } else if (key === 'followUp') {
        /* Conversation-driving companion to the state-changing onClick: the
           button sends its text as a follow-up turn — the label declares the
           intent, so the reader's click is the confirmation. */
        row.action = { type: 'follow_up', text: value(arg) };
      } else if (key === 'bind') {
        if (
          arg.type !== 'Identifier' ||
          !Object.hasOwn(state, arg.name) ||
          (type === 'slider' && typeof state[arg.name] !== 'number') ||
          (type === 'toggle' && typeof state[arg.name] !== 'boolean')
        )
          invalid();
        row.bind = arg.name;
      } else if (key === 'options' || key === 'points') {
        row[key] = labeledValues(arg, key === 'options');
      } else row[key] = value(arg);
    }
    if (type === 'choice') {
      const initial = state[String(row.bind)];
      if (
        !Array.isArray(row.options) ||
        !row.options.some((option) => option.value === initial) ||
        row.options.some((option) => typeof option.value !== typeof initial)
      )
        invalid();
    }
    if (type === 'chart') {
      row.kind ??= 'bar';
      if (!row.points || (row.kind !== 'bar' && row.kind !== 'line')) invalid();
    }
    if (typeof row.unit === 'string' && row.unit.trim()) {
      // Native readers already know suffix and displayValue.
      row.suffix = ' ' + row.unit.trim();
      if (type === 'slider')
        row.displayValue = { op: 'concat', args: [{ state: row.bind }, row.suffix] };
    }
    if (
      ((type === 'slider' || type === 'toggle' || type === 'choice') && !row.bind) ||
      (type === 'button' && !row.action) ||
      /* A button is one action. Both attributes present means the later one
         would silently overwrite the earlier — reject instead of guessing. */
      (type === 'button' && seen.has('onClick') && seen.has('followUp'))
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
        const compiled = compile(code);
        if (!compiled) invalid();
        const parent = parents.at(-1);
        nodes.push({
          id: 'jsx_' + nodes.length,
          type: 'ui-program',
          source: compiled,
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
    preview(raw: string): Row | undefined {
      if (script) {
        const code = [...script, raw].join('\n');
        if (!code.trim()) return undefined;
        const closed = autoCloseJs(code);
        if (!closed || !/render\s*\(\s*[^\s)]/.test(closed)) return undefined;
        const compiled = compile(closed);
        if (!compiled) return undefined;
        const parent = parents.at(-1);
        return {
          id: 'jsx_' + nodes.length,
          type: 'ui-program',
          source: compiled,
          ...(parent ? { parent: parent.id } : {}),
        };
      }
      const candidate = autoCloseJsxLine(raw);
      if (!candidate) return undefined;
      const savedNodes = nodes.length;
      const savedParents = parents.length;
      const savedBudget = budget;
      const savedRemaining = remaining;
      const savedPhotos = photos;
      const savedScripts = scripts;
      try {
        const tag = /^<(box|panel|grid|stack)(?:\s|>)/.exec(candidate)?.[1];
        const open =
          !!tag &&
          candidate.endsWith('>') &&
          !candidate.endsWith('/>') &&
          !candidate.endsWith('</' + tag + '>');
        const el = parseExpression(open ? candidate + '</' + tag + '>' : candidate, {
          plugins: ['jsx'],
        });
        if (el.type !== 'JSXElement' || (open && el.children.length)) return undefined;
        element(el, open);
        return nodes.length > savedNodes ? nodes[savedNodes] : undefined;
      } catch {
        return undefined;
      } finally {
        nodes.length = savedNodes;
        parents.length = savedParents;
        budget = savedBudget;
        remaining = savedRemaining;
        photos = savedPhotos;
        scripts = savedScripts;
      }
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
