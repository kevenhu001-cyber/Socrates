import { queryText, searchUiImages, webLink } from './intelligentUiMedia.js';
import { hashToolArguments, type ToolTurnPolicy } from './tools/toolTurnPolicy.js';
import { TOOL_NAMES } from './tools/toolNames.js';
import type { TurnUiNode } from '@socrates/contracts';

type Photo = { src: string; alt: string; sourceUrl: string; caption: string };

// One cache per turn. Queries are static compiler metadata, never VM output.
export function createUiPhotos(
  policy: ToolTurnPolicy,
  signal: AbortSignal,
  search = searchUiImages,
  // Leave time for the fallback after the primary provider’s 3.5s deadline.
  timeout = 6500,
) {
  const pending = new Map<string, Promise<Photo[]>>();
  function lookup(node: TurnUiNode, enabled: boolean): Promise<Photo[]> | undefined {
    if (node.type !== 'image-gallery' || typeof node.photoQuery !== 'string') return;
    const name = TOOL_NAMES.imageSearch;
    if (!enabled || signal.aborted) return Promise.resolve([]);
    let query: string;
    try {
      query = queryText(node.photoQuery);
    } catch {
      return Promise.resolve([]);
    }
    const cached = pending.get(query);
    if (cached) return cached;
    const hash = hashToolArguments({ query });
    if (pending.size >= 4 || policy.disabledReason(name) || policy.registerCall(name, hash))
      return Promise.resolve([]);
    const request = new Promise<Photo[]>((resolve) => {
      const finish = (images: Photo[]) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(images);
      };
      const abort = () => finish([]);
      const timer = setTimeout(abort, timeout);
      signal.addEventListener('abort', abort, { once: true });
      void Promise.resolve()
        .then(() => (signal.aborted ? [] : search(query)))
        .then((results) => {
          const item = results.find(
            (r) =>
              r.url.startsWith('/api/v2/intelligent-ui/image?') &&
              r.url.length <= 2048 &&
              webLink(r.sourceUrl),
          );
          finish(
            item
              ? [
                  {
                    src: item.url,
                    alt: item.title || query,
                    sourceUrl: item.sourceUrl,
                    caption: [item.author, item.license].filter(Boolean).join(' · '),
                  },
                ]
              : [],
          );
        })
        .catch(abort);
    }).then((images) => {
      if (!images.length) policy.unmarkCall(name, hash);
      if (!signal.aborted)
        policy.recordResult(
          name,
          images.length > 0,
          images.length ? undefined : 'image_unavailable',
        );
      return images;
    });
    pending.set(query, request);
    return request;
  }
  return {
    preview(node: TurnUiNode, enabled: boolean, patch: (images: Photo[]) => void) {
      void lookup(node, enabled)?.then((images) => {
        if (!signal.aborted) patch(images);
      });
    },
    async resolve(nodes: unknown, enabled: boolean) {
      if (!Array.isArray(nodes)) return;
      await Promise.all(
        nodes.map(async (node) => {
          if (!node || typeof node !== 'object') return;
          const task = lookup(node, enabled);
          if (task) Object.assign(node, { images: await task, photoDone: true });
        }),
      );
    },
  };
}
