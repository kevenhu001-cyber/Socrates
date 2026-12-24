export function platformShortcut(chord: string): string {
  const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  return mac ? chord.replace('Ctrl+', '⌘').replace('+', '') : chord;
}
