import type { DemonstrationObject, DemonstrationProgram } from '@socrates/core/demonstration';

// A six-slit Fraunhofer experiment. Both the raster and the plot sample the
// same intensity at x = sin(theta); only the raster applies display gamma.
const grating: DemonstrationObject[] = [];
for (let i = -3; i <= 3; i++) {
  grating.push(
    { kind: 'block', center: [`${i}*d/12`, 0.54], width: '(d-a)/12', height: 0.05, color: 'muted' },
    { kind: 'rod', from: [0, 0.51], to: [`${i}*wave/d`, 0], color: 'green' },
  );
  if (i < 3) {
    const x = `${i + 0.5}*d/12`;
    grating.push({ kind: 'vector', from: [x, 0.86], to: [x, 0.59], color: 'green' });
  }
}

const mono: DemonstrationProgram = {
  version: 1,
  parameters: [
    { id: 'd', label: '光栅常数 d', unit: 'μm', min: 2, max: 3, value: 2, step: 0.1 },
    { id: 'a', label: '单缝宽度 a', unit: 'μm', min: 0.1, max: 1.6, value: 0.4, step: 0.05 },
    { id: 'gamma', label: '显示伽马', min: 0.2, max: 1, value: 0.4, step: 0.05, advanced: true },
  ],
  definitions: {
    wave: 0.55,
    phase: 'pi*x/wave',
    envelope: 'sinc(phase*a)^2',
    intensity: 'envelope*sinratio(6,phase*d)^2',
  },
  views: [
    { kind: 'scene', label: '平行入射光', x: [-1, 1], y: [0, 0.92], objects: grating },
    {
      kind: 'field',
      x: [-1, 1],
      y: [-0.2, 0.2],
      height: 64,
      palette: 'light',
      expression: 'intensity',
      gamma: 'gamma',
      tint: [0.06, 1, 0.22],
    },
    { kind: 'controls' },
    {
      kind: 'plot',
      label: '衍射光强分布（单色光）',
      x: [-1, 1],
      y: [0, 1],
      xLabel: 'sin θ',
      curves: [
        { expression: 'intensity', label: '光栅衍射光强', color: 'green', samples: 1201 },
        { expression: 'envelope', label: '单缝衍射包络', color: 'muted', dashed: true },
      ],
    },
    {
      kind: 'metrics',
      values: [
        { label: '一级主极大衍射角', expression: 'asin(wave/d)*180/pi', digits: 2, unit: '°' },
        { label: '理论最高级次', expression: 'floor(d/wave)' },
      ],
    },
  ],
};

// Five equal-power, mutually incoherent wavelengths. This is integrated
// intensity, not an RGB or human spectral-response simulation.
const white: DemonstrationProgram = {
  version: 1,
  parameters: mono.parameters,
  definitions: {
    intensity: 'sum(k,0,4,sinc(pi*x*a/(0.45+0.05*k))^2*sinratio(6,pi*x*d/(0.45+0.05*k))^2)/5',
  },
  views: [
    {
      kind: 'field',
      x: [-1, 1],
      y: [-0.2, 0.2],
      height: 64,
      palette: 'light',
      expression: 'intensity',
      gamma: 'gamma',
      tint: [1, 1, 1],
    },
    { kind: 'controls' },
    {
      kind: 'plot',
      label: '五种波长的平均相对光强',
      x: [-1, 1],
      y: [0, 1],
      xLabel: 'sin θ',
      curves: [{ expression: 'intensity', label: '平均光强', samples: 1201 }],
    },
  ],
};

export const diffractionNodes = [
  {
    id: 'light',
    type: 'tabs',
    label: '光源',
    tabs: [
      { id: 'mono', label: '单色光' },
      { id: 'white', label: '白光近似' },
    ],
  },
  {
    id: 'single',
    type: 'demonstration',
    parent: 'light',
    tab: 'mono',
    program: {
      ...mono,
      caption: '波长 550 nm，采用夫琅禾费远场衍射模型。光路仅示意零级至正负三级。',
    },
  },
  {
    id: 'mixed',
    type: 'demonstration',
    parent: 'light',
    tab: 'white',
    program: { ...white, caption: '以 450 至 650 nm 间等距的五种波长等权叠加，灰度表示光强。' },
  },
];
