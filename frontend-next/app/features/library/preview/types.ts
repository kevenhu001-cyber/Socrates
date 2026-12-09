/* Office preview engine contracts (ported from the legacy frontend's
   docPreview engines). Engines are imperative DOM renderers loaded lazily
   inside the preview modal, so mammoth/fflate never enter the library list
   chunk. */

export interface PreviewEngineCallbacks {
  /** First paint is on screen — swap the loading state for content. */
  onReady(): void;
  onError(code: 'load', message?: string): void;
}

export interface PreviewEngine {
  destroy(): void;
}
