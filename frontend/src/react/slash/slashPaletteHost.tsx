import { flushSync } from 'react-dom';
import { mountOwnedRoot, type OwnedRootHandle } from '../lib/boot/ownedRoot';
import {
  connectSlashPaletteView,
  type SlashPaletteSnapshot,
  type SlashPaletteView,
} from '../../ui/slashPaletteView.ts';
import { SlashCommandPalette } from './SlashCommandPalette';

let activeRoot: OwnedRootHandle | null = null;

/**
 * Renders the palette into the singleton shell that `chat/templateSlash.ts`
 * creates and anchors to the composer. Re-rendering reuses the same tree, so a
 * filter change or an arrow key only re-marks the selected row.
 */
const renderPalette: SlashPaletteView = (host, snapshot: SlashPaletteSnapshot) => {
  const element = <SlashCommandPalette {...snapshot} />;
  if (activeRoot) {
    activeRoot.render(element);
    return;
  }
  flushSync(() => {
    activeRoot = mountOwnedRoot(host, 'slash-command-palette', element);
  });
};

/**
 * Wires the palette view into the neutral slot the chat layer publishes to.
 * Boot calls this once; the returned uninstaller is for tests and teardown.
 */
export function registerSlashPaletteView(): () => void {
  return connectSlashPaletteView(renderPalette);
}

export function unmountSlashPalette(): void {
  const root = activeRoot;
  if (!root) return;
  activeRoot = null;
  root.destroy();
}
