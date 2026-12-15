/** Setup screen: paper settings before generation. */
import { EXAM_DIFFICULTIES, type ExamDraft, type ExamDraftPatch } from '@socrates/core';
import { dataAttributes } from '../domProps';
import { S } from '../look';
import { UiText } from '../primitives/UiText';
import {
  ExamLabel,
  ExamSegmented,
  ExamSelect,
  ExamStepper,
  ExamTextArea,
  ExamTextField,
  ExamTypes,
} from './controls';
import type { ExamIds } from './model';
import type { ExamStrings } from './strings';

export function ExamSetup({
  draft,
  providers,
  strings,
  ids,
  onDraftChange,
  showHero = true,
}: Readonly<{
  draft: ExamDraft;
  providers: readonly { id: string; label: string }[];
  strings: ExamStrings;
  ids?: ExamIds;
  onDraftChange(patch: ExamDraftPatch): void;
  showHero?: boolean;
}>) {
  const t = strings.setup;
  const difficulties = EXAM_DIFFICULTIES.map((id) => ({
    id: id as string,
    label: t.difficulties[id] ?? id,
  }));
  const questionTypes = (['mc', 'fb', 'sa'] as const).map((id) => ({
    id,
    label: t.typeLabels[id],
  }));

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        maxWidth: 720,
        alignSelf: 'center',
        gap: S[300],
      }}
    >
      {showHero ? (
        <div {...dataAttributes({ examHero: 1 })} style={{ display: 'grid', gap: S[75] }}>
          <UiText variant="title" role="heading" aria-level={1}>
            {t.heroTitle}
          </UiText>
          <UiText variant="body" tone="secondary">
            {t.heroDescription}
          </UiText>
        </div>
      ) : null}
      <ExamTextField
        id={ids?.topic}
        label={t.topic}
        value={draft.topic}
        placeholder={t.topicPlaceholder}
        autoComplete="off"
        onChange={(topic) => onDraftChange({ topic })}
      />
      <ExamSelect
        id={ids?.modelTrigger}
        label={t.model}
        value={draft.model}
        placeholder={t.modelPlaceholder}
        options={providers}
        emptyLabel={t.noModels}
        onChange={(model) => onDraftChange({ model })}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: S[200] }}>
        <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
          <ExamSegmented
            label={t.difficulty}
            value={draft.difficulty}
            options={difficulties}
            onChange={(difficulty) => onDraftChange({ difficulty })}
          />
        </div>
        <div style={{ display: 'grid', gap: S[50] }}>
          <ExamLabel>{t.count}</ExamLabel>
          <ExamStepper
            valueId={ids?.count}
            value={draft.count}
            min={1}
            max={50}
            fewerLabel={t.fewer}
            moreLabel={t.more}
            onChange={(count) => onDraftChange({ count })}
          />
        </div>
      </div>
      <ExamTypes
        label={t.types}
        hint={t.typesHelp}
        selection={draft.selectedTypes}
        options={questionTypes}
        onChange={(selectedTypes) => onDraftChange({ selectedTypes })}
      />
      <ExamTextArea
        id={ids?.instructions}
        label={t.instructions}
        value={draft.instructions}
        placeholder={t.instructionsPlaceholder}
        onChange={(instructions) => onDraftChange({ instructions })}
      />
    </div>
  );
}
