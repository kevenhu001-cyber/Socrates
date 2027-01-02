import { describe, expect, it } from 'vitest';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { unified } from 'unified';
import type { Paragraph, Root, Text } from 'mdast';
import {
  compactBareUrlLabel,
  prioritizeCitedSources,
  remarkRedundantSourceList,
  remarkVerifiedCitations,
  webSourceKey,
} from './citations';


function citedChildren(text: string, quote: string | string[]) {
  const quotes = Array.isArray(quote) ? quote : [quote];
  const ranges = quotes.map((item, index) => {
    const start = text.indexOf(item);
    return {
      start,
      end: start + item.length,
      quote: item,
      links: [
        {
          url: `https://nodejs.org/blog/release/${index}`,
          title: 'Node.js release',
          host: 'nodejs.org',
        },
      ],
    };
  });
  const processor = unified()
    .use(remarkParse)
    .use(remarkVerifiedCitations, ranges, 'citation-link');
  const tree = processor.runSync(processor.parse(text), text) as Root;
  return (tree.children[0] as Paragraph).children;
}


function sourceListChildren(text: string, urls: readonly string[]) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRedundantSourceList, new Set(urls));
  const tree = processor.runSync(processor.parse(text), text) as Root;
  return tree.children;
}

describe('assistant page markers', () => {
  it('removes empty and numbered wrappers without shifting verified claims', () => {
    const children = citedChildren(
      '前文 [Referenced pages:,,] 后文。 [Referenced pages: [1], [2], 【3】]',
      '后文',
    );
    expect(children[0]).toMatchObject({ type: 'text', value: '前文 后文。' });
    expect(children[1]).toMatchObject({ type: 'link', url: 'https://nodejs.org/blog/release/0' });
    expect(children.slice(2).some((node) => node.type === 'text' && node.value)).toBe(false);
  });

  it('preserves examples, links and named pages without inventing sources', () => {
    const marker = '[Referenced pages:,,]';
    const children = citedChildren(
      'Answer ' + marker + ' `' + marker + '` ' + marker + '(https://example.org) [Referenced pages: Appendix]',
      [],
    );
    expect(children[0]).toMatchObject({ type: 'text', value: 'Answer ' });
    expect(children[1]).toMatchObject({ type: 'inlineCode', value: marker });
    expect(children.filter((node) => node.type === 'link')).toHaveLength(1);
    expect(children.at(-1)).toMatchObject({ value: ' [Referenced pages: Appendix]' });
  });
});

describe('compactBareUrlLabel', () => {
  it('keeps a bare source URL readable without its scheme', () => {
    expect(
      compactBareUrlLabel('https://sqlite.org/about.html', 'https://sqlite.org/about.html'),
    ).toBe('sqlite.org/about.html');
  });

  it('compresses a deep documentation path to its host and final page', () => {
    expect(
      compactBareUrlLabel(
        'https://www.postgresql.org/docs/current/tutorial-arch.html',
        'https://www.postgresql.org/docs/current/tutorial-arch.html',
      ),
    ).toBe('postgresql.org/…/tutorial-arch.html');
  });

  it('does not rewrite prose links or non-http text', () => {
    expect(compactBareUrlLabel('SQLite documentation', 'https://sqlite.org/about.html')).toBe('');
    expect(compactBareUrlLabel('mailto:test@example.com', 'mailto:test@example.com')).toBe('');
  });

  it('bounds very long final path segments', () => {
    const href = `https://example.com/docs/${'x'.repeat(120)}`;
    const label = compactBareUrlLabel(href, href);
    expect(label.length).toBeLessThanOrEqual(56);
    expect(label).toContain('example.com');
  });
});

