import { useState, useSyncExternalStore } from 'react';
import { Sparkles } from 'lucide-react';
import { INTERFACE_ICON_STROKE } from '../../ui/icons/interfaceIcons';
import { getProviderPreset } from '@socrates/contracts';
import { resolveModelFamily } from './modelFamily';
import { DISPLAY_PREFS_CHANGE_EVENT } from '../../displayPrefs';

function subscribeTheme(listener: () => void) {
  window.addEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
  return () => window.removeEventListener(DISPLAY_PREFS_CHANGE_EVENT, listener);
}
function isDarkMode() {
  return document.documentElement.dataset.mode !== 'light';
}

function GenericProviderMark({ size }: { size: number }) {
  return (
    <Sparkles
      size={size}
      strokeWidth={INTERFACE_ICON_STROKE}
      aria-hidden="true"
      className="shrink-0"
    />
  );
}

/** Beagle is a first-party model, not an unknown provider. Give it a stable
 * vector identity instead of the generic fallback used for unrecognised IDs. */
function BeagleProviderMark({ size }: { size: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={INTERFACE_ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      data-provider-mark="beagle-built-in"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M7.1 5.2C5.3 4.3 4 5.5 4 7.7c0 2.1 1 3.7 2.6 4.5-.1 3.7 2.1 6.3 5.4 6.3s5.5-2.6 5.4-6.3c1.6-.8 2.6-2.4 2.6-4.5 0-2.2-1.3-3.4-3.1-2.5-1.3-.8-2.9-1.2-4.9-1.2s-3.6.4-4.9 1.2Z" />
      <path d="M9 10.2h.01M15 10.2h.01" />
      <path d="M8.8 13.2c.5 1.3 1.6 2 3.2 2s2.7-.7 3.2-2" />
      <path d="M11.2 12.1h1.6" />
    </svg>
  );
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
  isBuiltIn = false,
}: {
  providerId?: string | null;
  size?: number;
  isBuiltIn?: boolean;
}) {
  const dark = useSyncExternalStore(subscribeTheme, isDarkMode, () => false);
  if (isBuiltIn) return <BeagleProviderMark size={size} />;
  const preset = getProviderPreset(providerId);
  if (!preset) return <GenericProviderMark size={size} />;
  // A regional API endpoint shares its provider's identity. Never use a
  // supplied URL or display name to choose an image, including on WebView.
  const brand = preset.id.replace(/-intl$/, '');
  const src = `/provider-marks/${brand}${dark ? '-dark' : ''}.svg`;
  // A different provider or theme gets a fresh chance if an asset failed.
  return <ProviderImage key={src} id={preset.id} size={size} src={src} />;
}

/** The model picker uses model identity; provider settings retain endpoint marks. */
export function ModelMark({
  model,
  label,
  size = 18,
  isBuiltIn = false,
}: {
  model?: string | null;
  label?: string | null;
  size?: number;
  isBuiltIn?: boolean;
}) {
  const dark = useSyncExternalStore(subscribeTheme, isDarkMode, () => false);
  if (isBuiltIn) return <BeagleProviderMark size={size} />;
  const family = resolveModelFamily(model, label);
  if (!family) return <GenericProviderMark size={size} />;
  const src = `/provider-marks/${family}${dark ? '-dark' : ''}.svg`;
  return <ProviderImage key={src} id={family} size={size} src={src} />;
}
