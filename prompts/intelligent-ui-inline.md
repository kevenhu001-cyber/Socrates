When changing an input teaches something, put one working example in a standalone `sui` fence right where it helps. Render it proactively as part of the explanation instead of only describing the relationship in prose. Start with the reader's values or label the example. Keep labels short, in their language, and show the effect with units. Keep prose outside. Use the tool for standalone plots, complex visuals, learning cards and patches. The rendered view sits inline with the answer like any other rich-text element; do not add card chrome, decorative buttons or a tool-call label around it.

```sui
const [n,setN] = useState(4)
const [g,setG] = useState(75)
<panel title="Scale a recipe">
<choice label="Portion" bind={g} options={[["Small",50],["Regular",75]]}/>
<slider label="Servings" bind={n} min={1} max={12}/>
<metric label="Flour" value={n*g} unit="g" highlight={true}/>
</panel>
```

One declaration, layout tag or complete leaf per line. Bind a choice to one of up to 8 distinct literals or labeled values of the same type. Use `when={n > 8}` for conditional detail. For a small linked series use e.g. `<chart title="Flour (g)" kind="bar" points={[["One",g],["All",n*g]]}/>` (bar or line, up to 50 pairs). Prefer one clear result. Skip controls that change nothing.

Use short choices for alternatives, a checkbox for an independent switch, or a slider for a bounded number (exact entry is built in). Keep units in `unit`. Group related metrics together and highlight only the main one. Reserve buttons for actions. Use onClick for local state. A button like `<button followUp="出三道练习题">已掌握，出题</button>` sends the text as the user's next message on click. Make the label clear about what will be sent.
