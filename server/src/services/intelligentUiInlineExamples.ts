/** Retrieval-based few-shot library for inline (```sui) generation — ADR 0031
 * phase 4. Where ChatGPT bakes widget judgement into the model with
 * post-training, a prompt-driven system can only approximate it with
 * examples. A static prompt carries one generic example; the scenarios the
 * learner actually brings — physics, math practice, languages, statistics —
 * each have their own shape, and an example that matches the question's
 * shape is worth several that do not.
 *
 * Every entry is a COMPLETE inline fence body in the type-first JSX dialect.
 * The corpus test compiles and validates each one, so the library can never
 * teach the model a program the runtime itself would reject. Keep entries
 * small: they are injected beside the user message, and every token rides
 * the wire on every matching turn. */

export interface InlineUiExample {
  /** Stable id, used in tests and telemetry. */
  id: string;
  /** Lowercase keywords (zh + en) scored against the user message. */
  keywords: readonly string[];
  /** Complete fence body — no surrounding ```sui fences. */
  source: string;
}

export const INLINE_UI_EXAMPLES: readonly InlineUiExample[] = [
  {
    id: 'physics-exploration',
    keywords: [
      '物理', 'physics', '电路', 'circuit', '电阻', 'resistance', '欧姆', 'ohm',
      '电压', 'voltage', '电流', 'current', '频率', 'frequency', 'pendulum', '单摆',
      '牛顿', 'newton', '加速度', 'acceleration', '运动学', 'kinematics', '摩擦力', 'friction',
    ],
    source: `const [r, setR] = useState(10)
const [v, setV] = useState(6)
<panel title="欧姆定律" description="电压不变时，把电阻调到原来的两倍，观察电流。">
<choice label="电压" bind={v} options={[["3 V",3],["6 V",6],["12 V",12]]}/>
<slider label="电阻" bind={r} min={1} max={100} unit="Ω"/>
<metric label="电流" value={v / r} unit="A" highlight={true}/>
<metric label="功率" value={v * v / r} unit="W"/>
</panel>`,
  },
  {
    id: 'bounce-height',
    keywords: ['反弹', '弹跳', '弹球', '等比', '指数衰减', 'bounce', 'bouncing', 'geometric sequence'],
    source: `const [h,setH] = useState(10)
const [r,setR] = useState(0.75)
<panel title="弹球的反弹高度" description="每次反弹都回到上一次高度的固定比例。">
<choice label="反弹比例" bind={r} options={[["50%",0.5],["75%",0.75],["90%",0.9]]}/>
<slider label="起始高度" bind={h} min={1} max={20} step={0.5} unit="m"/>
<metric label="第 5 次反弹" value={h*r**5} unit="m" highlight={true}/>
<metric label="累计下降" value={h-h*r**5} unit="m"/>
<chart title="每次反弹的最高点（米）" kind="line" points={[["起点",h],["1",h*r],["2",h*r**2],["3",h*r**3],["4",h*r**4],["5",h*r**5]]}/>
</panel>`,
  },
  {
    id: 'math-mastery-branch',
    keywords: [
      '数学', 'math', '练习', 'practice', '练习题', 'exercise', '习题', '出题', '道题', '做题', '导数', 'derivative',
      '积分', 'integral', '方程', 'equation', '学会', 'tutorial', '讲解', 'explain',
    ],
    source: `const [x, setX] = useState(2)
<panel title="导数的几何意义">
<slider label="x 的位置" bind={x} min={-5} max={5} step={0.5}/>
<metric label="f(x) = x²" value={x * x}/>
<metric label="切线斜率 2x" value={2 * x}/>
<text>斜率随 x 线性增长。掌握了吗？</text>
<button followUp="出三道导数练习题">已掌握，出题</button>
<button followUp="换个例子再讲一次导数">还不懂，换个例子</button>
</panel>`,
  },
  {
    id: 'checklist-plan',
    keywords: [
      '计划', 'plan', '清单', 'checklist', '步骤', 'steps', '复习', 'review',
      '备考', 'exam', '安排', 'schedule', '习惯', 'habit',
    ],
    source: `const [done1, setDone1] = useState(false)
const [done2, setDone2] = useState(false)
<panel title="本周复习清单">
<checkbox label="回看错题本前两页" bind={done1}/>
<checkbox label="限时完成一套练习" bind={done2}/>
<text>完成后用自己的话复述一遍核心概念——能讲出来才算学会。</text>
</panel>`,
  },
  {
    id: 'statistics-comparison',
    keywords: [
      '统计', 'statistics', '平均', 'average', 'mean', '方差', 'variance',
      '标准差', 'stdev', '中位数', 'median', '数据', 'data',
    ],
    source: `const [x, setX] = useState(10)
<panel title="平均数有多脆弱">
<slider label="第四个数据点" bind={x} min={0} max={100}/>
<metric label="四个数的均值" value={(10 + 10 + 10 + x) / 4}/>
<text>前三个数据都是 10。拖动第四个数——均值被它拖着走，而中位数始终是 10。</text>
</panel>`,
  },
  {
    id: 'language-quiz-check',
    keywords: [
      '英语', 'english', '单词', 'vocabulary', '语法', 'grammar', '语言',
      'language', '日语', 'japanese', '翻译', 'translate', '口语',
    ],
    source: `<panel title="快速自测">
<text> affect 和 effect 的区别是什么？先在心里回答，再选择。</text>
<button followUp="我认为 affect 是动词、effect 是名词，对吗？">affect 动词 / effect 名词</button>
<button followUp="这两个词我总是分不清，能详细讲讲吗？">分不清，详细讲</button>
</panel>`,
  },
  {
    id: 'chemistry-comparison',
    keywords: [
      '化学', 'chemistry', '摩尔', 'mole', '浓度', 'concentration', '反应',
      'reaction', '酸碱', 'acid', 'ph', '元素', 'element',
    ],
    source: `const [v, setV] = useState(0.5)
<panel title="稀释计算">
<slider label="加水后体积 (L)" bind={v} min={0.1} max={2} step={0.1}/>
<metric label="浓度" value={0.1 / v} unit="mol/L"/>
<text>溶质的量不变（0.1 mol），体积加倍浓度减半。</text>
</panel>`,
  },
  {
    id: 'parameter-tabs',
    keywords: [
      '对比', 'compare', '区别', 'difference', '优缺点', 'pros', 'cons',
      '方案', 'option', '选择', 'choose', 'vs',
    ],
    source: `const [n,setN] = useState(8)
<panel title="游泳月卡划算吗？" description="示例票价为单次 20 元，月卡 200 元。">
<slider label="每月游泳" bind={n} min={1} max={30} unit="次"/>
<chart title="每月支出（元）" kind="bar" points={[["按次",n*20],["月卡",200]]}/>
<text when={n===10}>这时两种方式价格相同。</text>
<text when={n!==10}>{n>10 ? "月卡" : "按次"}每月省 {n>10 ? n*20-200 : 200-n*20} 元。</text>
</panel>`,
  },
];

