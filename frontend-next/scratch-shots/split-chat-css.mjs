import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import postcss from 'postcss';
const A = ['ChatPage.tsx','composerTools.tsx','models.tsx','Dictation.tsx','ComposerAttachmentCard.tsx','ComposerAttachmentList.tsx','FollowupChips.tsx','ScaffoldText.tsx','FindInConversation.tsx','HistoryReveal.tsx','RichText.tsx','AttachmentLibraryPicker.tsx','ComposerConnectors.tsx','Workbench.tsx','ConversationFileDock.tsx'].map((f) => 'app/features/chat/' + f);
const all = execSync('git ls-files app', { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'));
const importers = all.filter((f) => /chat\.module\.css/.test(readFileSync(f, 'utf8')));
const B = importers.filter((f) => !A.includes(f));
const srcOf = (f) => readFileSync(f, 'utf8');
const ASrc = A.map(srcOf).join('\n'), BSrc = B.map(srcOf).join('\n');
const esc = (s) => s.replace(/[^A-Za-z0-9_-]/g, (c) => String.fromCharCode(92) + c);
const ownersOf = (cls) => {
  const re = new RegExp('(^|[^A-Za-z0-9_-])styles[.]' + esc(cls) + '(?![A-Za-z0-9_-])', 'm');
  const a = re.test(ASrc), b = re.test(BSrc);
  return a && b ? 'shared' : a ? 'composer' : b ? 'transcript' : 'unknown';
};
const memo = new Map();
const classesIn = (selector) => [...selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]);
const nodeOwners = (node) => {
  const out = new Set();
  for (const c of classesIn(node.selector)) {
    if (!memo.has(c)) memo.set(c, ownersOf(c));
    out.add(memo.get(c));
  }
  return [...out];
};
const unknown = [];
const root = postcss.parse(readFileSync('app/features/chat/chat.module.css', 'utf8'));
const outs = { composer: postcss.root(), transcript: postcss.root(), shared: postcss.root() };
const order = ['composer', 'transcript', 'shared'];
for (const node of root.nodes) {
  if (node.type === 'rule') {
    const o = nodeOwners(node);
    const owner = o.length === 1 ? o[0] : o.length === 0 ? 'unknown' : o.includes('unknown') ? 'unknown' : 'shared';
    if (owner === 'unknown') unknown.push(node.selector); 
    (outs[owner] ?? outs.shared).append(node.clone());
  } else if (node.type === 'atrule' && node.nodes) {
    const buckets = {};
    for (const child of node.nodes) {
      if (child.type !== 'rule') { buckets.shared ??= []; buckets.shared.push(child.clone()); continue; }
      const o = nodeOwners(child);
      const owner = o.length === 1 ? o[0] : o.length === 0 ? 'unknown' : o.includes('unknown') ? 'unknown' : 'shared';
      if (owner === 'unknown') unknown.push(child.selector);
      buckets[owner === 'unknown' ? 'shared' : owner] ??= [];
      buckets[owner === 'unknown' ? 'shared' : owner].push(child.clone());
    }
    for (const [k, kids] of Object.entries(buckets)) {
      const at = node.clone({ nodes: [] });
      for (const k2 of kids) at.append(k2);
      outs[k].append(at);
    }
  } else outs.shared.append(node.clone());
}
for (const [k, v] of Object.entries(outs)) {
  writeFileSync(`scratch-shots/chat-${k}.css`, v.toString().replace(/\n{3,}/g, '\n\n'));
  console.log(k, v.toString().split('\n').length);
}
console.log('unknown selectors', unknown.length); console.log(unknown.slice(0, 60).join('\n'));
console.log('B files', B.length);
