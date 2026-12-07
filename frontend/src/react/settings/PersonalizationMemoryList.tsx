import { Button } from '../ui/v3/button';
import { TrashIcon } from 'lucide-react';
import { useId } from 'react';
import type { SettingsLabel, SettingsMemory } from './settings.types';

export function PersonalizationMemoryList({
  memories,
  label,
  onDelete,
}: {
  memories: SettingsMemory[];
  label: SettingsLabel;
  onDelete: (id: string) => void;
}) {
  const listId = useId();
  if (!memories.length) {
    return (
      <div className="settings-memory-list">
        <div className="settings-empty-hint">
          {label(
            '暂无已保存的记忆。在对话中助手会自动记住关键偏好，你也可以在此手动添加。',
            'No saved memories yet. The assistant learns details as you chat, or you can add them below.',
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="settings-memory-list">
      {memories.map((memory, index) => (
        <div key={memory.id} className="settings-memory-item">
          <div className="settings-memory-content">
            <span id={`${listId}-key-${index}`} className="settings-memory-key">
              {memory.key}
            </span>
            <span id={`${listId}-value-${index}`} className="settings-memory-val">
              {memory.value}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            className="settings-memory-del-btn"
            aria-label={label('删除记忆', 'Delete memory')}
            aria-describedby={`${listId}-key-${index} ${listId}-value-${index}`}
            title={label('删除记忆', 'Delete memory')}
            onClick={() => onDelete(memory.id)}
          >
            <TrashIcon size={16} strokeWidth={1.5} aria-hidden />
          </Button>
        </div>
      ))}
    </div>
  );
}
