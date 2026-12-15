import { unzipSync } from 'fflate';
import {
  childrenByLocal,
  descendantsByLocal,
  firstChildByLocal,
  parseXml,
  xfrmOf,
  type EmuBox,
} from '../preview/ooxml';
import type { LibraryEntry, Translate } from '../types';
import { readOriginal } from './readOriginal';
import { palettes, type SlideElement, type SlidesDocument, type StudioSlide } from './studioTypes';

const MAX_XML = 8 * 1024 * 1024;
const MAX_MEDIA = 24 * 1024 * 1024;
const MAX_PICTURE = 8 * 1024 * 1024;
const MAX_DECK = 3_000_000;
const ELEMENT_LIMIT = 100;
const targetWidth = 12192000;
const targetHeight = 6858000;
const packageOrigin = 'https://presentation.invalid';
const xmlPart =
  /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|(?:slides|slideLayouts|slideMasters|notesSlides)\/(?:_rels\/)?(?:slide|slideLayout|slideMaster|notesSlide)[0-9]+\.xml(?:\.rels)?)$/;
const imagePart = /^ppt\/media\/[^/\\]+\.(?:png|jpe?g|webp)$/i;
type Picture = Extract<SlideElement, { kind: 'image' }>;
type TextStyle = Pick<
  Extract<SlideElement, { kind: 'text' }>,
  'fontFace' | 'fontSize' | 'bold' | 'italic' | 'align' | 'color'
>;

const child = (node: Element | null, name: string) => (node ? firstChildByLocal(node, name) : null);
const children = (node: Element | null, name: string) => (node ? childrenByLocal(node, name) : []);
const first = (node: Element | null, name: string) =>
  node ? (descendantsByLocal(node, name)[0] ?? null) : null;
const relationId = (node: Element | null, name: string) =>
  node
    ? [...node.attributes].find(
        (attr) => attr.localName === name && attr.namespaceURI?.endsWith('/relationships'),
      )?.value
    : undefined;
