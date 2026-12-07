/**
 * Sync only the public SDK glyphs used by the web app. The SDK Icon barrel has
 * hundreds of exports. Neither the barrel nor React is needed by the lightweight
 * HTML renderer at runtime, and no client fetches a sprite or CDN script.
 * Run from frontend: node scripts/sync-apps-sdk-icons.mjs [--check]
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const roles = {
  activityTools: 'Tools',
  agent: 'Agent',
  analyze: 'BarChart',
  apps: 'ConnectApps',
  archive: 'Archive',
  arrowDown: 'ArrowDown',
  arrowRight: 'ArrowRight',
  arrowUp: 'ArrowUp',
  arrowUpRight: 'ArrowUpRight',
  assistant: 'Assistant',
  bell: 'Bell',
  bookmark: 'SavedXs',
  brain: 'Brain',
  branch: 'Branch',
  bug: 'Bug',
  bulb: 'Lightbulb',
  calendar: 'Calendar',
  camera: 'Camera',
  chat: 'Chat',
  check: 'Check',
  checkCircle: 'CheckCircle',
  chevronDown: 'ChevronDown',
  chevronLeft: 'ChevronLeft',
  chevronRight: 'ChevronRight',
  chevronUp: 'ChevronUp',
  clock: 'Clock',
  close: 'CloseBold',
  code: 'Code',
  comment: 'Comment',
  compass: 'Compass',
  copy: 'Copy',
  copyCheck: 'Check',
  dataControls: 'DataControls',
  display: 'Desktop',
  document: 'File',
  download: 'Download',
  edit: 'EditPencil',
  exam: 'Education',
  expand: 'Expand',
  eye: 'Eye',
  fileAudio: 'FileAudio',
  fileCode: 'FileCode',
  fileDocument: 'FileDocument',
  fileImage: 'FileImage',
  filePresentation: 'FilePresentation',
  fileSpreadsheet: 'FileSpreadsheet',
  fileVideo: 'FileVideo',
  fileZip: 'FileZip',
  flash: 'Bolt',
  folder: 'Folder',
  folderPlus: 'FolderPlus',
  gear: 'Settings',
  globe: 'Globe',
  grid: 'Grid',
  image: 'ImageSquare',
  images: 'Images',
  info: 'Info',
  knowledge: 'InternalKnowledge',
  languages: 'Translate',
  library: 'BookOpen',
  lifeBuoy: 'Help',
  link: 'Link',
  list: 'EmojiLists',
  logOut: 'Logout',
  microphone: 'Mic',
  minus: 'Minus',
  model: 'Cube',
  moon: 'Moon',
  more: 'DotsHorizontal',
  newChat: 'ComposeEditSquare',
  notebookCheck: 'NotebookCheck',
  panel: 'Sidebar',
  paperclip: 'PaperclipAttach',
  pause: 'PauseSm',
  personalization: 'Sparkles',
  pin: 'Pin',
  pinFilled: 'PinFilled',
  play: 'PlaySm',
  plug: 'Plugin',
  plus: 'PlusComposer',
  puzzle: 'ConnectApps',
  question: 'CircleQuestion',
  read: 'Document',
  refresh: 'ArrowRotateCw',
  regenerate: 'Regenerate',
  research: 'DeepSearchTelescope',
  robot: 'RobotHead',
  rotateCcw: 'ArrowRotateCcw',
  search: 'Search',
  share: 'Share',
  shield: 'ShieldCheck',
  sidebarMobile: 'SidebarMenuMobile',
  site: 'Desktop',
  skills: 'ToolsSkills',
  sliders: 'SettingsSlider',
  sparkles: 'Sparkles',
  speaker: 'SoundOnReadOutLoudSpeaker',
  stop: 'StopSm',
  storage: 'Storage',
  sun: 'Sun',
  table: 'TableCellsFilled',
  tag: 'Tag',
  tasks: 'Tasks',
  temporaryChat: 'ChatTemporary',
  terminal: 'Terminal',
  thinking: 'Lightbulb',
  thumbsDown: 'ThumbDown',
  thumbsDownFilled: 'ThumbDownFilled',
  thumbsUp: 'ThumbUp',
  thumbsUpFilled: 'ThumbUpFilled',
  trash: 'Trash',
  user: 'User',
  warning: 'Warning',
  waveform: 'Voice5BarsSoundwave',
  webSearch: 'GlobeRealTimeSearch',
  zoomIn: 'MagnifyingGlassSearch',
};

const entry = import.meta.resolve('@openai/apps-sdk-ui/components/Icon');
const sdkPackage = JSON.parse(await readFile(new URL('../../../../package.json', entry), 'utf8'));
assert.equal(sdkPackage.license, 'MIT');
const publicSvg = new Map(
  [
    ...(await readFile(new URL(entry), 'utf8')).matchAll(
      /export \{ default as (\w+) \} from "(\.\/svg\/\w+)";/g,
    ),
  ].map(([, symbol, path]) => [symbol, path]),
);
const standardViewBox = '0 0 24 24';
const geometries = new Map();
const nonstandardBoxes = {};
function geometry(element, inherited = {}) {
  if (Array.isArray(element)) return element.flatMap((child) => geometry(child, inherited));
  const { children, ...attrs } = element.props;
  for (const [key, value] of Object.entries(attrs)) {
    assert.ok(
      [
        'd',
        'fill',
        'fillRule',
        'clipRule',
        'cx',
        'cy',
        'r',
        'rx',
        'x',
        'y',
        'width',
        'height',
      ].includes(key),
      `Unexpected SVG attribute ${key}`,
    );
    assert.ok(typeof value === 'number' || typeof value === 'string');
    if (key === 'fill')
      assert.equal(value, 'currentColor', 'Handle non-monochrome glyphs separately');
  }
  const merged = { ...inherited, ...attrs };
  if (element.type === 'g') return geometry(children, merged);
  assert.ok(['path', 'circle', 'rect'].includes(element.type));
  assert.equal(children, undefined);
  return [[element.type, merged]];
}
for (const [role, symbol] of Object.entries(roles)) {
  assert.ok(publicSvg.has(symbol), `Unknown public SDK icon: ${symbol}`);
  if (!geometries.has(symbol)) {
    const { default: component } = await import(new URL(publicSvg.get(symbol) + '.js', entry));
    const svg = component({});
    assert.equal(svg.type, 'svg');
    const { viewBox, width, height, fill, children, ...other } = svg.props;
    assert.equal(fill, 'currentColor');
    assert.equal(width, '1em');
    assert.equal(height, '1em');
    assert.match(viewBox, /^0 0 \d+ \d+$/);
    assert.deepEqual(other, {});
    geometries.set(symbol, { viewBox, shapes: geometry(children) });
  }
  const { viewBox } = geometries.get(symbol);
  if (viewBox !== standardViewBox) nonstandardBoxes[role] = viewBox;
}
const license = (
  await readFile(new URL('../src/ui/icons/LICENSE.openai-apps-sdk-ui', import.meta.url), 'utf8')
).trimEnd();
const header = [
  '/*! @license OpenAI Apps SDK UI — MIT',
  ...license.split('\n').map((line) => ' *' + (line ? ' ' + line : '')),
  ' */',
  `// Generated from @openai/apps-sdk-ui@${sdkPackage.version}. Do not edit; run scripts/sync-apps-sdk-icons.mjs.`,
  '// https://github.com/openai/apps-sdk-ui/tree/main/src/components/Icon/svg',
  "import type { IconShape } from './iconShape';",
];
const extensionRoles = [
  'analyze',
  'image',
  'site',
  'research',
  'exam',
  'compass',
  'thinking',
  'skills',
  'document',
  'paperclip',
  'webSearch',
  'edit',
  'arrowDown',
];
const eagerSymbols = new Map(extensionRoles.map((role) => [roles[role], role]));
for (const role of extensionRoles)
  assert.equal(geometries.get(roles[role]).viewBox, standardViewBox);
