import { unzipSync } from 'fflate';
import type { JSONContent } from '@tiptap/react';
import type { LibraryEntry, Translate } from '../types';
import { fileExtension } from '../utils';
import { parseXml } from '../preview/ooxml';
import { readOriginal } from './readOriginal';
import type { WritingDocument } from './studioTypes';

const descendants = (parent: Element | Document, name: string) =>
  Array.from(parent.getElementsByTagNameNS('*', name));

function paragraph(p: Element): JSONContent {
  const style = descendants(p, 'pStyle')[0]?.getAttribute('w:val');
  const level = /^Heading([123])$/i.exec(style ?? '')?.[1];
  const content: JSONContent[] = [];
  for (const run of descendants(p, 'r')) {
    const marks = [
      ['b', 'bold'],
      ['i', 'italic'],
      ['u', 'underline'],
      ['strike', 'strike'],
    ]
      .filter(([tag]) => {
        const mark = descendants(run, tag)[0];
        return mark && !['0', 'false', 'none'].includes(mark.getAttribute('w:val') ?? '');
      })
      .map(([, type]) => ({ type }));
    for (const child of run.children) {
      if (child.localName === 'br') content.push({ type: 'hardBreak' });
      if (child.localName === 'tab') content.push({ type: 'text', text: '\t' });
      if (child.localName === 't' && child.textContent)
        content.push({ type: 'text', marks, text: child.textContent });
    }
  }
  return level
    ? { type: 'heading', attrs: { level: Number(level) }, content }
    : { type: 'paragraph', content };
}

export async function importWriting(entry: LibraryEntry, t: Translate): Promise<WritingDocument> {
  const data = await readOriginal(entry, t);
  const title =
    entry.name.replace(/\.[^.]+$/, '') + t({ en: ' · editable copy', zh: ' · 可编辑副本' });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (fileExtension(entry.name) !== 'docx')
    return { kind: 'writing', title, body: decoder.decode(data) };
  // Read only the main text part. Images, macros and external relationships are ignored.
  const part = 'word/document.xml';
  const xml = unzipSync(data, {
    filter: ({ name, originalSize }) => name === part && originalSize <= 8 * 1024 * 1024,
  })[part];
  if (!xml)
    throw new Error(t({ en: 'Missing or oversized DOCX text.', zh: 'DOCX 正文缺失或超过 8 MB。' }));
  const content = descendants(parseXml(decoder.decode(xml)), 'p').map(paragraph);
  const body = content
    .map((p) => p.content?.map((item) => item.text ?? '\n').join(''))
    .join('\n\n');
  if (!body.trim())
    throw new Error(t({ en: 'No text found in this document.', zh: '没有找到可编辑的正文。' }));
  return { kind: 'writing', format: 'word', title, body, content: { type: 'doc', content } };
}
