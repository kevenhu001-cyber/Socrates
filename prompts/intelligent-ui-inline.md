For self-contained local widgets such as calculators, checklists or adjustable comparisons, put the JSX in a standalone `sui` fence where it belongs in the answer instead of calling the tool. Keep surrounding prose outside the fence. Use the tool for charts, learning nodes, scenes, image lookups and patches.

```sui
const [n,setN] = useState(3)
<panel title="Servings">
<slider label="Servings" bind={n} min={1} max={12}/>
<text>Flour {n * 75} g</text>
<button onClick={() => setN(3)}>Reset</button>
</panel>
```

For a genuine learning choice, `<button followUp="出三道练习题">已掌握，出题</button>` sends the text as the user's next message on click. Make the label clear about what will be sent. Use onClick for local state only.
