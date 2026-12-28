import { Button } from '@heroui/react/button';
import { rankRecallItems, reviewIntervalDays, reviewUrgencyDays } from '@socrates/core/studyModel';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { Modal } from '../../ui/Modal';
import { RichText } from '../chat/RichText';
import styles from './learning.module.css';
import type { TopicConcept } from './learningTopics';

type Source = TopicConcept & { sessionId: string; nodeIndex: number };

export function dueRecall(items: Source[], now: number) {
  const eligible = items.filter(
    (item) =>
      item.nodeName?.trim() &&
      item.nodeName.length <= 180 &&
      item.definition?.trim() &&
      item.sessionId &&
      Number.isInteger(item.nodeIndex) &&
      reviewUrgencyDays(item, now) >= 0,
  );
  return rankRecallItems(eligible, now);
}

export function recallDeck(items: Source[], now: number) {
  return dueRecall(items, now)
    .slice(0, 5)
    .map((item) => ({ ...item, attemptId: crypto.randomUUID() }));
}

export function RecallDeck({
  cards,
  onClose,
  onRefresh,
  onPractice,
}: {
  cards: ReturnType<typeof recallDeck>;
  onClose: () => void;
  onRefresh: () => void;
  onPractice: () => void;
}) {
  const t = useLanguage();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const card = cards[index];
  const save = useMutation({
    mutationFn: (grade: number) =>
      api('/api/v2/knowledge-boundary/node', {
        method: 'PATCH',
        body: JSON.stringify({
          sessionId: card.sessionId,
          nodeIndex: card.nodeIndex,
          expectedName: card.nodeName,
          previousReview: card.lastReviewedAt ?? null,
          attemptId: card.attemptId,
          recordReview: true,
          recallGrade: grade,
        }),
      }),
    onSuccess: () => {
      setRevealed(false);
      setIndex((position) => position + 1);
    },
  });
  const stale = save.error instanceof ApiError && [400, 409].includes(save.error.status);
  const close = () => {
    if (save.isPending) return;
    if (index || save.isError) onRefresh();
    onClose();
  };
  return (
    <Modal opened onClose={close} title={t({ en: 'Active recall', zh: '主动回忆' })} centered>
      <div className={styles.modalBody}>
        <div aria-live="polite" className={styles.recallPrompt}>
          {card ? (
            <>
              <p>
                {index + 1} / {cards.length} {card.sessionTitle && `· ${card.sessionTitle}`}
              </p>
              <h3>{card.nodeName}</h3>
              {revealed ? (
                <RichText text={card.definition!} />
              ) : (
                <p>
                  {t({
                    en: 'Explain this idea in your own words before you look.',
                    zh: '先用自己的话解释这个概念，再对照定义。',
                  })}
                </p>
              )}
            </>
          ) : !cards.length ? (
            <p>
              {t({
                en: 'No definitions are due. You can still practice with your tutor.',
                zh: '暂无到期的概念卡片，也可以让导师出题练习。',
              })}
            </p>
          ) : (
            <h3>
              {t({
                en: `Reviewed ${index} of ${cards.length}`,
                zh: `本轮已复习 ${index} 个知识点`,
              })}
            </h3>
          )}
        </div>
        {!cards.length ? (
          <Button
            onPress={() => {
              close();
              onPractice();
            }}
          >
            {t({ en: 'Practice with AI', zh: '让 AI 出题' })}
          </Button>
        ) : !card || stale ? (
          <>
            {stale && (
              <p role="alert">
                {t({
                  en: 'This record changed. Reopen active recall to refresh it.',
                  zh: '记录已更新，请重新打开主动回忆。',
                })}
              </p>
            )}
            <Button onPress={close}>{t({ en: 'Done', zh: '完成' })}</Button>
          </>
        ) : !revealed ? (
          <Button onPress={() => setRevealed(true)}>
            {t({ en: 'Show definition', zh: '查看定义' })}
          </Button>
        ) : save.isError ? (
          <>
            <p role="alert">
              {t({ en: 'Could not confirm your rating.', zh: '未能确认自评是否已保存。' })}
            </p>
            <Button onPress={() => save.mutate(save.variables)}>
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
          </>
        ) : (
          <>
            <p>
              {t({
                en: 'Rate your recall to schedule the next review. This does not change mastery.',
                zh: '根据回忆情况安排下次复习。自评不会改变掌握状态。',
              })}
            </p>
            <div className={styles.recallGrades}>
              {[
                [1, t({ en: 'Forgot', zh: '没想起' })],
                [3, t({ en: 'Partial', zh: '不完整' })],
                [5, t({ en: 'Clear', zh: '记得清' })],
              ].map(([grade, label]) => {
                const days = reviewIntervalDays(Number(grade));
                return (
                  <Button
                    key={grade}
                    variant="secondary"
                    isDisabled={save.isPending}
                    isPending={save.isPending && save.variables === grade}
                    onPress={() => save.mutate(Number(grade))}
                  >
                    {label}
                    <span>
                      {days
                        ? t({ en: `${days} days`, zh: `${days} 天后` })
                        : t({ en: 'Today', zh: '今天' })}
                    </span>
                  </Button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
