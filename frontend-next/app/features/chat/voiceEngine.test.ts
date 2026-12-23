import { describe, expect, it } from 'vitest';
import { speechChunks } from './voiceEngine';

describe('speechChunks', () => {
  it('strips markdown noise before speaking', () => {
    const chunks = speechChunks('看这张图 ![cat](/api/files/x/raw) 然后[链接](https://a.b)结束。');
    expect(chunks.join(' ')).not.toContain('![');
    expect(chunks.join(' ')).not.toContain('https://a.b');
    expect(chunks.join(' ')).toContain('链接');
  });

  it('drops code fences entirely', () => {
    const chunks = speechChunks('先说这个。```\ncode here\n``` 再说那个。');
    expect(chunks.join(' ')).not.toContain('code here');
    expect(chunks.join(' ')).toContain('再说那个');
  });

  it('splits both latin and CJK sentence punctuation', () => {
    const chunks = speechChunks('第一句。第二句！Third sentence. Fourth? 最后；结尾', 8);
    expect(chunks.length).toBeGreaterThan(2);
  });

  it('returns an empty list for markup-only input', () => {
    expect(speechChunks('![only](/api/files/x/raw)')).toEqual([]);
  });

  it('groups short sentences up to the chunk budget', () => {
    const chunks = speechChunks('一。二。三。四。', 5);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(8);
  });
});
