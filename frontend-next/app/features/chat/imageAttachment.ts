/* Compress large image attachments before upload.
 *
 * Originals straight from a phone camera (often 3–12 MB) exceed the
 * server's 2,000,000-char inline-image cap and blow up every request that
 * replays them to a vision model. Downscaling here, once, keeps the stored
 * upload small enough for the server to inline as a native image part so
 * the model reads it directly instead of falling back to read_attachment.
 */
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.86;
/** Small images are already cheap to inline; leave them untouched. */
const COMPRESS_OVER_BYTES = 1_200_000;
/** Formats that may animate or carry alpha keep their original bytes. */
const KEEP_TYPES = new Set(['image/gif', 'image/svg+xml']);

function jpegName(name: string) {
  const base = name.replace(/\.[^./\\]+$/, '');
  return `${base || 'image'}.jpg`;
}

export async function prepareImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || KEEP_TYPES.has(file.type)) return file;
  if (file.size <= COMPRESS_OVER_BYTES) return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    // JPEG has no alpha; flatten transparency onto white.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    // Any decode/canvas failure keeps the original upload path.
    return file;
  }
}