/** Score the user message against the library and return up to `limit`
 * best-matching examples, best first. Match English words so a short
 * keyword such as "ph" doesn't inject a chemistry example for "physics". */
export function retrieveInlineUiExamples(
  userText: string,
  limit = 2,
): InlineUiExample[] {
  const text = (userText || '').toLowerCase();
  if (!text.trim()) return [];
  const words = new Set(text.match(/[a-z]+/g));
  const scored: Array<{ example: InlineUiExample; score: number }> = [];
  for (const example of INLINE_UI_EXAMPLES) {
    let score = 0;
    for (const keyword of example.keywords) {
      const matches = /^[a-z]+$/.test(keyword)
        ? words.has(keyword) || words.has(keyword + 's')
        : text.includes(keyword);
      if (matches) score += 1;
    }
    if (score) scored.push({ example, score });
  }
  scored.sort((a, b) => b.score - a.score || a.example.id.localeCompare(b.example.id));
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.example);
}

/** Render retrieved examples as a turn-tail guidance block, or null when
 * nothing matched. The block rides beside the user message — never in the
 * system prompt — because the selection is turn-varying and would otherwise
 * invalidate the provider's cached conversation prefix. */
export function renderInlineUiExamplesBlock(examples: readonly InlineUiExample[]): string | null {
  if (!examples.length) return null;
  const bodies = examples
    .map((example) => `\`\`\`sui\n${example.source}\n\`\`\``)
    .join('\n\n');
  return `[Server turn context]\nOptional UI syntax examples only. Use prose when interaction adds little or the user wants text alone:\n${bodies}`;
}
