import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Button } from '../../../ui/Button';
import { useQueryClient } from '@tanstack/react-query';
import {
  useContext,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { Components } from 'react-markdown';
import type { IntelligentUiNode } from '@socrates/core/intelligentUi';
import {
  learningUiIssues,
  normalizeLearningUiNode,
  type LearningUiNode,
} from '@socrates/core/learningUi';
import type { ScaffoldBlock } from '@socrates/core/learn';
import {
  derivationStepSource,
  formatAnswerKey,
  gradeQuiz,
  hintLevels,
  initialQuizState,
  learnStrings,
  parseAnswerKey,
  quizOptionMark,
  quizReducer,
  splitDerivationSteps,
} from '@socrates/core/learn';
import { useLanguage, usePreferences } from '../../../lib/language';
import { apiLegacy } from '../../../lib/api';
import { SessionIdContext, TranscriptReadOnlyContext } from '../sessionContext';
import { RichText } from '../RichText';
import styles from '../chat.module.css';

/**
 * Learning cards (`type: "learning"`).
 *
 * The contract, the quiz state machine, the grading rule and the copy are the
 * shared `@socrates/core` ones, so a card grades and reads exactly as the
 * legacy tutor's. What differs is the host: these are compact cards inside a
 * surface, not the tutor's full-screen scaffolds. Quiz grading stays shared;
 * incorrect answers are also written to the cross-session mistake store.
 */

const explanationComponents: Components = {
  a: ({ node: _node, href, ...props }) => {
    void _node;
    const external = typeof href === 'string' && /^https?:\/\//i.test(href);
    return (
      <a
        href={href}
        {...props}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      />
    );
  },
};

function useStrings() {
  const language = usePreferences((state) => state.language);
  return useMemo(() => learnStrings(language === 'zh' ? 'zh' : 'en'), [language]);
}

function Frame({
  kind,
  label,
  title,
  children,
}: {
  kind: string;
  label: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.surfaceLearn} data-learn-kind={kind}>
      <div className={styles.surfaceLearnHead}>
        <span className={styles.surfaceLearnKind}>{label}</span>
        {title && (
          <Typography.Paragraph className={styles.surfaceLearnTitle}>
            <RichText inline text={title} />
          </Typography.Paragraph>
        )}
      </div>
      {children}
    </div>
  );
}

