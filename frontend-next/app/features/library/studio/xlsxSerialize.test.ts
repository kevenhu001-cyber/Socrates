import { describe, expect, it } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { serializeXlsx, workbookHasFormulas } from './xlsxSerialize';

function parts(sheets: { name: string; rows: string[][] }[]) {
  const bytes = serializeXlsx(sheets);
  const files = unzipSync(bytes);
  const text = (name: string) => strFromU8(files[name]);
  return { files, text };
}

describe('serializeXlsx', () => {
  it('writes the required workbook parts', () => {
    const { files } = parts([{ name: 'S', rows: [['a']] }]);
    for (const name of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
    ]) {
      expect(files[name], name).toBeDefined();
    }
  });

  it('writes inline strings and numeric cells with correct refs', () => {
    const { text } = parts([
      {
        name: 'Words',
        rows: [
          ['单词', '释义', '3'],
          ['apple', '苹果', '-2.5'],
        ],
      },
    ]);
    const sheet = text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t>单词</t></is></c>');
    expect(sheet).toContain('<c r="C1"><v>3</v></c>');
    expect(sheet).toContain('<c r="C2"><v>-2.5</v></c>');
    expect(sheet).toContain('<c r="B2" t="inlineStr"><is><t>苹果</t></is></c>');
  });

  it('writes one sheet part per sheet in workbook order', () => {
    const { files, text } = parts([
      { name: 'One', rows: [['a']] },
      { name: 'Two', rows: [['b']] },
    ]);
    expect(files['xl/worksheets/sheet2.xml']).toBeDefined();
    const workbook = text('xl/workbook.xml');
    expect(workbook.indexOf('name="One"')).toBeLessThan(workbook.indexOf('name="Two"'));
  });

  it('escapes xml markup in cells and sheet names', () => {
    const { text } = parts([{ name: 'A<B&"C', rows: [['<b>&amp;</b>']] }]);
    expect(text('xl/worksheets/sheet1.xml')).toContain('&lt;b&gt;&amp;amp;&lt;/b&gt;');
    expect(text('xl/workbook.xml')).toContain('name="A&lt;B&amp;&quot;C"');
  });

  it('marks whitespace-padded text for preservation', () => {
    const { text } = parts([{ name: 'S', rows: [['  padded  ']] }]);
    expect(text('xl/worksheets/sheet1.xml')).toContain('xml:space="preserve"');
  });

  it('drops empty cells but keeps column positions', () => {
    const { text } = parts([{ name: 'S', rows: [['a', '', 'c']] }]);
    const sheet = text('xl/worksheets/sheet1.xml');
    expect(sheet).not.toContain('r="B1"');
    expect(sheet).toContain('r="C1"');
  });

  it('treats leading-zero strings as text, not numbers', () => {
    const { text } = parts([{ name: 'S', rows: [['007', '0.5', '0']] }]);
    const sheet = text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t>007</t></is></c>');
    expect(sheet).toContain('<c r="B1"><v>0.5</v></c>');
    expect(sheet).toContain('<c r="C1"><v>0</v></c>');
  });
});

describe('workbookHasFormulas', () => {
  function archiveOf(files: Record<string, string>) {
    const zipped = zipSync(
      Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
    );
    const entries = unzipSync(zipped);
    const decoder = new TextDecoder();
    return {
      names: () => Object.keys(entries),
      text: (name: string) => (entries[name] ? decoder.decode(entries[name]) : undefined),
    };
  }

  it('detects formula cells in sheet xml', () => {
    const archive = archiveOf({
      'xl/workbook.xml': '<workbook/>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row><c r="A1"><f>SUM(B1)</f><v>3</v></c></row></sheetData></worksheet>',
    });
    expect(workbookHasFormulas(archive)).toBe(true);
  });

  it('is false for a values-only workbook', () => {
    const archive = archiveOf({
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A1"><v>3</v></c></row></sheetData></worksheet>',
    });
    expect(workbookHasFormulas(archive)).toBe(false);
  });
});
