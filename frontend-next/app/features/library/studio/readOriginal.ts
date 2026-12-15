import { apiResponse } from '../../../lib/api';
import type { LibraryEntry, Translate } from '../types';
import { rawFileUrl } from '../utils';

const MAX_DOWNLOAD = 20 * 1024 * 1024;
export async function readOriginal(entry: LibraryEntry, t: Translate) {
  const tooLarge = () =>
    new Error(t({ en: 'File exceeds the 20 MB import limit.', zh: '文件超过 20 MB 导入限制。' }));
  if (entry.size && entry.size > MAX_DOWNLOAD) throw tooLarge();
  const response = await apiResponse(rawFileUrl(entry.id), { redirect: 'error' });
  if (!response.ok || !response.body)
    throw new Error(t({ en: 'Could not read the original file.', zh: '无法读取原文件。' }));
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_DOWNLOAD) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}
