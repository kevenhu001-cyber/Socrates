import assert from 'node:assert/strict';
import test from 'node:test';
import { calculatorStep, initialCalculatorState } from '@socrates/core';
import { programIssues } from '../src/react/intelligent-ui/openui/validateProgram.ts';
const press = (...keys) => keys.reduce(calculatorStep, initialCalculatorState);
test('calculator computes arithmetic, decimals, chained operators and repeated equals', () => {
  for (const [keys, result] of [
    [['2', '+', '3', '='], '5'],
    [['9', '-', '4', '='], '5'],
    [['6', '*', '7', '='], '42'],
    [['8', '/', '2', '='], '4'],
    [['0', '.', '1', '+', '0', '.', '2', '='], '0.3'],
    [['2', '+', '3', '*', '4', '='], '20'],
    [['2', '+', '3', '=', '='], '8'],
    [['9', '+', '-', '4', '='], '5'],
    [['9', 'Backspace', '7'], '7'],
    [['8', '±', '/', '2', '='], '-4'],
    [['1', '.', '.', '5'], '1.5'],
  ])
    assert.equal(press(...keys).display, result, keys.join(' '));
});
test('calculator handles zero division, recovery and clear', () => {
  const error = press('8', '/', '0', '=');
  assert.equal(error.display, 'Error');
  assert.equal(calculatorStep(error, '2').display, '2');
  assert.deepEqual(calculatorStep(press('2', '+'), 'C'), initialCalculatorState);
});
test('program validation rejects decorative buttons, missing state and unbound inputs', () => {
  for (const source of [
    'not a program',
    'root = Col([Button("=")])',
    'root = Col([Input(2,"A")])',
    'root = Col([Text($missing)])',
    'root = Col([missing])',
    'root = Col([Unknown("x")])',
    'root = Col([Text("unfinished")',
  ])
    assert.ok(programIssues(source).length, source);
  assert.deepEqual(programIssues('root = Col([Calculator("计算器")])'), []);
  assert.deepEqual(
    programIssues(
      'root = Col([Input($a,"A","number"), Text($a * 2), Button("Reset", @Reset($a))])\n$a = 2',
    ),
    [],
  );
});
test('native visual payloads can read the same state as OpenUI controls', () => {
  assert.deepEqual(
    programIssues(
      'root = Col([Slider($n, 1, 8), Visualization("bar", "Value", {categories:["A"],series:[{data:[$n]}]}, "Value of n")])\n$n = 2',
    ),
    [],
  );
});

test('dataflow validation rejects disconnected inputs and writes across arbitrary tools', () => {
  const failures = [
    'root = Col([Input($query,"Search"), Text("Static results")])\n$query = ""',
    'root = Col([Select($status,["open","done"],"Status"), Table([{key:"name",label:"Name"}],[{name:"Always the same"}])])\n$status = "open"',
    'root = Col([Button("Update",@Set($unused, 3)),Text("No result")])\n$unused = 0',
    'root = Col([Button("Update",@Set("count", 3)),Text($count)])\n$count = 0',
    'root = Col([Button("Update",Action([]))])',
    'root = Col([Form([Input($email,"Email")]), Button("Send",@ToAssistant("Continue"))])\n$email = ""',
  ];
  for (const source of failures) assert.ok(programIssues(source).length, source);
});

test('dataflow follows action dependencies and scoped form submission', () => {
  const valid = [
    'root = Col([Input($amount,"Amount","number"), Button("Calculate",@Set($result,$amount * 2)), Text($result)])\n$amount = 2\n$result = 0',
    'root = Col([Form([Input($email,"Email"),Button("Send",@ToAssistant("Use my email"))])])\n$email = ""',
    'root = Col([Input($task,"Task"),Button("Add",Action([@Set($tasks,@Append($tasks,$task)),@Set($task,"")])),Text(@Join($tasks,", "))])\n$task = ""\n$tasks = ["Read"]',
    'root = Col([Select($status,["open","done"],"Status"),Table([{key:"name",label:"Name"}],@Filter($rows,"status","==",$status))])\n$status = "open"\n$rows = [{name:"Read",status:"open"}]',
  ];
  for (const source of valid) assert.deepEqual(programIssues(source), [], source);
});

test('the Visualization component tells the model its argument shape', async () => {
  const { library } = await import('../src/react/intelligent-ui/openui/library.ts');
  const description = library.toJSONSchema()['$defs'].Visualization.description;
  assert.match(
    description,
    /arguments are the template name, a short title, the template payload and an accessibility summary/,
  );
  assert.match(description, /Never pass a versioned visualization envelope/);
  assert.doesNotMatch(description, /using its exact template\/payload contract/);
});

