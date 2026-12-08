/** SPA copy for the shared exam surface. Chinese/English come from the same
 *  `examUiL` helper the old DOM view used, so wording and the language-switch
 *  refresh behave exactly as before. */
import type { ExamStrings } from '@socrates/ui/exam';
import { examUiL } from './ui.ts';

export interface ExamChromeCopy {
  cancel: string;
  close: string;
  generate: string;
  submit: string;
  newExam: string;
  tryAgain: string;
  back: string;
  addModel: string;
  noQuestions: string;
  cancelled: string;
}

export function buildExamStrings(): ExamStrings {
  const L = examUiL;
  return {
    setup: {
      heroTitle: L('Create a practice exam', '创建练习卷'),
      heroDescription: L('Choose a topic, difficulty, and question types.', '选择练习主题、难度和题型。'),
      topic: L('Topic', '练习主题'),
      topicPlaceholder: L('e.g. Eigenvalues of a matrix', '例如：矩阵的特征值'),
      model: L('Model', '生成模型'),
      modelPlaceholder: L('Select a model', '选择模型'),
      noModels: L('No models available', '无可用模型'),
      difficulty: L('Difficulty', '难度'),
      count: L('Number of questions', '题目数量'),
      fewer: L('Fewer', '减少'),
      more: L('More', '增加'),
      types: L('Question types', '题型'),
      typesHelp: L('Select at least one type.', '至少选择一种题型。'),
      typeLabels: {
        mc: L('Multiple choice', '选择题'),
        fb: L('Fill in the blank', '填空题'),
        sa: L('Short answer', '简答题'),
      },
      instructions: L('Instructions (optional)', '补充要求（可选）'),
      instructionsPlaceholder: L('e.g. Include one proof question', '例如：包含一道证明题'),
      difficulties: {
        beginner: L('Beginner', '入门'),
        intermediate: L('Intermediate', '中级'),
        hard: L('Hard', '困难'),
        expert: L('Expert', '专家'),
      },
    },
    questions: {
      number: (n, total) => `${L('Question', '题目')} ${n} / ${total}`,
      type: {
        'multiple-choice': L('Multiple choice', '选择题'),
        'fill-blank': L('Fill blank', '填空题'),
        'short-answer': L('Short answer', '简答题'),
      },
      answerLabel: (n) => `${L('Answer for question ', '第 ')}${n}${L('', ' 题答案')}`,
      answerPlaceholder: L('Type your answer…', '输入你的答案…'),
      missing: L('Answer every question before submitting.', '请完成所有题目后再提交。'),
    },
    nav: {
      previous: L('Previous question', '上一题'),
      next: L('Next question', '下一题'),
      answered: L('answered', '已答'),
    },
  };
}

export function buildExamChrome(): ExamChromeCopy {
  const L = examUiL;
  return {
    cancel: L('Cancel', '取消'),
    close: L('Close', '关闭'),
    generate: L('Generate Exam', '生成考试'),
    submit: L('Submit for Grading', '提交批改'),
    newExam: L('New Exam', '新考试'),
    tryAgain: L('Try again', '重新出题'),
    back: L('Back', '返回'),
    addModel: L('Add and select a model in Settings first', '请先在设置中添加并选择一个模型'),
    noQuestions: L('Generation failed — no questions', '生成失败：没有成功生成任何题目'),
    cancelled: L('Generation cancelled', '已取消出题'),
  };
}
