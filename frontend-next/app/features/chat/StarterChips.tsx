import { Button as HeroButton } from '@heroui/react/button';
import { useLanguage } from '../../lib/language';
import { HelpIcon, PencilIcon, ResearchIcon } from '../../ui/icons';
import styles from './chat.module.css';

/* Quiet study starters on the empty home. They only fill the composer so the
   reader can adjust the wording before sending; no prompt fires by itself. */
const STARTERS = [
  {
    id: 'explain',
    Icon: HelpIcon,
    label: { en: 'Explain a concept', zh: '讲清一个概念' },
    prompt: {
      en: 'Explain this concept with an intuitive example and point out the common misconception: ',
      zh: '用直观的例子讲清这个概念，并指出常见的误解：',
    },
  },
  {
    id: 'quiz',
    Icon: PencilIcon,
    label: { en: 'Quiz me', zh: '出题考考我' },
    prompt: {
      en: 'Give me three exercises on what we recently studied, from easy to hard. Hold the answers until I try.',
      zh: '根据我们最近学习的内容，出三道由浅入深的练习题，先不要给答案。',
    },
  },
  {
    id: 'compare',
    Icon: ResearchIcon,
    label: { en: 'Compare two ideas', zh: '对比两个概念' },
    prompt: {
      en: 'Compare two concepts I might confuse, and explain their differences, connections and when each applies: ',
      zh: '对比两个容易混淆的概念，说明它们的区别、联系和各自适用的场景：',
    },
  },
] as const;

export function StarterChips({
  hidden,
  onPick,
}: Readonly<{ hidden: boolean; onPick: (prompt: string) => void }>) {
  const t = useLanguage();
  if (hidden) return null;
  return (
    <div className={styles.homeStarters} role="group" aria-label={t({ en: 'Study starters', zh: '学习起点' })}>
      {STARTERS.map(({ id, Icon, label, prompt }) => (
        <HeroButton
          key={id}
          variant="ghost"
          size="sm"
          className={styles.homeStarter}
          onPress={() => onPick(t(prompt))}
        >
          <Icon size={14} aria-hidden />
          {t(label)}
        </HeroButton>
      ))}
    </div>
  );
}
