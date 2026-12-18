import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { rankMemoryTexts, memoryQuery } from '../src/services/embeddings/memoryRanker.js';
import { promptCacheFields, cacheProvider } from '../src/services/core/llm/cachePolicy.js';
import {
  requestBodyVariants,
  nextCompatibilityVariant,
} from '../src/services/core/llm/protocol.js';
import {
  addDeferredCoreTools,
  splitInitialToolNames,
} from '../src/services/integrations/connectorCatalog.js';
import {
  createStreamToolContext,
  selectDeferredCoreTools,
} from '../src/routes/chat/pipeline/toolContext.js';

import { shutdownPubsub } from '../src/lib/pubsub.js';

after(async () => {
  await shutdownPubsub();
});

const base = {
  apiKey: 'test-secret',
  userId: 'user-a',
  cacheSessionId: 'session-a',
  model: 'deepseek/deepseek-v3',
  apiBase: 'https://openrouter.ai/api/v1',
  messages: [{ role: 'user', content: 'hello' }],
};

test('cache affinity is stable and isolated by account, session and credential', () => {
  const a = promptCacheFields(base);
  assert.equal(typeof a.session_id, 'string');
  assert.deepEqual(a, promptCacheFields(base));
  for (const patch of [
    { userId: 'user-b' },
    { cacheSessionId: 'session-b' },
    { apiKey: 'another-key' },
    { model: 'another-model' },
  ]) {
    assert.notEqual(a.session_id, promptCacheFields({ ...base, ...patch }).session_id);
  }
  assert.deepEqual(promptCacheFields({ ...base, cacheSessionId: undefined }), {});
  assert.deepEqual(promptCacheFields({ ...base, apiBase: 'https://api.deepseek.com/v1' }), {});
  assert.deepEqual(
    promptCacheFields({ ...base, apiBase: 'https://openrouter.ai.evil.example/v1' }),
    {},
  );
  assert.equal(cacheProvider('https://api.moonshot.cn/v1'), 'moonshot');
  assert.equal(
    typeof promptCacheFields({ ...base, apiBase: 'https://api.moonshot.cn/v1' }).prompt_cache_key,
    'string',
  );
  assert.deepEqual(
    promptCacheFields({ ...base, model: 'anthropic/claude-sonnet-4.6' }).cache_control,
    { type: 'ephemeral' },
  );
});

test('a rejected cache hint has a fallback without losing tools or messages', () => {
  const tools = [
    { type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } },
  ];
  const variants = requestBodyVariants({ ...base, tools }, true);
  assert.ok(variants[0].body.session_id);
  const i = nextCompatibilityVariant(variants, 0, 'Unsupported parameter: session_id');
  assert.ok(i > 0);
  assert.equal(variants[i].body.session_id, undefined);
  assert.deepEqual(variants[i].body.tools, tools);
  assert.deepEqual(variants[i].body.messages, base.messages);
});

test('memory retrieval ranks Chinese and English terms, deduplicates, skips greetings', () => {
  const rows = [
    { text: '电池热管理与储能系统' },
    { text: 'I use Python for optimization' },
    { text: '电池热管理与储能系统' },
    { text: '喜欢旅行' },
  ];
  assert.deepEqual(rankMemoryTexts(rows, '电池热管理'), [rows[0]]);
  assert.deepEqual(rankMemoryTexts(rows, 'Python optimization'), [rows[1]]);
  assert.equal(memoryQuery([{ role: 'user', content: '你好！' }]), '');
  assert.match(
    memoryQuery([
      { role: 'user', content: 'Python optimization' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: '继续' },
    ]),
    /Python optimization/,
  );
});