const sixHex = (color: string | null | undefined) =>
  color && /^[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : undefined;
const within = (value: number, max: number) => Math.max(0, Math.min(max, value));
const same = (a: number, b: number) => Math.abs(a - b) <= 0.000001;

function transformOf(shape: Element) {
  return child(child(shape, 'spPr'), 'xfrm');
}

function hasTransformEffects(shape: Element) {
  const transform = transformOf(shape);
  return Boolean(
    Number(transform?.getAttribute('rot')) ||
    /^(1|true)$/.test(transform?.getAttribute('flipH') ?? '') ||
    /^(1|true)$/.test(transform?.getAttribute('flipV') ?? ''),
  );
}

function textProperties(
  options: (Element | null)[],
  align: TextStyle['align'],
  scale: number,
  defaultSize: number,
): TextStyle {
  const attr = (name: string) =>
    options.find((node) => node?.hasAttribute(name))?.getAttribute(name);
  const font = Number(attr('sz')) / 100;
  const fontFace =
    options
      .flatMap((node) => [
        child(node, 'latin')?.getAttribute('typeface'),
        child(node, 'ea')?.getAttribute('typeface'),
      ])
      .find((value) => value && value.length <= 128 && !value.startsWith('+')) || undefined;
  const fill = options
    .map((node) => child(child(node, 'solidFill'), 'srgbClr')?.getAttribute('val'))
    .find(Boolean);
  const bool = (name: string) => {
    const value = attr(name);
    return value === undefined ? undefined : /^(1|true)$/.test(value ?? '');
  };
  return {
    fontFace,
    fontSize: Math.max(1, Math.min(400, (font > 0 ? font : defaultSize) * scale)),
    color: sixHex(fill),
    bold: bool('b'),
    italic: bool('i'),
    align,
  };
}

function readText(body: Element, scale = 1, defaultSize = 24) {
  let firstStyle: TextStyle | undefined;
  let mixed = false;
  const defaultRun = first(child(body, 'lstStyle'), 'defRPr');
  const lines = children(body, 'p').map((paragraph) => {
    const props = child(paragraph, 'pPr');
    const alignment = props?.getAttribute('algn');
    const align = alignment === 'ctr' ? 'center' : alignment === 'r' ? 'right' : 'left';
    if (
      alignment === 'just' ||
      [...(props?.children ?? [])].some(
        (node) => node.localName.startsWith('bu') && node.localName !== 'buNone',
      )
    )
      mixed = true;
    return [...paragraph.children]
      .map((run) => {
        if (run.localName === 'br') return '\n';
        if (run.localName !== 'r' && run.localName !== 'fld') return '';
        const text = child(run, 't')?.textContent ?? '';
        if (text.trim()) {
          const runProps = child(run, 'rPr');
          const style = textProperties(
            [runProps, child(props, 'defRPr'), defaultRun],
            align,
            scale,
            defaultSize,
          );
          if (!firstStyle) firstStyle = style;
          else if (
            Object.keys(style).some(
              (key) => style[key as keyof TextStyle] !== firstStyle?.[key as keyof TextStyle],
            )
          )
            mixed = true;
          if (child(child(runProps, 'solidFill'), 'schemeClr') || runProps?.hasAttribute('u'))
            mixed = true;
        }
        return text;
      })
      .join('');
  });
  return { text: lines.join('\n').trim(), style: firstStyle, mixed };
}

function placeholder(shape: Element) {
  return first(child(shape, 'nvSpPr'), 'ph');
}

function layoutBox(shape: Element, templates: (Element | null)[]) {
  const ph = placeholder(shape);
  if (!ph) return null;
  const idx = ph.getAttribute('idx');
  const type = ph.getAttribute('type') ?? 'body';
  for (const root of templates) {
    const shapes = children(first(root, 'spTree'), 'sp');
    const matches = (candidate: Element) => {
      const other = placeholder(candidate);
      return (
        other &&
        (idx !== null
          ? idx === other.getAttribute('idx')
          : type === (other.getAttribute('type') ?? 'body'))
      );
    };
    const match = shapes.find(matches);
    if (match) {
      const box = xfrmOf(match);
      if (box) return box;
    }
  }
  return null;
}

function photoType(data: Uint8Array) {
  if (
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  )
    return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (
    String.fromCharCode(...data.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...data.subarray(8, 12)) === 'WEBP'
  )
    return 'image/webp';
}

async function pictureData(bytes: Uint8Array, limit: number) {
  const type = photoType(bytes);
  if (!type || limit < 1024) return undefined;
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type }));
  try {
    if (
      Math.ceil(bytes.length / 3) * 4 + 32 <= limit &&
      Math.max(bitmap.width, bitmap.height) <= 2048
    ) {
      let binary = '';
      for (let start = 0; start < bytes.length; start += 8192)
        binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
      return 'data:' + type + ';base64,' + btoa(binary);
    }
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    const maxEdge = Math.max(bitmap.width, bitmap.height);
    for (let edge = Math.min(1400, maxEdge); edge >= 32; edge = Math.floor(edge * 0.7)) {
      canvas.width = Math.max(1, Math.round((bitmap.width * edge) / maxEdge));
      canvas.height = Math.max(1, Math.round((bitmap.height * edge) / maxEdge));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL(type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.83);
      if (data.length <= limit) return data;
    }
  } finally {
    bitmap.close();
  }
}

function imageCrop(shape: Element) {
  const rect = child(child(shape, 'blipFill'), 'srcRect');
  const [l, t, r, b] = ['l', 't', 'r', 'b'].map((name) => Number(rect?.getAttribute(name) ?? 0));
  const cropped = [l, t, r, b].some((value) => value !== 0);
  const centered = l >= 0 && t >= 0 && same(l, r) && same(t, b) && !(l > 0 && t > 0);
  return {
    fit: cropped && centered ? ('cover' as const) : ('contain' as const),
    approximate: cropped && !centered,
  };
}

