import { splitScaffolds } from '@socrates/core/learn';
import { RichText } from './RichText';
import { LearningCard, scaffoldToLearningNode } from './surface/Learning';
import styles from './chat.module.css';

/** Stored tutor replies written before render_intelligent_ui keep their
 *  learning cards as inline `<quiz>`/`<flashcard>`/… scaffold markup in
 *  raw_text. Split those blocks out and render them through the same
 *  LearningCard the native nodes use; prose around them keeps the
 *  transcript markdown pipeline. */
export default function ScaffoldText({ text }: Readonly<{ text: string }>) {
  const segments = splitScaffolds(text);
  let cardIndex = 0;
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === 'scaffold') {
          const node = scaffoldToLearningNode(segment.block, cardIndex++);
          return node ? (
            <LearningCard key={index} card={node} />
          ) : (
            <div key={index} className={styles.scaffoldProse}>
              <RichText text={segment.block.raw} />
            </div>
          );
        }
        if (!segment.text.trim()) return null;
        return (
          <div key={index} className={styles.scaffoldProse}>
            <RichText text={segment.text} />
          </div>
        );
      })}
    </>
  );
}
