/** React and HTML renderers share one glyph source: the OpenAI Apps SDK UI
 * registry, plus the single vendor brand mark the SDK has no equivalent for. */
import React, { type ReactNode } from 'react';
import {
  type InterfaceIconName,
  type IconShape,
  INTERFACE_ICON_STROKE,
  getInterfaceIconShapes,
  getInterfaceIconViewBox,
  interfaceIcon,
  isOpenAIGlyph,
} from '../../ui/icons/interfaceIcons';
import { shapeMarkup } from '../../ui/icons/iconShape';

const ALIASES = {
  'new-chat': 'newChat',
  'sidebar-close': 'panel',
  delete: 'close',
  remove: 'close',
} as const satisfies Record<string, InterfaceIconName>;

/** The one non-SDK glyph left in the product: WeChat has no Apps SDK mark and
 * the affordance is "微信文件", so the brand outline is kept verbatim.
 * `check-icon-provenance` pins this list to exactly one entry. */
const BRAND_MARKS = {
  wechat: [
    [
      'path',
      {
        d: 'M10 5.5C6.4 5.5 3.5 7.9 3.5 10.8c0 1.6.8 3 2.1 4l-.6 2.2 2.5-1.2c.8.3 1.6.4 2.5.4 3.6 0 6.5-2.4 6.5-5.4S13.6 5.5 10 5.5Z',
      },
    ],
    ['circle', { cx: 8, cy: 10, r: 0.9 }],
    ['circle', { cx: 12, cy: 10, r: 0.9 }],
    [
      'path',
      {
        d: 'M16 11.5c-2.8 0-5 1.8-5 4 0 1.2.6 2.3 1.6 3l-.5 1.7 1.9-.9c.6.2 1.3.3 2 .3 2.8 0 5-1.8 5-4s-2.2-4.1-5-4.1Z',
      },
    ],
    ['circle', { cx: 14.5, cy: 15, r: 0.8 }],
    ['circle', { cx: 17.5, cy: 15, r: 0.8 }],
  ] satisfies readonly IconShape[],
} satisfies Record<string, readonly IconShape[]>;

type BrandMarkName = keyof typeof BRAND_MARKS;

export type IconName = InterfaceIconName | keyof typeof ALIASES | BrandMarkName | 'spinner';

interface IconDescriptor {
  readonly viewBox?: string;
  readonly filled?: boolean;
  readonly children: ReactNode;
}

function isBrandMark(name: IconName): name is BrandMarkName {
  return Object.prototype.hasOwnProperty.call(BRAND_MARKS, name);
}

function resolve(name: Exclude<IconName, 'spinner'>): InterfaceIconName {
  return Object.prototype.hasOwnProperty.call(ALIASES, name)
    ? ALIASES[name as keyof typeof ALIASES]
    : (name as InterfaceIconName);
}

// Build static React nodes once, without parsing or injecting SVG strings.
const descriptors = new Map<IconName, IconDescriptor>();
export function getIconDescriptor(name: IconName): IconDescriptor {
  if (name === 'spinner') return { children: null };
  let descriptor = descriptors.get(name);
  if (!descriptor) {
    if (isBrandMark(name)) {
      descriptor = {
        filled: false,
        children: BRAND_MARKS[name].map(([tag, attrs], key) =>
          React.createElement(tag, { ...attrs, key }),
        ),
      };
    } else {
      const resolved = resolve(name);
      descriptor = {
        viewBox: getInterfaceIconViewBox(resolved),
        filled: isOpenAIGlyph(resolved),
        children: getInterfaceIconShapes(resolved).map(([tag, attrs], key) =>
          React.createElement(tag, { ...attrs, key }),
        ),
      };
    }
    descriptors.set(name, descriptor);
  }
  return descriptor;
}

export function getIconHtml(name: IconName): string {
  if (name === 'spinner')
    return '<span class="thinking-ring thinking-ring-sm" aria-hidden="true"></span>';
  if (isBrandMark(name)) {
    const body = shapeMarkup(BRAND_MARKS[name]);
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${INTERFACE_ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  return interfaceIcon(resolve(name));
}
