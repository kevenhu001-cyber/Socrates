import { describe, expect, it } from 'vitest';
import runtime from '../../../../../packages/core/src/uiSandbox/runtime.txt?raw';

type Frame = { rows: Array<{ id: string; type: string; label: string }> };
type Ui = {
  draw: () => string;
  sync: (entries: Array<[string, string]>) => void;
  event: (id: string, value: unknown) => void;
  load: (next: (...args: unknown[]) => void) => void;
};
const factory = new Function('return ' + runtime)() as (create: (...args: unknown[]) => void) => Ui;

function program(source: string) {
  const fn = new Function('useState', 'h', 'Fragment', 'render', 'useSharedState', source) as (
    ...args: unknown[]
  ) => void;
  return (...args: unknown[]) => fn(...args);
}

function mount(source: string) {
  const ui = factory(program(source));
  ui.sync([]);
  return ui;
}

describe('isolated program runtime', () => {
  it('preserves component state and identity when streamed source changes', () => {
    const ui = mount(
      'const [n,setN]=useState(1); render(h("box",null,h("text",null,"Total "+n),h("button",{onClick:()=>setN(v=>v+1)},"Add")));',
    );
    expect(Object.isFrozen(ui)).toBe(true);
    let frame = JSON.parse(ui.draw()) as Frame;
    expect(frame.rows.slice(1).map((row) => row.label)).toEqual(['Total 1', 'Add']);
    const button = frame.rows.find((row) => row.type === 'button');
    expect(button).toBeTruthy();
    ui.event(button!.id, null);
    frame = JSON.parse(ui.draw()) as Frame;
    expect(frame.rows[1].label).toBe('Total 2');

    ui.load(
      program(
        'const [n,setN]=useState(1); render(h("box",null,h("text",null,"Total "+n+"!"),h("button",{onClick:()=>setN(v=>v+1)},"Add")));',
      ),
    );
    ui.sync([]);
    frame = JSON.parse(ui.draw()) as Frame;
    expect(frame.rows.slice(1).map((row) => row.label)).toEqual(['Total 2!', 'Add']);
    expect(frame.rows.find((row) => row.type === 'button')!.id).toBe(button!.id);
  });

  it('separates metric labels for native typography and preserves combined text for replay', () => {
    const ui = mount('render(h("metric", {label:"Score",value:0}))');
    const frame = JSON.parse(ui.draw()) as Frame;
    expect(frame.rows[0]).toMatchObject({ label: 'Score 0', metricLabel: 'Score', value: 0 });
  });

  it('supplies safe defaults when control properties are omitted', () => {
    const ui = mount(
      'render(h("box",null,h("checkbox",{label:"Accept"}),h("slider",{label:"Level"}),h("input",{label:"Name"}),h("metric",{label:"Score"})))',
    );
    const frame = JSON.parse(ui.draw()) as {
      rows: Array<{
        type: string;
        label: string;
        value?: unknown;
        min?: number;
        max?: number;
        step?: number;
      }>;
    };
    const byType = (type: string) => frame.rows.find((row) => row.type === type)!;
    expect(byType('checkbox').value).toBe(false);
    expect(byType('slider')).toMatchObject({ value: 0, min: 0, max: 100, step: 1 });
    expect(byType('input').value).toBe('');
    expect(byType('metric').label).toBe('Score');
  });
});
