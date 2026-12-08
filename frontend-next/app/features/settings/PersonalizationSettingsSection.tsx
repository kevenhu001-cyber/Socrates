import { useEffect, useRef, useState } from 'react';
import { Select, Stack, Text, Textarea } from '@mantine/core';
import { MessageSquare, Sparkles } from 'lucide-react';
import { useLanguage, type Localized } from '../../lib/language';
import { MemorySettingsSection } from './MemorySettingsSection';
import { MutationStatus, QueryBoundary, SettingsSectionCard } from './SettingsShared';
import { useAccountQuery, useUpdateProfileMutation } from './settings.queries';
import {
  buildCustomInstructions,
  parseCustomInstructions,
  readDeviceSetting,
  writeDeviceSetting,
} from './settings.utils';
import type { CustomInstructionsDraft } from './settings.types';

const TONE_KEY = 'socrates-tone';

const TONE_OPTIONS: ReadonlyArray<{ value: string; label: Localized; description: Localized }> = [
  {
    value: 'default',
    label: { en: 'Default', zh: '默认' },
    description: {
      en: 'Clear, plainspoken, rigorous, lightly humorous',
      zh: '直白好懂、严谨而不失幽默',
    },
  },
  {
    value: 'friendly',
    label: { en: 'Friendly', zh: '友好' },
    description: {
      en: 'Warm, approachable, conversational',
      zh: '温暖、亲切、对话式',
    },
  },
  {
    value: 'efficient',
    label: { en: 'Efficient', zh: '高效' },
    description: {
      en: 'Direct, concise, no preamble',
      zh: '直接、简洁、无铺垫',
    },
  },
  {
    value: 'professional',
    label: { en: 'Professional', zh: '专业' },
    description: {
      en: 'Formal, technical, precise',
      zh: '正式、技术性、精确',
    },
  },
  {
    value: 'candid',
    label: { en: 'Candid', zh: '坦诚' },
    description: {
      en: 'Straightforward, honest, no flattery',
      zh: '直率、诚实、不奉承',
    },
  },
];

type ToneId = (typeof TONE_OPTIONS)[number]['value'];

function normalizeTone(value: string): ToneId {
  return TONE_OPTIONS.some((option) => option.value === value) ? (value as ToneId) : 'default';
}

export function PersonalizationSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const updateProfile = useUpdateProfileMutation();
  const [draft, setDraft] = useState<CustomInstructionsDraft>({ response: '', about: '' });
  const [tone, setTone] = useState<ToneId>(() =>
    normalizeTone(readDeviceSetting(TONE_KEY, 'default')),
  );
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const draftRef = useRef(draft);
  const initializedFor = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  draftRef.current = draft;

  useEffect(() => {
    if (!account.data || initializedFor.current === account.data.user.id) return;
    initializedFor.current = account.data.user.id;
    setDraft(parseCustomInstructions(account.data.user.customInstructions));
  }, [account.data]);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) clearTimeout(saveTimer.current);
    },
    [],
  );

  const saveInstructions = () => {
    if (saveTimer.current !== null) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!initializedFor.current) return;
    updateProfile.mutate({
      customInstructions: buildCustomInstructions(draftRef.current),
    });
  };

  const changeDraft = (field: keyof CustomInstructionsDraft, value: string) => {
    const next = { ...draftRef.current, [field]: value };
    draftRef.current = next;
    setDraft(next);
    if (saveTimer.current !== null) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      if (!initializedFor.current) return;
      updateProfile.mutate({
        customInstructions: buildCustomInstructions(draftRef.current),
      });
    }, 800);
  };

  const changeTone = (value: string | null) => {
    const next = normalizeTone(value ?? 'default');
    setTone(next);
    const stored = writeDeviceSetting(TONE_KEY, next);
    setDeviceNotice(
      stored
        ? null
        : t({
            en: 'Tone is active for this page only; browser storage is unavailable.',
            zh: '回答语气仅对当前页面生效，浏览器存储不可用。',
          }),
    );
  };

  const selectedTone = TONE_OPTIONS.find((option) => option.value === tone) ?? TONE_OPTIONS[0];

  return (
    <Stack gap="md">
      <SettingsSectionCard
        title={t({ en: 'Responses', zh: '回答方式' })}
        description={t({
          en: 'Choose a response tone stored on this device, then add instructions used in future chats.',
          zh: '选择保存在此设备的回答语气，并添加用于之后对话的指令。',
        })}
      >
        <Stack gap="md">
          <Select
            label={t({ en: 'Response tone', zh: '回答语气' })}
            description={t(selectedTone.description)}
            leftSection={<Sparkles size={16} />}
            value={tone}
            data={TONE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.label),
            }))}
            allowDeselect={false}
            onChange={changeTone}
          />
          {deviceNotice ? (
            <Text size="xs" c="orange">
              {deviceNotice}
            </Text>
          ) : null}
        </Stack>
      </SettingsSectionCard>

      <SettingsSectionCard
        title={t({ en: 'Custom instructions', zh: '自定义指令' })}
        description={t({
          en: 'Used in future conversations. Changes save automatically when you pause or leave the field.',
          zh: '用于之后的对话。暂停输入或离开输入框后会自动保存。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({ en: 'Loading custom instructions', zh: '正在加载自定义指令' })}
        >
          {account.data ? (
            <Stack gap="md">
              <Textarea
                label={t({ en: 'How to respond', zh: '希望怎样回答' })}
                placeholder={t({
                  en: 'Example: Give the answer first, then explain with an example.',
                  zh: '例如：先给结论，再用一个例子解释。',
                })}
                leftSection={<MessageSquare size={16} />}
                minRows={4}
                maxRows={8}
                value={draft.response}
                onChange={(event) => changeDraft('response', event.currentTarget.value)}
                onBlur={saveInstructions}
              />
              <Textarea
                label={t({ en: 'What to know about you', zh: '希望助手了解什么' })}
                placeholder={t({
                  en: 'Example: I am new to circuits and comfortable with basic calculus.',
                  zh: '例如：我刚开始学电路，熟悉基础微积分。',
                })}
                minRows={4}
                maxRows={8}
                value={draft.about}
                onChange={(event) => changeDraft('about', event.currentTarget.value)}
                onBlur={saveInstructions}
              />
              <MutationStatus
                isPending={updateProfile.isPending}
                isError={updateProfile.isError}
                isSuccess={updateProfile.isSuccess}
                error={updateProfile.error}
                savedLabel={t({ en: 'Instructions saved.', zh: '指令已保存。' })}
              />
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              {t({ en: 'Sign in to save custom instructions.', zh: '登录后可保存自定义指令。' })}
            </Text>
          )}
        </QueryBoundary>
      </SettingsSectionCard>

      <MemorySettingsSection />
    </Stack>
  );
}
