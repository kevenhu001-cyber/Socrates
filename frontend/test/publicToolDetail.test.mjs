import assert from 'node:assert/strict';
import test from 'node:test';
import { publicToolDetailOf } from '../src/react/tool-run/publicToolDetail.ts';

test('raw execution, arguments and error data never create an empty public disclosure', () => {
  const detail = publicToolDetailOf({
    id: 't',
    name: 'code_interpreter',
    input: {
      toJSON() {
        throw new Error('must not serialize arguments');
      },
    },
    output: 'private',
    stderr: 'private',
    error: 'private',
    detail: { secret: 'private' },
    _liveOutput: 'private',
  });
  assert.deepEqual(detail, { sources: [], siteCount: 0, images: [], expandable: false });
});
test('dedupe sites before capping chips and count distinct valid origins', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ title: 'A', url: 'https://a.dev/' + i }));
  const other = Array.from({ length: 9 }, (_, i) => ({
    title: 'Other',
    url: 'https://b' + i + '.dev/path',
  }));
  const detail = publicToolDetailOf({
    id: 's',
    name: 'web_search',
    results: [
      ...many,
      ...other,
      { title: 'unsafe', url: 'javascript:alert(1)' },
      { title: 'bad', url: 'https://' },
    ],
  });
  assert.equal(detail.siteCount, 10);
  assert.equal(detail.sources.length, 8);
  assert.equal(detail.sources[1].host, 'b0.dev');
  assert.equal(detail.expandable, true);
});
test('public image output remains available independently of text', () => {
  const detail = publicToolDetailOf({
    id: 't',
    name: 'code_interpreter',
    artifacts: [
      { id: 'a', mimeType: 'image/png', name: 'figure' },
      { id: 'b', mimeType: 'text/plain', name: 'log' },
    ],
  });
  assert.equal(detail.expandable, true);
  assert.equal(detail.images.length, 1);
  assert.equal(detail.images[0].uri, '/api/files/a/raw');
});
