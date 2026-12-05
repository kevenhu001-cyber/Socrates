import { getLegacyActionsOrNull } from '../legacy/gateway';
import { reportSwallow } from '../../util/reportSwallow.ts';

function optional(action: () => void): void {
  try {
    action();
  } catch (error) {
    reportSwallow(error, 'render/wireProseWidgets', 'expected');
  }
}

/** One post-render path for streamed prose and restored transcript rows. */
export function wireProseWidgets(element: HTMLElement): void {
  const postRender = getLegacyActionsOrNull()?.postRender;
  if (!postRender) return;
  if (element.querySelector('.viz')) {
    optional(() => postRender.reclaimVizCards?.(element));
    optional(() => {
      if (postRender.schedulePendingMermaid) postRender.schedulePendingMermaid();
      else postRender.processPendingMermaid?.();
    });
    optional(() => postRender.processPendingViz?.(element));
    optional(() => postRender.processPendingVizActions?.(element));
  }
  optional(() => postRender.wireCodeBlockHeaders?.(element));
}