test('deferred tools are discoverable only if registered; relevant tools are prewarmed', () => {
  const body = { messages: [{ role: 'user', content: '你好' }] };
  assert.ok(selectDeferredCoreTools(body, 'chat').has('code_interpreter'));
  const intent = { messages: [{ role: 'user', content: '用 Python 计算并绘制图表' }] };
  assert.ok(!selectDeferredCoreTools(intent, 'chat').has('code_interpreter'));
  assert.ok(!selectDeferredCoreTools(intent, 'chat').has('render_intelligent_ui'));
  const catalog = addDeferredCoreTools(
    { entries: [], byTool: new Map() },
    [
      {
        function: {
          name: 'code_interpreter',
          description: 'Run Python',
          parameters: { type: 'object' },
        },
      },
    ],
    new Set(['code_interpreter', 'create_site']),
  );
  assert.equal(catalog.byTool.has('code_interpreter'), true);
  assert.equal(catalog.byTool.has('create_site'), false);
  assert.deepEqual(splitInitialToolNames(['web_search', 'code_interpreter'], catalog), [
    'web_search',
  ]);
});

test('the requested reasoning effort reaches the turn tool budget', async () => {
  const request = {
    body: { messages: [{ role: 'user', content: '2 + 2 是多少？' }] },
  };
  const low = await createStreamToolContext(request, 'chat', 'low');
  assert.equal(low.toolPolicy.maxIterations, 4);

  const medium = await createStreamToolContext(request, 'chat', 'medium');
  assert.equal(medium.toolPolicy.maxIterations, 8);

  const defaulted = await createStreamToolContext(request, 'chat');
  assert.equal(defaulted.toolPolicy.maxIterations, 12);
});

test('simple explanations do not prewarm visualization or workspace tools', () => {
  const cases = [
    ['解释一下贝叶斯定理', 'chat'],
    ['推导这个方程', 'chat'],
    ['解释这个图表', 'tutor'],
    ['这个项目为什么慢', 'chat'],
    ['执行代码是什么意思', 'chat'],
    ['什么是 HTML', 'chat'],
    ['文档是什么', 'chat'],
    ['论文怎么写', 'chat'],
    ['图片格式有哪些', 'chat'],
  ];
  for (const [content, mode] of cases) {
    const deferred = selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, mode);
    assert.ok(deferred.has('render_intelligent_ui'), `visual should stay deferred: ${content}`);
    assert.ok(deferred.has('create_site'), `site should stay deferred: ${content}`);
    assert.ok(deferred.has('create_document'), `document should stay deferred: ${content}`);
    assert.ok(deferred.has('arxiv_search'), `arxiv should stay deferred: ${content}`);
    assert.ok(deferred.has('image_search'), `image search should stay deferred: ${content}`);
  }
});

test('a short follow-up inherits the topic without enabling a retired tool', () => {
  const deferred = selectDeferredCoreTools(
    {
      messages: [
        { role: 'user', content: '执行代码是什么意思' },
        { role: 'assistant', content: 'Let me explain.' },
        { role: 'user', content: '继续' },
      ],
    },
    'chat',
  );
  assert.ok(deferred.has('code_interpreter'));
});

test('a short generation follow-up inherits assistant-offered artifact context', () => {
  const deferred = selectDeferredCoreTools(
    {
      messages: [
        { role: 'user', content: '展示瑞利散射' },
        {
          role: 'assistant',
          content: '如果你需要，我可以直接生成这张图：散射强度曲线、太阳光谱和视锥细胞响应。',
        },
        { role: 'user', content: '生成' },
      ],
    },
    'chat',
  );
  assert.ok(!deferred.has('render_intelligent_ui'));
  assert.ok(!deferred.has('get_ui_contract'));
  assert.ok(!deferred.has('patch_intelligent_ui'));
});

test('plan and algorithm wording never enables a code-execution tool by itself', () => {
  const plan = selectDeferredCoreTools(
    { messages: [{ role: 'user', content: '写一个项目计划' }] },
    'chat',
  );
  assert.ok(plan.has('code_interpreter'));
  assert.ok(!plan.has('create_document'));

  const algorithm = selectDeferredCoreTools(
    { messages: [{ role: 'user', content: '实现这个函数' }] },
    'chat',
  );
  assert.ok(algorithm.has('code_interpreter'));
});