describe('remarkVerifiedCitations placement', () => {
  it('places evidence after terminal sentence punctuation', () => {
    const text = 'The latest stable Node.js release was published December 9, 2026.';
    const children = citedChildren(text, 'December 9, 2026');
    expect(children.map((child) => child.type)).toEqual(['text', 'link']);
    expect((children[0] as Text).value).toBe(text);
  });

  it('crosses a closing quotation mark after terminal punctuation', () => {
    const text = 'She wrote “Published in 2026.”';
    const children = citedChildren(text, 'Published in 2026');
    expect(children.map((child) => child.type)).toEqual(['text', 'link']);
    expect((children[0] as Text).value).toBe(text);
  });

  it('crosses CJK punctuation without requiring Latin whitespace', () => {
    const text = '它于2026年发布。下一句话开始。';
    const children = citedChildren(text, '2026年发布');
    expect(children.map((child) => child.type)).toEqual(['text', 'link', 'text']);
    expect((children[0] as Text).value).toBe('它于2026年发布。');
    expect((children[2] as Text).value).toBe('下一句话开始。');
  });



  it('does not let a stripped legacy marker pin evidence before punctuation', () => {
    const text = 'The docs say "a single disk file."[1] It is portable.';
    const children = citedChildren(text, 'a single disk file');
    expect(children.map((child) => child.type)).toEqual(['text', 'link', 'text']);
    expect((children[0] as Text).value).toBe('The docs say "a single disk file."');
    expect((children[2] as Text).value).toBe(' It is portable.');
  });

  it('places evidence after a clause comma instead of letting the comma float', () => {
    const text = 'It is "serverless, zero-configuration, transactional SQL".';
    const children = citedChildren(text, 'zero-configuration');
    expect(children.map((child) => child.type)).toEqual(['text', 'link', 'text']);
    expect((children[0] as Text).value).toBe('It is "serverless, zero-configuration,');
    expect((children[2] as Text).value).toBe(' transactional SQL".');
  });

  it('does not cross an ASCII dot inside a version number', () => {
    const text = 'Version v26.15 is documented.';
    const children = citedChildren(text, 'v26');
    expect(children.map((child) => child.type)).toEqual(['text', 'link', 'text']);
    expect((children[0] as Text).value).toBe('Version v26');
    expect((children[2] as Text).value).toBe('.15 is documented.');
  });
});

describe('prioritizeCitedSources', () => {
  it('moves cited pages first without disturbing uncited retrieval order', () => {
    const pages = [
      { url: 'https://a.example/1' },
      { url: 'https://b.example/2' },
      { url: 'https://c.example/3' },
      { url: 'https://d.example/4' },
    ];
    const ordered = prioritizeCitedSources(pages, {
      citationParts: [
        {
          text: 'answer',
          ranges: [
            {
              start: 0,
              end: 6,
              quote: 'answer',
              links: [{ url: 'https://c.example/3#section', title: 'C', host: 'c.example' }],
            },
          ],
        },
      ],
    });
    expect(ordered.map((page) => page.url)).toEqual([
      'https://c.example/3',
      'https://a.example/1',
      'https://b.example/2',
      'https://d.example/4',
    ]);
  });

  it('matches cited pages across fragments and leading www aliases', () => {
    const ordered = prioritizeCitedSources(
      [{ url: 'https://example.com/other' }, { url: 'https://www.postgresql.org/docs/current/page.html' }],
      {
        citationParts: [
          {
            text: 'answer',
            ranges: [
              {
                start: 0,
                end: 6,
                quote: 'answer',
                links: [
                  {
                    url: 'https://postgresql.org/docs/current/page.html#intro',
                    title: 'PostgreSQL',
                    host: 'postgresql.org',
                  },
                ],
              },
            ],
          },
        ],
      },
    );
    expect(ordered[0]?.url).toBe('https://www.postgresql.org/docs/current/page.html');
  });

  it('adds excerpts only to retrieved pages matched by verified citations', () => {
    const pages = [{ url: 'https://example.com/retrieved' }, { url: 'https://example.org/cited' }];
    const output = prioritizeCitedSources(pages, { citationParts: [{ text: 'answer', ranges: [{
      start: 0, end: 6, quote: 'answer', links: [
        { url: 'https://example.org/cited#part', title: 'Cited', host: 'example.org', snippet: 'Evidence excerpt.' },
        { url: 'https://example.net/unretrieved', title: 'Not retrieved', host: 'example.net', snippet: 'Do not surface it.' },
      ],
    }] }] });
    expect(output).toEqual([
      { ...pages[1], cited: true, snippet: 'Evidence excerpt.' },
      pages[0],
    ]);
    expect(prioritizeCitedSources(pages.slice(1), { citationParts: [] })).toEqual(pages.slice(1));
  });

  it('leaves the order unchanged without usable citation metadata', () => {
    const pages = [{ url: 'https://a.example/1' }, { url: 'https://b.example/2' }];
    expect(prioritizeCitedSources(pages, undefined)).toEqual(pages);
    expect(prioritizeCitedSources(pages, { citationParts: 'invalid' })).toEqual(pages);
  });
});


