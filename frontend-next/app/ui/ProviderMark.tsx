import { useComputedColorScheme } from '@mantine/core';
import { ModelIcon } from './icons';

// The assets and their attribution live with the existing first-party bundle;
// never derive an image URL from an API endpoint or user-entered label.
const marks = import.meta.glob<string>('../../../frontend/public/provider-marks/*.svg', {
  eager: true, query: '?url', import: 'default',
});

export function ProviderMark({ providerId, size = 18 }: { providerId?: string | null; size?: number }) {
  const scheme = useComputedColorScheme('light');
  const brand = providerId?.replace(/-intl$/, '');
  const prefix = `../../../frontend/public/provider-marks/${brand}`;
  const mark = (scheme === 'dark' && marks[`${prefix}-dark.svg`]) || marks[`${prefix}.svg`];
  return mark
    ? <img src={mark} alt="" width={size} height={size} />
    : <ModelIcon size={size} />;
}