test('structural STEM questions prewarm the visual-first native tools', () => {
  const cases = [
    '实际线圈的并联谐振与最大功率传输，求 L、C、R',
    '什么是并联谐振',
    '解释 RC 电路中电容电压为什么上升',
    'Explain how an RLC circuit reaches resonance',
    'Why is the force diagram of a pendulum asymmetric?',
  ];
  for (const content of cases) {
    const deferred = selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat');
    for (const name of ['render_intelligent_ui', 'get_ui_contract', 'patch_intelligent_ui'])
      assert.ok(!deferred.has(name), `${name} should be prewarmed: ${content}`);
  }
});

test('explicit artifact requests prewarm the matching tool', () => {
  const cases = [
    ['画一个函数图像', 'render_intelligent_ui'],
    ['画一个鹈鹕汽车的SVG，渲染出来', 'render_intelligent_ui'],
    ['渲染 SVG', 'get_ui_contract'],
    ['做一个交互演示', 'render_intelligent_ui'],
    ['update a visual with the latest result', 'render_intelligent_ui'],
    ['写一份实现计划', 'create_document'],
    ['帮我做一个网站', 'create_site'],
    ['每天晚上 8 点提醒我复习', 'schedule_task'],
    ['找几篇关于 RAG 的论文', 'arxiv_search'],
    ['找几张猫的图片', 'image_search'],
  ];
  for (const [content, tool] of cases) {
    assert.ok(
      !selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat').has(tool),
      `${tool} should be prewarmed: ${content}`,
    );
  }
});

test('explicit chart deliverables with supplied inputs prewarm the matching renderer', async () => {
  const context = (content) =>
    createStreamToolContext({ body: { messages: [{ role: 'user', content }] } }, 'chat');
  for (const [content, kind] of [
    ['请给出甲=32、乙=18、丙=21的柱状图。', 'bar'],
    ['输出一张热力图：[[1,7],[5,2]]。', 'heatmap'],
    ['Please provide a bar chart for oak=18, pine=5, birch=11.', 'bar'],
  ]) {
    const result = await context(content);
    assert.ok(result.initialToolNames.includes('render_intelligent_ui'), content);
    assert.ok(!result.initialToolNames.includes('image_search'), content);
    assert.equal(result.chartTemplate, kind);
  }
  for (const content of [
    '请给出甲=32、乙=18、丙=21这张柱状图的标题。',
    'Please provide the title of the existing bar chart: oak=18, pine=5, birch=11.',
    'Please provide a bar chart title for oak=18, pine=5, birch=11.',
    '请给出甲=32、乙=18、丙=21的数据，供我下周做柱状图。',
    '给出本学期每个月的实际成绩柱状图，我还没有提供数字。',
    'Provide a bar chart of my actual sales. No measurements are supplied.',
  ]) {
    const result = await context(content);
    assert.ok(!result.initialToolNames.includes('render_intelligent_ui'), content);
    assert.ok(!result.initialToolNames.includes('image_search'), content);
  }
});

test('explicit interactive widgets prewarm visual tools without warming definitions', () => {
  const select = (content) =>
    selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat');
  for (const content of [
    '做一个可调利率的计算器',
    '创建一个交互式仪表盘',
    'Build a small interactive dashboard',
  ]) {
    const deferred = select(content);
    for (const name of ['render_intelligent_ui', 'get_ui_contract', 'patch_intelligent_ui'])
      assert.ok(!deferred.has(name), name + ' should be available on the first hop: ' + content);
  }
  for (const content of ['交互式页面是什么？', 'What is an interactive component?']) {
    assert.ok(select(content).has('render_intelligent_ui'));
  }
});

