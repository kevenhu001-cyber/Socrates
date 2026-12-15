import type { JSONContent } from '@tiptap/react';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
} from 'docx';
import type { WritingDocument } from './studioTypes';

const headings = [
  undefined,
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
];
function paragraph(node: JSONContent, prefix = '') {
  const align = node.attrs?.textAlign;
  return new Paragraph({
    heading: node.type === 'heading' ? headings[Number(node.attrs?.level)] : undefined,
    alignment:
      align === 'center'
        ? AlignmentType.CENTER
        : align === 'right'
          ? AlignmentType.RIGHT
          : align === 'justify'
            ? AlignmentType.JUSTIFIED
            : AlignmentType.LEFT,
    children: [
      new TextRun(prefix),
      ...(node.content ?? []).map((part) => {
        const has = (name: string) => part.marks?.some((mark) => mark.type === name);
        const style = part.marks?.find((mark) => mark.type === 'textStyle')?.attrs;
        const size = parseFloat(style?.fontSize);
        const color = String(style?.color ?? '').replace(/^#/, '');
        return new TextRun({
          text: part.text ?? '',
          break: part.type === 'hardBreak' ? 1 : undefined,
          bold: has('bold'),
          italics: has('italic'),
          strike: has('strike'),
          underline: has('underline') ? {} : undefined,
          font: style?.fontFamily,
          size: size > 0 && size <= 200 ? Math.round(size * 2) : undefined,
          color: /^[a-f0-9]{6}$/i.test(color) ? color : undefined,
        });
      }),
    ],
  });
}

function blocks(nodes: JSONContent[]): (Paragraph | Table)[] {
  return nodes.flatMap((node): (Paragraph | Table)[] => {
    const children = node.content ?? [];
    if (node.type === 'table')
      return [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: children.map(
            (row) =>
              new TableRow({
                children: (row.content ?? []).map(
                  (cell) => new TableCell({ children: blocks(cell.content ?? []) }),
                ),
              }),
          ),
        }),
      ];
    if (node.type === 'blockquote') return blocks(children);
    if (node.type === 'orderedList' || node.type === 'bulletList')
      return children.flatMap((item, index) => {
        const [first, ...rest] = item.content ?? [];
        return [
          paragraph(first ?? {}, node.type === 'orderedList' ? index + 1 + '. ' : '• '),
          ...blocks(rest),
        ];
      });
    return [paragraph(node)];
  });
}

export function wordFile(doc: WritingDocument) {
  return Packer.toBlob(
    new Document({
      title: doc.title,
      sections: [{ children: blocks(doc.content?.content ?? []) }],
    }),
  );
}
