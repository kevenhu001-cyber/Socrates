import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNativeImages, MAX_NATIVE_IMAGES } from '../src/routes/chat/prepare/nativeImages.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pointer = (id, name = 'shot.png') =>
  `[Attached file: "${name}" (image/png, 123 bytes) — fileId: ${id}. Call read_attachment with this fileId to read its contents.]`;

const userWithImage = (id, text = 'What is in this image?') => ({
  role: 'user',
  content: `${text}\n\n${pointer(id)}`,
  attachments: [{ id, fileId: id, kind: 'image', name: 'shot.png', mime: 'image/png', size: 123 }],
});

const multimodal = { isMultimodal: true };
const textOnly = { isMultimodal: false };

const okLoader = async (_userId, attachment) => `data:image/png;base64,${attachment.fileId}`;

test('inlines an attached image as an image part for a vision model', async () => {
  const id = uuid(1);
  const messages = [{ role: 'system', content: 'sys' }, userWithImage(id)];
  const out = await addNativeImages(messages, multimodal, 'user-1', okLoader);
  const content = out[1].content;
  assert.ok(Array.isArray(content));
  const text = content.find((part) => part.type === 'text');
  const image = content.find((part) => part.type === 'image_url');
  assert.ok(text.text.includes('The image is attached directly'));
  assert.ok(!text.text.includes('Call read_attachment'));
  assert.equal(image.image_url.url, `data:image/png;base64,${id}`);
});

test('leaves a text-only provider on the read_attachment pointer path', async () => {
  const id = uuid(2);
  const messages = [userWithImage(id)];
  const out = await addNativeImages(messages, textOnly, 'user-1', okLoader);
  assert.equal(out, messages);
  assert.equal(typeof out[0].content, 'string');
  assert.ok(out[0].content.includes('Call read_attachment'));
});

test('caps the number of inlined images per turn, preferring the newest turn', async () => {
  const ids = Array.from({ length: MAX_NATIVE_IMAGES + 1 }, (_, i) => uuid(i + 10));
  const messages = ids.map((id) => userWithImage(id));
  const out = await addNativeImages(messages, multimodal, 'user-1', okLoader);
  const imageCounts = out.map((message) =>
    Array.isArray(message.content)
      ? message.content.filter((part) => part.type === 'image_url').length
      : 0,
  );
  assert.equal(imageCounts.reduce((a, b) => a + b, 0), MAX_NATIVE_IMAGES);
  assert.equal(imageCounts.at(-1), 1);
  assert.equal(imageCounts[0], 0);
});

test('keeps the pointer when the image cannot be loaded', async () => {
  const id = uuid(3);
  const messages = [userWithImage(id)];
  const out = await addNativeImages(messages, multimodal, 'user-1', async () => null);
  assert.equal(out, messages);
  assert.equal(typeof out[0].content, 'string');
});

test('does nothing without an owning user', async () => {
  const id = uuid(4);
  const messages = [userWithImage(id)];
  const out = await addNativeImages(messages, multimodal, undefined, okLoader);
  assert.equal(out, messages);
});
