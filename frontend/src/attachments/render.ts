// src/attachments/render.ts — attachment intake for the single composer.
//
// Ownership: the React composer host owns its DOM nodes, so it binds this
// module explicitly on mount and releases it on unmount
// (`attachComposerAttachments`). This module no longer searches the document
// for composer ids, and no longer waits for `DOMContentLoaded` or a
// `socrates:composerready` event: a shell that mounts later simply calls attach
// again with its own elements.
//
// Module state (the pending attachments array) lives in
// `src/attachments/index.ts`; this module only mirrors it into the published
// state store and wires the hidden file input, drag/drop and paste.
import { attachments, addFiles, retryAttachment } from '../attachments/index.ts';
import { showToast } from '../legacy/toast.js';
import { createAttachmentMediaInput } from '../react/attachments/mediaPickerInputHost.tsx';
import { publishAttachmentsState } from '../legacy/attachmentsState.ts';

export type AttachmentBinding = {
  /** Hidden `<input type="file">` owned by the composer host. */
  input: HTMLInputElement;
  /** Composer container: drop zone, paste target, drag-over hint. */
  wrap: HTMLElement;
};

/* Every attached composer. One composer ships today, but the list keeps the
   document-level drag handler correct if a second surface ever attaches. */
type WiredInput = AttachmentBinding;
const WIRED_INPUTS: WiredInput[] = [];

/* Rejections surface per-file through addFiles' onRejected callback
   (showToast) so a slow in-flight upload never delays them. Identical
   messages inside a short window collapse into one toast — selecting
   six over-quota files used to fire six identical toasts. */
let _lastToastMsg = '';
let _lastToastAt = 0;
function dedupToast(msg: string) {
  const text = String(msg || '');
  if (!text) return;
  const now = Date.now();
  if (text === _lastToastMsg && now - _lastToastAt < 2000) return;
  _lastToastMsg = text;
  _lastToastAt = now;
  showToast(text);
}

/* Publish the pending-attachment snapshot. Called after addFiles /
   removeAttachment / resetAttachments. */
export function renderAttachmentChips() {
  publishAttachmentsState(attachments);
}

/* RAF-throttled full refresh — called on structural changes (add /
   remove / reset). Coalesces rapid progress-fire into a single anim
   frame so the store isn't republished 30× per second per file. */
let _renderRAF: number | null = null;
function renderAndRefresh() {
  if (_renderRAF) return;
  _renderRAF = requestAnimationFrame(function () {
    _renderRAF = null;
    renderAttachmentChips();
  });
}

/* Error-chip retry — flips a failed upload back to pending and re-runs
   the job against the retained File handle, then re-syncs the send
   buttons (a failed chip still counts toward activation). */
export function retryComposerAttachment(id: string) {
  const ok = retryAttachment(id, renderAndRefresh);
  return ok;
}

export async function addComposerFiles(files: File[], source: string) {
  const list = Array.from(files || []);
  if (!list.length) return { added: 0, rejected: [] };
  const res = await addFiles(list, renderAndRefresh, updateProgressOnly, dedupToast);
  if (source === 'paste' && res.added > 0) {
    dedupToast(res.added + ' file' + (res.added > 1 ? 's' : '') + ' pasted');
  }
  return res;
}

/* Lightweight progress-only update — rAF-coalesced module-store publish so the
   React chip row re-renders the "Uploading… n%" meta at most once per
   frame instead of republishing per progress event. */
let _progressRAF: number | null = null;
function updateProgressOnly() {
  if (_progressRAF) return;
  _progressRAF = requestAnimationFrame(function () {
    _progressRAF = null;
    publishAttachmentsState(attachments);
  });
}

/* The composer shell is one node that moves between the landing slot and the
   chat slot, so its drop-hint ancestor changes with it. Resolve it per event
   instead of caching an id list that goes stale after the move. */
function dropHintBars(w: WiredInput): HTMLElement[] {
  const bar = w.wrap.closest('#chatInputBar, #topicSetup');
  return bar instanceof HTMLElement ? [bar] : [];
}

/* Returns the wired input whose wrap contains the event target, or
   null if the event happened outside every attached wrap. */
function findWiredForTarget(target: EventTarget | null) {
  if (!target) return null;
  for (let i = 0; i < WIRED_INPUTS.length; i++) {
    const w = WIRED_INPUTS[i];
    if (w.wrap.contains(target as Node | null)) return w;
  }
  return null;
}

async function intakeFiles(files: FileList | null | undefined) {
  if (!files || !files.length) return;
  await addFiles(files, renderAndRefresh, updateProgressOnly, dedupToast);
}

async function handlePasteFiles(event: ClipboardEvent) {
  const clipboard = event.clipboardData;
  const items = clipboard?.items;
  const files: File[] = [];
  if (items && items.length) {
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  } else if (clipboard?.files.length) {
    for (let index = 0; index < clipboard.files.length; index++) files.push(clipboard.files[index]);
  }
  if (!files.length) return;
  event.preventDefault();
  event.stopPropagation();
  const result = await addFiles(files, renderAndRefresh, updateProgressOnly, dedupToast);
  if (result.added > 0) {
    dedupToast(result.added + ' file' + (result.added > 1 ? 's' : '') + ' pasted');
  }
}

/* Document-level drag feedback, wired once for the page lifetime. It reads
   WIRED_INPUTS live, so attach/detach needs no listener bookkeeping. */