const definitions = (eager) =>
  [...geometries]
    .filter(([symbol]) => eagerSymbols.has(symbol) === eager)
    .map(
      ([symbol, { shapes }]) =>
        `const ${symbol}: readonly IconShape[] = ${JSON.stringify(shapes)};`,
    );
async function emit(name, lines) {
  const target = new URL('../src/ui/icons/' + name + '.generated.ts', import.meta.url);
  const result = [...header, ...lines, ''].join('\n');
  if (process.argv.includes('--check'))
    assert.equal(
      await readFile(target, 'utf8'),
      result,
      `Run node scripts/sync-apps-sdk-icons.mjs to update ${name}.`,
    );
  else await writeFile(target, result);
}
// The bootstrap eagerly loads extension definitions and the transcript arrow. Splitting
// that small, closed subset lets the rest travel with the UI that actually uses it.
await emit('extensionGlyphs', [
  ...definitions(true),
  'export const EXTENSION_GLYPHS = {',
  ...extensionRoles.map((role) => `  ${role}: ${roles[role]},`),
  '} as const;',
]);
await emit('openaiGlyphs', [
  "import { EXTENSION_GLYPHS } from './extensionGlyphs.generated';",
  ...definitions(false),
  'export const OPENAI_GLYPHS = { ...EXTENSION_GLYPHS,',
  ...Object.entries(roles)
    .filter(([role]) => !extensionRoles.includes(role))
    .map(([role, symbol]) => {
      const alias = eagerSymbols.get(symbol);
      return `  ${role}: ${alias ? 'EXTENSION_GLYPHS.' + alias : symbol},`;
    }),
  '} as const;',
  `const nonstandardViewBoxes: Readonly<Partial<Record<keyof typeof OPENAI_GLYPHS, string>>> = ${JSON.stringify(nonstandardBoxes)};`,
  'export function isOpenAIGlyph(name: string): name is keyof typeof OPENAI_GLYPHS { return Object.prototype.hasOwnProperty.call(OPENAI_GLYPHS, name); }',
  `export function getGlyphViewBox(name: string): string { return (isOpenAIGlyph(name) && nonstandardViewBoxes[name]) || '${standardViewBox}'; }`,
]);
