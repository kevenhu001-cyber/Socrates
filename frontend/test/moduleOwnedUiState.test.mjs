import assert from 'node:assert/strict';
import test from 'node:test';
import { installAdminBridge } from '../src/react/adminModal/admin.bridge.ts';
import { chatConfigurationStore } from '../src/react/chat-configuration/chatConfiguration.store.ts';
import { installCheatsheetBridge } from '../src/react/cheatsheet/cheatsheet.bridge.ts';
import { installFindInSessionBridge } from '../src/react/find-in-session/find.bridge.ts';
import {
  getSettingsNavigationState,
  updateSettingsNavigation,
  useSettingsNavigationStore,
} from '../src/react/settings/settingsNavigation.store.ts';
import { installStorageBridge } from '../src/react/storageModal/storageModal.bridge.ts';

test('module-owned UI stores share updates without publishing window globals', async () => {
  const previousWindow = globalThis.window;
  globalThis.window = {};
  const stores = [
    ['__socratesAdminBridge', installAdminBridge, 'open'],
    ['__socratesCheatsheetBridge', installCheatsheetBridge, 'open'],
    ['__socratesFindInSession', installFindInSessionBridge, 'isOpen'],
    ['__socratesStorageBridge', installStorageBridge, 'open'],
  ];
  try {
    for (const [name, install, openKey] of stores) {
      const bridge = install();
      assert.equal(install(), bridge);
      let notifications = 0;
      const unsubscribe = bridge.subscribe(() => {
        notifications += 1;
      });
      const { revision: _revision, ...snapshot } = bridge.getSnapshot();
      bridge.publish({ ...snapshot, [openKey]: true });
      await Promise.resolve();
      assert.equal(bridge.getSnapshot()[openKey], true, name);
      assert.equal(notifications, 1, name);
      assert.equal(name in window, false, name);
      unsubscribe();
      bridge.__resetForTests();
    }
  } finally {
    globalThis.window = previousWindow;
  }
});

test('settings and model popover contain presentation state only', async () => {
  const initial = getSettingsNavigationState();
  let updates = 0;
  const unsubscribe = useSettingsNavigationStore.subscribe(() => updates++);
  updateSettingsNavigation({ section: 'models', mobileDetail: true });
  assert.equal(getSettingsNavigationState().section, 'models');
  assert.equal(updates, 1);
  assert.deepEqual(Object.keys(getSettingsNavigationState()).sort(), [
    'mobileDetail',
    'query',
    'section',
  ]);
  unsubscribe();
  updateSettingsNavigation(initial);
  const { revision, ...popover } = chatConfigurationStore.getState();
  chatConfigurationStore.setState({ ...popover, revision: revision + 1, open: true });
  assert.equal(chatConfigurationStore.getState().open, true);
  for (const key of ['providers', 'activeId', 'effort', 'speed']) {
    assert.equal(key in chatConfigurationStore.getState(), false, key);
  }
  chatConfigurationStore.setState({ ...popover, revision }, true);
});
