import { AnswerChoicePanel } from '../../../ui/AnswerChoicePanel';
import { SurfaceAction } from './SurfaceControls';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { useQueryClient } from '@tanstack/react-query';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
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
}: Readonly<{
  kind: string;
  label: string;
  title?: string;
  children: ReactNode;
}>) {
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

function Quiz({ card }: Readonly<{ card: LearningUiNode }>) {
  const t = useLanguage();
  const strings = useStrings();
  const sessionId = useContext(SessionIdContext);
  const readOnly = useContext(TranscriptReadOnlyContext);
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(quizReducer, initialQuizState);
  const [recordState, setRecordState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const savedMistakeId = useRef<string | null>(null);
  const choices = useRef<HTMLFieldSetElement>(null);
  const feedback = useRef<HTMLFieldSetElement>(null);
  const pendingFocus = useRef<'feedback' | 'choices' | null>(null);
  const key = useMemo(() => parseAnswerKey(card.correct), [card.correct]);
  const options = card.options ?? [];
  const multi = Boolean(card.multi);
  const answered = state.phase === 'answered';
  const immediateRecord = !multi && !key.length;
  const explanationId = useId();
  const recordedDescriptions =
    state.verdict === 'recorded'
      ? options
          .filter((option) => option.explanation && state.selected.includes(option.letter))
          .map((option) => `${explanationId}-${option.letter}`)
          .join(' ')
      : '';
  const keepKeyboardFocus = (event: MouseEvent<Element>, next: 'feedback' | 'choices') => {
    if (event.detail === 0 && document.activeElement === event.currentTarget)
      pendingFocus.current = next;
  };
  useLayoutEffect(() => {
    if (pendingFocus.current !== (answered ? 'feedback' : 'choices')) return;
    pendingFocus.current = null;
    // Graded submission removes the keyboard action. A single ungraded
    // pick instead leaves its option mounted; move focus from that choice
    // into the newly revealed feedback, but never steal unrelated focus.
    const active = document.activeElement;
    const remainsInChoices =
      answered && state.verdict === 'recorded' && choices.current?.contains(active);
    if (active !== document.body && !remainsInChoices) return;
    if (answered) feedback.current?.focus();
    else choices.current?.querySelector<HTMLButtonElement>('button[data-letter]')?.focus();
  }, [answered, state.verdict]);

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
  const pick = (letter: string, keyboard = false) => {
    if (answered) return;
    dispatch({ type: 'toggle', letter, multi });
    /* With no answer key there is nothing to grade, so a single pick is the
       answer and the explanation is the whole payoff. */
    if (immediateRecord) {
      if (keyboard) pendingFocus.current = 'feedback';
      dispatch({ type: 'submit' });
      dispatch({ type: 'resolve', verdict: 'recorded', feedback: '' });
    }
  };
  /* Letter and number shortcuts while focus is inside the option group, the
     affordance shadcn's questionnaire exposes as ChoiceShortcut. Keys are read
     from the group only, so typing in the composer or an editor never reaches
     a card; modifiers and IME composition are ignored. */
  const pickByKey = (event: globalThis.KeyboardEvent) => {
    if (answered || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const typed = event.key.toLowerCase();
    const index = /^[1-9]$/.test(typed) ? Number(typed) - 1 : -1;
    const option =
      index >= 0 ? options[index] : options.find((item) => item.letter.toLowerCase() === typed);
    if (!option) return;
    event.preventDefault();
    pick(option.letter, true);
    if (immediateRecord) return;
    const buttons = choices.current?.querySelectorAll<HTMLButtonElement>('button[data-letter]');
    if (!buttons) return;
    for (const button of buttons) {
      if (button.dataset.letter === option.letter) {
        button.focus();
        break;
      }
    }
  };
  const pickByKeyRef = useRef(pickByKey);
  useLayoutEffect(() => {
    pickByKeyRef.current = pickByKey;
  });
  useEffect(() => {
    const node = choices.current;
    if (!node) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => pickByKeyRef.current(event);
    node.addEventListener('keydown', handleKeyDown);
    return () => node.removeEventListener('keydown', handleKeyDown);
  }, []);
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
      <fieldset
        ref={choices}
        className={styles.surfaceLearnOptions}
        aria-label={t({ en: 'Answer choices', zh: '选项' })}
      >
        <AnswerChoicePanel selectedKey={!answered && !multi ? state.selected[0] : undefined}>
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
                  data-study-choice={option.letter}
                  data-study-selected={mark === 'selected' ? 'true' : undefined}
                  aria-pressed={state.selected.includes(option.letter)}
                  aria-keyshortcuts={option.letter}
                  onPress={(event) =>
                    pick(
                      option.letter,
                      event.pointerType === 'keyboard' || event.pointerType === 'virtual',
                    )
                  }
                >
                  <span className={styles.surfaceLearnLetter}>{option.letter}</span>
                  <span className={styles.surfaceLearnOptionText}>
                    <RichText text={option.text} inline />
                  </span>
                </HeroButton>
                {explanation && (
                  <div
                    id={`${explanationId}-${option.letter}`}
                    className={styles.surfaceLearnOptionExplanation}
                  >
                    <RichText text={explanation} components={explanationComponents} />
                  </div>
                )}
              </div>
            );
          })}
        </AnswerChoicePanel>
      </fieldset>
      {!answered && (key.length > 0 || multi) && (
        <div className={styles.surfaceLearnActions}>
          <SurfaceAction
            variant="primary"
            isDisabled={!state.selected.length}
            onClick={(event) => settle(event as MouseEvent<HTMLButtonElement>)}
          >
            {key.length ? strings.quizSubmit : strings.answerSubmit}
          </SurfaceAction>
        </div>
      )}
      {answered && (
        <fieldset
          ref={feedback}
          className={styles.surfaceLearnFeedback}
          aria-label={t({ en: 'Answer feedback', zh: '答题反馈' })}
          aria-describedby={recordedDescriptions || undefined}
          tabIndex={-1}
        >
          {state.verdict !== null && (
            <div className={styles.surfaceLearnOutcome}>
              <output className={styles.surfaceLearnVerdict}>
                <Typography.Paragraph
                  size="sm"
                  className={
                    state.verdict === 'correct'
                      ? 'text-success'
                      : state.verdict === 'incorrect'
                        ? 'text-danger'
                        : undefined
                  }
                >
                  {state.verdict === 'correct'
                    ? strings.quizCorrect
                    : state.verdict === 'incorrect'
                      ? strings.quizIncorrect
                      : strings.quizRecorded}
                </Typography.Paragraph>
                {state.verdict !== 'recorded' && (
                  <Typography.Paragraph size="sm">
                    {strings.quizAnswerIs.replace('{answer}', formatAnswerKey(key))}
                  </Typography.Paragraph>
                )}
              </output>
              {state.verdict !== 'correct' && (
                <SurfaceAction
                  variant="secondary"
                  onClick={(event) => {
                    keepKeyboardFocus(event, 'choices');
                    dispatch({ type: 'retry' });
                  }}
                >
                  {strings.quizRetry}
                </SurfaceAction>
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
            <output className={styles.surfaceLearnStatus}>
              <Typography.Paragraph size="xs" color="muted">
                {tSaveLabel('saving')}
              </Typography.Paragraph>
            </output>
          )}
          {recordState === 'saved' && (
            <output className={styles.surfaceLearnStatus}>
              <Typography.Paragraph size="xs" color="muted">
                {tSaveLabel('saved')}
              </Typography.Paragraph>
            </output>
          )}
          {recordState === 'failed' && (
            <output className="flex items-center flex-wrap" style={{ gap: 6 }}>
              <Typography.Paragraph size="xs" color="muted">
                {tSaveLabel('failed')}
              </Typography.Paragraph>
              <SurfaceAction
                variant="ghost"
                onPress={() => void saveIncorrectAnswer(state.selected)}
              >
                {tSaveLabel('retry')}
              </SurfaceAction>
            </output>
          )}
        </fieldset>
      )}
    </Frame>
  );
}

