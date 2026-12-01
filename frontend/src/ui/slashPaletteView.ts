/** The slash-command palette is opened, filtered and navigated by
 * `chat/templateSlash.ts`, which owns the entries, the selection and the
 * anchored shell. The contents are React.
 *
 * `src/chat/**` may not import `src/react/**` (scripts/check-chat-layering), so
 * the two sides meet here: chat publishes a snapshot, React installs the
 * renderer at boot. Same shape as `legacy/assistantTurnRenderer` — an
 * imperative owner with a React surface and no import edge between them. */

/** What a row needs to draw. Template bodies and system prompts stay in chat. */
export interface SlashPaletteRow {
  kind: 'app' | 'template';
  title: string;
  shortcut: string;
  description: string;
  icon: string;
}

export interface SlashPaletteSnapshot {
  query: string;
  rows: readonly SlashPaletteRow[];
  selected: number;
  onPick: (index: number) => void;
  onHover: (index: number) => void;
}

export type SlashPaletteView = (host: HTMLElement, snapshot: SlashPaletteSnapshot) => void;

let view: SlashPaletteView | null = null;

/** React installs the view at boot and gets an uninstaller back. */
export function connectSlashPaletteView(next: SlashPaletteView): () => void {
  view = next;
  return () => {
    if (view === next) view = null;
  };
}

/** Until React installs its view, an open palette draws nothing — the same
 * window in which the composer that opens it does not exist yet. */
export function publishSlashPalette(host: HTMLElement, snapshot: SlashPaletteSnapshot): void {
  view?.(host, snapshot);
}