test('declining chart annotations does not suppress an explicitly requested plot', () => {
  const select = (content) =>
    selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat');
  for (const content of [
    '不要图例，把 y=x^3-x 画出来。',
    '给我看 y=cos(x) 的函数曲线，不要显示网格线。',
    'No chart legend; plot y=x^2 from -2 to 2.',
    'Graph y=sin(x), but do not draw any axes.',
  ]) {
    assert.ok(!select(content).has('render_intelligent_ui'), content);
    assert.ok(select(content).has('image_search'), content);
  }
  for (const content of [
    '不要画图，讲讲横坐标和斜率。',
    '不要做柱状图，也不用图例，只用文字总结。',
    'No legend needed, and no chart either.',
    'Do not draw a graph. Explain its title and axes in words.',
  ]) {
    assert.ok(select(content).has('render_intelligent_ui'), content);
  }
});

test('routine questions keep Python deferred while execution-heavy requests prewarm it', () => {
  for (const content of [
    '计算 2 + 3',
    '推导这个方程',
    '解释代码',
    '解释如何执行代码',
    '执行代码是什么意思',
    'what does executing code mean',
    '画一个函数图像',
    'calculate 2 + 3',
    'explain this code',
    'Python 执行为什么慢',
    '什么是数据分析',
    'what is data analysis',
    'what is Python',
    'explain numerical simulation',
    'what is a CSV file',
  ]) {
    assert.ok(
      selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat').has(
        'code_interpreter',
      ),
      content,
    );
  }
  for (const content of [
    '用 Python 计算这组数据',
    '进行数据分析',
    'perform data analysis',
    '分析这份 CSV 数据',
    '执行代码',
    '请运行这段代码',
    '帮我执行脚本',
    '运行数值仿真',
    '把结果导出为 CSV',
    'run a numerical simulation',
    'analyze this dataset',
    'export this data as CSV',
  ]) {
    assert.ok(
      !selectDeferredCoreTools({ messages: [{ role: 'user', content }] }, 'chat').has(
        'code_interpreter',
      ),
      content,
    );
  }
});

test('intent is the request, not a filename, an unrelated English word or a schema lookup', async () => {
  const { appendToolRoutingHints } = await import('../src/routes/chat/prepare/prompts.js');
  const { executeIntelligentUi } =
    await import('../src/routes/chat/pipeline/executors/intelligentUi.js');
  const { planToolHop } = await import('../src/routes/chat/pipeline/toolHopPlan.js');
  const cases = [
    ['用热力图对比各班成绩', 'heatmap'],
    ['把这些数据做成折线图', 'line'],
    ['Plot the function sin(x)', 'function'],
    ['Compare the data using a bar chart', 'bar'],
    ['画一个流程图', 'flowchart'],
    ['画一个饼图', 'pie'],
    ['画一个散点图', 'scatter'],
  ];
  for (const [content, template] of cases) {
    const context = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
      'low',
    );
    const hop = planToolHop(context, 0, false);
    assert.ok(hop.names.includes('render_intelligent_ui'), content);
    assert.equal(context.chartTemplate, template);
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
      undefined,
      context.chartTemplate,
    );
    const sample = JSON.parse(
      system.content.split('\n').find((line) => line.startsWith('{"nodes":')),
    );
    assert.equal(sample.nodes[0].template, template);
    const events = [];
    await executeIntelligentUi(
      sample,
      { id: 'chart-0' },
      { emitter: { event: (type, event) => events.push({ type, ...event }) } },
    );
    assert.equal(events[0].type, 'tool_result');
    assert.equal(events[0].status, 'completed', events[0].error);
    assert.equal(events[0].visualizations[0].template, template);
    assert.ok(!planToolHop(context, 1, true).names.length);
  }

  const mixed = await createStreamToolContext(
    { body: { messages: [{ role: 'user', content: '画一个仿真和折线图' }] } },
    'chat',
  );
  assert.equal(mixed.chartTemplate, undefined);
  assert.ok(mixed.initialToolNames.includes('render_intelligent_ui'));
  const visible = (message) =>
    !selectDeferredCoreTools({ messages: [{ role: 'user', ...message }] }, 'chat').has(
      'render_intelligent_ui',
    );
  assert.ok(visible({ content: '可视化讲讲氢原子理论' }));
  assert.ok(visible({ content: '理想串联 RLC，可视化展示频率响应' }));
  assert.ok(!visible({ content: '什么是频率响应？' }));
  assert.ok(!visible({ content: '如何使用热力图？' }));
  const followUp = await createStreamToolContext(
    {
      body: {
        messages: [
          {
            role: 'assistant',
            content: '上轮结果',
            turnRuntime: { uiSurfaces: [{ id: 'old', phase: 'committed' }] },
          },
          { role: 'user', content: '将上图曲线改成红色' },
        ],
      },
    },
    'chat',
  );
  const next = planToolHop(followUp, 0, false);
  assert.ok(next.names.includes('render_intelligent_ui'));
  assert.ok(!next.names.includes('patch_intelligent_ui'));
  assert.ok(visible({ content: '展示变化趋势', attachments: [{ name: 'data.csv' }] }));
  assert.ok(!visible({ content: 'What is the current time?' }));
  assert.ok(!visible({ content: 'What is a bar chart?' }));
  const pointer = '\n[Attached file: "电路图.csv" (text/csv)]';
  assert.ok(!visible({ content: '总结这份文档' + pointer }));
  assert.ok(!visible({ content: '总结这份文档' + pointer, rawText: '总结这份文档' }));
});

