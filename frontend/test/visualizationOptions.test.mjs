import test from 'node:test';
import assert from 'node:assert/strict';
import { optionForChart } from '../src/render/visualizationOptions.ts';

const colors = {
  text: '#222',
  muted: '#777',
  line: '#ccc',
  grid: '#eee',
  surface: '#fff',
  primary: '#36c',
  secondary: '#198',
  comparison: '#86c',
  highlight: '#d83',
  baseline: '#888',
};

test('heatmap gets matrix axes, flattened cells and a valid color scale', () => {
  const option = optionForChart(
    {
      template: 'heatmap',
      accessibilitySummary: 'Two days split by time',
      payload: {
        xCategories: ['Mon', 'Tue'],
        yCategories: ['AM', 'PM'],
        values: [
          [2, 4],
          [3, 1],
        ],
      },
    },
    colors,
  );

  assert.deepEqual(option.xAxis.data, ['Mon', 'Tue']);
  assert.deepEqual(option.yAxis.data, ['AM', 'PM']);
  assert.equal(option.yAxis.inverse, true);
  assert.deepEqual(
    option.series[0].data.map((cell) => cell.value),
    [
      [0, 0, 2],
      [1, 0, 4],
      [0, 1, 3],
      [1, 1, 1],
    ],
  );
  /* Labels follow the cell fill, not the page theme: white only on the
     deep end of the ramp, ink everywhere else. */
  assert.deepEqual(
    option.series[0].data.map((cell) => cell.label.color),
    ['#1c2637', '#ffffff', '#ffffff', '#1c2637'],
  );
  assert.equal(option.visualMap.min, 1);
  assert.equal(option.visualMap.max, 4);
});

test('radar data becomes named radar values with a range for every indicator', () => {
  const option = optionForChart(
    {
      template: 'radar',
      accessibilitySummary: 'Two profiles',
      payload: {
        indicators: [{ name: 'Speed', max: 10 }, { name: 'Power' }, { name: 'Focus' }],
        series: [
          { name: 'A', data: [8, 6, 9] },
          { name: 'B', data: [5, 9, 4] },
        ],
      },
    },
    colors,
  );

  assert.deepEqual(
    option.radar.indicator.map(({ name }) => name),
    ['Speed', 'Power', 'Focus'],
  );
  assert.ok(
    option.radar.indicator.every(
      ({ min, max }) => Number.isFinite(min) && Number.isFinite(max) && min < max,
    ),
  );
  assert.deepEqual(option.series[0].data[0], {
    name: 'A',
    value: [8, 6, 9],
    itemStyle: { color: colors.primary },
    lineStyle: { width: 2 },
    areaStyle: { opacity: 0.12 },
  });
});

test('scatter accepts both tuple and object points as numeric coordinates', () => {
  const option = optionForChart(
    {
      template: 'scatter',
      accessibilitySummary: 'Three observations',
      payload: {
        xLabel: '<x>',
        yLabel: 'y',
        series: [{ name: 'Samples', data: [[1, 2], { x: 3, y: 4 }] }],
      },
    },
    colors,
  );

  assert.equal(option.xAxis.type, 'value');
  assert.deepEqual(option.series[0].data, [
    [1, 2],
    [3, 4],
  ]);
  assert.match(
    option.tooltip.formatter({ seriesName: '<script>', value: [1, 2] }),
    /&lt;script&gt;/,
  );
  assert.doesNotMatch(
    option.tooltip.formatter({ seriesName: '<script>', value: [1, 2] }),
    /<script>/,
  );
});

test('category charts without labels synthesize readable ordinal categories', () => {
  const option = optionForChart(
    {
      template: 'bar',
      accessibilitySummary: 'Three values',
      payload: { series: [{ data: [4, 2, 7] }] },
    },
    colors,
  );

  assert.deepEqual(option.xAxis.data, ['1', '2', '3']);
  assert.equal(option.series[0].type, 'bar');
});

