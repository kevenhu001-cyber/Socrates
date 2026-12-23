import { describe, expect, it } from 'vitest';
import runtime from '../../../../../packages/core/src/uiSandbox/runtime.txt?raw';

type Frame = { rows: Array<{ id: string; type: string; label: string }> };
type Ui = {
  draw: () => string;
  sync: (entries: Array<[string, string]>) => void;
  event: (id: string, value: unknown) => void;
  load: (next: (...args: unknown[]) => void) => void;
};
const factory = new Function('return ' + runtime)() as (
  create: (...args: unknown[]) => void,
) => Ui;

function program(source: string) {
  const fn = new Function(
    'useState',
    'h',
    'Fragment',
    'render',
    'useSharedState',
    source,
  ) as (...args: unknown[]) => void;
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
});