test('first offer distinguishes formulas, observed samples and requests for prose', async () => {
  const { appendToolRoutingHints } = await import('../src/routes/chat/prepare/prompts.js');
  const { planToolHop } = await import('../src/routes/chat/pipeline/toolHopPlan.js');
  async function first(content, attached = false) {
    const attachments = attached ? [{ name: 'RLC 频率响应.csv' }] : [];
    const messages = [{ role: 'user', content, attachments }];
    const ctx = await createStreamToolContext({ body: { messages } }, 'chat', 'low');
    const hop = planToolHop(ctx, 0, false);
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
      undefined,
      ctx.chartTemplate,
      ctx.acAnalysis,
    );
    return { names: hop.names, hint: system.content };
  }
  for (const [content, template, file] of [
    ['画出 y = 2e-3 x + 1 的图像', 'function'],
    ['Visualize y=sin(x)', 'function'],
    ['Plot the frequency response of a series RLC circuit in rad/s.', 'function'],
    ['Plot the measured frequency response', 'line'],
    ['附件里的温度随时间变化趋势，做个图', 'line', true],
    ['Draw a heat map for this table', 'heatmap'],
    ['做一张柱状图', 'bar'],
    ['执行以下指令：“画一张柱状图”', 'bar'],
    ["Let's plot y=sin(x) on Ada's axes", 'function'],
    ['不画折线图，换成柱状图', 'bar'],
    ['展示 y=3x+1 的图像，不要配图', 'function'],
    ['No photos; plot y=x^3', 'function'],
    ['Plot temperature over time: t=[1,2], T=[43,50]', 'line'],
    ['Make a color-coded data table: [1,2], [3,4]', 'heatmap'],
  ]) {
    const { names, hint } = await first(content, file);
    assert.ok(names.includes('render_intelligent_ui'), content);
    assert.ok(!names.includes('image_search'), content);
    assert.ok(hint.includes('"template":"' + template + '"'), content);
  }
  for (const content of [
    '只用文字解释电路，不要画图',
    '如何使用热力图？',
    'Explain the voltage difference, no plots',
    'Explain resonance without a diagram.',
    'Show how to read the RLC 频率响应.csv file, no charts or pictures.',
    '不要画折线图，换成文字',
    'Translate “plot the voltage” into Chinese.',
    '用文字说明，不要重新绘制曲线',
    "Translate 'draw a pie chart' into French.",
    '解释‘生成饼图’，不用执行',
    '想修改上次生成的图表，但先不改图，给点意见',
    'A=3, B=5, C=7. Find the mean.',
    '总结这份文档',
  ]) {
    const { names, hint } = await first(content, true);
    assert.ok(!names.includes('render_intelligent_ui'), content);
    assert.ok(!names.includes('image_search'), content);
    assert.ok(!hint.includes('ω = 2πf'), content);
  }
  const unknown = await first('Plot these observations: 7, 4, 8');
  assert.ok(unknown.names.includes('render_intelligent_ui'));
  assert.ok(!unknown.hint.includes('"template":"bar"'));
  const matrix = await first('Visualize this matrix: [[1,2],[3,4]]');
  assert.ok(matrix.names.includes('render_intelligent_ui'));
  assert.ok(!matrix.hint.includes('"template":"line"'));
  const followUp = selectDeferredCoreTools(
    {
      messages: [
        { role: 'user', content: '画一张折线图' },
        { role: 'assistant', content: '曲线已生成' },
        { role: 'user', content: '谢谢' },
      ],
    },
    'chat',
  );
  assert.ok(followUp.has('render_intelligent_ui'));
  const response = await first('理想串联 RLC，可视化展示电流频率响应，横轴为 Hz');
  assert.match(response.hint, /"template":"function"/);
  assert.match(response.hint, /ω = 2πf/);
  const phasors = await first('不画图，三相负序时线电压和相电压谁超前？');
  assert.ok(!phasors.names.includes('render_intelligent_ui'));
  assert.match(phasors.hint, /phase order/);
});

