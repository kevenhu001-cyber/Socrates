import { intelligentUiExample } from './intelligentUiExamples.js';
/**
 * Correction package for a rejected render_intelligent_ui call.
 *
 * The old correction was one line ("Fix the UI and call render_intelligent_ui
 * again: <error>"), so the model rewrote the whole program blind and often
 * repeated the same mistake until the per-tool retry budget ran out and the
 * card vanished. This module turns the structured validation result into:
 *   - a model-facing correction naming the failing template, its exact
 *     payload contract and a complete working OpenUI line;
 *   - a specific instruction when the program was cut off mid-stream
 *     (send fewer points) instead of "fix the syntax";
 *   - a short user-facing reason and a machine-readable `detail` the client
 *     failure card reads (stage, template, title, issue paths).
 */
import { MAX_VISUALIZATION_POINTS } from '@socrates/core/visualizationNormalize';
import type { OpenUiVisualizationFailure } from './openUiProgram.js';
import { VISUALIZATION_TEMPLATE_CONTRACTS } from './visualization.js';

export type IntelligentUiFailureStage =
  | 'control'
  | 'envelope'
  | 'action'
  | 'openui_syntax'
  | 'openui_truncated'
  | 'openui_program'
  | 'demonstration'
  | 'physics'
  | 'learning'
  | 'visualization';

export interface IntelligentUiFailure {
  componentType?: string;
  componentKind?: string;
  stage: IntelligentUiFailureStage;
  nodeId: string | null;
  failures: OpenUiVisualizationFailure[];
  sourceChars: number;
  /** Aggregated shape issues, e.g. every missing view field in one pass. */
  issues?: Array<{ path: string; message: string }>;
}

export interface IntelligentUiFeedback {
  correction: string;
  userMessage: string;
  detail: {
    stage: IntelligentUiFailureStage;
    nodeId: string | null;
    visualizations: Array<{
      template: string | null;
      title: string | null;
      stage: string;
      paths: string[];
      issues: string[];
    }>;
    issues: Array<{ path: string; message: string }>;
    truncated: boolean;
  };
}

function exampleLine(template: string, native = false): string | null {
  const contract =
    VISUALIZATION_TEMPLATE_CONTRACTS[template as keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS];
  if (!contract) return null;
  if (native)
    return JSON.stringify({
      version: 1,
      nodes: [
        {
          id: 'chart',
          type: 'visualization',
          template,
          title: 'Short title',
          payload: contract.payload,
          accessibilitySummary: 'One sentence describing the visual.',
        },
      ],
    });
  return `v = Visualization(${JSON.stringify(template)}, "Short title", ${JSON.stringify(contract.payload)}, "One sentence describing the visual.")`;
}

const NUMBER_HINT =
  'Write chart values as JSON numbers (12.5, not "12.5" or "12.5%"), use null for a missing value, and keep series as an array of {name,data} objects.';

function userMessageFor(failure: IntelligentUiFailure, error = ''): string {
  switch (failure.stage) {
    case 'openui_truncated':
      return '可视化内容在生成时被截断（数据量过大），已请模型减少数据点后重新生成。';
    case 'openui_syntax':
    case 'openui_program':
      return '可视化程序有语法问题，已附上正确写法请模型重新生成。';
    case 'visualization': {
      const first = failure.failures[0];
      const what = first?.template ? `「${first.template}」图表` : '图表';
      if (first?.stage === 'payload_shape')
        return `${what}的数据格式不符合要求，已附上正确示例请模型修正。`;
      if (first?.stage === 'semantic') {
        if (first.template === 'function') {
          const issueMsg = (first.issues?.[0] as unknown as { message?: string })?.message || '';
          if (issueMsg.includes('bound slider')) return '函数引用的滑块缺少初始值，已请模型补充。';
          if (issueMsg.includes('no finite values'))
            return '「function」函数在选定定义域内无有效数值，已请模型调整定义域或表达式。';
          if (issueMsg.includes('domain'))
            return '「function」函数定义域区间不合法（需为递增区间 [min, max]），已请模型修正。';
          return '「function」函数表达式格式不符合规范（需为纯数学表达式并以 x 为自变量），已附上正确示例请模型修正。';
        }
        if (first.template === 'histogram') {
          return '「histogram」直方图频数取值不能为负数，已请模型修正。';
        }
        const msg = (first.issues?.[0] as unknown as { message?: string })?.message || '';
        if (msg.includes('at least one numeric value')) {
          return `${what}未包含有效的数值数据，已请模型修正。`;
        }
        if (msg.includes('match the categories') || msg.includes('match the indicators')) {
          return `${what}的数据与分类数量不一致，已请模型修正。`;
        }
        return `${what}的数据前后不一致（数量或取值不匹配），已请模型修正。`;
      }
      if (first?.stage === 'envelope') return `${what}缺少标题或模板名，已请模型补全。`;
      if (first?.stage === 'envelope_misuse')
        return '图表参数顺序写错了，已附上正确写法请模型修正。';
      if (first?.stage === 'extension_safety') return '插图包含沙箱不允许的内容，已请模型修正。';
      return `${what}没有通过校验，已请模型修正。`;
    }
    case 'control':
      return '交互组件字段不完整，已请模型按具体字段修正。';
    case 'action':
      return '交互按钮缺少动作，已请模型修正。';
    case 'demonstration': {
      if (error.includes('samples per period'))
        return '演示程序的振荡过快、数值采样不足，已请模型调整积分步长或求解器。';
      if (error.includes('diverged') || error.includes('Dynamics diverged'))
        return '演示程序的方程数值发散（可能符号或方程有误），已请模型修正。';
      if (/not a finite number|Mass matrix|singular/.test(error))
        return '演示程序的初始条件或矩阵无法求解，已请模型修正。';
      return '演示程序的结构不符合要求，已请模型修正。';
    }
    case 'learning':
      return '学习卡片的题目、选项或答案格式不完整，已附上具体字段请模型修正。';
    case 'physics':
      return '物理演示的参数不符合要求，已请模型修正。';
    default:
      return '可视化结构不符合要求，已请模型修正。';
  }
}

