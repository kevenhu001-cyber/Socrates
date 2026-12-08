import { Input } from '../ui/v3/input';
import { Button } from '../ui/v3/button';
import { Field, FieldLabel } from '../ui/v3/form';
import { useState, type FormEvent } from 'react';
import type { SettingsLabel } from './settings.types';

export function PersonalizationMemoryAddForm({
  label,
  onAdd,
}: Readonly<{
  label: SettingsLabel;
  onAdd: (key: string, value: string) => void;
}>) {
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = value.trim();
    if (!next) return;
    onAdd(key.trim() || 'fact', next);
    setKey('');
    setValue('');
  };

  return (
    <form className="settings-memory-create" onSubmit={handleSubmit}>
      <Field>
        <FieldLabel htmlFor="settings-memory-label">{label('标签（可选）', 'Label (optional)')}</FieldLabel>
        <Input
          id="settings-memory-label"
          placeholder={label('例如：学习习惯', 'Example: Study habits')}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="settings-memory-value">{label('记住什么？', 'What should Socrates remember?')}</FieldLabel>
        <Input
          id="settings-memory-value"
          placeholder={label('例如：我喜欢先读例题，再看定义。', 'Example: I prefer examples before definitions.')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </Field>
      <Button type="submit" disabled={!value.trim()}>{label('添加记忆', 'Add memory')}</Button>
    </form>
  );
}