describe('remarkRedundantSourceList', () => {
  const pages = [
    'https://sqlite.org/about.html',
    'https://sqlite.org/howitworks.html',
    'https://www.postgresql.org/docs/current/tutorial-arch.html',
  ];

  it('removes a trailing bare bibliography that repeats retrieved pages', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      ' SQLite, "About SQLite" — https://sqlite.org/about.html  ',
      'SQLite, "How SQLite Works" — https://sqlite.org/howitworks.html  ',
      'PostgreSQL, "Architecture" — https://postgresql.org/docs/current/tutorial-arch.html',
    ].join('\n');
    const children = sourceListChildren(text, pages);
    expect(children).toHaveLength(1);
    expect((children[0] as Paragraph).children[0]).toMatchObject({
      type: 'text',
      value: 'The recommendation is SQLite.',
    });
  });

  it('removes a source label with a redundant trailing list', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      'Sources:',
      '',
      '- SQLite, "About SQLite" — https://sqlite.org/about.html',
      '- SQLite, "How SQLite Works" — https://sqlite.org/howitworks.html',
    ].join('\n');
    expect(sourceListChildren(text, pages)).toHaveLength(1);
  });

  it('removes a trailing markdown link bibliography with a Citations heading', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      '### Citations',
      '',
      '- [About SQLite](https://sqlite.org/about.html)',
      '- [How SQLite Works](https://sqlite.org/howitworks.html)',
    ].join('\n');
    expect(sourceListChildren(text, pages)).toHaveLength(1);
  });

  it('removes a bold Chinese reference label with a numbered source list', () => {
    const text = [
      '推荐使用 SQLite。',
      '',
      '**参考来源：**',
      '',
      '1. [About SQLite](https://sqlite.org/about.html)',
      '2. [Architecture](https://postgresql.org/docs/current/tutorial-arch.html)',
    ].join('\n');
    expect(sourceListChildren(text, pages)).toHaveLength(1);
  });

  it('removes a label and a single verified link in a trailing list', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      'Sources:',
      '',
      '- [About SQLite](https://sqlite.org/about.html)',
    ].join('\n');
    expect(sourceListChildren(text, pages)).toHaveLength(1);
  });

  it('keeps a trailing link list when one destination was not retrieved', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      'Citations:',
      '- [About SQLite](https://sqlite.org/about.html)',
      '- [Unknown](https://unknown.example/page)',
    ].join('\n');
    expect(sourceListChildren(text, pages).length).toBeGreaterThan(1);
  });

  it('keeps a prose sentence that merely links a retrieved page', () => {
    const text = [
      'The recommendation is SQLite.',
      '',
      'For details read [this page](https://sqlite.org/about.html).',
    ].join('\n');
    expect(sourceListChildren(text, pages).length).toBeGreaterThan(1);
  });

  it('keeps a bibliography when any page was not retrieved', () => {
    const text = [
      ' SQLite, "About SQLite" — https://sqlite.org/about.html  ',
      'SQLite, "How SQLite Works" — https://sqlite.org/howitworks.html',
    ].join('\n');
    expect(sourceListChildren(text, [pages[0]!])).toHaveLength(1);
  });

  it('keeps prose links and a single trailing reference', () => {
    const prose = 'Read [the SQLite documentation](https://sqlite.org/about.html) first.';
    expect(sourceListChildren(prose, pages)).toHaveLength(1);
    const single = 'SQLite, "About SQLite" — https://sqlite.org/about.html';
    expect(sourceListChildren(single, pages)).toHaveLength(1);
  });
});

describe('webSourceKey', () => {
  it('normalizes fragments and leading www without changing the page identity', () => {
    expect(webSourceKey('https://www.postgresql.org/docs/current/page.html#intro')).toBe(
      'https://postgresql.org/docs/current/page.html',
    );
  });
});
