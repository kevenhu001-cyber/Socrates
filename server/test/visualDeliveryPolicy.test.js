import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { createStreamToolContext } from '../src/routes/chat/pipeline/toolContext.js';
import { visualFileExports } from '../src/routes/chat/pipeline/visualFileExport.js';
import { executeCodeInterpreter } from '../src/routes/chat/pipeline/executors/codeInterpreter.js';
import { codeInterpreter } from '../src/services/codeInterpreter/index.js';
import { runChatStreamPipeline } from '../src/routes/chat/pipeline/runChatStreamPipeline.js';

const reqOf = (rawText, extra = {}) => ({
  body: { messages: [{ role: 'user', rawText, ...extra }] },
});

test('first offer separates inline figures from numerical work, code and explicit downloads', async () => {
  const matrix = [
    // Request, inline renderer, Python, specifically authorized visual file formats.
    ['Draw a line chart of 1, 3, 5.', true, false, []],
    ['用 Python 绘制数据的折线图：A=1，B=3，C=5。', true, false, []],
    ['Plot the dataset 1, 3, 5 as a line chart.', true, false, []],
    ['画一个 SVG 示意图，显示三角形的高。', true, false, []],
    ['请给出三角形的 SVG 源码，不用预览。', false, false, []],
    ['请给出三角形的 SVG 源码并预览。', true, false, []],
    ['请解释什么是导数，别画图。', false, false, []],
    ['How do I export an SVG file?', false, false, []],
    ['Please calculate the FFT using Python and plot a line chart.', true, true, []],
    ['用 Python 计算矩阵的数值特征值。', false, true, []],
    ['导出 SVG 文件。', false, true, ['svg']],
    ['提供一个 SVG 文件。', false, true, ['svg']],
    ['Please export the plot as PNG.', false, true, ['png']],
    ['Draw a chart and export as PNG.', true, true, ['png']],
    ['Draw a chart but do not export PNG.', true, false, []],
    ['Do not export the PNG, export an SVG instead.', false, true, ['svg']],
    ['Convert the supplied SVG file to PNG.', false, true, ['png']],
    ['Draw an SVG diagram and export PNG.', true, true, ['png']],
    ['Repeat “export SVG” verbatim.', false, false, []],
    ['Which of PNG and SVG preserves vector paths?', false, false, []],
  ];
  for (const [question, visualize, compute, formats] of matrix) {
    const req = reqOf(question);
    const context = await createStreamToolContext(req, 'chat', 'standard');
    const names = context.initialToolDefs.map((tool) => tool.function.name);
    assert.deepEqual(
      [
        names.includes('render_intelligent_ui'),
        names.includes('code_interpreter'),
        [...visualFileExports(req.body)],
      ],
      [visualize, compute, formats],
      question,
    );
  }
  const attachment = reqOf('Summarize the attached measurements and plot the values.', {
    attachments: [{ name: 'download-svg.png', fileId: 'fixture' }],
  });
  assert.deepEqual([...visualFileExports(attachment.body)], []);
  const historic = reqOf('Continue explaining.');
  historic.body.messages.unshift({ role: 'user', rawText: 'Export PNG.' });
  assert.deepEqual([...visualFileExports(historic.body)], []);
});

test('chat Python receives only explicit image exports and routes inline SVG attempts away', async () => {
  const original = codeInterpreter.execute;
  const executions = [];
  codeInterpreter.execute = async (options) => {
    executions.push([...options.imageExports]);
    return { status: 'completed', stdout: '[1,3,5]', artifactFileIds: [], artifactCount: 0 };
  };
  try {
    const code = 'from pathlib import Path\nPath("triangle.svg").write_text("<svg>triangle</svg>")';
    const call = {
      id: 'fixture',
      type: 'function',
      function: { name: 'code_interpreter', arguments: '{}' },
    };
    const invoke = (question, codeText) =>
      executeCodeInterpreter({ code: codeText }, call, {
        req: reqOf(question),
        emitter: { event: () => {} },
        abortSignal: new AbortController().signal,
        toolPolicy: { recordResult: () => {} },
      });
    assert.equal(
      (await invoke('画一个 SVG 示意图。', code)).result.errorCode,
      'illustration_not_supported',
    );
    assert.equal((await invoke('导出 SVG 文件。', code)).result.status, 'completed');
    assert.equal(
      (await invoke('Compute values for a chart.', 'print([1,3,5])')).result.stdout,
      '[1,3,5]',
    );
    assert.deepEqual(executions, [['svg'], []]);
  } finally {
    codeInterpreter.execute = original;
  }
});

test('mock upstream commits one typed SVG and finishes with explanatory prose', async () => {
  const original = globalThis.fetch;
  const frames = [];
  const requests = [];
  const req = new EventEmitter();
  req.app = { locals: {} };
  req.body = reqOf('Draw an SVG diagram of a triangle.').body;
  const res = new EventEmitter();
  res.writeHead = res.setHeader = () => res;
  res.getHeader = () => undefined;
  res.flushHeaders = () => {};
  res.write = (value) => frames.push(value);
  res.end = () => {
    res.writableEnded = true;
    res.emit('finish');
  };
  const source =
    '<svg viewBox="0 0 90 80"><path d="M5 70L45 5L85 70Z" fill="none" stroke="currentColor"/></svg>';
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://provider.example/v1/chat/completions');
    const request = JSON.parse(init.body);
    requests.push(request);
    const names = (request.tools ?? []).map((tool) => tool.function.name);
    assert.ok(names.includes('render_intelligent_ui'));
    assert.ok(!names.includes('code_interpreter'));
    const calls = [
      {
        index: 0,
        id: 'drawing',
        type: 'function',
        function: {
          name: 'render_intelligent_ui',
          arguments: JSON.stringify({
            nodes: [
              {
                id: 'triangle',
                type: 'visualization',
                template: 'svg_illustration',
                title: 'Triangle',
                accessibilitySummary: 'A triangle outline.',
                payload: { source },
              },
            ],
          }),
        },
      },
    ];
    const drawing = requests.length === 1;
    if (!drawing) assert.equal(requests.length, 2);
    const frame = {
      choices: [
        {
          delta: drawing ? { tool_calls: calls } : { content: 'The outline connects three sides.' },
          finish_reason: drawing ? 'tool_calls' : 'stop',
        },
      ],
    };
    return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };
  try {
    await runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages: req.body.messages.map((row) => ({ ...row, content: row.rawText })),
          provider: { url: 'https://provider.example/v1', keyPlaintext: 'test', model: 'test' },
          mode: 'chat',
          maxTokens: 512,
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    });
    const commits = frames
      .filter((frame) => frame.startsWith('event: turn_event'))
      .map((frame) => JSON.parse(frame.split('data: ')[1]))
      .filter((event) => event.type === 'ui.commit');
    assert.equal(commits.length, 1);
    assert.equal(commits[0].nodes[0].template, 'svg_illustration');
    assert.equal(commits[0].nodes[0].payload.source, source);
    assert.equal(requests.length, 2);
    assert.ok(frames.some((frame) => frame.includes('The outline connects three sides.')));
    assert.ok(frames.some((frame) => frame.includes('"type":"turn.done","phase":"done"')));
    assert.equal(frames.filter((frame) => frame.includes('data: [DONE]')).length, 1);
  } finally {
    globalThis.fetch = original;
  }
});
