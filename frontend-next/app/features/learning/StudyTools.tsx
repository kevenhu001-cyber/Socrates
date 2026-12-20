import {
  Alert,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { useLanguage } from '../../lib/language';
import { BulbIcon, ResearchIcon } from '../../ui/icons';
import { RichText } from '../chat/RichText';
import styles from './learning.module.css';
import { findBlindSpots } from './blindSpots';

type Node = {
  sessionId: string;
  nodeName: string | null;
  confidenceScore: number;
  sessionTitle: string | null;
};
type Exercise = {
  sessionId: string | null;
  nodeName: string | null;
  isResolved: boolean;
  questionContent: string;
  correctAnswer: string | null;
  id: string;
};

export function StudyTools<M extends Exercise>({
  nodes,
  exercises,
  partial,
  loading,
  failed,
  reload,
  onReview,
  onRedo,
  onTeach,
}: {
  nodes: Node[];
  exercises: M[];
  partial: boolean;
  loading: boolean;
  failed: boolean;
  reload: () => void;
  onReview: (item: M) => void;
  onRedo: (item: M) => void;
  onTeach: (prompt: string) => void;
}) {
  const t = useLanguage();
  const [panel, setPanel] = useState<'teach' | 'radar' | null>(null);
  const [activeKey, setActiveKey] = useState('');
  const [drafts, setDrafts] = useState(
    new Map<string, { topic: string; explanation: string; example: string }>(),
  );
  const draft = drafts.get(activeKey) ?? { topic: '', explanation: '', example: '' };
  const { topic, explanation, example } = draft;
  const update = (changes: Partial<typeof draft>) =>
    setDrafts((previous) => new Map(previous).set(activeKey, { ...draft, ...changes }));
  const spots = findBlindSpots(nodes, exercises);
  const start = (node?: Node) => {
    const key = node ? JSON.stringify([node.sessionId, node.nodeName]) : '';
    if (node && !drafts.has(key)) {
      setDrafts((previous) =>
        new Map(previous).set(key, { topic: node.nodeName ?? '', explanation: '', example: '' }),
      );
    }
    setActiveKey(key);
    setPanel('teach');
  };
  const teach = () => {
    const prompt = [
      t({
        en: 'Feynman challenge. I am teaching you. Act as a curious beginner. Start with one concrete question about a gap or unexplained term in my explanation. Wait for my reply. Ask one question at a time for three rounds, including a counterexample or a new situation. Do not explain the answer for me. Then identify what I explained well, correct any misconception and ask me to explain it again in simpler words.',
        zh: '费曼挑战。现在我是老师，你是一位好奇的初学者。先针对我解释中的跳步或术语提出一个具体问题，等我回答。每次只问一题，共追问三轮，其中一次用反例或新情境检验我的理解。不要替我讲解。最后指出我讲清楚的地方，纠正误解，请我再用更简单的话讲一遍。',
      }),
      t({ en: 'Topic', zh: '主题' }) + ' — ' + topic.trim(),
      explanation.trim(),
      example.trim() && t({ en: 'My example', zh: '我的例子' }) + ' — ' + example.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');
    onTeach(prompt);
  };
  return (
    <>
      <Group gap="xs" className={styles.launchers}>
        <Button variant="default" leftSection={<BulbIcon size={16} />} onClick={() => start()}>
          {t({ en: 'Feynman challenge', zh: '费曼挑战' })}
        </Button>
        <Button
          variant="default"
          leftSection={<ResearchIcon size={16} />}
          onClick={() => setPanel('radar')}
        >
          {t({ en: 'Blind spots', zh: '盲区雷达' })}
          {!failed && !loading && spots.length > 0 ? ' · ' + spots.length : ''}
        </Button>
      </Group>
      <Modal
        opened={panel !== null}
        classNames={{ body: styles.toolBody }}
        centered
        size="lg"
        onClose={() => setPanel(null)}
        title={
          panel === 'teach'
            ? t({ en: 'Feynman challenge', zh: '费曼挑战' })
            : t({ en: 'Blind spots', zh: '知识盲区雷达' })
        }
      >
        {panel === 'teach' ? (
          <Stack>
            <Text size="sm" c="dimmed">
              {t({
                en: 'Teach a beginner without jargon. Send your draft in Tutor to start three rounds of questions.',
                zh: '试着不用术语，给初学者讲明白。到导师对话中发送草稿，开始三轮追问。',
              })}
            </Text>
            <TextInput
              label={t({ en: 'What will you teach?', zh: '你想教什么？' })}
              required
              maxLength={500}
              value={topic}
              onChange={(e) => update({ topic: e.currentTarget.value })}
            />
            {!topic && (
              <Group gap="xs">
                {[
                  ...new Set(
                    nodes
                      .map((node) => node.nodeName?.trim())
                      .filter((name): name is string => !!name && name.length <= 60),
                  ),
                ]
                  .slice(0, 3)
                  .map((name) => (
                    <Button key={name} variant="subtle" onClick={() => update({ topic: name })}>
                      {name}
                    </Button>
                  ))}
              </Group>
            )}
            <Textarea
              label={t({ en: 'Explain in your own words', zh: '用自己的话解释' })}
              required
              autosize
              minRows={4}
              maxRows={9}
              maxLength={5000}
              value={explanation}
              onChange={(e) => update({ explanation: e.currentTarget.value })}
              placeholder={t({
                en: 'What is it? Why does it work?',
                zh: '它是什么？为什么会这样？',
              })}
            />
            <Textarea
              label={t({ en: 'Everyday example (optional)', zh: '举一个生活中的例子（选填）' })}
              autosize
              maxRows={4}
              maxLength={1500}
              value={example}
              onChange={(e) => update({ example: e.currentTarget.value })}
            />
            <Group justify="flex-end">
              {activeKey && (
                <Button variant="subtle" onClick={() => setPanel('radar')}>
                  {t({ en: 'Back to blind spots', zh: '返回雷达' })}
                </Button>
              )}
              <Button disabled={!topic.trim() || !explanation.trim()} onClick={teach}>
                {t({ en: 'Continue in Tutor', zh: '去导师对话' })}
              </Button>
            </Group>
          </Stack>
        ) : (
          <Stack>
            <Text size="sm" c="dimmed">
              {t({
                en: 'Confidence of 4/5 or higher with open mistakes under the same name in the same conversation. These are clues, not an error rate.',
                zh: '信心达到 4/5，但同一对话里仍有同名未复习错题。仅供自查，不代表错误率。',
              })}
            </Text>
            {failed ? (
              <Alert color="red">
                <Text>
                  {t({ en: 'Could not check learning records.', zh: '无法读取学习记录。' })}
                </Text>
                <Button variant="subtle" onClick={reload}>
                  {t({ en: 'Retry', zh: '重试' })}
                </Button>
              </Alert>
            ) : loading ? (
              <Text role="status">{t({ en: 'Checking records…', zh: '正在检查记录…' })}</Text>
            ) : (
              <>
                {partial && (
                  <Text size="sm">
                    {t({
                      en: 'Only the latest loaded exercises are included.',
                      zh: '仅检查已加载的最近习题。',
                    })}
                  </Text>
                )}
                {!spots.length && (
                  <Text>
                    {t({
                      en: 'No clear matches yet. Rate a concept and try a tutor quiz to collect evidence.',
                      zh: '暂未发现明确匹配。给知识点自评，再做一次导师测验来积累依据。',
                    })}
                  </Text>
                )}
                {spots.map(({ node, questions }) => (
                  <Stack
                    key={JSON.stringify([node.sessionId, node.nodeName])}
                    gap="xs"
                    className={styles.reference}
                  >
                    <Title order={3} size="md">
                      {node.nodeName}
                    </Title>
                    <Text size="sm" c="dimmed">
                      {node.sessionTitle}
                    </Text>
                    <Text size="sm">
                      {t({
                        en: `Confidence ${node.confidenceScore}/5 · To review ${questions.length}`,
                        zh: `信心 ${node.confidenceScore}/5 · 待复习 ${questions.length} 道`,
                      })}
                    </Text>
                    {questions.map((item) => (
                      <div key={item.id}>
                        <RichText text={item.questionContent} />
                        <Group gap="xs">
                          {item.correctAnswer?.trim() && (
                            <Button
                              variant="default"
                              onClick={() => {
                                setPanel(null);
                                onReview(item);
                              }}
                            >
                              {t({ en: 'Self-test', zh: '立即自测' })}
                            </Button>
                          )}
                          <Button variant="subtle" onClick={() => onRedo(item)}>
                            {t({ en: 'Retry with tutor', zh: '请导师带我重做' })}
                          </Button>
                        </Group>
                      </div>
                    ))}
                    <Button variant="default" onClick={() => start(node)}>
                      {t({ en: 'Teach this concept', zh: '挑战讲解这个概念' })}
                    </Button>
                  </Stack>
                ))}
              </>
            )}
          </Stack>
        )}
      </Modal>
    </>
  );
}