test('combo charts mix renderers and stacked bars share a stack', () => {
  const payload = {
    categories: ['Week 1', 'Week 2'],
    series: [
      { kind: 'bar', data: [7, 9] },
      { kind: 'line', data: [6, 8] },
      { kind: 'area', data: [5, 7] },
    ],
  };
  const combo = optionForChart({ template: 'combo', payload }, colors);
  assert.deepEqual(
    combo.series.map(({ type }) => type),
    ['bar', 'line', 'line'],
  );
  assert.ok(combo.series[2].areaStyle);
  assert.equal(combo.series[1].areaStyle, undefined);
  const stacked = optionForChart({ template: 'stacked_bar', payload }, colors);
  assert.ok(stacked.series.every(({ stack, type }) => type === 'bar' && stack === 'total'));
});

test('funnel stages keep input order and donut charts draw a ring', () => {
  const payload = {
    categories: ['Start', 'Middle', 'End'],
    series: [{ data: [4, 8, 0] }],
  };
  const funnel = optionForChart({ template: 'funnel', payload }, colors).series[0];
  assert.equal(funnel.type, 'funnel');
  assert.equal(funnel.sort, 'none');
  assert.deepEqual(
    funnel.data.map(({ name, value }) => [name, value]),
    [
      ['Start', 4],
      ['Middle', 8],
      ['End', 0],
    ],
  );
  const donut = optionForChart({ template: 'donut', payload }, colors).series[0];
  assert.ok(Array.isArray(donut.radius));
});

test('function chart surfaces invalid expressions to the repair affordance', () => {
  assert.throws(
    () =>
      optionForChart(
        {
          template: 'function',
          accessibilitySummary: 'Invalid',
          payload: { functions: [{ expression: 'window.alert(1)' }] },
        },
        colors,
      ),
    /Unsupported|Expected/,
  );
});

test('function charts fit positive domains without inventing logarithm annotations', () => {
  const option = optionForChart(
    {
      template: 'function',
      payload: { functions: [{ expression: 'ln(x) + 2', domain: [2, 10] }] },
    },
    colors,
  );
  assert.ok(option.xAxis.min > 0 && option.xAxis.min <= 2);
  assert.ok(option.xAxis.max >= 10);
  assert.equal(option.series[0].markPoint, undefined);
  assert.equal(option.series[0].markLine, undefined);
});

test('scatter axis names sit centred along their axes so a narrow card does not clip them', () => {
  const option = optionForChart(
    {
      template: 'scatter',
      accessibilitySummary: 'Hours and score',
      payload: {
        xLabel: '小时',
        yLabel: '分数',
        series: [
          {
            name: '样本',
            data: [
              [1, 60],
              [2, 70],
            ],
          },
        ],
      },
    },
    colors,
  );
  assert.equal(option.xAxis.nameLocation, 'middle');
  assert.equal(option.yAxis.nameLocation, 'middle');
  assert.ok(option.xAxis.nameGap < option.grid.bottom);
  assert.ok(option.yAxis.nameGap < option.grid.left);
});

test('heatmap gaps do not become zero measurements or distort the color scale', () => {
  const option = optionForChart(
    {
      template: 'heatmap',
      payload: {
        xCategories: ['A', 'B'],
        yCategories: ['Row'],
        values: [[null, 50]],
      },
    },
    colors,
  );
  assert.equal(option.visualMap.min, 50);
  assert.equal(option.visualMap.max, 51);
  assert.deepEqual(
    option.series[0].data.map((cell) => cell.value),
    [[1, 0, 50]],
  );
  assert.throws(
    () =>
      optionForChart(
        {
          template: 'heatmap',
          payload: {
            xCategories: ['A'],
            yCategories: ['Row'],
            values: [[null]],
          },
        },
        colors,
      ),
    /at least one finite/,
  );
});
