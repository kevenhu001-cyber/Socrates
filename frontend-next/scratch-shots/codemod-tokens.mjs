import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const files = execSync('git ls-files app e2e design scripts', { encoding: 'utf8' }).split('\n').filter((f) => /\.(css|ts|tsx|mjs)$/.test(f));
const sp = { '0-5': '0.125rem', '1': '0.25rem', '1-5': '0.375rem', '2': '0.5rem', '2-5': '0.625rem', '3': '0.75rem', '3-5': '0.875rem', '4': '1rem', '5': '1.25rem', '6': '1.5rem', '8': '2rem', '10': '2.5rem', '12': '3rem' };
const fs = { '2xs': '0.75rem', xs: '0.75rem', sm: '0.875rem', md: '0.875rem', ui: '1rem', base: '1rem', body: '1rem', lg: '1.125rem', xl: '1.25rem', '2xl': '1.5rem', '3xl': '1.875rem' };
const plain = {
  'weight-regular': '400', 'weight-medium': '500', 'weight-bold': '600', 'weight-strong': '700',
  'leading-tight': '1.25', 'leading-snug': '1.375', 'leading-normal': '1.5', 'leading-prose': '1.625', 'leading-heading': '1.75rem', 'leading-table': '1.625rem',
  'radius-pill': '999px', 'radius-circle': '50%', 'control-small': '2rem', 'control': '2.25rem',
  'duration-micro': '100ms', 'duration-fast': '150ms', 'duration-base': '200ms', 'duration-large': '300ms', 'duration-slow': '420ms',
  'motion-press': '100ms', 'motion-fast': '150ms', 'motion-quick': '150ms', 'motion-loading-in': '150ms', 'motion-consent-out': '150ms',
  'motion-standard': '200ms', 'motion-overlay': '200ms', 'motion-content-in': '200ms', 'motion-slider': '200ms',
  'motion-drawer': '300ms', 'motion-page': '300ms', 'motion-reveal': '420ms', 'motion-chart-in': '200ms', 'motion-chart-update': '100ms',
  'motion-shimmer': '1.45s', 'motion-activity-pulse': '1.6s', 'motion-source-stagger': '35ms',
  'ease-emphasized': 'var(--ease-out-fluid)', 'ease-editor': 'var(--ease-out-quint)', 'ease-pulse': 'var(--ease-in-out)', 'ease-slider': 'var(--ease-out-fluid)', 'ease-panel': 'var(--ease-out)', 'ease-dock': 'var(--ease-in-out)',
  'font-ui': 'var(--font-sans)', 'font-display': 'var(--font-sans)', 'font-mono': 'var(--font-mono)',
  'composer-bg': 'var(--surface)', 'line-strong': 'var(--focus)',
  'phone-chat': 'var(--background)', 'phone-backdrop': 'var(--surface)', 'phone-sheet': 'var(--surface)', 'phone-control': 'var(--surface-secondary)', 'phone-card': 'var(--overlay)', 'phone-well': 'var(--surface-secondary)', 'phone-drawer': 'var(--surface)',
  'nav-text': 'var(--foreground)', 'nav-active': 'var(--default-hover)', 'nav-active-text': 'var(--foreground)',
  'data-1': 'var(--sc-chart-primary)', 'tone-info-soft': 'var(--accent-soft)', 'tone-success-soft': 'var(--success-soft)', 'tone-warning-soft': 'var(--warning-soft)', 'tone-danger-soft': 'var(--danger-soft)',
  'link': 'var(--link)', 'bubble': 'var(--default)', 'bubble-text': 'var(--foreground)',
  'chart-line': 'var(--border)', 'chart-grid': 'var(--separator)', 'avatar': 'var(--default)', 'avatar-text': 'var(--default-foreground)', 'data-neutral': 'var(--default)',
  'skeleton-base': 'var(--default)', 'model-card-bg': 'var(--overlay)', 'model-card-shadow': 'var(--overlay-shadow)',
  'text-success': 'var(--success)', 'text-danger': 'var(--danger)',
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\-]/g, '\$&');
const names = [...Object.keys(sp).map((k) => 'sp-' + k), ...Object.keys(fs).map((k) => 'fs-' + k), ...Object.keys(plain)].sort((a, b) => b.length - a.length);
const re = new RegExp('var\(\s*(--sc-(' + names.map(esc).join('|') + '))\s*\)', 'g');
const bare = new RegExp('(--sc-(' + names.map(esc).join('|') + '))(?![a-z0-9-])', 'g');
const value = (name) => { const k = name.slice(5); if (k.startsWith('sp-')) return sp[k.slice(3)]; if (k.startsWith('fs-')) return fs[k.slice(3)]; return plain[k]; };
let total = 0; const touched = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  let n = 0;
  let out = src.replace(re, (m, name) => { n++; return value(name); });
  out = out.replace(bare, (m, name) => { n++; return value(name).startsWith('var(') ? value(name).slice(4, -1) : value(name); });
  if (f.endsWith('app/theme.css')) { out = src; n = 0; } // rewritten by hand
  if (n) { writeFileSync(f, out); total += n; touched.push([n, f]); }
}
for (const [n, f] of touched.sort((a, b) => b[0] - a[0])) console.log(String(n).padStart(4), f);
console.log('total', total, 'files', touched.length);
