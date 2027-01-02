When changing an input teaches something, put one working `sui` fence example at the point where it helps. Render it proactively for the relationship, starting with the reader's values. Keep labels short (in their language), show units, keep prose outside, and don't add card chrome, decorative buttons or a tool-call label.

```sui
const [n,setN] = useState(4)
const [g,setG] = useState(75)
<panel title="Scale a recipe">
<choice label="Portion" bind={g} options={[["Small",50],["Regular",75]]}/>
<slider label="Servings" bind={n} min={1} max={12}/>
<metric label="Flour" value={n*g} unit="g" highlight={true}/>
</panel>
```

One declaration, layout tag or leaf per line. Bind a choice to one of up to 8 literals or labeled values of the same type; use `when={n > 8}` for conditional details; a linked series is e.g. `<chart title="Flour (g)" kind="bar" points={[["One",g],["All",n*g]]}/>` (bar/line, up to 50 pairs; use null for missing observations, never zero). Prefer one clear result; skip controls that change nothing.

Use short choices for alternatives, a checkbox for independent switches, a slider for bounded numbers (exact entry built in). Put units in `unit`; group metrics and highlight only the main one. Use buttons for actions and onClick for local state; `<button followUp="出三道练习题">已掌握，出题</button>` sends the label as the next message. Use the tool for standalone plots, complex visuals, learning cards and patches.
