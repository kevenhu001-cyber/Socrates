import { Alert, Button, Group, Modal, Progress, Stack, Text, Textarea, Title } from '@mantine/core';
import { Link } from 'react-router';
import { makeExamContext } from '../exam/examContext';
import { useState } from 'react';
import { useLanguage } from '../../lib/language';
import { RichText } from '../chat/RichText';
import styles from './learning.module.css';

export type ReviewCard = {
  question: string;
  answer: string;
  context: string;
  graded?: boolean;
  save: (score: number) => Promise<unknown>;
};

export function FocusRound({ cards, onClose }: { cards: ReviewCard[]; onClose: () => void }) {
  const t = useLanguage();
  const [deck, setDeck] = useState(cards);
  const [retry, setRetry] = useState<ReviewCard[]>([]);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = deck[index];
  const reviewExam = () => {
    const material = retry.map((card) => card.question).join('\n\n');
    const instructions = t({
      en: 'Test the same ideas in new situations. Avoid repeating the original questions.',
      zh: '围绕以下内容设计变式题，换一个情境考查同一知识点，避免重复原题。',
    });
    return {
      ...makeExamContext('review', instructions + '\n\n' + material),
      topic:
        retry.every((card) => card.graded) && material.length <= 500
          ? retry
              .map((card) => card.question)
              .join(' · ')
              .slice(0, 500)
          : t({ en: 'Focused review', zh: '薄弱项专项练习' }),
    };
  };
  const grade = async (score: number) => {
    if (saving || !current) return;
    setFailed(false);
    setSaving(true);
    try {
      await current.save(score);
      if (score < 5) setRetry((previous) => [...previous, current]);
      setDraft('');
      setRevealed(false);
      setIndex(index + 1);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      opened
      centered
      onClose={() => {
        if (!saving) onClose();
      }}
      closeOnClickOutside={false}
      withCloseButton={!saving}
      title={t({ en: 'Focused review', zh: '专注复习' })}
    >
      <Stack gap="lg" className={styles.round}>
        <Progress
          value={(100 * index) / deck.length}
          color="var(--sc-text)"
          aria-label={t({ en: 'Completed', zh: '已完成' })}
        />
        {current ? (
          <>
            <div aria-live="polite">
              <Text size="sm" c="dimmed">
                {index + 1} / {deck.length} · {current.context}
              </Text>
              <Text component="div" size="lg" fw={500}>
                <RichText text={current.question} />
              </Text>
            </div>
            <Textarea
              key={index}
              autoFocus
              autosize
              minRows={2}
              maxRows={6}
              label={t({ en: 'Your answer (optional)', zh: '你的回答（选填）' })}
              placeholder={t({ en: 'Explain it in your own words…', zh: '试着用自己的话说一遍…' })}
              description={t({
                en: 'Discarded when you move on or close.',
                zh: '仅供对照，切换题目或关闭后清除。',
              })}
              readOnly={revealed}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
            {revealed ? (
              <>
                <div className={styles.reference} aria-live="polite">
                  <Text size="sm" c="dimmed">
                    {t({ en: 'Reference', zh: '参考答案' })}
                  </Text>
                  <RichText text={current.answer} />
                </div>
                {failed && (
                  <Alert role="alert" color="red">
                    {t({
                      en: 'Could not save. Choose again to retry.',
                      zh: '保存失败，请重新选择以重试。',
                    })}
                  </Alert>
                )}
                <Group grow gap="xs" className={styles.grades}>
                  <Button
                    autoFocus
                    variant="default"
                    disabled={saving}
                    onClick={() => void grade(1)}
                  >
                    {current.graded
                      ? t({ en: 'Again', zh: '不会' })
                      : t({ en: 'Review again', zh: '再练一次' })}
                  </Button>
                  {current.graded && (
                    <Button variant="default" disabled={saving} onClick={() => void grade(3)}>
                      {t({ en: 'Hard', zh: '勉强' })}
                    </Button>
                  )}
                  <Button disabled={saving} onClick={() => void grade(5)}>
                    {t({ en: 'Got it', zh: '掌握了' })}
                  </Button>
                </Group>
              </>
            ) : (
              <Button onClick={() => setRevealed(true)}>
                {t({ en: 'Compare answer', zh: '对照答案' })}
              </Button>
            )}
          </>
        ) : (
          <>
            <Title order={2} size="lg" aria-live="polite">
              {t({ en: 'Round complete', zh: '本轮完成' })}
            </Title>
            <Text>
              {t({
                en: `Got it: ${deck.length - retry.length} · To revisit: ${retry.length}`,
                zh: `已掌握 ${deck.length - retry.length} 项 · 待巩固 ${retry.length} 项`,
              })}
            </Text>
            {retry.length > 0 && (
              <Button
                autoFocus
                onClick={() => {
                  setDeck(retry);
                  setRetry([]);
                  setIndex(0);
                }}
              >
                {t({ en: 'Retry missed cards', zh: '只练没掌握的' })}
              </Button>
            )}
            {retry.length > 0 && (
              <Button
                component={Link}
                to="/exam"
                state={{ examContext: reviewExam() }}
                variant="default"
              >
                {t({ en: 'Create a follow-up exam', zh: '用薄弱项出一套变式题' })}
              </Button>
            )}
            <Button variant="subtle" onClick={onClose}>
              {t({ en: 'Done', zh: '结束复习' })}
            </Button>
          </>
        )}
      </Stack>
    </Modal>
  );
}
