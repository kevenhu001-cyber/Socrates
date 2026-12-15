import type PowerPointDeck from 'pptxgenjs';
import { palettes } from './studioTypes';
import type { ChecklistDocument, SlidesDocument, StudioDocument } from './studioTypes';

function checklistMarkdown(doc: ChecklistDocument) {
  const plain = (value: string) => value.replace(/[\\*_[\]<>~]/g, '\\$&');
  const heading = (value: string) => plain(value).replace(/\r?\n/g, ' ');
  const lines = ['# ' + heading(doc.title), ''];
  if (doc.subtitle) lines.push(plain(doc.subtitle), '');
  for (const section of doc.sections) {
    if (section.title) lines.push('## ' + heading(section.title), '');
    for (const item of section.items) {
      const text = plain(item.text).replace(/\r?\n/g, '  \n  ');
      lines.push((item.done ? '- [x] ' : '- [ ] ') + text);
    }
    lines.push('');
  }
  return new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
}

// Translate the editor's percentage coordinates into inches on a 16:9 PowerPoint page.
function box(left: number, top: number, width: number, height: number) {
  return { x: left / 7.5, y: top * 0.075, w: width / 7.5, h: height * 0.075 };
}

async function addPicture(
  slide: ReturnType<PowerPointDeck['addSlide']>,
  src: string,
  frame: ReturnType<typeof box>,
  fit: 'cover' | 'contain',
  altText?: string,
) {
  const photo = new Image();
  photo.src = src;
  await photo.decode();
  const { naturalWidth: width, naturalHeight: height } = photo;
  let data = src;
  // PowerPoint cannot reliably open WebP. Keep alpha and embed a native PNG picture.
  if (src.startsWith('data:image/webp;')) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2048 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not convert the WebP picture for PowerPoint.');
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    data = canvas.toDataURL('image/png');
  }
  if (fit === 'cover') {
    const edge = Math.max(width, height);
    // PptxGenJS uses w/h for the source ratio and sizing for the editable crop.
    slide.addImage({
      data,
      altText,
      x: frame.x,
      y: frame.y,
      w: width / edge,
      h: height / edge,
      sizing: { type: 'cover', w: frame.w, h: frame.h },
    });
  } else {
    const scale = Math.min(frame.w / width, frame.h / height);
    const w = width * scale;
    const h = height * scale;
    slide.addImage({
      data,
      altText,
      w,
      h,
      x: frame.x + (frame.w - w) / 2,
      y: frame.y + (frame.h - h) / 2,
    });
  }
}

async function powerPoint(doc: SlidesDocument) {
  const { default: PowerPoint } = await import('pptxgenjs');
  const deck = new PowerPoint();
  deck.layout = 'LAYOUT_WIDE';
  deck.title = doc.title;
  deck.author = 'Socrates';
  deck.subject = doc.title;

  const palette = palettes[doc.theme ?? 'paper'];
  for (const page of doc.slides) {
    const slide = deck.addSlide();
    slide.background = { color: palette.background };
    if (page.notes) slide.addNotes(page.notes);
    if (page.elements !== undefined) {
      for (const element of page.elements) {
        const frame = box(element.x, element.y, element.w, element.h);
        if (element.kind === 'image') {
          await addPicture(slide, element.src, frame, element.fit ?? 'contain', element.alt);
        } else {
          // PptxGenJS writes custom font names directly into an XML attribute.
          const fontFace =
            element.fontFace
              ?.replace(/&/g, '&amp;')
              .replace(/"/g, '&quot;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;') || 'Noto Sans SC';
          slide.addText(element.text, {
            ...frame,
            isTextBox: true,
            margin: 0,
            valign: 'top',
            fit: 'none',
            fontFace,
            fontSize: element.fontSize,
            color: element.color ?? palette.ink,
            paraSpaceAfter: 0,
            bold: element.bold,
            italic: element.italic,
            align: element.align ?? 'left',
          });
        }
      }
      continue;
    }
    const cover = page.layout === 'title';
    const split = page.layout === 'split';
    const image = page.image;
    let title = box(7, 10, image ? 42 : 86, 18);
    let body = box(7, 30, image ? 42 : 86, 61);
    if (cover) {
      title = image ? box(7, 5, 86, 15) : box(7, 29, 86, 19);
      body = image ? box(7, 21, 86, 11) : box(7, 51, 86, 39);
    } else if (split) {
      title = image ? box(7, 18, 40, 24) : box(7, 18, 37, 64);
      body = image ? box(7, 44, 40, 47) : box(48, 18, 45, 73);
    }

    const text = {
      color: palette.ink,
      margin: 0,
      align: cover ? 'center' : 'left',
      valign: 'top',
      fit: 'shrink',
      fontFace: 'Noto Sans SC',
      paraSpaceAfter: 0,
    } as const;
    if (page.title)
      slide.addText(page.title, {
        ...text,
        ...title,
        fontSize: cover ? (image ? 57 : 68) : split ? 49 : 43,
        fontFace: cover ? 'Georgia' : text.fontFace,
        bold: !cover,
        italic: cover,
      });
    if (page.body)
      slide.addText(page.body, {
        ...text,
        ...body,
        fontSize: cover ? (image ? 21 : 23.5) : 25,
      });
    if (image) {
      const frame = cover ? box(7, 35, 86, 59) : split ? box(50, 0, 50, 100) : box(53, 10, 41, 80);
      await addPicture(slide, image, frame, split ? 'cover' : 'contain');
    }
  }

  const bytes = (await deck.write({ outputType: 'arraybuffer', compression: true })) as ArrayBuffer;
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
}

export async function downloadStudioDocument(doc: StudioDocument): Promise<void> {
  const file =
    doc.kind === 'slides'
      ? await powerPoint(doc)
      : doc.kind === 'writing' && doc.format === 'word'
        ? await (await import('./wordExport')).wordFile(doc)
        : doc.kind === 'writing'
          ? new Blob([doc.body], { type: 'text/markdown;charset=utf-8' })
          : checklistMarkdown(doc);
  const name =
    doc.title
      .replace(/[<>:"/\\|?*]/g, '-')
      .trim()
      .slice(0, 120) || 'Socrates';
  const link = document.createElement('a');
  const extension =
    doc.kind === 'slides'
      ? '.pptx'
      : doc.kind === 'writing' && doc.format === 'word'
        ? '.docx'
        : '.md';
  link.download = name.toLowerCase().endsWith(extension) ? name : name + extension;
  link.href = URL.createObjectURL(file);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