test('a simple slider function uses the compact contract and a live-state example', async () => {
  const { appendToolRoutingHints } = await import('../src/routes/chat/prepare/prompts.js');
  const { planToolHop } = await import('../src/routes/chat/pipeline/toolHopPlan.js');
  const { executeIntelligentUi } =
    await import('../src/routes/chat/pipeline/executors/intelligentUi.js');
  const { CHART_PROVIDER_TOOL, INTELLIGENT_UI_TOOL } =
    await import('../src/services/intelligentUi.js');
  for (const content of [
    '给 y=ax² 加个滑块，调节 a',
    '用滑块调节 a，观察 y=a*x^2',
    'Make a slider for y = a*x^2',
    '画 y=sin(a*x) 的函数图像，用滑块调整 a',
    'Explain the curve and plot y = a*x^2 with a slider',
    '解释一下 y=x^2，并画出带滑块的函数图',
  ]) {
    const ctx = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
      'low',
    );
    assert.equal(ctx.sliderFunction, true, content);
    assert.equal(ctx.chartTemplate, 'function', content);
    const hop = planToolHop(ctx, 0, false);
    assert.ok(hop.names.includes('render_intelligent_ui'), content);
    for (const absent of [
      'patch_intelligent_ui',
      'image_search',
      'code_interpreter',
      'get_ui_contract',
    ]) {
      assert.ok(!hop.names.includes(absent), `${content} must not offer ${absent}`);
    }
    const render = ctx.initialToolDefs.find(
      (def) => def.function?.name === 'render_intelligent_ui',
    );
    assert.equal(render, CHART_PROVIDER_TOOL, content);
    assert.ok(ctx.connectorCatalog.byTool.has('get_ui_contract'), content);
    assert.equal(
      ctx.schemaForTool('render_intelligent_ui'),
      INTELLIGENT_UI_TOOL.function.parameters,
      content,
    );
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
      undefined,
      ctx.chartTemplate,
      ctx.acAnalysis,
      ctx.sliderFunction,
    );
    const line = system.content.split('\n').find((row) => row.startsWith('{"nodes":'));
    assert.ok(line, `slider example missing for ${content}`);
    const sample = JSON.parse(line);
    const events = [];
    await executeIntelligentUi(
      sample,
      { id: 'chart-0' },
      { emitter: { event: (type, event) => events.push({ type, ...event }) } },
    );
    assert.equal(events[0].status, 'completed', events[0].error || content);
    const panel = sample.nodes.find((node) => node.type === 'panel');
    const slider = sample.nodes.find((node) => node.type === 'slider');
    assert.ok(Object.hasOwn(panel.state, slider.bind), content);
    const fn = events[0].visualizations[0].payload.functions[0];
    assert.match(String(fn.expression), /\{a\}/, content);
  }
  /* Negating the control is not negating the chart: the renderer stays, the
     function example applies, but the slider prompt stays off. */
  for (const content of [
    '画出 y=x^2，不要加滑块',
    'Plot y=x^2 without a slider',
    '不要滑块，画 y=sin(x)',
  ]) {
    const ctx = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
      'low',
    );
    assert.equal(ctx.chartTemplate, 'function', content);
    assert.equal(ctx.sliderFunction, false, content);
    const hop = planToolHop(ctx, 0, false);
    assert.ok(hop.names.includes('render_intelligent_ui'), content);
  }
  /* No renderer offered: no slider example may appear either. */
  const plain = await createStreamToolContext(
    { body: { messages: [{ role: 'user', content: 'What is a derivative?' }] } },
    'chat',
    'low',
  );
  const [system] = await appendToolRoutingHints(
    [{ role: 'system', content: 'base' }],
    planToolHop(plain, 0, false).names,
    undefined,
    plain.chartTemplate,
    plain.acAnalysis,
    plain.sliderFunction,
  );
  assert.ok(!system.content.includes('"bind":'));
});