function Quiz({ card }: { card: LearningUiNode }) {
  const t = useLanguage();
  const strings = useStrings();
  const sessionId = useContext(SessionIdContext);
  const readOnly = useContext(TranscriptReadOnlyContext);
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(quizReducer, initialQuizState);
  const [recordState, setRecordState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const savedMistakeId = useRef<string | null>(null);
  const choices = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<'feedback' | 'choices' | null>(null);
  const key = useMemo(() => parseAnswerKey(card.correct), [card.correct]);
  const options = card.options ?? [];
  const multi = Boolean(card.multi);
  const answered = state.phase === 'answered';
  const keepKeyboardFocus = (
    event: MouseEvent<HTMLButtonElement>,
    next: 'feedback' | 'choices',
  ) => {
    if (event.detail === 0 && document.activeElement === event.currentTarget)
      pendingFocus.current = next;
  };
  useLayoutEffect(() => {
    if (pendingFocus.current !== (answered ? 'feedback' : 'choices')) return;
    pendingFocus.current = null;
    // Only replace focus that was lost when the keyboard action unmounted.
    if (document.activeElement !== document.body) return;
    if (answered) feedback.current?.focus();
    else choices.current?.querySelector<HTMLButtonElement>('button[data-letter]')?.focus();
  }, [answered]);

  const saveIncorrectAnswer = async (answer: readonly string[]) => {
    if (savedMistakeId.current || recordState === 'saving') return;
    setRecordState('saving');
    const userAnswer = answer
      .map((letter) => {
        const option = options.find((item) => item.letter === letter);
        return option ? `${letter}. ${option.text}` : letter;
      })
      .join('\n');
    try {
      const saved = await apiLegacy<{ id: string }>('/api/mistakes', {
        method: 'POST',
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          nodeName: card.title || card.term || null,
          questionContent: card.q || card.title || 'Quiz question',
          userAnswer,
          correctAnswer: formatAnswerKey(key),
          source: 'quiz',
        }),
      });
      savedMistakeId.current = saved.id;
      setRecordState('saved');
      void queryClient.invalidateQueries({ queryKey: ['learning', 'mistakes'] });
    } catch {
      setRecordState('failed');
    }
  };
  const settle = (event: MouseEvent<HTMLButtonElement>) => {
    keepKeyboardFocus(event, 'feedback');
    const verdict = gradeQuiz(state.selected, key);
    dispatch({ type: 'submit' });
    dispatch({ type: 'resolve', verdict, feedback: '' });
    if (verdict === 'incorrect' && !readOnly) void saveIncorrectAnswer(state.selected);
  };
  const pick = (letter: string) => {
    if (answered) return;
    dispatch({ type: 'toggle', letter, multi });
    /* With no answer key there is nothing to grade, so a single pick is the
       answer and the explanation is the whole payoff. */
    if (!multi && !key.length) {
      dispatch({ type: 'submit' });
      dispatch({ type: 'resolve', verdict: 'recorded', feedback: '' });
    }
  };
  /* Letter and number shortcuts while focus is inside the option group, the
     affordance shadcn's questionnaire exposes as ChoiceShortcut. Keys are read
     from the group only, so typing in the composer or an editor never reaches
     a card; modifiers and IME composition are ignored. */
  const pickByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (answered || event.nativeEvent.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const typed = event.key.toLowerCase();
    const index = /^[1-9]$/.test(typed) ? Number(typed) - 1 : -1;
    const option =
      index >= 0 ? options[index] : options.find((item) => item.letter.toLowerCase() === typed);
    if (!option) return;
    event.preventDefault();
    pick(option.letter);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-letter]');
    for (const button of buttons) {
      if (button.dataset.letter === option.letter) {
        button.focus();
        break;
      }
    }
  };
  function tSaveLabel(kind: 'saving' | 'saved' | 'failed' | 'retry') {
    return {
      saving: t({ en: 'Saving to Mistake Book…', zh: '正在保存到错题本…' }),
      saved: t({ en: 'Saved to Mistake Book', zh: '已保存到错题本' }),
      failed: t({ en: 'Could not save this answer.', zh: '未能保存这次答题。' }),
      retry: t({ en: 'Retry', zh: '重试' }),
    }[kind];
  }
  return (
    <Frame kind="quiz" label={strings.label.quiz}>
      {card.q && (
        <div className={styles.surfaceLearnBody}>
          <RichText text={card.q} />
        </div>
      )}
      {multi && (
        <Typography.Paragraph size="xs" color="muted">
          {strings.quizMulti}
        </Typography.Paragraph>
      )}
      <div
        ref={choices}
        className={styles.surfaceLearnOptions}
        role="group"
        aria-label={t({ en: 'Answer choices', zh: '选项' })}
        onKeyDown={pickByKey}
      >
        {options.map((option) => {
          const mark = quizOptionMark(option.letter, state, key);
          const explanation =
            answered &&
            option.explanation &&
            (state.selected.includes(option.letter) || key.includes(option.letter))
              ? option.explanation
              : null;
          return (
            <div key={option.letter} className={styles.surfaceLearnOptionItem}>
              <HeroButton
                variant="ghost"
                type="button"
                className={styles.surfaceLearnOption}
                data-mark={mark}
                data-letter={option.letter}
                aria-pressed={state.selected.includes(option.letter)}
                aria-keyshortcuts={option.letter}
                onPress={() => pick(option.letter)}
              >
                <span className={styles.surfaceLearnLetter}>{option.letter}</span>
                <span className={styles.surfaceLearnOptionText}>
                  <RichText text={option.text} inline />
                </span>
              </HeroButton>
              {explanation && (
                <div className={styles.surfaceLearnOptionExplanation}>
                  <RichText text={explanation} components={explanationComponents} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!answered && (key.length > 0 || multi) && (
        <div
          className={['flex items-center flex-wrap', styles.surfaceLearnActions]
            .filter(Boolean)
            .join(' ')}
          style={{ gap: 6 }}
        >
          <HeroButton
            variant="outline"
            size="sm"
            className={styles.surfaceLearnAction}
            isDisabled={!state.selected.length}
            onClick={(event) => settle(event as MouseEvent<HTMLButtonElement>)}
          >
            {strings.quizSubmit}
          </HeroButton>
        </div>
      )}
      {answered && (
        <div
          ref={feedback}
          className={styles.surfaceLearnFeedback}
          role="group"
          aria-label={t({ en: 'Answer feedback', zh: '答题反馈' })}
          tabIndex={-1}
        >
          {(state.verdict === 'correct' || state.verdict === 'incorrect') && (
            <div className={styles.surfaceLearnOutcome}>
              <div className={styles.surfaceLearnVerdict} role="status">
                <Typography.Paragraph
                  size="sm"
                  className={state.verdict === 'correct' ? 'scTextSuccess' : 'scTextDanger'}
                >
                  {state.verdict === 'correct' ? strings.quizCorrect : strings.quizIncorrect}
                </Typography.Paragraph>
                <Typography.Paragraph size="sm">
                  {strings.quizAnswerIs.replace('{answer}', formatAnswerKey(key))}
                </Typography.Paragraph>
              </div>
              {state.verdict === 'incorrect' && (
                <Button
                  size="compact-xs"
                  variant="outline"
                  color="gray"
                  className={styles.surfaceLearnAction}
                  onClick={(event) => {
                    keepKeyboardFocus(event, 'choices');
                    dispatch({ type: 'retry' });
                  }}
                >
                  {strings.quizRetry}
                </Button>
              )}
            </div>
          )}
          {card.explanation && (
            <div className={styles.surfaceLearnNote}>
              <Typography.Paragraph size="xs" color="muted">
                {strings.quizExplanation}
              </Typography.Paragraph>
              <RichText text={card.explanation} components={explanationComponents} />
            </div>
          )}
          {recordState === 'saving' && (
            <Typography.Paragraph size="xs" color="muted" role="status">
              {tSaveLabel('saving')}
            </Typography.Paragraph>
          )}
          {recordState === 'saved' && (
            <Typography.Paragraph size="xs" color="muted" role="status">
              {tSaveLabel('saved')}
            </Typography.Paragraph>
          )}
          {recordState === 'failed' && (
            <div className="flex items-center flex-wrap" style={{ gap: 6 }} role="status">
              <Typography.Paragraph size="xs" color="muted">
                {tSaveLabel('failed')}
              </Typography.Paragraph>
              <HeroButton
                variant="ghost"
                size="sm"
                className={styles.surfaceLearnAction}
                onPress={() => void saveIncorrectAnswer(state.selected)}
              >
                {tSaveLabel('retry')}
              </HeroButton>
            </div>
          )}
        </div>
      )}
    </Frame>
  );
}

function Flashcard({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  const [turns, setTurns] = useState(0);
  const back = turns % 2 === 1;
  const action = back ? strings.flashcardFlipBack : strings.flashcardFlip;
  return (
    <Frame kind="flashcard" label={strings.label.flashcard} title={card.title}>
      <div className={styles.surfaceLearnFlash} data-face={back ? 'back' : 'front'}>
        <div
          className={styles.surfaceLearnFlashFace}
          data-side="front"
          aria-hidden={back}
          inert={back ? true : undefined}
        >
          <Typography.Paragraph size="xs" color="muted">
            {strings.flashcardFront}
          </Typography.Paragraph>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.front ?? ''} />
          </div>
          <Typography.Paragraph size="xs" color="muted" className={styles.surfaceLearnFlashHint}>
            {strings.flashcardPrompt}
          </Typography.Paragraph>
        </div>
        <div
          className={styles.surfaceLearnFlashFace}
          data-side="back"
          aria-hidden={!back}
          inert={back ? undefined : true}
        >
          <Typography.Paragraph size="xs" color="muted">
            {strings.flashcardBack}
          </Typography.Paragraph>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.back ?? ''} />
          </div>
        </div>
      </div>
      <div className={styles.surfaceLearnActions}>
        <HeroButton
          size="sm"
          className={`${styles.surfaceLearnFlip} ${styles.surfaceLearnAction}`}
          onPress={() => setTurns((value) => value + 1)}
        >
          {action}
        </HeroButton>
      </div>
    </Frame>
  );
}

function Practice({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  const hints = hintLevels({ hint: card.hint, hints: card.hints });
  const [shown, setShown] = useState(0);
  const [solutionOpen, setSolutionOpen] = useState(false);
  return (
    <Frame kind="practice" label={strings.label.practice} title={card.title}>
      {card.problem && (
        <div className={styles.surfaceLearnBody}>
          <RichText text={card.problem} />
        </div>
      )}
      {hints.slice(0, shown).map((hint, index) => (
        <div key={index} className={styles.surfaceLearnNote}>
          <Typography.Paragraph size="xs" color="muted">
            {strings.hintLevel.replace('{n}', String(index + 1))}
          </Typography.Paragraph>
          <RichText text={hint} />
        </div>
      ))}
      {(shown < hints.length || card.solution) && (
        <div className={styles.surfaceLearnActions}>
          {shown < hints.length && (
            <HeroButton
              variant="secondary"
              size="sm"
              className={styles.surfaceLearnAction}
              onPress={() => setShown((value) => value + 1)}
            >
              {shown
                ? strings.hintNext
                    .replace('{n}', String(shown + 1))
                    .replace('{total}', String(hints.length))
                : strings.hintShow}
            </HeroButton>
          )}
          {card.solution && (
            <HeroButton
              variant="secondary"
              size="sm"
              className={styles.surfaceLearnAction}
              aria-expanded={solutionOpen}
              onPress={() => setSolutionOpen((value) => !value)}
            >
              {solutionOpen ? strings.solutionHide : strings.solutionShow}
            </HeroButton>
          )}
        </div>
      )}
      {card.solution && solutionOpen && (
        <div className={`${styles.surfaceLearnNote} ${styles.surfaceLearnBody}`}>
          <RichText text={card.solution} />
        </div>
      )}
    </Frame>
  );
}

function Example({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  const hints = hintLevels({ hint: card.hint, hints: card.hints });
  const [solutionOpen, setSolutionOpen] = useState(false);
  return (
    <Frame kind="example" label={strings.label.example} title={card.title}>
      {card.problem && (
        <div className={styles.surfaceLearnBody}>
          <RichText text={card.problem} />
        </div>
      )}
      {hints.map((hint, index) => (
        <div key={index} className={styles.surfaceLearnNote}>
          <Typography.Paragraph size="xs" color="muted">
            {strings.hintLevel.replace('{n}', String(index + 1))}
          </Typography.Paragraph>
          <RichText text={hint} />
        </div>
      ))}
      {card.solution && (
        <>
          <div className={styles.surfaceLearnActions}>
            <HeroButton
              variant="secondary"
              size="sm"
              className={styles.surfaceLearnAction}
              aria-expanded={solutionOpen}
              onPress={() => setSolutionOpen((value) => !value)}
            >
              {solutionOpen ? strings.solutionHide : strings.solutionShow}
            </HeroButton>
          </div>
          {solutionOpen && (
            <div className={`${styles.surfaceLearnNote} ${styles.surfaceLearnBody}`}>
              <RichText text={card.solution} />
            </div>
          )}
        </>
      )}
    </Frame>
  );
}

function Proof({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <Frame kind="proof" label={strings.label.proof} title={card.title}>
      <div className={styles.surfaceLearnActions}>
        <HeroButton
          variant="secondary"
          size="sm"
          className={styles.surfaceLearnAction}
          aria-expanded={open}
          onPress={() => setOpen((value) => !value)}
        >
          {open ? strings.proofHide : strings.proofShow}
        </HeroButton>
      </div>
      {open && (
        <div className={`${styles.surfaceLearnNote} ${styles.surfaceLearnBody}`}>
          <RichText text={card.body ?? ''} />
        </div>
      )}
    </Frame>
  );
}

function Derivation({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  const body = card.body ?? '';
  /* A body the model already numbered or bulleted carries its own steps; the
     card's badges would number them a second time. */
  const numbered = /^\s*(?:\d+[.)]|[-*])\s+\S/m.test(body);
  const steps = numbered ? [] : splitDerivationSteps(body);
  return (
    <Frame kind="derivation" label={strings.label.derivation} title={card.title}>
      {steps.length > 1 ? (
        <ol className={styles.surfaceLearnSteps}>
          {steps.map((step, index) => (
            <li key={index}>
              <span className={styles.surfaceStepIndex}>{index + 1}</span>
              <div className={styles.surfaceLearnBody}>
                <RichText text={derivationStepSource(step)} />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className={styles.surfaceLearnBody}>
          <RichText text={body} />
        </div>
      )}
    </Frame>
  );
}

export function LearningCard({ card }: { card: LearningUiNode }) {
  const strings = useStrings();
  switch (card.kind) {
    case 'quiz':
      return <Quiz card={card} />;
    case 'flashcard':
      return <Flashcard card={card} />;
    case 'practice':
      return <Practice card={card} />;
    case 'example':
      return <Example card={card} />;
    case 'proof':
      return <Proof card={card} />;
    case 'derivation':
      return <Derivation card={card} />;
    case 'theorem':
      return (
        <Frame kind="theorem" label={strings.label.theorem} title={card.title}>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.statement ?? card.body ?? ''} />
          </div>
        </Frame>
      );
    case 'definition':
      return (
        <Frame kind="definition" label={strings.label.definition} title={card.term || card.title}>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.body ?? ''} />
          </div>
        </Frame>
      );
    case 'step':
      return (
        <Frame kind="step" label={strings.label.step} title={card.title}>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.body ?? ''} />
          </div>
        </Frame>
      );
    case 'key-point':
      return (
        <Frame kind="key-point" label={strings.label.keyPoint} title={card.title}>
          <div className={styles.surfaceLearnBody}>
            <RichText text={card.body ?? ''} />
          </div>
        </Frame>
      );
    default:
      return null;
  }
}

export default function Learning({ node }: { node: IntelligentUiNode }) {
  const t = useLanguage();
  const card = useMemo(() => {
    const normalized = normalizeLearningUiNode(node);
    return learningUiIssues(normalized).length ? null : (normalized as LearningUiNode);
  }, [node]);
  if (!card)
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This learning card could not be read.', zh: '这张学习卡片无法解析。' })}
      </Typography.Paragraph>
    );
  return <LearningCard card={card} />;
}

/** Legacy tutor replies stored scaffold markup (`<quiz>…</quiz>`) inline in
 *  the message text instead of a render_intelligent_ui call. The shared
 *  parser already normalizes those blocks; map them onto the same
 *  LearningUiNode the native cards use so stored conversations keep their
 *  interactive quizzes instead of dead slot placeholders. */
export function scaffoldToLearningNode(block: ScaffoldBlock, index: number): LearningUiNode | null {
  const id = block.slotId || `scaffold-${index}`;
  const base = { id, type: 'learning' as const };
  switch (block.kind) {
    case 'quiz': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'quiz',
        q: parsed.q,
        options: parsed.options,
        ...(parsed.correct ? { correct: parsed.correct } : {}),
        ...(parsed.multi ? { multi: true } : {}),
        ...(parsed.explanation ? { explanation: parsed.explanation } : {}),
      };
    }
    case 'practice': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'practice',
        title: parsed.title,
        problem: parsed.problem,
        ...(parsed.hint ? { hint: parsed.hint } : {}),
        ...(parsed.hints ? { hints: parsed.hints } : {}),
        ...(parsed.solution ? { solution: parsed.solution } : {}),
      };
    }
    case 'example': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'example',
        title: parsed.title,
        problem: parsed.problem,
        solution: parsed.solution,
        ...(parsed.hints ? { hints: parsed.hints } : {}),
      };
    }
    case 'definition':
      return { ...base, kind: 'definition', term: block.parsed.term, body: block.parsed.body };
    case 'step':
      return { ...base, kind: 'step', n: block.parsed.n, body: block.parsed.body };
    case 'flashcard':
      return { ...base, kind: 'flashcard', front: block.parsed.front, back: block.parsed.back };
    case 'derivation':
      return { ...base, kind: 'derivation', title: block.parsed.title, body: block.parsed.body };
    case 'proof':
      return { ...base, kind: 'proof', title: block.parsed.title, body: block.parsed.body };
    case 'theorem': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'theorem',
        title: parsed.title,
        statement: parsed.proofBody
          ? `${parsed.statement}\n\n**${parsed.proofTitle || 'Proof'}.** ${parsed.proofBody}`
          : parsed.statement,
      };
    }
    case 'key-point':
      return { ...base, kind: 'key-point', body: block.parsed.body };
    default:
      return null;
  }
}