test('runtime diagnostics identify invalid calculations in arbitrary nested state', async () => {
  const { openUiStateIssue } = await import('@socrates/core');
  assert.equal(openUiStateIssue({ result: 4, rows: [{ amount: 3 }] }), null);
  assert.match(openUiStateIssue({ result: Infinity }), /finite number/);
  assert.match(openUiStateIssue({ rows: [{ amount: NaN }] }), /rows.0.amount/);
});

test('arithmetic diagnostics catch invalid operations while respecting guards and disabled actions', async () => {
  const { runtimeProgramIssues } =
    await import('../src/react/intelligent-ui/openui/validateProgram.ts');
  const source = 'root = Col([Input($n,"N","number"),Text(10 / $n)])\n$n = 2';
  assert.deepEqual(runtimeProgramIssues(source, { $n: 2 }), []);
  assert.match(runtimeProgramIssues(source, { $n: 0 }).join(), /zero/);
  const invalidDefault = source.replace('$n = 2', '$n = 0');
  assert.deepEqual(programIssues(invalidDefault), []);
  assert.match(runtimeProgramIssues(invalidDefault, {}).join(), /zero/);
  assert.deepEqual(runtimeProgramIssues(invalidDefault, { $n: 2 }), []);
  assert.deepEqual(
    programIssues(
      'root = Col([Input($n,"N","number"),Text($n == 0 ? "Enter a nonzero number" : 10 / $n)])\n$n = 0',
    ),
    [],
  );
  assert.deepEqual(
    programIssues(
      'root = Col([Input($n,"N","number"),Button("Go",@Set($r,10 / $n),null,null,null,null,$n == 0),Text($r)])\n$n = 0\n$r = 0',
    ),
    [],
  );
});

test('chart tooltip is positioned by measured dimensions rather than a fixed estimate', async () => {
  const { chartTooltipPosition } = await import('../src/react/intelligent-ui/openui/chart.tsx');
  for (const x of [0, 5, 160, 320]) {
    const point = chartTooltipPosition(x, 100, 320, 180, 240, 110);
    assert.ok(point.left >= 0 && point.left + 240 <= 320);
    assert.ok(point.top >= 0 && point.top + 110 <= 180);
  }
  assert.deepEqual(chartTooltipPosition(150, 10, 320, 180, 100, 40), { left: 100, top: 10 });
  assert.deepEqual(chartTooltipPosition(5, 40, 100, 60, 100, 70), { left: 0, top: 0 });
});

test('generated chart and table expose keyboard data feedback and settled empty states', async () => {
  const { JSDOM } = await import('jsdom');
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Renderer } = await import('@openuidev/react-lang');
  const { library } = await import('../src/react/intelligent-ui/openui/library.ts');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://local.test/' });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { get: () => 320 });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', { get: () => 160 });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', { get: () => 80 });
  const root = createRoot(document.getElementById('root'));
  const render = (response) =>
    root.render(
      React.createElement(Renderer, {
        response,
        library,
        isStreaming: false,
        publishObservability: false,
      }),
    );
  try {
    await act(() =>
      render(
        'root = Col([Chart("bar", [{name:"A",value:2},{name:"B",value:3}], "name", ["value"])])',
      ),
    );
    const svg = document.querySelector('.iui-chart svg');
    assert.equal(svg.getAttribute('tabindex'), '0');
    const press = (key) =>
      act(() =>
        svg.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        ),
      );
    await press('End');
    assert.match(document.querySelector('.iui-chart-tooltip').textContent, /B.*3/);
    assert.match(document.querySelector('.iui-chart [role=status]').textContent, /B, value: 3/);
    await press('ArrowLeft');
    assert.match(document.querySelector('.iui-chart-tooltip').textContent, /A.*2/);
    await press('Escape');
    assert.equal(document.querySelector('.iui-chart-tooltip'), null);
    await act(() =>
      render(
        'root = Col([Chart("bar", [], "name", ["value"]), Table([{key:"a",label:"Name"}], [], "Results", true)])',
      ),
    );
    assert.ok(document.querySelector('.iui-chart-empty'));
    assert.equal(document.querySelector('.iui-chart-pending'), null);
    assert.ok(document.querySelector('.iui-table-empty'));
    await act(() =>
      render(
        'root = Col([Table([{key:"a",label:"Name"},{key:"b",label:"Value"}],[{a:"One",b:12},{a:"Two",b:2},{a:"Three"}],"Results",true)])',
      ),
    );
    const headers = [...document.querySelectorAll('.iui-table th')];
    assert.equal(headers[0].getAttribute('data-numeric'), null);
    assert.equal(headers[1].getAttribute('data-numeric'), 'true');
    const button = headers[1].querySelector('button');
    button.focus();
    await act(() => button.click());
    assert.equal(headers[1].getAttribute('aria-sort'), 'ascending');
    assert.deepEqual(
      [...document.querySelectorAll('.iui-table tbody td:first-child')].map((x) => x.textContent),
      ['Two', 'One', 'Three'],
    );
    assert.equal(document.activeElement, button);
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
});
