import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/v3/button';
import { GroupRow } from '../ui/page/GroupRow';
import { DialogFrame } from '../dialog/DialogFrame';
import { apiFetch } from '../../util/api/index.ts';
import { useNavigationStore } from '../../sidebar/navigation.store';
import {
  clearAllMemories,
  getAllMemories,
  removeMemory,
  replaceMemoryId,
  setMemory,
} from '../../storage/memoryStore.ts';
import { showConfirm } from '../../ui/confirm.ts';
import type { SettingsLabel, SettingsMemory } from './settings.types';
import { PersonalizationMemoryAddForm } from './PersonalizationMemoryAddForm';
import { PersonalizationMemoryList } from './PersonalizationMemoryList';
import { SettingsSection } from './SettingsSection';

function isServerMemoryId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

export function PersonalizationMemorySection({
  hidden,
  label,
  memories,
  onChange,
  reportSaveError,
}: Readonly<{
  hidden: boolean;
  label: SettingsLabel;
  memories: SettingsMemory[];
  onChange: (memories: SettingsMemory[]) => void;
  reportSaveError: (message: string) => void;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const visible = useNavigationStore((state) => state.activeDestination === 'settings') && !hidden;
  const syncError = label('部分记忆更改未同步到账户。', 'Some memory changes haven’t synced to your account.');

  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  const refreshMemories = () => onChange(getAllMemories());
  const syncMemoryChange = async (request: () => Promise<unknown>) => {
    try {
      await request();
    } catch {
      setSyncFailed(true);
      reportSaveError(syncError);
    }
  };

  const deleteMemory = (id: string) => {
    removeMemory(id);
    refreshMemories();
    if (isServerMemoryId(id)) {
      void syncMemoryChange(() => apiFetch('/api/memory/' + id, { method: 'DELETE' }));
    }
  };

  const addMemory = (key: string, value: string) => {
    const memory = setMemory(key, value);
    refreshMemories();
    if (!memory) return;
    const localId = memory.id;
    void syncMemoryChange(async () => {
      const text = key + ': ' + value;
      if (isServerMemoryId(localId)) {
        await apiFetch('/api/memory/' + localId, { method: 'PATCH', body: { text } });
        return;
      }
      const result = await apiFetch<{ id?: string }>('/api/memory', {
        method: 'POST',
        body: { text },
      });
      if (result.id && isServerMemoryId(result.id)) {
        const wasStillPresent = replaceMemoryId(localId, result.id);
        refreshMemories();
        // A user can remove a local draft while its first server write is in flight.
        if (!wasStillPresent) await apiFetch('/api/memory/' + result.id, { method: 'DELETE' });
      }
    });
  };

  const clearMemories = async () => {
    const confirmed = await showConfirm(
      label('清空全部记忆？', 'Clear all memories?'),
      label('这会从此设备和账户中删除已保存的记忆。', 'This removes saved memories from this device and your account.'),
      true,
    );
    if (!confirmed) return;
    const serverIds = getAllMemories().filter((memory) => isServerMemoryId(memory.id));
    clearAllMemories();
    onChange([]);
    if (serverIds.length > 0) {
      void syncMemoryChange(() =>
        Promise.all(serverIds.map(({ id }) => apiFetch('/api/memory/' + id, { method: 'DELETE' }))),
      );
    }
  };

  const title = label('管理记忆', 'Manage memories');
  return (
    <SettingsSection title={label('跨会话记忆', 'Memory')}>
      <GroupRow
        ref={trigger}
        title={title}
        description={label('查看和整理助手以后可以参考的信息。', 'Review what the assistant can remember in future chats.')}
        value={label(`${memories.length} 条`, `${memories.length} saved`)}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      <DialogFrame
        id="settingsMemoryManager"
        open={open && visible}
        onOpenChange={setOpen}
        title={title}
        description={label('这些记忆可供助手在之后的对话中参考。', 'The assistant can refer to these memories in future chats.')}
        finalFocus={trigger}
        className="settings-memory-manager"
        overlayClassName="settings-memory-overlay"
        keepMounted
        footer={memories.length > 0 ? (
          <Button variant="destructive" onClick={() => void clearMemories()}>{label('清空全部', 'Clear all')}</Button>
        ) : undefined}
      >
        <PersonalizationMemoryAddForm label={label} onAdd={addMemory} />
        {syncFailed ? <p role="status" className="settings-memory-sync-error">{syncError}</p> : null}
        <PersonalizationMemoryList memories={memories} label={label} onDelete={deleteMemory} />
      </DialogFrame>
    </SettingsSection>
  );
}
