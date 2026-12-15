import type { Translate } from '../types';
import type { StudioDocument, StudioSlide } from './studioTypes';

interface StudioTemplate {
  id: string;
  title: string;
  description: string;
  create: () => StudioDocument;
}

function section(title: string, ...items: string[]) {
  return {
    id: crypto.randomUUID(),
    title,
    items: items.map((text) => ({ id: crypto.randomUUID(), text, done: false })),
  };
}

function slide(
  layout: StudioSlide['layout'],
  title: string,
  body: string,
  notes: string,
): StudioSlide {
  return { id: crypto.randomUUID(), layout, title, body, notes };
}

// Each creation gets its own editable nodes. No sample data is shared between projects.
export function studioTemplates(t: Translate): StudioTemplate[] {
  const copy = (zh: string, en: string) => t({ zh, en });
  const todo = copy('待办事项清单', 'To-do list');
  const research = copy('研究计划', 'Research plan');
  const portfolio = 'Field Notes';
  const lecture = copy('储能如何削峰？', 'How does peak shaving work?');

  return [
    {
      id: 'word',
      title: copy('Word 文档', 'Word document'),
      description: copy(
        '设置段落样式，插入表格并导出 DOCX',
        'Format text, insert tables and export DOCX',
      ),
      create: () => ({
        kind: 'writing',
        format: 'word',
        title: copy('未命名文档', 'Untitled document'),
        body: '',
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
      }),
    },
    {
      id: 'writing',
      title: copy('Markdown 笔记', 'Markdown note'),
      description: copy('从零起草，选中段落改写', 'Start writing and revise selected passages'),
      create: () => ({ kind: 'writing', title: copy('未命名文稿', 'Untitled document'), body: '' }),
    },
    {
      id: 'todo',
      title: todo,
      description: copy('按优先级安排今天的任务', 'Plan your day by priority'),
      create: () => ({
        kind: 'checklist',
        title: todo,
        subtitle: copy('今天', 'Today'),
        sections: [
          section(
            copy('首要任务', 'Top priorities'),
            copy('整理昨天的讨论记录', 'Organize yesterday’s meeting notes'),
            copy('完成项目初稿', 'Finish the first draft'),
            copy('和小组确认下一步分工', 'Agree on next steps with the team'),
          ),
          section(
            copy('如果时间允许', 'If time allows'),
            copy('回复剩下的邮件', 'Catch up on email'),
            copy('列出明天要解决的问题', 'List open questions for tomorrow'),
          ),
        ],
      }),
    },
    {
      id: 'research',
      title: research,
      description: copy('从选题到复现实验的分组清单', 'Track a study from question to replication'),
      create: () => ({
        kind: 'checklist',
        title: research,
        subtitle: copy('本周课题进度', 'This week’s work'),
        sections: [
          section(
            copy('明确问题', 'Define the question'),
            copy('用一句话写下可检验的假设', 'State a testable hypothesis in one sentence'),
            copy(
              '选取两篇相关论文，记下方法和局限',
              'Note the methods and limits of two related papers',
            ),
          ),
          section(
            copy('验证方法', 'Test the method'),
            copy('确定对照组、评价指标和单位', 'Choose a baseline, metric and units'),
            copy('保存原始数据和实验参数', 'Save the raw data and experiment settings'),
            copy('复现实验，记录结果偏差', 'Repeat the experiment and record deviations'),
          ),
          section(
            copy('准备组会', 'Prepare for review'),
            copy('用一张图对比实验组和对照组', 'Chart the results against the baseline'),
            copy(
              '列出尚未解释的现象和下一步实验',
              'List unexplained results and the next experiment',
            ),
          ),
        ],
      }),
    },
    {
      id: 'portfolio',
      title: portfolio,
      description: copy(
        '摄影作品集 · 6 页，含讲者备注',
        'Photography portfolio · 6 slides with notes',
      ),
      create: () => ({
        kind: 'slides',
        title: portfolio,
        slides: [
          slide(
            'title',
            portfolio,
            copy('光影手记 · 摄影作品选', 'Selected photographs · Light studies'),
            copy(
              '用一张代表作开场。说说拍摄地点，以及最先吸引你的光线。',
              'Open with a signature image. Where did you first notice the light?',
            ),
          ),
          slide(
            'split',
            copy('清晨', 'First light'),
            copy(
              '06:15\n街道还没醒，第一束光已经翻过屋顶。',
              '06:15\nThe first light crosses the rooftops before the street wakes.',
            ),
            copy(
              '选择一张广角照片，先交代拍摄环境。',
              'Use a wide frame to establish the setting.',
            ),
          ),
          slide(
            'content',
            copy('窗边', 'Window seat'),
            copy(
              '10:40\n一半是室内的阴影，一半是玻璃上的街景。',
              '10:40\nA room in shadow and a street reflected in glass.',
            ),
            copy(
              '引导观众先看倒影，再看玻璃后的人物。',
              'Point out the reflection first, then the person behind the glass.',
            ),
          ),
          slide(
            'split',
            copy('正午', 'High noon'),
            copy(
              '12:30\n最短的影子，最清晰的线条。',
              '12:30\nThe shortest shadows draw the sharpest lines.',
            ),
            copy(
              '换一幅几何感强的作品，比较中午和早晨的阴影。',
              'Compare the hard geometry of noon with the earlier shadows.',
            ),
          ),
          slide(
            'content',
            copy('蓝调时刻', 'Blue hour'),
            copy(
              '18:50\n路灯刚亮，天空还留着一点蓝。',
              '18:50\nThe lamps come on while the sky is still blue.',
            ),
            copy('用冷暖色对照收束这组作品。', 'Let the warm lamps contrast with the cool sky.'),
          ),
          slide(
            'title',
            copy('入夜', 'After dark'),
            copy('同一条街，另一种光。', 'The same street in another light.'),
            copy(
              '回到第一张照片的机位，邀请观众比较前后的变化。',
              'Return to the opening viewpoint and invite the audience to compare.',
            ),
          ),
        ],
      }),
    },
    {
      id: 'lecture',
      title: copy('课堂演示', 'Class presentation'),
      description: copy(
        '储能削峰示例 · 6 页，含例题与讨论',
        'Peak shaving · 6 slides with a worked example',
      ),
      create: () => ({
        kind: 'slides',
        title: lecture,
        slides: [
          slide(
            'title',
            lecture,
            copy('从一栋教学楼的用电曲线说起', 'A campus building at peak demand'),
            copy(
              '先问大家：一天里，教学楼什么时候最耗电？',
              'Ask when the building draws the most power.',
            ),
          ),
          slide(
            'content',
            copy('问题', 'The challenge'),
            copy(
              '假设午间负荷为 80 kW，持续 2 小时。\n怎样把电网供电功率降到 60 kW？',
              'Demand reaches 80 kW for two hours.\nHow can we limit grid power to 60 kW?',
            ),
            copy(
              '这是简化算例，峰段负荷固定，电池已提前充电。',
              'Assume constant demand during the peak and a charged battery.',
            ),
          ),
          slide(
            'split',
            copy('先算功率', 'Power first'),
            copy(
              '80 − 60 = 20 kW\n电池每一刻需要补足 20 kW。',
              '80 − 60 = 20 kW\nThe battery supplies the difference.',
            ),
            copy(
              '强调功率是当下的供电能力，不是容量。',
              'Distinguish instantaneous power from stored energy.',
            ),
          ),
          slide(
            'split',
            copy('再算电量', 'Then energy'),
            copy(
              '20 kW × 2 h = 40 kWh\n这是峰段需要交付的电量。',
              '20 kW × 2 h = 40 kWh\nThis is the energy delivered during the peak.',
            ),
            copy(
              '在功率曲线上画出峰值线上方的矩形，面积就是电量。',
              'Show how the area above the power cap represents energy.',
            ),
          ),
          slide(
            'content',
            copy('考虑损耗', 'Accounting for losses'),
            copy(
              '若放电效率为 90%，电池需要提供：\n40 ÷ 0.90 ≈ 44.4 kWh',
              'At 90% discharge efficiency, the battery must supply:\n40 ÷ 0.90 ≈ 44.4 kWh',
            ),
            copy(
              '这是放电前需要的可用电量，额定容量还取决于放电深度等因素。',
              'This is usable energy before discharge, not necessarily the rated capacity.',
            ),
          ),
          slide(
            'title',
            copy('如果高峰延长一小时？', 'One more peak hour?'),
            copy('哪些量变了，哪些量没有变？', 'What changes and what stays the same?'),
            copy(
              '留时间心算：功率仍是 20 kW，交付电量变为 60 kWh。',
              'Allow time to calculate: still 20 kW, now delivering 60 kWh.',
            ),
          ),
        ],
      }),
    },
  ];
}
