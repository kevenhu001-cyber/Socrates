import { useState, useSyncExternalStore } from 'react';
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

function GenericProviderMark({ size }: { size: number }) {
  return <Sparkles size={size} aria-hidden="true" className="shrink-0" />;
}

function ProviderImage({ id, size, src }: { id: string; size: number; src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <GenericProviderMark size={size} />;
  return (
    <img
      src={src}
      data-provider-mark={id}
      width={size}
      height={size}
      className="shrink-0 object-contain"
      alt=""
      aria-hidden="true"
      onError={() => setFailed(true)}
    />
  );
}

export function ProviderMark({
  providerId,
  size = 18,
}: {
  providerId?: string | null;
  size?: number;
}) {
  const dark = useSyncExternalStore(subscribeTheme, isDarkMode, () => false);
  const preset = getProviderPreset(providerId);
  if (!preset) return <GenericProviderMark size={size} />;
  // A regional API endpoint shares its provider's identity. Never use a
  // supplied URL or display name to choose an image, including on WebView.
  const brand = preset.id.replace(/-intl$/, '');
  const src = `/provider-marks/${brand}${dark ? '-dark' : ''}.svg`;
  // A different provider or theme gets a fresh chance if an asset failed.
  return <ProviderImage key={src} id={preset.id} size={size} src={src} />;
}
