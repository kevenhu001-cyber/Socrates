import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { rankMemoryTexts, memoryQuery } from '../src/services/embeddings/memoryRanker.js';
import { promptCacheFields, cacheProvider } from '../src/services/core/llm/cachePolicy.js';
import {
  requestBodyVariants,
  nextCompatibilityVariant,
} from '../src/services/core/llm/protocol.js';
import { createStreamToolContext } from '../src/routes/chat/pipeline/toolContext.js';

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

test('every enabled native core tool is attached on the first hop', async () => {
  const ctx = await createStreamToolContext(
    { body: { messages: [{ role: 'user', content: '你好' }] } },
    'chat',
  );
  for (const name of [
    'web_search',
    'web_fetch',
    'read_attachment',
    'save_memory',
    'render_intelligent_ui',
    'get_ui_contract',
    'patch_intelligent_ui',
    'cite_sources',
    'code_interpreter',
    'image_search',
    'create_document',
    'create_site',
    'schedule_task',
    'start_deep_research',
    'arxiv_search',
  ]) {
    assert.ok(ctx.initialToolNames.includes(name), name);
  }
  assert.equal(ctx.connectorCatalog.byTool.size, 0);
});

test('the requested reasoning effort reaches the stream tool context without error', async () => {
  /* There is no effort-scaled budget anymore — the policy carries no call
     volume limits — but the context builder still accepts the effort
     argument, so every tier constructs cleanly. */
  const request = {
    body: { messages: [{ role: 'user', content: '2 + 2 是多少？' }] },
  };
  for (const effort of ['low', 'medium', undefined]) {
    const ctx = await createStreamToolContext(request, 'chat', effort);
    assert.ok(ctx.toolPolicy, `effort ${effort}`);
    assert.equal(typeof ctx.toolPolicy.registerCall, 'function');
  }
});

test('core tools stay attached regardless of prompt intent', async () => {
  for (const content of [
    '解释一下贝叶斯定理',
    '执行代码是什么意思',
    '写一个项目计划',
    '帮我做一个网站',
    '每天晚上 8 点提醒我复习',
    '找几篇关于 RAG 的论文',
    '找几张猫的图片',
    '画一个交互演示',
  ]) {
    const ctx = await createStreamToolContext(
      { body: { messages: [{ role: 'user', content }] } },
      'chat',
    );
    for (const name of [
      'render_intelligent_ui',
      'image_search',
      'code_interpreter',
      'create_document',
      'create_site',
      'schedule_task',
      'arxiv_search',
    ]) {
      assert.ok(ctx.initialToolNames.includes(name), `${name}: ${content}`);
    }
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
    assert.ok(result.initialToolNames.includes('image_search'), content);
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
    assert.equal(result.chartTemplate, undefined, content);
  }
});

test('the visual schema is compact by default and full for simulations', async () => {
  const { CHART_PROVIDER_TOOL, INTELLIGENT_UI_PROVIDER_TOOL } =
    await import('../src/services/intelligentUi.js');
  const plain = await createStreamToolContext(
    { body: { messages: [{ role: 'user', content: 'What is a derivative?' }] } },
    'chat',
  );
  assert.equal(
    plain.initialToolDefs.find((def) => def.function?.name === 'render_intelligent_ui'),
    CHART_PROVIDER_TOOL,
  );
  const simulation = await createStreamToolContext(
    { body: { messages: [{ role: 'user', content: '模拟一个单摆运动' }] } },
    'chat',
  );
  assert.equal(
    simulation.initialToolDefs.find((def) => def.function?.name === 'render_intelligent_ui'),
    INTELLIGENT_UI_PROVIDER_TOOL,
  );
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
    assert.ok(names.includes('render_intelligent_ui'), content);
    assert.ok(!hint.includes('"nodes":[{"type":"visualization"'), content);
    assert.ok(!hint.includes('ω = 2πf'), content);
  }
  const unknown = await first('Plot these observations: 7, 4, 8');
  assert.ok(unknown.names.includes('render_intelligent_ui'));
  assert.ok(!unknown.hint.includes('"template":"bar"'));
  const matrix = await first('Visualize this matrix: [[1,2],[3,4]]');
  assert.ok(matrix.names.includes('render_intelligent_ui'));
  assert.ok(!matrix.hint.includes('"template":"line"'));
  const response = await first('理想串联 RLC，可视化展示电流频率响应，横轴为 Hz');
  assert.match(response.hint, /"template":"function"/);
  assert.match(response.hint, /ω = 2πf/);
  const phasors = await first('不画图，三相负序时线电压和相电压谁超前？');
  assert.ok(phasors.names.includes('render_intelligent_ui'));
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
    assert.ok(!hop.names.includes('patch_intelligent_ui'), content);
    const render = ctx.initialToolDefs.find(
      (def) => def.function?.name === 'render_intelligent_ui',
    );
    assert.equal(render, CHART_PROVIDER_TOOL, content);
    assert.equal(
      ctx.schemaForTool('render_intelligent_ui'),
      INTELLIGENT_UI_TOOL.function.parameters,
      content,
    );
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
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
    assert.ok(hop.names.includes('render_intelligent_ui'), content);
    const [system] = await appendToolRoutingHints(
      [{ role: 'system', content: 'base' }],
      hop.names,
      ctx.chartTemplate,
      ctx.acAnalysis,
      ctx.sliderFunction,
    );
    assert.ok(
      !system.content.split('\n').some((row) => row.startsWith('{"nodes":')),
      `${content} must not get a static example`,
    );
  }
});
