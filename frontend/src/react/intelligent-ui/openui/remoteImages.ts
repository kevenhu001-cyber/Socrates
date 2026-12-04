import { useMemo } from 'react';
import { localImageUrl, MEDIA_API, useRemote } from './remoteData';
import { webUrl } from './style';

export interface SearchImageResult {
  url: string;
  title: string;
  sourceUrl: string;
  author?: string;
  license?: string;
}

/** The media endpoint returns { images, query }, not a bare array. Validate
 * the common wire response once; all card renderers use the same proxy and
 * source-link rules. */
export function remoteImagesOf(value: unknown): SearchImageResult[] {
  const images = (value as { images?: unknown } | null)?.images;
  if (!Array.isArray(images)) return [];
  const seen = new Set<string>();
  const result: SearchImageResult[] = [];
  for (const item of images) {
    const url = localImageUrl(item?.url);
    const sourceUrl = webUrl(item?.sourceUrl);
    if (!url || !sourceUrl || seen.has(url)) continue;
    seen.add(url);
    result.push({
      url,
      sourceUrl,
      title: typeof item.title === 'string' ? item.title : '',
      author: typeof item.author === 'string' ? item.author : undefined,
      license: typeof item.license === 'string' ? item.license : undefined,
    });
    if (result.length >= 8) break;
  }
  return result;
}

export function useRemoteImages(query: string | null) {
  const term = query?.trim().replace(/\s+/g, ' ') ?? '';
  const path =
    term.length >= 2 && term.length <= 200
      ? `${MEDIA_API}/images?q=${encodeURIComponent(term)}`
      : null;
  const result = useRemote<unknown>(path);
  const images = useMemo(() => remoteImagesOf(result.data), [result.data]);
  return { ...result, path, images };
}
