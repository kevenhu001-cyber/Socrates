import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button, Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import styles from './settings.module.css';
import { useState } from 'react';

import { Alert } from '../../ui/Alert';
import { Input, Textarea } from '../../ui/Fields';
import { Switch } from '../../ui/ChoiceControls';
import { Modal } from '../../ui/Modal';

import { ActionHint } from '../../ui/ActionHint';
import { IconButton } from '../../ui/IconButton';
import { TrashIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { QueryBoundary, SettingsSection } from './SettingsShared';
import { SettingsEmptyState } from './SettingsEmptyState';
import {
  useAddMemoryMutation,
  useClearAllMemoriesMutation,
  useDeleteMemoryMutation,
  useMemoriesQuery,
  useSetMemoryEnabledMutation,
} from './settings.queries';
import { formatDate, readErrorMessage } from './settings.utils';

export function MemorySettingsSection() {
  const t = useLanguage();
  const memories = useMemoriesQuery();
  const addMemory = useAddMemoryMutation();
  const clearMemories = useClearAllMemoriesMutation();
  const deleteMemory = useDeleteMemoryMutation();
  const setMemoryEnabled = useSetMemoryEnabledMutation();
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const rows = memories.data?.pages.flatMap((page) => page.memories) ?? [];

  const submit = () => {
    const text = value.trim();
    if (!text) return;
    setActionError(null);
    addMemory.mutate(label.trim() ? `${label.trim()}: ${text}` : text, {
      onSuccess: () => {
        setLabel('');
        setValue('');
      },
      onError: (error) =>
        setActionError(
          readErrorMessage(
            error,
            t({
              en: 'Could not add this memory.',
              zh: '未能添加这条记忆。',
            }),
          ),
        ),
    });
  };

  return (
    <SettingsSection
      title={t(settingFields.crossSessionMemory.label)}
      description={t({
        en: 'These notes can be referenced by the assistant in later chats.',
        zh: '助手可在之后的对话中参考这些记忆。',
      })}
      action={
        <div className="flex items-center flex-wrap" style={{ gap: '0.75rem' }}>
          <span className={styles.countLabel}>
            {memories.hasNextPage
              ? t({ en: `${rows.length}+ saved`, zh: `${rows.length}+ 条` })
              : t({ en: `${rows.length} saved`, zh: `${rows.length} 条` })}
          </span>
          {rows.length > 0 ? (
            <HeroButton
              variant="danger-soft"
              size="sm"
              onPress={() => {
                clearMemories.reset();
                setConfirmClear(true);
              }}
            >
              {t({ en: 'Clear all', zh: '清空全部' })}
            </HeroButton>
          ) : null}
        </div>
      }
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <div className={styles.field}>
            <label htmlFor="memory-label">
              {t({ en: 'Label (optional)', zh: '标签（可选）' })}
            </label>
            <Input
              id="memory-label"
              variant="soft"
              placeholder={t({ en: 'Example: Study habits', zh: '例如：学习习惯' })}
              value={label}
              maxLength={80}
              onChange={(event) => setLabel(event.currentTarget.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="memory-value">
              {t({ en: 'What should Socrates remember?', zh: '希望 Socrates 记住什么？' })}
            </label>
            <Textarea
              id="memory-value"
              variant="soft"
              rows={2}
              autoResize
              maxRows={5}
              placeholder={t({
                en: 'Example: I prefer examples before definitions.',
                zh: '例如：我喜欢先看例题，再看定义。',
              })}
              value={value}
              onChange={(event) => setValue(event.currentTarget.value)}
            />
          </div>
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <Button
              variant={value.trim() ? 'primary' : 'ghost'}
              isPending={addMemory.isPending}
              isDisabled={!value.trim()}
              onClick={submit}
            >
              {addMemory.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Add memory', zh: '添加记忆' })}
            </Button>
          </div>
        </div>

        {actionError && <Alert color="danger" description={actionError} />}

        <QueryBoundary
          loading={memories.isPending && !memories.data}
          error={memories.error}
          onRetry={() => void memories.refetch()}
          loadingLabel={t({ en: 'Loading saved memories', zh: '正在加载已保存的记忆' })}
        >
          {rows.length === 0 ? (
            <SettingsEmptyState
              illustration="memory"
              title={t({ en: 'No saved memories yet.', zh: '还没有已保存的记忆。' })}
              description={t({
                en: 'Add a note above and it will be available in later conversations.',
                zh: '在上方添加一条记忆，之后的对话就可以参考它。',
              })}
            />
          ) : (
            <div className={styles.recordList}>
              {rows.map((memory) => {
                const toggleLabel = memory.enabled
                  ? t({ en: 'Disable memory', zh: '停用记忆' })
                  : t({ en: 'Enable memory', zh: '启用记忆' });
                const busy =
                  (deleteMemory.isPending && deleteMemory.variables === memory.id) ||
                  (setMemoryEnabled.isPending && setMemoryEnabled.variables?.id === memory.id);
                return (
                  <div
                    className={['flex gap-4', styles.record].filter(Boolean).join(' ')}
                    style={{
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      flexWrap: 'nowrap',
                    }}
                    key={memory.id}
                  >
                    <div className="flex flex-col" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                      <Typography.Paragraph
                        size="sm"
                        style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                        id={`memory-${memory.id}`}
                      >
                        {memory.text}
                      </Typography.Paragraph>
                      <Typography.Paragraph size="xs" color="muted">
                        {memory.source === 'extracted'
                          ? t({ en: 'Learned automatically', zh: '自动学习' })
                          : t({ en: 'Added by you', zh: '由你添加' })}
                        {' · '}
                        {formatDate(memory.createdAt)}
                      </Typography.Paragraph>
                    </div>
                    <ActionHint label={toggleLabel} disabled={busy}>
                      <div className={styles.recordSwitch}>
                        <Switch
                          aria-label={toggleLabel}
                          aria-describedby={`memory-${memory.id}`}
                          checked={memory.enabled}
                          disabled={busy}
                          onCheckedChange={(enabled) => {
                            setActionError(null);
                            setMemoryEnabled.mutate(
                              { id: memory.id, enabled },
                              {
                                onError: (error) =>
                                  setActionError(
                                    readErrorMessage(
                                      error,
                                      t({
                                        en: 'Could not update this memory.',
                                        zh: '未能更新这条记忆。',
                                      }),
                                    ),
                                  ),
                              },
                            );
                          }}
                        />
                      </div>
                    </ActionHint>
                    <ActionHint label={t({ en: 'Delete memory', zh: '删除记忆' })}>
                      <IconButton
                        compact
                        variant="danger-soft"
                        label={t({ en: 'Delete memory', zh: '删除记忆' })}
                        aria-describedby={`memory-${memory.id}`}
                        isPending={deleteMemory.isPending && deleteMemory.variables === memory.id}
                        isDisabled={busy}
                        onClick={() => {
                          setActionError(null);
                          deleteMemory.mutate(memory.id, {
                            onError: (error) =>
                              setActionError(
                                readErrorMessage(
                                  error,
                                  t({
                                    en: 'Could not delete this memory.',
                                    zh: '未能删除这条记忆。',
                                  }),
                                ),
                              ),
                          });
                        }}
                      >
                        <TrashIcon size={16} />
                      </IconButton>
                    </ActionHint>
                  </div>
                );
              })}
              {memories.hasNextPage ? (
                <div
                  className="flex items-center flex-wrap gap-4"
                  style={{ justifyContent: 'center' }}
                >
                  <HeroButton
                    variant="ghost"
                    size="sm"
                    isPending={memories.isFetchingNextPage}
                    onPress={() => void memories.fetchNextPage()}
                  >
                    {memories.isFetchingNextPage ? <HeroSpinner size="sm" color="current" /> : null}
                    {t({ en: 'Load more', zh: '加载更多' })}
                  </HeroButton>
                </div>
              ) : null}
            </div>
          )}
        </QueryBoundary>
      </div>

      <Modal
        opened={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t({ en: 'Clear all memories?', zh: '清空全部记忆？' })}
        centered
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm">
            {t({
              en: 'This removes every saved memory from your account and cannot be undone.',
              zh: '这会从账户中删除全部已保存的记忆，且无法撤销。',
            })}
          </Typography.Paragraph>
          {clearMemories.isError && (
            <Alert
              color="danger"
              description={readErrorMessage(
                clearMemories.error,
                t({ en: 'Some memories could not be deleted.', zh: '部分记忆未能删除。' }),
              )}
            />
          )}
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <HeroButton variant="ghost" onPress={() => setConfirmClear(false)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton
              variant="danger"
              isPending={clearMemories.isPending}
              onPress={() => {
                setActionError(null);
                clearMemories.mutate(undefined, { onSuccess: () => setConfirmClear(false) });
              }}
            >
              {clearMemories.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Clear all', zh: '清空全部' })}
            </HeroButton>
          </div>
        </div>
      </Modal>
    </SettingsSection>
  );
}
