/// <reference types="vite/client" />

import { reportSwallow } from '../util/reportSwallow.ts';

// The SDK stays in the lazy auth gate. Do not load Clerk at all unless a
// deployment deliberately opts in with its own publishable key.
export const clerkPublishableKey = import.meta.env?.VITE_CLERK_PUBLISHABLE_KEY?.trim() || '';
let pendingSignOut = false;

export function requestClerkSignOut(): void {
  if (!clerkPublishableKey) return;
  pendingSignOut = true;
  try {
    sessionStorage.setItem('socrates-clerk-signout', '1');
  } catch (error) {
    reportSwallow(error, 'clerk-signout-storage-write', 'expected');
    // The in-memory latch still protects the current page.
  }
}

export function isClerkSignOutPending(): boolean {
  try {
    return pendingSignOut || sessionStorage.getItem('socrates-clerk-signout') === '1';
  } catch (error) {
    reportSwallow(error, 'clerk-signout-storage-read', 'expected');
    return pendingSignOut;
  }
}

export function acknowledgeClerkSignOut(): void {
  pendingSignOut = false;
  try {
    sessionStorage.removeItem('socrates-clerk-signout');
  } catch (error) {
    reportSwallow(error, 'clerk-signout-storage-clear', 'expected');
    // Storage may be disabled.
  }
}
