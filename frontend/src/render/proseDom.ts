/** Update renderer-owned prose in place while retaining unchanged blocks,
 * inline nodes, text selections, table scroll/focus and rich widgets. */
const TABLE_ROOT = '.ds-table-wrap, .ds-table';
const canonicalCode = new WeakMap<Element, Element>();
const canonicalViz = new WeakMap<HTMLElement, Map<string, Element>>();

interface ReconcileContext {
  previousViz: ReadonlyMap<string, Element>;
}

/** Code chrome is an owned wrapper around the parser's PRE, not a new
 * Markdown block. Match by the logical parser node while retaining the
 * wrapper, action root and focus in the live DOM. */
function logicalNode(node: Node): Node {
  const element = asElement(node);
  if (element?.classList.contains('code-block-wrap')) {
    const pre = element.querySelector(':scope > .code-block-header + pre');
    if (pre) return pre;
  }
  return node;
}

function codeNodes(node: Node): Element[] {
  const element = asElement(node);
  if (!element) return [];
  return element.matches('pre') ? [element] : Array.from(element.querySelectorAll('pre'));
}

function cloneTracked(node: Node): Node {
  const clone = node.cloneNode(true);
  const originals = codeNodes(node);
  codeNodes(clone).forEach((code, index) => {
    canonicalCode.set(code, originals[index].cloneNode(true) as Element);
  });
  return clone;
}

function collectViz(
  root: HTMLElement,
  previous: ReadonlyMap<string, Element>,
): Map<string, Element> {
  const entries = new Map<string, Element>();
  for (const widget of root.querySelectorAll('.viz[id]')) {
    const prior = previous.get(widget.id);
    entries.set(
      widget.id,
      prior?.isEqualNode(widget) ? prior : (widget.cloneNode(true) as Element),
    );
  }
  return entries;
}

function asElement(node: Node): Element | null {
  return node.nodeType === 1 ? (node as Element) : null;
}

function containsTable(element: Element | null): boolean {
  return !!element && (element.matches(TABLE_ROOT) || !!element.querySelector('.ds-table'));
}

function syncAttributes(current: Element, next: Element): void {
  for (const attribute of [...current.attributes]) {
    if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
  }
  for (const attribute of [...next.attributes]) {
    if (current.getAttribute(attribute.name) !== attribute.value)
      current.setAttribute(attribute.name, attribute.value);
  }
}

function replaceWithClone(current: Node, next: Node): void {
  // The root is a clone of the same host; replacement only handles its children.
  if (current.parentNode) current.parentNode.replaceChild(cloneTracked(next), current);
}

/* Update only the changed middle of a text node. Keeping the node itself
   (rather than replacing it) preserves a selection anchor inside a growing
   paragraph and avoids rebuilding the surrounding inline markup. */
