import { create } from 'zustand';
import type { SettingsSection } from './settings.types';

interface SettingsNavigationState {
  section: SettingsSection;
  query: string;
  mobileDetail: boolean;
}

const initial: SettingsNavigationState = {
  section: 'general',
  query: '',
  mobileDetail: false,
};

// Navigation owns only view state. Provider and display preferences have
// their own domain stores and must never be copied into here.
export const useSettingsNavigationStore = create<SettingsNavigationState>(() => initial);
export const getSettingsNavigationState = useSettingsNavigationStore.getState;
export const updateSettingsNavigation = useSettingsNavigationStore.setState;