function Flashcard({ card }: Readonly<{ card: LearningUiNode }>) {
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
          <Typography.Paragraph size="xs" color="muted">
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
        <SurfaceAction variant="primary" onPress={() => setTurns((value) => value + 1)}>
          {action}
        </SurfaceAction>
      </div>
    </Frame>
  );
}

function Practice({ card }: Readonly<{ card: LearningUiNode }>) {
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
        <div key={hint} className={styles.surfaceLearnNote}>
          <Typography.Paragraph size="xs" color="muted">
            {strings.hintLevel.replace('{n}', String(index + 1))}
          </Typography.Paragraph>
          <RichText text={hint} />
        </div>
      ))}
      {(shown < hints.length || card.solution) && (
        <div className={styles.surfaceLearnActions}>
          {shown < hints.length && (
            <SurfaceAction variant="secondary" onPress={() => setShown((value) => value + 1)}>
              {shown
                ? strings.hintNext
                    .replace('{n}', String(shown + 1))
                    .replace('{total}', String(hints.length))
                : strings.hintShow}
            </SurfaceAction>
          )}
          {card.solution && (
            <SurfaceAction
              variant="secondary"
              aria-expanded={solutionOpen}
              onPress={() => setSolutionOpen((value) => !value)}
            >
              {solutionOpen ? strings.solutionHide : strings.solutionShow}
            </SurfaceAction>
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

function Example({ card }: Readonly<{ card: LearningUiNode }>) {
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
        <div key={hint} className={styles.surfaceLearnNote}>
          <Typography.Paragraph size="xs" color="muted">
            {strings.hintLevel.replace('{n}', String(index + 1))}
          </Typography.Paragraph>
          <RichText text={hint} />
        </div>
      ))}
      {card.solution && (
        <>
          <div className={styles.surfaceLearnActions}>
            <SurfaceAction
              variant="secondary"
              aria-expanded={solutionOpen}
              onPress={() => setSolutionOpen((value) => !value)}
            >
              {solutionOpen ? strings.solutionHide : strings.solutionShow}
            </SurfaceAction>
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

function Proof({ card }: Readonly<{ card: LearningUiNode }>) {
  const strings = useStrings();
  const [open, setOpen] = useState(false);
  return (
    <Frame kind="proof" label={strings.label.proof} title={card.title}>
      <div className={styles.surfaceLearnActions}>
        <SurfaceAction
          variant="secondary"
          aria-expanded={open}
          onPress={() => setOpen((value) => !value)}
        >
          {open ? strings.proofHide : strings.proofShow}
        </SurfaceAction>
      </div>
      {open && (
        <div className={`${styles.surfaceLearnNote} ${styles.surfaceLearnBody}`}>
          <RichText text={card.body ?? ''} />
        </div>
      )}
    </Frame>
  );
}

function Derivation({ card }: Readonly<{ card: LearningUiNode }>) {
  const strings = useStrings();
  const body = card.body ?? '';
  /* A body the model already numbered or bulleted carries its own steps; the
     card's badges would number them a second time. */
  const numbered = /^[ \t]*(?:\d+[.)]|[-*])[ \t]+\S/m.test(body);
  const steps = numbered ? [] : splitDerivationSteps(body);
  return (
    <Frame kind="derivation" label={strings.label.derivation} title={card.title}>
      {steps.length > 1 ? (
        <ol className={styles.surfaceLearnSteps}>
          {steps.map((step, index) => {
            const source = derivationStepSource(step);
            return (
              <li key={source}>
                <span className={styles.surfaceStepIndex}>{index + 1}</span>
                <div className={styles.surfaceLearnBody}>
                  <RichText text={source} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className={styles.surfaceLearnBody}>
          <RichText text={body} />
        </div>
      )}
    </Frame>
  );
}

export function LearningCard({ card }: Readonly<{ card: LearningUiNode }>) {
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

export default function Learning({ node }: Readonly<{ node: IntelligentUiNode }>) {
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
function theoremStatement(parsed: {
  statement: string;
  proofBody?: string;
  proofTitle?: string;
}): string {
  if (!parsed.proofBody) return parsed.statement;
  return `${parsed.statement}\n\n**${parsed.proofTitle || 'Proof'}.** ${parsed.proofBody}`;
}

function scaffoldLearningId(block: ScaffoldBlock, index: number): string {
  return block.slotId || `scaffold-${index}`;
}

export function scaffoldToLearningNode(block: ScaffoldBlock, index: number): LearningUiNode | null {
  const id = scaffoldLearningId(block, index);
  const base = { id, type: 'learning' as const };
  switch (block.kind) {
    case 'quiz': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'quiz',
        q: parsed.q,
        options: parsed.options,
        correct: parsed.correct ?? undefined,
        multi: parsed.multi,
        explanation: parsed.explanation,
      };
    }
    case 'practice': {
      const parsed = block.parsed;
      return {
        ...base,
        kind: 'practice',
        title: parsed.title,
        problem: parsed.problem,
        hint: parsed.hint,
        hints: parsed.hints,
        solution: parsed.solution,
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
        hints: parsed.hints,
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
        statement: theoremStatement(parsed),
      };
    }
    case 'key-point':
      return { ...base, kind: 'key-point', body: block.parsed.body };
    default:
      return null;
  }
}
