// Adapted from thesysdev/open-intelligent-ui (MIT); see LICENSE.
import { tagSchemaId } from '@openuidev/react-lang';
import type { CSSProperties } from 'react';
import { z } from 'zod/v4';

// Safety
// A model-written style value could otherwise load a resource: `background: url(...)`.
const UNSAFE_CSS =
  /(url|image|image-set|cross-fade|element|expression|paint|var|attr|env)\s*\(|@import|[\\;{}<>]/i;
const isSafeCss = (value: string) => !UNSAFE_CSS.test(value);

/** Absolute credential-free web URLs only. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// Shared prop schemas
/** Children slot: any component, or a list of them (from @Each). Printed as `Node[]`. */
const node = z.unknown();
tagSchemaId(node, 'Node');
export const children = z.array(node);

/** A token or a CSS color. Printed once as `Color` and explained in the prompt notes. */
export const color = z.string();
tagSchemaId(color, 'Color');

/** A px number or a CSS length such as "50%". Printed as `Length`. */
export const length = z.union([z.number(), z.string()]);
tagSchemaId(length, 'Length');

export const radiusSchema = z.union([z.enum(['sm', 'md', 'lg', 'xl', 'full']), z.number()]);
tagSchemaId(radiusSchema, 'Radius');

export const option = z.union([z.string(), z.object({ value: z.string(), label: z.string() })]);
export type Option = z.infer<typeof option>;
export const toOption = (o: Option) => (typeof o === 'string' ? { value: o, label: o } : o);

// Values to CSS
type StatusTone = 'info' | 'success' | 'warning' | 'danger' | 'purple' | 'pink';
const CHART_COLORS = [
  'var(--sc-chart-primary)',
  'var(--sc-data-2)',
  'var(--sc-data-3)',
  'var(--sc-data-4)',
  'var(--sc-data-5)',
  'var(--sc-data-6)',
] as const;

const STATUS_FOREGROUND: Record<StatusTone, string> = {
  info: 'var(--accent)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  purple: 'var(--sc-data-3)',
  pink: 'var(--sc-data-6)',
};
const STATUS_BACKGROUND: Record<StatusTone, string> = {
  info: 'var(--accent-soft)',
  success: 'var(--success-soft)',
  warning: 'var(--warning-soft)',
  danger: 'var(--danger-soft)',
  purple: 'color-mix(in oklab, var(--sc-data-3) 14%, transparent)',
  pink: 'color-mix(in oklab, var(--sc-data-6) 14%, transparent)',
};
const FOREGROUND: Record<string, string> = {
  ink: 'var(--foreground)',
  muted: 'var(--muted)',
  faint: 'var(--muted)',
  canvas: 'var(--background)',
  surface: 'var(--surface)',
  ...STATUS_FOREGROUND,
  ...Object.fromEntries(CHART_COLORS.map((color, index) => [`chart${index + 1}`, color])),
};
const BACKGROUND: Record<string, string> = {
  ...FOREGROUND,
  surface: 'var(--surface)',
  'surface-strong': 'var(--overlay)',
  border: 'var(--border)',
  ...STATUS_BACKGROUND,
};

const cssValue = (value: unknown) =>
  typeof value === 'string' && value.trim() && isSafeCss(value) ? value.trim() : undefined;

/** Text, icon and stroke colors: a token or a CSS color. */
export const fg = (value: unknown) =>
  typeof value === 'string' ? (FOREGROUND[value] ?? cssValue(value)) : undefined;
/** Backgrounds: status tokens become their soft tints. */
export const bg = (value: unknown) =>
  typeof value === 'string' ? (BACKGROUND[value] ?? cssValue(value)) : undefined;

/** Palette colors always come from the active Socrates theme. */
export function onColor(background: unknown): CSSProperties {
  void background;
  return {};
}

/** Spacing in 4px steps. */
export const space = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value)
    ? `${Math.min(24, Math.max(0, value)) * 4}px`
    : undefined;

export function size(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return `${Math.max(0, value)}px`;
  if (typeof value !== 'string') return undefined;
  if (/^\d+(\.\d+)?$/.test(value.trim())) return `${value.trim()}px`;
  return /^\d+(\.\d+)?(px|%|em|rem|vh|vw|fr)$|^auto$/.test(value.trim()) ? value.trim() : undefined;
}

const RADIUS: Record<string, string> = {
  sm: 'var(--radius)',
  md: 'var(--radius-lg)',
  lg: 'var(--radius-xl)',
  xl: 'var(--radius-2xl)',
  full: '999px',
};
export const radius = (value: unknown) => (typeof value === 'string' ? RADIUS[value] : size(value));

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(' ') || undefined;

/** A short plain-text name for an element, from its rendered text, for action messages. */
export const textOf = (element: HTMLElement | null) =>
  (element?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