export async function importPptxCopy(
  entry: LibraryEntry,
  t: Translate,
): Promise<{ presentation: SlidesDocument; notice?: string }> {
  const tooLarge = () =>
    new Error(
      t({ en: 'The presentation exceeds the import limits.', zh: '这个演示文稿超过导入限制。' }),
    );
  const file = await readOriginal(entry, t);
  let expandedXml = 0;
  let expandedImages = 0;
  const bytes = unzipSync(file, {
    filter: ({ name, originalSize }) => {
      if (xmlPart.test(name)) {
        expandedXml += originalSize;
        if (expandedXml > MAX_XML) throw tooLarge();
        return true;
      }
      if (
        !imagePart.test(name) ||
        originalSize > MAX_PICTURE ||
        expandedImages + originalSize > MAX_MEDIA
      )
        return false;
      expandedImages += originalSize;
      return true;
    },
  });
  const decoder = new TextDecoder();
  const cache = new Map<string, Element>();
  const xml = (name: string) => {
    if (!Object.hasOwn(bytes, name)) return null;
    if (!cache.has(name)) cache.set(name, parseXml(decoder.decode(bytes[name])).documentElement);
    return cache.get(name) ?? null;
  };
  const relationships = (name: string) => {
    const slash = name.lastIndexOf('/') + 1;
    const markup = xml(name.slice(0, slash) + '_rels/' + name.slice(slash) + '.rels');
    const rels = new Map<string, { path: string; role: string }>();
    for (const rel of children(markup, 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
      const url = new URL(target, packageOrigin + '/' + name);
      if (url.origin !== packageOrigin || url.search || url.hash) continue;
      const path = decodeURIComponent(url.pathname.slice(1));
      if (xmlPart.test(path) || imagePart.test(path))
        rels.set(id, { path, role: rel.getAttribute('Type')?.split('/').at(-1) ?? '' });
    }
    return rels;
  };
  const presentation = xml('ppt/presentation.xml');
  const rels = relationships('ppt/presentation.xml');
  const parts = children(child(presentation, 'sldIdLst'), 'sldId').map(
    (slide) => rels.get(relationId(slide, 'id') ?? '')?.path,
  );
  if (
    !parts.length ||
    parts.some((part) => !part || !/^ppt\/slides\/slide[0-9]+\.xml$/.test(part) || !xml(part))
  ) {
    throw new Error(
      t({
        en: 'No complete slide list was found in this PPTX.',
        zh: '没有找到完整可读的幻灯片列表。',
      }),
    );
  }
  if (parts.length > 80) throw tooLarge();

  const size = child(presentation, 'sldSz');
  const width = Number(size?.getAttribute('cx')) || targetWidth;
  const height = Number(size?.getAttribute('cy')) || targetHeight;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0)
    throw tooLarge();
  const fitted = Math.abs(width / height - targetWidth / targetHeight) > 0.002;
  const scale = Math.min(targetWidth / width, targetHeight / height);
  const padX = (targetWidth - width * scale) / 2;
  const padY = (targetHeight - height * scale) / 2;
  const frame = (box: EmuBox) => {
    const x = within(((box.x * scale + padX) * 100) / targetWidth, 100);
    const y = within(((box.y * scale + padY) * 100) / targetHeight, 100);
    return {
      x,
      y,
      w: within((box.w * scale * 100) / targetWidth, 100 - x),
      h: within((box.h * scale * 100) / targetHeight, 100 - y),
    };
  };
  const titlePlaceholder = /^(?:title|ctrTitle)$/;
  let approximate = false;
  let skipped = 0;
  const backgrounds = new Set<string>();
  const images: { element: Picture; path: string }[] = [];
  const slides: StudioSlide[] = [];
  for (const part of parts as string[]) {
    const root = xml(part);
    const slideRels = relationships(part);
    const related = (role: string) =>
      [...slideRels.values()].find((rel) => rel.role === role)?.path;
    const layoutPath = related('slideLayout');
    const layout = layoutPath ? xml(layoutPath) : null;
    const masterPath = layoutPath
      ? [...relationships(layoutPath).values()].find((rel) => rel.role === 'slideMaster')?.path
      : undefined;
    const master = masterPath ? xml(masterPath) : null;
    const background = child(child(root, 'cSld'), 'bg');
    const fill = sixHex(
      child(child(child(background, 'bgPr'), 'solidFill'), 'srgbClr')?.getAttribute('val'),
    );
    backgrounds.add(fill ?? 'FFFFFF');
    if ((background && !fill) || child(root, 'timing') || child(root, 'transition'))
      approximate = true;
    const notesPath = related('notesSlide');
    const notesRoot = notesPath ? xml(notesPath) : null;
    const notes = children(first(notesRoot, 'spTree'), 'sp')
      .filter((shape) => placeholder(shape)?.getAttribute('type') === 'body')
      .map((shape) => child(shape, 'txBody'))
      .filter((body): body is Element => Boolean(body))
      .map((body) => readText(body).text)
      .join('\n\n');
    const elements: SlideElement[] = [];
    let fallbackRow = 0;
    const tree = first(root, 'spTree');
    for (const shape of tree?.children ?? []) {
      if (
        shape.localName === 'nvGrpSpPr' ||
        shape.localName === 'grpSpPr' ||
        shape.localName === 'extLst'
      )
        continue;
      if (
        elements.length >= ELEMENT_LIMIT ||
        !['sp', 'pic'].includes(shape.localName) ||
        hasTransformEffects(shape)
      ) {
        skipped++;
        continue;
      }
      let raw = xfrmOf(shape) ?? layoutBox(shape, [layout, master]);
      if (shape.localName === 'sp') {
        const txt = child(shape, 'txBody');
        const heading = titlePlaceholder.test(placeholder(shape)?.getAttribute('type') ?? '');
        const text = txt && readText(txt, scale, heading ? 38 : 24);
        if (!text?.text || !text.style) {
          skipped++;
          continue;
        }
        if (!raw) {
          const y = heading ? 0.08 : Math.min(0.82, 0.24 + 0.15 * fallbackRow++);
          raw = { x: 0.07 * width, y: y * height, w: 0.86 * width, h: 0.16 * height };
          approximate = true;
        }
        if (
          text.mixed ||
          text.text.length > 120_000 ||
          child(child(shape, 'spPr'), 'solidFill') ||
          child(child(shape, 'spPr'), 'effectLst')
        )
          approximate = true;
        const box = frame(raw);
        if (box.w < 0.000001 || box.h < 0.000001) {
          skipped++;
          continue;
        }
        if (raw.x < 0 || raw.y < 0 || raw.x + raw.w > width || raw.y + raw.h > height)
          approximate = true;
        elements.push({
          id: crypto.randomUUID(),
          kind: 'text',
          ...box,
          ...text.style,
          text: text.text.slice(0, 120_000),
        });
        continue;
      }
      const target = slideRels.get(
        relationId(child(child(shape, 'blipFill'), 'blip'), 'embed') ?? '',
      );
      if (!raw || !target || target.role !== 'image' || !Object.hasOwn(bytes, target.path)) {
        skipped++;
        continue;
      }
      const box = frame(raw);
      if (box.w < 0.000001 || box.h < 0.000001) {
        skipped++;
        continue;
      }
      const crop = imageCrop(shape);
      if (
        crop.approximate ||
        raw.x < 0 ||
        raw.y < 0 ||
        raw.x + raw.w > width ||
        raw.y + raw.h > height
      )
        approximate = true;
      const alt =
        child(child(shape, 'nvPicPr'), 'cNvPr')?.getAttribute('descr')?.slice(0, 1000) || undefined;
      const picture: Picture = {
        id: crypto.randomUUID(),
        kind: 'image',
        src: '',
        alt,
        fit: crop.fit,
        ...box,
      };
      images.push({ element: picture, path: target.path });
      elements.push(picture);
    }
    const text = elements.filter((element) => element.kind === 'text');
    slides.push({
      id: crypto.randomUUID(),
      title: text[0]?.text ?? '',
      body: text
        .slice(1)
        .map((element) => element.text)
        .join('\n'),
      notes,
      layout: slides.length === 0 ? 'title' : 'content',
      elements,
    });
  }

  const theme =
    backgrounds.size === 1
      ? (Object.keys(palettes) as (keyof typeof palettes)[]).find((key) =>
          backgrounds.has(palettes[key].background),
        )
      : undefined;
  if (!theme) approximate = true;
  const base =
    entry.name
      .replace(/\.pptx$/i, '')
      .trim()
      .slice(0, 225) || t({ en: 'Presentation', zh: '演示文稿' });
  const deck: SlidesDocument = {
    kind: 'slides',
    theme: theme ?? 'ink',
    title: base + t({ en: ' · editable copy', zh: ' · 可编辑副本' }),
    slides,
  };
  let available = MAX_DECK - JSON.stringify(deck).length;
  if (available <= 0) throw tooLarge();
  const cached = new Map<string, string>();
  for (const [index, item] of images.entries()) {
    const budget = Math.min(450_000, Math.floor(available / (images.length - index)));
    let src = cached.get(item.path);
    if (!src || src.length > budget) {
      src = await pictureData(bytes[item.path], budget).catch(() => undefined);
      if (src) cached.set(item.path, src);
    }
    if (!src) {
      skipped++;
      continue;
    }
    item.element.src = src;
    available -= src.length;
  }
  for (const slide of slides)
    slide.elements = slide.elements?.filter(
      (element) => element.kind !== 'image' || Boolean(element.src),
    );
  if (skipped && !slides.some((slide) => slide.elements?.length || slide.notes)) {
    throw new Error(
      t({
        en: 'No supported text, pictures, or notes were found. The original was kept.',
        zh: '没有可导入的文字、图片或备注，原文件已保留。',
      }),
    );
  }
  const warnings = [
    skipped
      ? t({
          en: skipped + (skipped === 1 ? ' object' : ' objects') + ' could not be imported.',
          zh: '未能导入 ' + skipped + ' 个对象。',
        })
      : '',
    approximate ? t({ en: 'Some formatting was simplified.', zh: '部分版式或格式已简化。' }) : '',
    fitted ? t({ en: 'Fitted to widescreen.', zh: '已等比适配宽屏。' }) : '',
  ].filter(Boolean);
  return {
    presentation: deck,
    notice: warnings.length
      ? warnings.concat(t({ en: 'Original kept.', zh: '原文件已保留。' })).join(' ')
      : undefined,
  };
}