export function intelligentUiFeedback(
  error: string,
  failure: IntelligentUiFailure,
): IntelligentUiFeedback {
  const lines = [
    `Fix the UI and call render_intelligent_ui again: ${error}`,
    'Use one complete native function argument JSON object with a nodes array. Preserve the real task and data; examples are shapes only.',
  ];
  const example = intelligentUiExample(failure.componentType || '', failure.componentKind);
  if (example)
    lines.push(
      `Minimal example for this component (illustrative data only; preserve the user task): ${JSON.stringify(example)}`,
    );
  if (failure.stage === 'openui_truncated') {
    lines.push(
      `The OpenUI source (${failure.sourceChars} characters) ends mid-string or mid-statement: it was cut off while being written, most likely by the output limit. Do not resend the same program. Send fewer data points (about 200 per series is plenty for reading; never more than ${MAX_VISUALIZATION_POINTS}), shorter labels, or split it into several smaller visuals.`,
    );
  }
  const templates = [
    ...new Set(
      failure.failures.map((item) => item.template).filter((item): item is string => !!item),
    ),
  ].slice(0, 3);
  for (const template of templates) {
    const contract =
      VISUALIZATION_TEMPLATE_CONTRACTS[template as keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS];
    if (!contract) {
      lines.push(
        `"${template}" is not a Visualization template. Use one of: ${Object.keys(VISUALIZATION_TEMPLATE_CONTRACTS).join(', ')}. For rows and columns of data use the Table component instead.`,
      );
      continue;
    }
    lines.push(`Visualization "${template}" contract: ${contract.guidance}`);
    const line = exampleLine(template, failure.componentType !== 'openui');
    if (line) lines.push(`A valid call: ${line}`);
  }
  if (
    failure.failures.some(
      (item) =>
        [
          'line',
          'area',
          'bar',
          'stacked_bar',
          'combo',
          'histogram',
          'pie',
          'donut',
          'funnel',
          'radar',
          'paper_chart',
        ].includes(item.template || '') &&
        (item.stage === 'payload_shape' || item.stage === 'semantic'),
    )
  )
    lines.push(NUMBER_HINT);
  if (failure.stage === 'visualization' && failure.componentType !== 'openui') {
    if (failure.failures.some((item) => item.template === 'function')) {
      lines.push(
        'For "function" template: write ONLY the right-hand math expression (e.g. "sin(x)", "x^2 - 4*x + 4", not "y = ..."), use lowercase x as the variable (convert t or r to x), use explicit * for multiplication (2*x, not 2x), and use plain ASCII math without LaTeX formatting.',
      );
    }
    lines.push(
      'Keep a native visualization node inside render_intelligent_ui: {id:"chart", type:"visualization", template:"<template>", title:"<Title>", payload:{...}, accessibilitySummary:"<Summary>"}. Follow the selected template contract above: function uses functions:[{expression,domain?}], category charts use series:[{name,data}], graph templates use nodes/edges, geometry uses shapes, and teaching diagrams use items. Write numeric measurements as JSON numbers and use null only for missing measurements. Do not wrap static visualizations in OpenUI source strings.',
    );
  }
  if (failure.stage === 'demonstration') {
    lines.push(
      'A demonstration node is {id, type:"demonstration", title, program:{version:1, parameters:[], definitions:{}, views:[...]}}. Put version inside program and write it as the number 1. Write arrays as JSON arrays (never {"item": ...}), numbers as JSON numbers (1, not "1"), give every parameter finite min < max with value inside that range, and use 1–8 views with increasing x/y ranges. The error names the failing part (for example definitions.f or views[1].curves[0]); fix that part. Expressions are plain ASCII math using the exact parameter and definition names: x^2, 2*x, pi, sqrt(x), log(x), no Math. prefixes.',
      'Required per view: plot needs x, y and 1–6 curves; field needs x, y and expression; trajectory needs x, y, horizontal, vertical and program.dynamics; scene needs x, y and 1-32 objects (body: center/radius; block: center/width/height; rod/spring/vector: from/to); metrics needs 1–6 values. At most one controls, two field views and twelve curves total. Fix every field named in the error in one corrected call; do not switch node type or drop the program.',
      'A minimal valid node: {"id":"demo","type":"demonstration","title":"Demo","program":{"version":1,"parameters":[{"id":"a","label":"A","value":1,"min":0,"max":2,"step":0.1}],"definitions":{"f":"a*x"},"views":[{"kind":"controls"},{"kind":"plot","x":[0,1],"y":[0,2],"curves":[{"expression":"f","label":"a·x"}]}]}}',
      'A valid trajectory node: {"id":"phase","type":"demonstration","title":"Phase portrait","program":{"version":1,"parameters":[{"id":"k","label":"Damping","value":0.2,"min":0,"max":1}],"dynamics":{"initial":{"q":1,"p":0},"derivatives":{"q":"p","p":"-k*p-q"},"duration":10,"step":0.01},"views":[{"kind":"trajectory","x":[-1.5,1.5],"y":[-1.5,1.5],"horizontal":"q","vertical":"p"}]}}',
      'The program is executed before delivery: divergence, nonfinite initial states, singular mass matrices and oscillations sampled too coarsely are rejected with the failing part named. Oscillating or decaying systems need negative restoring/damping signs (p\'=-k*q, not +k*q); size step so one oscillation period spans at least 20 steps; for fast decay or stiff dynamics use method:"rk45" or "sdirk2" with rtol/atol instead of a tiny fixed step.',
    );
  }
  if (failure.stage === 'learning') {
    lines.push(
      'Keep a native learning node inside render_intelligent_ui: {id,type:"learning",kind:"quiz",q:"Question",options:[{letter:"A",text:"First",explanation:"Why"},{letter:"B",text:"Second",explanation:"Why"}],correct:"A"}. Fix every located field in one retry. correct uses existing letters only, never numeric indexes or answer text. Multiple answers use correct:"AC" and multi:true. Unknown answers require graded:false with no key; never invent an answer. Other kinds: practice needs problem; definition needs body (term optional); flashcard needs front/back. Do not switch to OpenUI learning-card functions (Quiz, QuizCard, Question, QuestionCard, KnowledgeCard, MCQ) or XML tags.',
    );
  }
  if (failure.stage === 'physics') {
    lines.push(
      'A physics node is {id, type:"physics", scene:"<reviewed model>", title, parameters:{...}}. Use one of the documented scenes, pass numeric parameter values inside their documented bounds, and omit fields to take the defaults.',
    );
  }
  if (failure.stage === 'envelope') {
    lines.push(
      'The call envelope is {version:1, nodes:[...]}. Node ids must match ^[A-Za-z0-9._:-]+$ and be unique, every parent must name a node in the same call, and only the documented node types are accepted. Keep the whole document under 60000 characters.',
    );
  }
  if (failure.stage === 'openui_syntax' || failure.stage === 'openui_program') {
    lines.push(
      'Write one statement per line as name = Component(...), define root = Col([...]) first, close every string, bracket and parenthesis, and pass Visualization arguments in order: template, title, payload, accessibilitySummary.',
    );
  }
  lines.push(
    'Keep validation diagnostics internal. Retry only while permitted; if the visual cannot be rendered, continue in prose and mention only a material limitation.',
  );
  return {
    correction: lines.join('\n'),
    userMessage: userMessageFor(failure, error),
    detail: {
      stage: failure.stage,
      nodeId: failure.nodeId,
      visualizations: failure.failures.slice(0, 4).map((item) => ({
        template: item.template,
        title: item.title,
        stage: item.stage,
        paths: item.issues.map((issue) => issue.path).slice(0, 6),
        issues: item.issues.map((issue) => `${issue.path}: ${issue.message}`).slice(0, 6),
      })),
      issues: (failure.issues ?? []).slice(0, 8),
      truncated: failure.stage === 'openui_truncated',
    },
  };
}
