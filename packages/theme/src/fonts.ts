/**
 * Typography families for hosts that consume `@socrates/theme`. Components
 * must not hardcode a platform font: every text style picks its family here.
 * Native renderers cannot fall back per glyph the way CSS does, so language
 * selects the Latin or CJK face explicitly.
 */

/** Latin face for shared/native components. */
export const FONT_FAMILY = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

/** CJK face for shared/native components. */
export const CJK_FONT_FAMILY = {
  regular: 'NotoSansSC_400Regular',
  medium: 'NotoSansSC_500Medium',
  semibold: 'NotoSansSC_600SemiBold',
  bold: 'NotoSansSC_600SemiBold',
} as const;

export type FontWeight = keyof typeof FONT_FAMILY;

/** The web adapter registers the bundled faces with their real weights. */
export const WEB_FONT_FAMILY =
  '"OpenAI Sans", "OpenAI Sans SC", "Noto Sans SC", "Inter", "PingFang SC", "Microsoft YaHei", "Noto Sans SC Symbols", sans-serif';
const WEB_FONT_WEIGHT: Readonly<Record<FontWeight, '400' | '500' | '600' | '700'>> = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
};

/** Resolve the family for a weight + UI language (en → Inter, zh → Noto). */
export function fontFamily(weight: FontWeight = 'regular', language: 'en' | 'zh' = 'en'): string {
  return language === 'zh' ? CJK_FONT_FAMILY[weight] : FONT_FAMILY[weight];
}

/** Resolve a font style for the target renderer. On Web, CSS weight matching
 * selects among the same static font files as the SPA's @font-face rules. */
export function fontStyle(
  weight: FontWeight = 'regular',
  language: 'en' | 'zh' = 'en',
  web = false,
): { fontFamily: string; fontWeight?: '400' | '500' | '600' | '700' } {
  return web
    ? { fontFamily: WEB_FONT_FAMILY, fontWeight: WEB_FONT_WEIGHT[weight] }
    : { fontFamily: fontFamily(weight, language) };
}

/** Monospace face for inline code / code blocks (SPA: `--font-mono`). */
export const MONO_FAMILY = 'Geist Mono';
