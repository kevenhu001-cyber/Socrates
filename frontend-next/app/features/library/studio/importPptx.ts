import { unzipSync } from 'fflate';
import { apiResponse } from '../../../lib/api';
import { parseXml } from '../preview/ooxml';
import type { LibraryEntry, Translate } from '../types';
import { rawFileUrl } from '../utils';
import type { SlidesDocument } from './studioTypes';

const MAX_DOWNLOAD = 20 * 1024 * 1024;
const MAX_XML = 8 * 1024 * 1024;
const slideParts = /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide[0-9]+\.xml|_rels\/slide[0-9]+\.xml\.rels))$/;

export async function importPptxTextCopy(entry: LibraryEntry, t: Translate): Promise<SlidesDocument> {
  const tooLarge = () => new Error(t({ en: 'This presentation is too large to import as text.', zh: '这个演示文件太大，无法导入为文本副本。' }));
  if (entry.size && entry.size > MAX_DOWNLOAD) throw tooLarge();
  const response = await apiResponse(rawFileUrl(entry.id), { redirect: 'error' });
  if (!response.ok || !response.body) throw new Error(t({ en: 'Could not read the original PPTX.', zh: '无法读取 PPTX 原文件。' }));
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_DOWNLOAD) { await reader.cancel(); throw tooLarge(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }

  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
  let expanded = 0;
  const components = unzipSync(data, { filter: ({ name, originalSize }) => {
    if (!slideParts.test(name)) return false;
    expanded += originalSize;
    if (expanded > MAX_XML) throw tooLarge();
    return true;
  } });
  const decoder = new TextDecoder();
  const xml = (name: string) => Object.hasOwn(components, name)
    ? parseXml(decoder.decode(components[name])) : null;
  const elements = (doc: Document | Element | null, name: string) =>
    doc ? [...doc.getElementsByTagNameNS('*', name)] : [];
  const rels = new Map<string, string>();
  for (const item of elements(xml('ppt/_rels/presentation.xml.rels'), 'Relationship')) {
    const id = item.getAttribute('Id');
    const target = (item.getAttribute('Target') || '').replace(/^\/?ppt\//, '');
    if (id && item.getAttribute('TargetMode') !== 'External' && /^slides\/slide[0-9]+\.xml$/.test(target)) rels.set(id, 'ppt/' + target);
  }
  const parts = elements(xml('ppt/presentation.xml'), 'sldId').flatMap((node) => {
    const id = node.getAttribute('r:id') ?? [...node.attributes].find((attr) => attr.localName === 'id' && attr.namespaceURI)?.value;
    const name = id && rels.get(id);
    return name && Object.hasOwn(components, name) ? [name] : [];
  });
  if (!parts.length) throw new Error(t({ en: 'No readable slides were found.', zh: '没有找到可读取的幻灯片。' }));
  if (parts.length > 80) throw new Error(t({ en: 'Text import supports up to 80 slides.', zh: '文本导入最多支持 80 页。' }));
  return {
    kind: 'slides',
    title: entry.name.replace(/\.pptx$/i, '').trim() + t({ en: ' · editable copy', zh: ' · 可编辑副本' }),
    slides: parts.map((part, index) => {
      const lines = elements(xml(part), 'p').map((paragraph) => elements(paragraph, 't')
        .map((text) => text.textContent).join('').trim()).filter(Boolean);
      const [heading, ...body] = lines;
      return {
        id: crypto.randomUUID(), title: heading || t({ en: 'Slide ' + (index + 1), zh: '第 ' + (index + 1) + ' 页' }),
        body: body.join('\n'), notes: '', layout: index === 0 ? 'title' : 'content',
      };
    }),
  };
}
