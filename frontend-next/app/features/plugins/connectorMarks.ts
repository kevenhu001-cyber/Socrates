import githubMark from './github.svg?url';
import notionMark from './notion.svg?url';
const figmaMark =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><path fill="#0acf83" d="M50 300c27.6 0 50-22.4 50-50v-50H50c-27.6 0-50 22.4-50 50s22.4 50 50 50z"/><path fill="#a259ff" d="M0 150c0-27.6 22.4-50 50-50h50v100H50c-27.6 0-50-22.4-50-50z"/><path fill="#f24e1e" d="M0 50C0 22.4 22.4 0 50 0h50v100H50C22.4 100 0 77.6 0 50z"/><path fill="#ff7262" d="M100 0h50c27.6 0 50 22.4 50 50s-22.4 50-50 50h-50V0z"/><path fill="#1abcfe" d="M200 150c0 27.6-22.4 50-50 50s-50-22.4-50-50 22.4-50 50-50 50 22.4 50 50z"/></svg>',
  );

/* The shared connector-icons pack ships one real vendor mark per service.
   Filenames normalise to connector ids exactly like `markKey` does, so
   `oc_google_drive`, `google_drive` and `googledrive` all hit
   `googledrive.svg`. SVG is preferred; PNG only fills the gaps no vendor
   SVG exists for. */
const svgModules = import.meta.glob<string>('./connector-icons/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const pngModules = import.meta.glob<string>('./connector-icons/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

function markKey(id: string) {
  return id
    .toLowerCase()
    .replace(/^oc_?/, '')
    .replace(/[^a-z0-9]/g, '');
}

const connectorMarks = new Map<string, string>();
for (const modules of [pngModules, svgModules]) {
  for (const [file, url] of Object.entries(modules)) {
    const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.(svg|png)$/i, '');
    connectorMarks.set(markKey(name), url);
  }
}

/* Marks that live outside the shared pack — kept beside this module. */
const localMarks: Record<string, string> = {
  github: githubMark,
  notion: notionMark,
  figma: figmaMark,
};

/* Connector ids whose normalised form is not the asset filename. */
const markAliases: Record<string, string> = {
  feishuappbot: 'feishu',
  lark: 'feishu',
  gdrive: 'googledrive',
  discordbot: 'discord',
  telegrambot: 'telegram',
  chatapiforwhatsapp: 'whatsapp',
  '1password': 'onepassword',
  front: 'frontapp',
  elevenreader: 'elevenlabs',
  baidunetdisk: 'baidu',
  baiducloud: 'baidu',
  qq: 'qqmail',
};

export function connectorMark(id: string) {
  const key = markKey(id);
  return localMarks[key] ?? connectorMarks.get(markAliases[key] ?? key);
}

/* Marks painted only in near-black tones vanish on the dark surface, so
   surfaces flag them and CSS inverts the glyph (see .mark[data-mono]).
   Filled-tile and colour marks need no adaptation. */
const monochromeMarks = new Set(['github', 'notion', 'openai', 'elevenlabs', 'encharge']);
export function connectorMarkIsMono(id: string) {
  return monochromeMarks.has(markKey(id));
}

export function toolMark(name: string) {
  const key = name.toLowerCase().replace(/^oc_?/, '');
  const [service, subservice] = key.split('_');
  return connectorMark(service) || connectorMark(service + (subservice ?? ''));
}

export function toolMarkIsMono(name: string) {
  const key = name.toLowerCase().replace(/^oc_?/, '');
  const [service, subservice] = key.split('_');
  const resolved = connectorMark(service) ? service : service + (subservice ?? '');
  return monochromeMarks.has(markKey(resolved));
}
