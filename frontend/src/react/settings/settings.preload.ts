import { retryImport } from '../../util/retryImport.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

let settingsPageImport: Promise<typeof import('./SettingsPage')> | null = null;

export function loadSettingsPage(): Promise<typeof import('./SettingsPage')> {
  if (!settingsPageImport) {
    // Navigation owns the retry sequence. A prefetch is a single bounded
    // attempt so a stalled module promise does not poison every future visit.
    settingsPageImport = retryImport(() => import('./SettingsPage'), { maxAttempts: 1 }).catch(
      (error: unknown) => {
        settingsPageImport = null;
        throw error;
      },
    );
  }
  return settingsPageImport;
}

/** Start downloading the page and its first pane before the user opens it. */
export function preloadSettingsPage(): void {
  void loadSettingsPage().catch((error: unknown) => {
    reportEmptyCatch(error, 'empty catch: react/settings/settings.preload.ts:preload-page');
  });
  void retryImport(() => import('./GeneralSettingsPane'), { maxAttempts: 1 }).catch(
    (error: unknown) => {
      reportEmptyCatch(
        error,
        'empty catch: react/settings/settings.preload.ts:preload-general-pane',
      );
    },
  );
}
