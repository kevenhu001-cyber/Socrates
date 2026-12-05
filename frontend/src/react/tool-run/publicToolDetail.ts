import { toolOutputsOf } from './toolOutputs.ts';
import { publicSourceSites } from './toolRunDetails.ts';
import type { ToolCallRecord } from './toolRunModel.types.ts';

/** Public details are built directly from structured result fields. Never
 * serialize arguments, stdout, raw errors or an unused technical view. */
export function publicToolDetailOf(call: ToolCallRecord) {
  const allSites = publicSourceSites(call.results);
  const sources = allSites.slice(0, 8);
  const images = toolOutputsOf(call).flatMap((output) =>
    output.kind === 'artifact' && /^image\//i.test(output.mimeType || '')
      ? [
          {
            id: output.id,
            uri: `/api/files/${encodeURIComponent(output.fileId)}/raw`,
            name: output.name || '',
          },
        ]
      : [],
  );
  return {
    sources,
    siteCount: allSites.length,
    images,
    expandable: Boolean(sources.length || images.length),
  };
}

export type PublicToolDetail = ReturnType<typeof publicToolDetailOf>;
