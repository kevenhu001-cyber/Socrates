import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { useId } from 'react';
import type { SettingsLabel, SettingsMemory } from './settings.types';

export function PersonalizationMemoryList({
  memories,
  label,
  onDelete,
}: Readonly<{
  memories: SettingsMemory[];
  label: SettingsLabel;
  onDelete: (id: string) => void;
}>) {
  const listId = useId();
  if (!memories.length) {
    return <p className="settings-memory-empty">{label('还没有已保存的记忆。', 'No saved memories yet.')}</p>;
  }

  return (
    <ul className="settings-memory-list" aria-label={label('已保存的记忆', 'Saved memories')}>
      {memories.map((memory, index) => (
        <li key={memory.id} className="settings-memory-item">
          <div className="settings-memory-content">
            {memory.key !== 'fact' ? <strong id={`${listId}-key-${index}`}>{memory.key}</strong> : null}
            <span id={`${listId}-value-${index}`} className="settings-memory-val">{memory.value}</span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="settings-memory-del-btn"
            aria-label={label('删除记忆', 'Delete memory')}
            aria-describedby={memory.key === 'fact'
              ? `${listId}-value-${index}`
              : `${listId}-key-${index} ${listId}-value-${index}`}
            title={label('删除记忆', 'Delete memory')}
            onClick={() => onDelete(memory.id)}
          >
            <Icon name="trash" size={16} aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}
