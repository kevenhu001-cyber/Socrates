import { DOCX_MIME, PPTX_MIME, uploadOfficeFile, type OfficeFileMeta } from './officeApi';

async function blankDocx(title: string) {
  const docx = await import('docx');
  const { Document, Packer, Paragraph, TextRun } = docx;
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [new TextRun({ text: title || 'Untitled', bold: true, size: 56 })],
          }),
          new Paragraph({ children: [new TextRun('')] }),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}

async function blankPptx(title: string) {
  const PptxGenJS = (await import('pptxgenjs')).default;
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'Socrates';
  pptx.title = title || 'Untitled';
  /* Stock Office themes reference Calibri Light, which has no metric-exact
     open substitute, so the editor would show its substitution notice on
     every blank deck. Arial maps to the metric-exact packaged Liberation
     Sans and stays silent; users can still pick any font afterwards. */
  pptx.theme = { headFontFace: 'Arial', bodyFontFace: 'Arial' };
  const slide = pptx.addSlide();
  slide.addText(title || 'Untitled', {
    x: 0.6,
    y: 1.6,
    w: 8.8,
    h: 1.4,
    fontSize: 40,
    bold: true,
    align: 'center',
  });
  const out = await pptx.write({ outputType: 'uint8array' });
  return out instanceof Uint8Array ? out : new Uint8Array(out as ArrayBuffer);
}

/** Create a real .docx/.pptx library file and return its metadata so the
 *  caller can navigate straight into the office editor. */
export async function createOfficeDocument(
  kind: 'docx' | 'pptx',
  title: string,
): Promise<OfficeFileMeta> {
  const name =
    (title.trim() || (kind === 'docx' ? 'Untitled document' : 'Untitled presentation')) +
    (kind === 'docx' ? '.docx' : '.pptx');
  const bytes = kind === 'docx' ? await blankDocx(title) : await blankPptx(title);
  return uploadOfficeFile(name, kind === 'docx' ? DOCX_MIME : PPTX_MIME, bytes);
}