function syncTextData(current: Node, next: Node): void {
  const target = current as CharacterData;
  const oldValue = target.nodeValue || '';
  const nextValue = next.nodeValue || '';
  if (oldValue === nextValue) return;
  let prefix = 0;
  const maxPrefix = Math.min(oldValue.length, nextValue.length);
  while (prefix < maxPrefix && oldValue.charCodeAt(prefix) === nextValue.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  const maxSuffix = Math.min(oldValue.length - prefix, nextValue.length - prefix);
  while (
    suffix < maxSuffix &&
    oldValue.charCodeAt(oldValue.length - 1 - suffix) ===
      nextValue.charCodeAt(nextValue.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  target.replaceData(
    prefix,
    oldValue.length - prefix - suffix,
    nextValue.slice(prefix, nextValue.length - suffix),
  );
}

function compatibleNode(current: Node, next: Node): boolean {
  const logical = logicalNode(current);
  const currentViz = asElement(logical)?.matches('.viz[id]');
  const nextViz = asElement(next)?.matches('.viz[id]');
  if (currentViz || nextViz) {
    return !!currentViz && !!nextViz && asElement(logical)?.id === asElement(next)?.id;
  }
  return logical.nodeType === next.nodeType && logical.nodeName === next.nodeName;
}

function reconcileNonTableChildren(
  current: Node,
  existingChildren: Node[],
  children: Node[],
  inTable: boolean,
  context: ReconcileContext,
): void {
  let prefix = 0;
  const maxPrefix = Math.min(existingChildren.length, children.length);
  while (prefix < maxPrefix && compatibleNode(existingChildren[prefix], children[prefix])) {
    reconcile(existingChildren[prefix], children[prefix], context, inTable);
    prefix += 1;
  }
  let currentEnd = existingChildren.length - 1;
  let nextEnd = children.length - 1;
  while (
    currentEnd >= prefix &&
    nextEnd >= prefix &&
    compatibleNode(existingChildren[currentEnd], children[nextEnd])
  ) {
    reconcile(existingChildren[currentEnd], children[nextEnd], context, inTable);
    currentEnd -= 1;
    nextEnd -= 1;
  }
  /* Anchor insertion at the first surviving suffix node, not at a node
     that the removal loop is about to detach. */
  const reference = existingChildren[currentEnd + 1] || null;
  for (let index = prefix; index <= currentEnd; index++)
    current.removeChild(existingChildren[index]);
  for (let index = prefix; index <= nextEnd; index++) {
    current.insertBefore(cloneTracked(children[index]), reference);
  }
}

function reconcileTableChildren(
  current: Node,
  existingChildren: Node[],
  children: Node[],
  withinTable: boolean,
  context: ReconcileContext,
): void {
  children.forEach((child, index) => {
    const existing = existingChildren[index];
    if (existing) reconcile(existing, child, context, withinTable);
    else current.appendChild(cloneTracked(child));
  });
  while (current.childNodes.length > children.length) current.removeChild(current.lastChild!);
}

/** Widget internals are runtime-owned; compare parser snapshots instead.
 * A changed PRE still reconciles its children so the wrapper stays mounted. */
function reconcileOwnedElement(
  current: Element,
  next: Element,
  context: ReconcileContext,
): boolean {
  if (next.matches('.viz[id]')) {
    const prior = context.previousViz.get(next.id);
    if (!prior?.isEqualNode(next) && !current.isEqualNode(next)) replaceWithClone(current, next);
    return true;
  }
  if (!next.matches('pre')) return false;
  const prior = canonicalCode.get(current);
  if (prior?.isEqualNode(next)) return true;
  canonicalCode.set(current, next.cloneNode(true) as Element);
  return false;
}

function reconcile(
  current: Node,
  next: Node,
  context: ReconcileContext,
  inTable = false,
  root = false,
): void {
  if (!compatibleNode(current, next)) {
    replaceWithClone(current, next);
    return;
  }
  current = logicalNode(current);
  const currentElement = asElement(current);
  const nextElement = asElement(next);
  if (currentElement && nextElement && reconcileOwnedElement(currentElement, nextElement, context))
    return;
  if (current.isEqualNode(next)) return;
  if (current.nodeType === 3 || current.nodeType === 8) {
    syncTextData(current, next);
    return;
  }
  if (!currentElement || !nextElement) {
    replaceWithClone(current, next);
    return;
  }

  const tablePath = inTable || containsTable(nextElement);
  syncAttributes(currentElement, nextElement);
  const children = [...next.childNodes];
  const existingChildren = [...current.childNodes];
  const withinTable = inTable || !!nextElement.matches(TABLE_ROOT);

  if (!tablePath || root) {
    reconcileNonTableChildren(current, existingChildren, children, inTable, context);
  } else {
    reconcileTableChildren(current, existingChildren, children, withinTable, context);
  }
}

export function updateProseDom(host: HTMLElement, html: string): void {
  const template = host.ownerDocument.createElement('template');
  // dom-html: parse — template parses the next tree; reconcile() moves nodes
  template.innerHTML = html;
  const next = host.cloneNode(false) as HTMLElement;
  next.append(template.content);
  const previousViz = canonicalViz.get(host) ?? new Map();
  reconcile(host, next, { previousViz }, false, true);
  canonicalViz.set(host, collectViz(next, previousViz));
}
