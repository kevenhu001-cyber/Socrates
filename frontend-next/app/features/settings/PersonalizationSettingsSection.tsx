import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import { useEffect, useRef, useState } from 'react';

import { Textarea } from '../../ui/Fields';
import styles from './settings.module.css';
import { useLanguage, type Localized } from '../../lib/language';
import { MemorySettingsSection } from './MemorySettingsSection';
import {
  MutationStatus,
  PreferenceRow,
  PreferenceSelect,
  QueryBoundary,
  SettingsSection,
} from './SettingsShared';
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

  useEffect(() => {
    if (!account.data || initializedFor.current === account.data.user.id) return;
    if (saveTimer.current !== null) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    initializedFor.current = account.data.user.id;
    const initial = parseCustomInstructions(account.data.user.customInstructions);
    draftRef.current = initial;
    setDraft(initial);
  }, [account.data]);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) clearTimeout(saveTimer.current);
    },
    [],
  );

  const saveInstructions = () => {
    if (saveTimer.current === null) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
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
    saveTimer.current = setTimeout(saveInstructions, 800);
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
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <SettingsSection
        title={t(settingFields.responses.label)}
        description={t({
          en: 'The selected tone applies on this device.',
          zh: '回答语气仅对当前设备生效。',
        })}
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <div className={styles.preferenceGroup} data-slot="settings-preference-group">
            <PreferenceRow
              title={t(settingFields.responseTone.label)}
              htmlFor="settings-tone"
              description={t(selectedTone.description)}
            >
              <PreferenceSelect
                id="settings-tone"
                label={t(settingFields.responseTone.label)}
                value={tone}
                options={TONE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.label),
                }))}
                onChange={changeTone}
              />
            </PreferenceRow>
          </div>
          {deviceNotice ? (
            <Typography.Paragraph size="xs" style={{ color: 'orange' }}>
              {deviceNotice}
            </Typography.Paragraph>
          ) : null}
        </div>
      </SettingsSection>

      <SettingsSection
        title={t(settingFields.customInstructions.label)}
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
            <div className="flex flex-col" style={{ gap: '1rem' }}>
              <div className={styles.field}>
                <label htmlFor="settings-response-instructions">
                  {t({ en: 'How to respond', zh: '希望怎样回答' })}
                </label>
                <Textarea
                  id="settings-response-instructions"
                  variant="soft"
                  rows={3}
                  autoResize
                  maxRows={8}
                  placeholder={t({
                    en: 'Example: Give the answer first, then explain with an example.',
                    zh: '例如：先给结论，再用一个例子解释。',
                  })}
                  value={draft.response}
                  onChange={(event) => changeDraft('response', event.currentTarget.value)}
                  onBlur={saveInstructions}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="settings-about-instructions">
                  {t({ en: 'What to know about you', zh: '希望助手了解什么' })}
                </label>
                <Textarea
                  id="settings-about-instructions"
                  variant="soft"
                  rows={3}
                  autoResize
                  maxRows={8}
                  placeholder={t({
                    en: 'Example: I am new to circuits and comfortable with basic calculus.',
                    zh: '例如：我刚开始学电路，熟悉基础微积分。',
                  })}
                  value={draft.about}
                  onChange={(event) => changeDraft('about', event.currentTarget.value)}
                  onBlur={saveInstructions}
                />
              </div>
              {updateProfile.variables?.customInstructions === buildCustomInstructions(draft) && (
                <MutationStatus
                  {...updateProfile}
                  onRetry={() =>
                    updateProfile.mutate({
                      customInstructions: buildCustomInstructions(draftRef.current),
                    })
                  }
                  savedLabel={t({ en: 'Instructions saved.', zh: '指令已保存。' })}
                />
              )}
            </div>
          ) : (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'Sign in to save custom instructions.', zh: '登录后可保存自定义指令。' })}
            </Typography.Paragraph>
          )}
        </QueryBoundary>
      </SettingsSection>

      <MemorySettingsSection />
    </div>
  );
}
