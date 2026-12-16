import { createHmac } from 'node:crypto';
import { decrypt, encrypt, encryptionKey } from './crypto.js';
import { isUuid } from './validate.js';

const proofPattern = /^[a-f0-9]{32}:[a-f0-9]{32}:(?:[a-f0-9]{2}){1,256}$/;
function key() {
  return createHmac('sha256', encryptionKey()).update('socrates:pdf-citation:v1').digest();
}

/** Authenticated and opaque. Neither a bare file ID nor a URL can open a citation. */
export function sealPdfPage(owner: string, fileId: string, sha256: string, page: number) {
  return encrypt(JSON.stringify([owner, fileId, sha256, page]), key());
}

export function openPdfPageProof(value: unknown, owner: string, requestedPage: unknown) {
  if (typeof value !== 'string' || !proofPattern.test(value)) return null;
  try {
    const payload: unknown = JSON.parse(decrypt(value, key()));
    if (!Array.isArray(payload) || payload.length !== 4) return null;
    const [who, fileId, sha256, page] = payload;
    return who === owner && isUuid(fileId) &&
      typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256) &&
      Number.isSafeInteger(page) && page >= 1 && page <= 300 && String(page) === requestedPage
      ? { fileId, sha256 } : null;
  } catch {
    return null;
  }
}
