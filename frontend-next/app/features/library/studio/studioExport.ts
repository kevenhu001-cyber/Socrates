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

async function powerPoint(doc: SlidesDocument) {
  const { default: PowerPoint } = await import('pptxgenjs');
  const deck = new PowerPoint();
  deck.layout = 'LAYOUT_WIDE';
  deck.title = doc.title;
  deck.author = 'Socrates';
  deck.subject = doc.title;

  for (const page of doc.slides) {
    const slide = deck.addSlide();
    slide.background = { color: 'FAF4F0' };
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
      color: '312A28', margin: 0, align: cover ? 'center' : 'left',
      valign: 'top', fit: 'shrink', fontFace: 'Noto Sans SC', paraSpaceAfter: 0,
    } as const;
    if (page.title) slide.addText(page.title, {
      ...text, ...title, fontSize: cover ? (image ? 57 : 68) : (split ? 49 : 43),
      fontFace: cover ? 'Georgia' : text.fontFace, bold: !cover, italic: cover,
    });
    if (page.body) slide.addText(page.body, {
      ...text, ...body, fontSize: cover ? (image ? 21 : 23.5) : 25,
    });
    if (page.notes) slide.addNotes(page.notes);
    if (image) {
      const photo = new Image();
      photo.src = image;
      await photo.decode();
      const frame = cover ? box(7, 35, 86, 59) : split ? box(50, 0, 50, 100) : box(53, 10, 41, 80);
      slide.addImage({
        data: image, x: frame.x, y: frame.y, w: photo.naturalWidth / 96, h: photo.naturalHeight / 96,
        sizing: { type: split ? 'cover' : 'contain', w: frame.w, h: frame.h },
      });
    }
  }

  const bytes = await deck.write({ outputType: 'arraybuffer', compression: true }) as ArrayBuffer;
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

export async function downloadStudioDocument(doc: StudioDocument): Promise<void> {
  const file = doc.kind === 'slides' ? await powerPoint(doc)
    : doc.kind === 'writing' ? new Blob([doc.body], { type: 'text/markdown;charset=utf-8' })
      : checklistMarkdown(doc);
  const name = doc.title.replace(/[<>:"/\\|?*]/g, '-').trim().slice(0, 120) || 'Socrates';
  const link = document.createElement('a');
  const extension = doc.kind === 'slides' ? '.pptx' : '.md';
  link.download = name.toLowerCase().endsWith(extension) ? name : name + extension;
  link.href = URL.createObjectURL(file);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
