import { useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { Brain, CircleAlert, Trash2 } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { QueryBoundary, SettingsSectionCard } from './SettingsShared';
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

  const clearAll = async () => {
    setActionError(null);
    try {
      await clearMemories.mutateAsync();
      setConfirmClear(false);
    } catch (error) {
      setActionError(
        readErrorMessage(
          error,
          t({
            en: 'Some memories could not be deleted.',
            zh: '部分记忆未能删除。',
          }),
        ),
      );
    }
  };

  return (
    <SettingsSectionCard
      title={t({ en: 'Cross-session memory', zh: '跨会话记忆' })}
      description={t({
        en: 'These notes can be referenced by the assistant in later chats.',
        zh: '助手可在之后的对话中参考这些记忆。',
      })}
      action={
        <Group gap="xs">
          <Badge color="gray" leftSection={<Brain size={12} />}>
            {memories.hasNextPage
              ? t({ en: `${rows.length}+ saved`, zh: `${rows.length}+ 条` })
              : t({ en: `${rows.length} saved`, zh: `${rows.length} 条` })}
          </Badge>
          {rows.length > 0 ? (
            <Button size="xs" color="red" variant="subtle" onClick={() => setConfirmClear(true)}>
              {t({ en: 'Clear all', zh: '清空全部' })}
            </Button>
          ) : null}
        </Group>
      }
    >
      <Stack gap="md">
        <Stack gap="xs">
          <TextInput
            label={t({ en: 'Label (optional)', zh: '标签（可选）' })}
            placeholder={t({ en: 'Example: Study habits', zh: '例如：学习习惯' })}
            value={label}
            maxLength={80}
            onChange={(event) => setLabel(event.currentTarget.value)}
          />
          <Textarea
            label={t({ en: 'What should Socrates remember?', zh: '希望 Socrates 记住什么？' })}
            placeholder={t({
              en: 'Example: I prefer examples before definitions.',
              zh: '例如：我喜欢先看例题，再看定义。',
            })}
            value={value}
            minRows={2}
            maxRows={5}
            onChange={(event) => setValue(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button loading={addMemory.isPending} disabled={!value.trim()} onClick={submit}>
              {t({ en: 'Add memory', zh: '添加记忆' })}
            </Button>
          </Group>
        </Stack>

        {actionError ? (
          <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
            {actionError}
          </Alert>
        ) : null}

        <Divider />

        <QueryBoundary
          loading={memories.isPending && !memories.data}
          error={memories.error}
          onRetry={() => void memories.refetch()}
          loadingLabel={t({ en: 'Loading saved memories', zh: '正在加载已保存的记忆' })}
        >
          {rows.length === 0 ? (
            <Text size="sm" c="dimmed">
              {t({ en: 'No saved memories yet.', zh: '还没有已保存的记忆。' })}
            </Text>
          ) : (
            <Stack gap="xs">
              {rows.map((memory) => {
                const busy =
                  (deleteMemory.isPending && deleteMemory.variables === memory.id) ||
                  (setMemoryEnabled.isPending && setMemoryEnabled.variables?.id === memory.id);
                return (
                  <Group
                    key={memory.id}
                    align="flex-start"
                    wrap="nowrap"
                    justify="space-between"
                    p="sm"
                    style={{
                      border: '1px solid var(--mantine-color-default-border)',
                      borderRadius: 'var(--mantine-radius-sm)',
                      opacity: memory.enabled ? 1 : 0.55,
                    }}
                  >
                    <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {memory.text}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {memory.source === 'extracted'
                          ? t({ en: 'Learned automatically', zh: '自动学习' })
                          : t({ en: 'Added by you', zh: '由你添加' })}
                        {' · '}
                        {formatDate(memory.createdAt)}
                      </Text>
                    </Stack>
                    <Tooltip
                      label={
                        memory.enabled
                          ? t({ en: 'Disable memory', zh: '停用记忆' })
                          : t({ en: 'Enable memory', zh: '启用记忆' })
                      }
                    >
                      <Switch
                        aria-label={
                          memory.enabled
                            ? t({ en: 'Disable memory', zh: '停用记忆' })
                            : t({ en: 'Enable memory', zh: '启用记忆' })
                        }
                        checked={memory.enabled}
                        disabled={busy}
                        onChange={(event) =>
                          setMemoryEnabled.mutate(
                            { id: memory.id, enabled: event.currentTarget.checked },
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
                          )
                        }
                      />
                    </Tooltip>
                    <Tooltip label={t({ en: 'Delete memory', zh: '删除记忆' })}>
                      <ActionIcon
                        color="red"
                        variant="subtle"
                        aria-label={t({ en: 'Delete memory', zh: '删除记忆' })}
                        loading={busy}
                        onClick={() =>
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
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                );
              })}
              {memories.hasNextPage ? (
                <Group justify="center">
                  <Button
                    variant="subtle"
                    size="sm"
                    loading={memories.isFetchingNextPage}
                    onClick={() => void memories.fetchNextPage()}
                  >
                    {t({ en: 'Load more', zh: '加载更多' })}
                  </Button>
                </Group>
              ) : null}
            </Stack>
          )}
        </QueryBoundary>
      </Stack>

      <Modal
        opened={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t({ en: 'Clear all memories?', zh: '清空全部记忆？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {t({
              en: 'This removes every saved memory from your account and cannot be undone.',
              zh: '这会从账户中删除全部已保存的记忆，且无法撤销。',
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmClear(false)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button color="red" loading={clearMemories.isPending} onClick={() => void clearAll()}>
              {t({ en: 'Clear all', zh: '清空全部' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </SettingsSectionCard>
  );
}
