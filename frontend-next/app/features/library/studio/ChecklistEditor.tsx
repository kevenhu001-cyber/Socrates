import { Menu } from '@mantine/core';
import { Modal } from '../../../ui/Modal';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { useAutoGrowTextarea } from '@openai/apps-sdk-ui/hooks/useAutoGrowTextarea';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type TextareaHTMLAttributes,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { IconButton } from '../../../ui/IconButton';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EllipsisIcon,
  NotebookIcon,
  PlusIcon,
  TrashIcon,
} from '../../../ui/icons';
import type { ChecklistDocument, ChecklistItem } from './studioTypes';
import styles from './ChecklistEditor.module.css';

type Section = ChecklistDocument['sections'][number];
type Direction = -1 | 1;

function newTask(text = '', done = false): ChecklistItem {
  return { id: crypto.randomUUID(), text, done };
}

function move<T>(rows: T[], index: number, by: Direction) {
  const next = rows.slice();
  next.splice(index + by, 0, ...next.splice(index, 1));
  return next;
}

function Field({
  value,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrowTextarea(ref, value);
  return <textarea ref={ref} value={value} rows={1} dir="auto" {...props} />;
}

function Actions({
  name,
  up,
  down,
  moveRow,
  remove,
  group,
}: {
  name: string;
  up: boolean;
  down: boolean;
  moveRow: (by: Direction) => void;
  remove: () => void;
  group?: boolean;
}) {
  const t = useLanguage();
  const label = t({ en: 'Actions for ', zh: '更多操作：' }) + name;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <IconButton compact aria-label={label} title={label} className={styles.action}>
          <EllipsisIcon size={18} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        {up && (
          <Menu.Item leftSection={<ArrowUpIcon size={16} />} onClick={() => moveRow(-1)}>
            {t({ en: 'Move up', zh: '上移' })}
          </Menu.Item>
        )}
        {down && (
          <Menu.Item leftSection={<ArrowDownIcon size={16} />} onClick={() => moveRow(1)}>
            {t({ en: 'Move down', zh: '下移' })}
          </Menu.Item>
        )}
        <Menu.Item color="red" leftSection={<TrashIcon size={16} />} onClick={remove}>
          {group
            ? t({ en: 'Delete section', zh: '删除分组' })
            : t({ en: 'Delete task', zh: '删除任务' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export default function ChecklistEditor({
  value,
  onChange,
}: {
  value: ChecklistDocument;
  onChange: (v: ChecklistDocument) => void;
}) {
  const t = useLanguage();
  const { sections } = value;
  const scope = useId();
  const focusAfterEdit = useRef<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const pending = sections.find((section) => section.id === deleting);
  const sectionLabel = t({ en: 'Section title', zh: '分组标题' });
  const addTask = t({ en: 'Add task', zh: '添加任务' });

  const focus = useCallback(
    (key: string) => {
      const element = document.getElementById(scope + key);
      element?.focus();
      if (element instanceof HTMLTextAreaElement)
        element.setSelectionRange(element.value.length, element.value.length);
    },
    [scope],
  );

  useLayoutEffect(() => {
    if (!focusAfterEdit.current) return;
    focus(focusAfterEdit.current);
    focusAfterEdit.current = null;
  }, [value, focus]);

  function commit(next: Section[], focusKey?: string) {
    focusAfterEdit.current = focusKey ?? null;
    onChange({ ...value, sections: next });
  }

  function addSection() {
    const id = crypto.randomUUID();
    commit([...sections, { id, title: '', items: [newTask()] }], 'section-' + id);
  }

  function deleteSection(section: Section) {
    const index = sections.indexOf(section);
    const next = sections[index + 1] ?? sections[index - 1];
    setDeleting(null);
    commit(
      sections.filter((s) => s !== section),
      next ? 'section-' + next.id : 'add-section',
    );
  }

  function renderSection(section: Section, group: number) {
    const { id, items } = section;
    const heading = 'section-' + id;
    const name = section.title || sectionLabel + ' ' + (group + 1);

    function update(changes: Partial<Section>, target?: string) {
      const next = sections.slice();
      next[group] = { ...section, ...changes };
      commit(next, target);
    }

    function insert(at: number) {
      const item = newTask();
      update({ items: [...items.slice(0, at), item, ...items.slice(at)] }, 'item-' + item.id);
    }

    function remove(index: number) {
      const next = items[index - 1] ?? items[index + 1];
      update({ items: items.filter((_, i) => i !== index) }, next ? 'item-' + next.id : heading);
    }

    function moveTask(index: number, by: Direction) {
      if (items[index + by]) {
        update({ items: move(items, index, by) });
        return;
      }
      const adjacent = sections[group + by];
      const next = sections.slice();
      next[group] = { ...section, items: items.filter((_, i) => i !== index) };
      next[group + by] = {
        ...adjacent,
        items: by < 0 ? [...adjacent.items, items[index]] : [items[index], ...adjacent.items],
      };
      commit(next, 'item-' + items[index].id);
    }

    return (
      <section key={id} className={styles.section} aria-label={name}>
        <div className={styles.heading}>
          <Field
            id={scope + heading}
            aria-label={sectionLabel + ' ' + (group + 1)}
            placeholder={sectionLabel}
            value={section.title}
            onChange={(e) => update({ title: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (items.length) focus('item-' + items[0].id);
              else insert(0);
            }}
          />
          {items.length > 0 && (
            <IconButton
              compact
              className={styles.action}
              title={addTask}
              aria-label={addTask + ': ' + name}
              onClick={() => insert(items.length)}
            >
              <PlusIcon size={18} />
            </IconButton>
          )}
          <Actions
            name={name}
            group
            up={group > 0}
            down={group < sections.length - 1}
            moveRow={(by) => commit(move(sections, group, by))}
            remove={() =>
              items.some((item) => item.text || item.done)
                ? setDeleting(id)
                : deleteSection(section)
            }
          />
        </div>
        {items.map((item, index) => {
          const label = t({ en: 'Task ', zh: '任务 ' }) + (index + 1) + ': ' + name;
          function edit(patch: Partial<ChecklistItem>) {
            const next = items.slice();
            next[index] = { ...item, ...patch };
            update({ items: next });
          }
          return (
            <div key={item.id} className={styles.row} data-done={item.done || undefined}>
              <Checkbox
                className={styles.check}
                aria-label={item.text || label}
                checked={item.done}
                onCheckedChange={(done) => edit({ done })}
              />
              <Field
                id={scope + 'item-' + item.id}
                aria-label={label}
                placeholder={t({ en: 'New task', zh: '新任务' })}
                value={item.text}
                onChange={(e) => edit({ text: e.currentTarget.value })}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (e.ctrlKey || e.metaKey) edit({ done: !item.done });
                    else insert(index + 1);
                  } else if (e.key === 'Backspace' && !e.currentTarget.value) {
                    e.preventDefault();
                    remove(index);
                  }
                }}
                onPaste={(e) => {
                  const { selectionStart, selectionEnd } = e.currentTarget;
                  if (selectionStart !== 0 || selectionEnd !== item.text.length) return;
                  const lines = e.clipboardData
                    .getData('text/plain')
                    .split(/\r?\n/)
                    .filter((line) => line.trim());
                  if (lines.length < 2) return;
                  e.preventDefault();
                  const tasks = lines.map((line) => {
                    const text = line.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, '');
                    return newTask(text.replace(/^\[[ xX]\]\s*/, ''), /^\[[xX]\]/.test(text));
                  });
                  update(
                    { items: [...items.slice(0, index), ...tasks, ...items.slice(index + 1)] },
                    'item-' + tasks[tasks.length - 1].id,
                  );
                }}
              />
              <Actions
                name={item.text || label}
                up={index > 0 || group > 0}
                down={index < items.length - 1 || group < sections.length - 1}
                moveRow={(by) => moveTask(index, by)}
                remove={() => remove(index)}
              />
            </div>
          );
        })}
        {!items.length && (
          <Button
            type="button"
            color="secondary"
            variant="ghost"
            opticallyAlign="start"
            className={styles.add}
            onClick={() => insert(0)}
          >
            <PlusIcon />
            {addTask}
          </Button>
        )}
      </section>
    );
  }

  return (
    <article className={styles.page}>
      <NotebookIcon className={styles.notebook} />
      <Field
        className={styles.title}
        value={value.title}
        maxLength={255}
        aria-label={t({ en: 'Checklist title', zh: '清单标题' })}
        placeholder={t({ en: 'Untitled', zh: '未命名' })}
        onChange={(e) => onChange({ ...value, title: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          focus('subtitle');
        }}
      />
      <Field
        className={styles.subtitle}
        id={scope + 'subtitle'}
        value={value.subtitle ?? ''}
        aria-label={t({ en: 'Subtitle', zh: '副标题' })}
        placeholder={t({ en: 'Subtitle', zh: '副标题' })}
        onChange={(e) => onChange({ ...value, subtitle: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (sections.length) focus('section-' + sections[0].id);
          else addSection();
        }}
      />
      {sections.map(renderSection)}
      <Button
        className={styles.add}
        id={scope + 'add-section'}
        type="button"
        color="secondary"
        variant="ghost"
        opticallyAlign="start"
        onClick={addSection}
      >
        <PlusIcon />
        {t({ en: 'Add section', zh: '添加分组' })}
      </Button>
      {pending && (
        <Modal
          opened
          onClose={() => setDeleting(null)}
          size="sm"
          withCloseButton={false}
          title={t({
            en: 'Delete this section and its tasks?',
            zh: '删除这个分组和所有组内任务？',
          })}
        >
          <div className={styles.confirm}>
            <Button
              type="button"
              color="secondary"
              variant="soft"
              data-autofocus
              onClick={() => setDeleting(null)}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button type="button" color="danger" onClick={() => deleteSection(pending)}>
              {t({ en: 'Delete section', zh: '删除分组' })}
            </Button>
          </div>
        </Modal>
      )}
    </article>
  );
}
