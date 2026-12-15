type SlideFontOption = {
  face: string;
  label: { en: string; zh: string };
  sample: string;
};

/** Font names go straight to PPTX typeface. Known faces are offered for new
 * formatting changes; a valid imported face is kept even if not listed. */
export const slideFonts: readonly SlideFontOption[] = [
  { face: 'Noto Sans SC', label: { en: 'Noto Sans SC', zh: '思源黑体' }, sample: '演示 Aa' },
  { face: 'Inter', label: { en: 'Inter', zh: 'Inter' }, sample: 'Aa 123' },
  { face: 'Newsreader', label: { en: 'Newsreader', zh: 'Newsreader' }, sample: 'Aa 123' },
  {
    face: 'JetBrains Mono',
    label: { en: 'JetBrains Mono', zh: 'JetBrains Mono' },
    sample: 'Aa 123',
  },
  { face: 'Arial', label: { en: 'Arial', zh: 'Arial' }, sample: 'Aa 123' },
  { face: 'Georgia', label: { en: 'Georgia', zh: 'Georgia' }, sample: 'Aa 123' },
  {
    face: 'Times New Roman',
    label: { en: 'Times New Roman', zh: 'Times New Roman' },
    sample: 'Aa 123',
  },
  { face: 'Courier New', label: { en: 'Courier New', zh: 'Courier New' }, sample: 'Aa 123' },
];

export function normalizeSlideFont(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const name = value.trim().toLowerCase();
  return slideFonts.find(({ face }) => face.toLowerCase() === name)?.face;
}
