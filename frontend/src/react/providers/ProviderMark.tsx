import { useSyncExternalStore } from 'react';
import { Sparkles } from 'lucide-react';
import { getProviderPreset } from '@socrates/contracts';
import { DISPLAY_PREFS_CHANGE_EVENT } from '../../displayPrefs';

function subscribeTheme(listener: () => void) {
  window.addEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
  return () => window.removeEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
}
function isDarkMode() {
  return document.documentElement.dataset.mode !== 'light';
}

export function ProviderMark({ providerId, size = 18 }: { providerId?: string | null; size?: number }) {
  const dark = useSyncExternalStore(subscribeTheme, isDarkMode, () => false);
  const preset = getProviderPreset(providerId);
  if (!preset) return <Sparkles size={size} aria-hidden="true" className="shrink-0" />;
  return (
    <img
      src={`/provider-marks/${preset.id.replace(/-intl$/, '')}${dark ? '-dark' : ''}.svg`}
      data-provider-mark={preset.id}
      width={size}
      height={size}
      className="shrink-0 object-contain"
      alt=""
      aria-hidden="true"
    />
  );
}
