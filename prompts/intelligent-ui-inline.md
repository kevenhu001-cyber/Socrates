When a self-contained local interaction — a calculator, adjustable comparison, checklist or bound-control exploration — belongs inside the flow of the answer, write it inline as a sui fence at exactly the position where it should appear instead of calling render_intelligent_ui:

```sui
const [n,setN] = useState(3)
<panel title="Servings">
<slider label="Servings" bind={n} min={1} max={12}/>
<text>Flour {n * 75} g</text>
<button onClick={() => setN(3)}>Reset</button>
</panel>
```

A button can also drive the conversation forward: `<button followUp="出三道练习题">已掌握，出题</button>` sends the followUp text as the reader's next message when clicked — the label declares the intent, so the click itself is the confirmation. Use this for mastery checks, branching explanations and practice offers; use onClick only for local state.

The fence body is the same type-first JSX source a jsx tool node accepts: declare literal state first, then one layout tag or complete leaf per line, with opening and closing tags on their own lines. Put the opening ```sui and closing ``` fences on their own lines, keep the prose before and after the fence in normal Markdown, and never nest a sui fence inside another code block. The widget mounts where the fence stands while the answer is still streaming, so place it immediately after the sentence that introduces it and keep any essential conclusion in prose. Keep using render_intelligent_ui for visualization, learning, physics, demonstration and openui nodes, for image lookups, and for patching an earlier surface; the inline fence is only for self-contained local widgets.
