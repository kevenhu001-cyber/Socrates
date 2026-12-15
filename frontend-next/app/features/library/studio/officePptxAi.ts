import { createBrowserAutomationHost } from '@pptx-editor.dev/core/editor';
import type {
  AutomationHandle,
  AutomationHost,
  AutomationOperation,
  AutomationOperationResult,
} from '@pptx-editor.dev/core/automation';

/* PPTX AI editing through the editor's Office.js-style automation layer.
 *
 * The flow mirrors the DOCX selection-edit loop but uses the automation
 * host's batch protocol: `readSelection` tells us whether the user circled
 * a text span or whole shapes, `setText` rewrites exactly that target, and
 * every batch commits as ONE undo step in the editor's own history. With
 * nothing usable selected, applying inserts the proposal as a new text box
 * on the current slide — the deck equivalent of the DOCX insert-at-cursor
 * fallback.
 *
 * Handles are host-scoped and revisions move with every edit, so capture and
 * apply share one host and the apply batch is guarded by the revision the
 * capture observed: if the document changed in between (multi-tab, recovery)
 * the batch refuses instead of writing into the wrong shape. */

export interface OfficeAiTarget {
  /** The captured source text shown in the assistant dialog ('' for insertion). */
  text: string;
  /** Write the proposal back into the deck. Throws with a user-facing reason. */
  apply: (proposal: string) => void;
}

function valueOf(result: AutomationOperationResult | undefined) {
  return result && result.status === 'ok' ? result.value : null;
}

function readTextOf(
  host: AutomationHost,
  shape: AutomationHandle,
  span?: { start: number; length: number },
): string {
  const batch = host.execute({
    operations: [{ op: 'readText', shape, span, orNull: true }],
  });
  const value = valueOf(batch.results[0]);
  return value && value.kind === 'text' ? value.text : '';
}

function refuse(reason: string): never {
  throw new Error(reason);
}

export function capturePptxAiTarget(
  editor: unknown,
  messages: {
    notReady: string;
    refused: string;
    changed: string;
  },
): OfficeAiTarget {
  const instance = editor as Parameters<typeof createBrowserAutomationHost>[0] | null;
  if (!instance) {
    return { text: '', apply: () => refuse(messages.notReady) };
  }
  const host = createBrowserAutomationHost(instance);
  const revision = host.revision();

  const selectionBatch = host.execute({ operations: [{ op: 'readSelection' }] });
  const selectionValue = valueOf(selectionBatch.results[0]);
  const selection =
    selectionValue && selectionValue.kind === 'selection' ? selectionValue.selection : null;

  const runApply = (operations: AutomationOperation[]) => {
    const batch = host.execute({ operations, expectedRevision: revision });
    if (!batch.ok) {
      const first = batch.results.find((r) => r.status === 'error');
      const stale =
        first &&
        first.status === 'error' &&
        /revision|stale/i.test(first.error.code + first.error.message);
      throw new Error(stale ? messages.changed : messages.refused);
    }
    host.dispose();
  };

  /* 1. A text span circled inside a shape: rewrite exactly that span. */
  if (selection?.text && selection.text.length > 0) {
    const { shape, start, length } = selection.text;
    const span = { start, length };
    const text = readTextOf(host, shape, span);
    return {
      text,
      apply: (proposal) => runApply([{ op: 'setText', shape, span, text: proposal }]),
    };
  }

  /* 2. Exactly one shape circled: rewrite its whole text body. */
  if (selection?.shapes?.length === 1) {
    const shape = selection.shapes[0];
    const text = readTextOf(host, shape);
    if (!text.trim()) {
      /* The shape holds no text (picture, empty frame): treat it as no
         target so the proposal becomes a new text box instead of failing. */
    } else {
      return {
        text,
        apply: (proposal) => runApply([{ op: 'setText', shape, text: proposal }]),
      };
    }
  }

  /* 3. Nothing usable circled: insert the proposal as a new text box on the
     current slide. The box is sized for a 16:9 deck in points and centered
     in the upper half, where generated content is easiest to drag onward. */
  const slide = selection?.slides?.[0];
  return {
    text: '',
    apply: (proposal) => {
      if (!slide) refuse(messages.notReady);
      runApply([
        {
          op: 'addShape',
          container: slide,
          shape: { kind: 'textBox', text: proposal },
          box: { left: 90, top: 90, width: 540, height: 240 },
        },
      ]);
    },
  };
}
