import { closeAccountPage, openAccountPage } from '../../sidebar/navigation.service';
import { getActiveDestination } from '../../sidebar/navigation.store';
import { getSettingsNavigationState, updateSettingsNavigation } from './settingsNavigation.store';
import type { SettingsSection } from './settings.types';

export function openSettings({
  section,
  mobileIndex = false,
  returnFocus,
}: {
  section?: SettingsSection;
  mobileIndex?: boolean;
  returnFocus?: HTMLElement | null;
} = {}): void {
  const current = getSettingsNavigationState();
  updateSettingsNavigation(
    section
      ? { section, query: '', mobileDetail: !mobileIndex }
      : { mobileDetail: getActiveDestination() === 'settings' && current.mobileDetail },
  );
  openAccountPage('settings', returnFocus);
}

export function closeSettings(): void {
  if (getActiveDestination() === 'settings') closeAccountPage();
}
