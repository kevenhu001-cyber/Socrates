import { describe, expect, it } from 'vitest';
import { revealStalledOverlay } from './stalledOverlay';

function overlay(initial: Record<string, string>) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    style: {
      getPropertyValue: (name: string) => values.get(name) ?? '',
      removeProperty: (name: string) => values.delete(name),
    },
  };
}

describe('stalled overlay reveal', () => {
  it('reveals an overlay React Aria is still clipping', () => {
    const node = overlay({
      opacity: '0',
      clip: 'rect(0px, 0px, 0px, 0px)',
      'clip-path': 'inset(50%)',
      'mask-image': 'linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0))',
      position: 'absolute',
    });
    expect(revealStalledOverlay(node as unknown as HTMLElement)).toBe(true);
    expect([...node.values.keys()]).toEqual(['position']);
  });

  it('leaves an overlay React Aria already revealed alone', () => {
    const node = overlay({ opacity: '', position: 'absolute' });
    expect(revealStalledOverlay(node as unknown as HTMLElement)).toBe(false);
    expect([...node.values.keys()]).toEqual(['opacity', 'position']);
  });

  it('reports nothing to reveal for a missing overlay', () => {
    expect(revealStalledOverlay(null)).toBe(false);
  });
});