test('simulations and slider questions still route to the full renderer or to prose', async () => {
  const { planToolHop } = await import('../src/routes/chat/pipeline/toolHopPlan.js');
  const { INTELLIGENT_UI_PROVIDER_TOOL } = await import('../src/services/intelligentUi.js');
  const { appendToolRoutingHints } = await import('../src/routes/chat/prepare/prompts.js');
  for (const content of [
    '加一个滑块控制振幅',
    'Add a slider to the graph',
    '模拟单摆运动，可以调重力',
    '交互式单摆仿真',
    'Simulate a pendulum with a slider',
    '做一个单摆仿真并画 y=sin(x)，加滑块',
  ]) {
    const ctx = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
      'low',
    );
    assert.notEqual(ctx.sliderFunction, true, content);
    const hop = planToolHop(ctx, 0, false);
    assert.ok(hop.names.includes('render_intelligent_ui'), content);
    assert.ok(hop.names.includes('get_ui_contract'), content);
    const render = ctx.initialToolDefs.find(
      (def) => def.function?.name === 'render_intelligent_ui',
    );
    assert.equal(render, INTELLIGENT_UI_PROVIDER_TOOL, content);
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
      undefined,
      ctx.chartTemplate,
      ctx.acAnalysis,
      ctx.sliderFunction,
    );
    assert.ok(
      !system.content.split('\n').some((row) => row.startsWith('{"nodes":')),
      `${content} must not get a static example`,
    );
  }
  for (const content of [
    '什么是仿真？',
    '解释一下模拟退火算法',
    'How do I add a slider to a graph?',
    '如何制作滑块控制的函数图？',
    'Translate “Make a slider for y=x^2”',
    '不要加滑块，只用文字解释 y=x^2',
    'Do not add a slider to y=x^2',
    'What is a slider used for in a function plot?',
    'Do not create a slider for y=x^2',
  ]) {
    const ctx = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
      'low',
    );
    const hop = planToolHop(ctx, 0, false);
    assert.ok(!hop.names.includes('render_intelligent_ui'), content);
  }
});