let docDragWired = false;
function wireDocumentDrag() {
  if (docDragWired) return;
  docDragWired = true;

  let docDragCount = 0;
  const hasFile = (e: DragEvent) => {
    if (!e.dataTransfer || !e.dataTransfer.types) return false;
    for (let di = 0; di < e.dataTransfer.types.length; di++) {
      if (e.dataTransfer.types[di] === 'Files') return true;
    }
    return false;
  };
  const clearHint = () => {
    WIRED_INPUTS.forEach(function (w) {
      w.wrap.classList.remove('drag-over');
      dropHintBars(w).forEach(function (bar) {
        bar.classList.remove('drag-over-doc');
      });
    });
  };

  document.addEventListener('dragenter', function (e) {
    if (!hasFile(e)) return;
    docDragCount++;
    if (docDragCount !== 1) return;
    // Highlight every attached wrap + bar so the user sees feedback
    // anywhere on the page.
    WIRED_INPUTS.forEach(function (w) {
      w.wrap.classList.add('drag-over');
      dropHintBars(w).forEach(function (bar) {
        bar.classList.add('drag-over-doc');
      });
    });
  });
  document.addEventListener('dragleave', function (e) {
    if (!hasFile(e)) return;
    docDragCount--;
    if (docDragCount > 0) return;
    docDragCount = 0;
    clearHint();
  });
  document.addEventListener('drop', async function (e) {
    if (!hasFile(e)) return;
    // If the drop landed on a specific composer, that composer's own
    // handler already processed it. Otherwise the drop is on the page
    // background — adopt it for whichever composer the user is looking at.
    const insideComposer = findWiredForTarget(e.target);
    clearHint();
    if (insideComposer) return;
    const dt = e.dataTransfer;
    if (!dt || !dt.files || !dt.files.length) return;
    e.preventDefault();
    e.stopPropagation();
    await addFiles(dt.files, renderAndRefresh, updateProgressOnly, dedupToast);
  });
}

/**
 * Bind attachment intake to one composer's nodes.
 *
 * Returns a disposer that removes every listener it added and drops the
 * composer from the document-level drag handler. The React host calls this in
 * an effect and returns the disposer as its cleanup, so a remount re-binds to
 * the new nodes instead of leaving listeners on detached ones.
 */
export function attachComposerAttachments({ input, wrap }: AttachmentBinding): () => void {
  const record: WiredInput = { input, wrap };
  WIRED_INPUTS.push(record);
  wireDocumentDrag();

  const onFileChange = function () {
    void intakeFiles(input.files);
  };
  const onDragEnter = function (event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    wrap.classList.add('drag-over');
  };
  const onDragOver = onDragEnter;
  const onDragLeave = function (event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    wrap.classList.remove('drag-over');
  };
  const onDrop = function (event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    wrap.classList.remove('drag-over');
    void intakeFiles(event.dataTransfer?.files);
  };
  const onPaste = function (event: Event) {
    void handlePasteFiles(event as ClipboardEvent);
  };

  input.addEventListener('change', onFileChange);
  wrap.addEventListener('dragenter', onDragEnter);
  wrap.addEventListener('dragover', onDragOver);
  wrap.addEventListener('dragleave', onDragLeave);
  wrap.addEventListener('drop', onDrop);
  wrap.addEventListener('paste', onPaste);

  return function dispose() {
    input.removeEventListener('change', onFileChange);
    wrap.removeEventListener('dragenter', onDragEnter);
    wrap.removeEventListener('dragover', onDragOver);
    wrap.removeEventListener('dragleave', onDragLeave);
    wrap.removeEventListener('drop', onDrop);
    wrap.removeEventListener('paste', onPaste);
    wrap.classList.remove('drag-over');
    dropHintBars(record).forEach(function (bar) {
      bar.classList.remove('drag-over-doc');
    });
    const index = WIRED_INPUTS.indexOf(record);
    if (index >= 0) WIRED_INPUTS.splice(index, 1);
  };
}

/* Open the hidden file input. The composer host registers its own input, so
   callers no longer need to know the element id. */
export function openAttachmentPicker() {
  const input = WIRED_INPUTS[0]?.input;
  if (!input) return;
  input.value = '';
  input.click();
}

/* Camera / photo-library pickers use their own inputs instead of mutating
 * the shared composer input. A dedicated `accept="image/*" capture` input
 * without `multiple` is what mobile browsers and the Android WebView need
 * to launch the camera directly (no intermediate chooser), and it keeps the
 * regular Upload action from inheriting a stale camera-only accept list. */
const MEDIA_INPUTS: Record<string, ReturnType<typeof createAttachmentMediaInput>> = {};
function mediaInput(kind: string) {
  if (MEDIA_INPUTS[kind] && MEDIA_INPUTS[kind].input.isConnected) return MEDIA_INPUTS[kind].input;
  const id = kind === 'camera' ? 'cameraCaptureInput' : 'photoPickerInput';
  const mounted = createAttachmentMediaInput({
    id,
    accept: 'image/*',
    capture: kind === 'camera' ? 'environment' : undefined,
    multiple: kind !== 'camera',
    onChange: async function (files) {
      if (!files.length) return;
      await addFiles(files, renderAndRefresh, updateProgressOnly, dedupToast);
    },
  });
  document.body.appendChild(mounted.host);
  MEDIA_INPUTS[kind] = mounted;
  return mounted.input;
}

export function openMediaPicker(kind: string) {
  if (typeof document === 'undefined' || !document.body) return;
  const input = mediaInput(kind === 'camera' ? 'camera' : 'photos');
  input.value = '';
  input.click();
}
