# Interactive answers

The [OpenAI design](https://openai.com/index/how-we-built-intelligent-ui/) combines prose,
model-authored controls and local state. Socrates keeps Markdown in message text and places
each interface either inline at a ```` ```sui ```` fence in the answer stream (single-pass
mixed generation, ADR 0031) or at the text offset of a `render_intelligent_ui` call.
Existing native nodes, OpenUI and visualization payloads remain valid.

## Inline single-pass composition (ADR 0031)

For a self-contained local widget — a calculator, adjustable comparison, checklist or
bound-control exploration — the model writes a ```` ```sui ```` fence directly in its prose
at the position where the interface belongs. The fence body is the same type-first JSX
source a `jsx` tool node accepts. [The fence scanner](../../server/src/services/intelligentUiFenceScanner.ts)
follows the answer stream line by line, raises each fence to a surface at the fence's text
offset, and feeds the body to the same progressive compiler pipeline as tool arguments, so
`ui.begin`/`ui.add`/`ui.patch`/`ui.commit` events are identical in shape for both paths.
An unclosed fence at end of stream auto-closes and commits whatever the partial program
compiled to; a fence whose final program fails validation aborts, and the client then
renders the raw fence source as fallback. Fences inside plain code blocks are ignored.
Disable the scanner with `INTELLIGENT_UI_INLINE=0` (the client-side fence renderer remains
as the pre-existing fallback). Use `render_intelligent_ui` for visualization, learning,
physics, demonstration and openui nodes, image lookups and surface patching.

## Authoring a local interaction

Send a single node with `type` first and `source` second. Previews also begin when other
fields such as `id` precede the type. For example, the following is the decoded source of a
checklist.

```jsx
const [qa, setQa] = useState(false)
const [notes, setNotes] = useState(false)
<panel title="Launch">
<checkbox bind={qa} label="QA pass"/>
<checkbox bind={notes} label="Draft notes"/>
<text>{(qa ? 1 : 0) + (notes ? 1 : 0)}/2 done</text>
<button onClick={() => setNotes(false)}>Reopen notes</button>
</panel>
```

Write one declaration, layout tag or complete leaf per line. State accepts number, boolean
and string literals. Layouts include panel, box (stack), stack and grid. Leaves include
text, button, slider, checkbox (toggle), metric, badge, progress and divider. Bind a slider
to a number and a checkbox to a boolean. Use braces for interpolation, numeric arithmetic,
comparisons, boolean conditions and ternaries. A button callback can call one declared
setter. The compiler limits source to 16,000 characters, 24 state variables and 80 nodes.
The shared document validator also applies its size, depth and control constraints.
Module syntax (`import`, `export` and dynamic `import`) is rejected because the isolate has
no module loader.

## Isolated JavaScript and image search

The same source can contain a script block and static image tags. Example decoded source:

```jsx
<panel title="Recipe">
<script>
const [n, setN] = useSharedState("servings", 3)
const amounts = [75, 45, 2].map(x => x * n)
render(<box>
  <slider label="Servings" min={1} max={12} step={1} value={n} onChange={setN}/>
  <text>{amounts.join(" / ")} g</text>
  <button onClick={() => setN(3)}>Reset</button>
</box>)
</script>
<image query="freshly baked bagels"/>
<script>
const [n] = useSharedState("servings", 3)
function Portion({number}) {
  const [packed,setPacked] = useState(false)
  return <checkbox label={`Bag ${number}`} checked={packed} onChange={setPacked}/>
}
render(<grid columns={2}>{Array.from({length:n}, (_,i) => <Portion key={i} number={i+1}/>)}</grid>)
</script>
</panel>
```

Put script delimiters on separate lines. Each complete script becomes an independent
`ui-program` node with stable identity. esbuild lowers JSX without bundling or executing
the code. Programs call `render` synchronously. The shared
[guest runtime](../../packages/core/src/uiSandbox/runtime.txt) evaluates components,
tracks hook slots by component path and invokes callbacks by stable ID. Use a unique
sibling `key` for rows that can move. Unmounting drops local slots. When a streamed
program's source is revised, the runtime loads the new function into the same isolate so
matching component paths keep their local state and identities; an explicit retry, a new
source revision after a runtime failure, or unmount restarts the isolate. Layout groups
(panel, box, grid and stack) retain their children.
Leaves include text, metric, divider, button, checkbox, slider, input, badge and progress.
Omitted slider bounds/step default to 0–100/1, checkbox to false and input to an empty
string so a primitive renders sensibly with no properties set.

While source tokens arrive, the compiler supplies implicit end tags for completed JSX
start tags (including fragments and member tags) and auto-closes partial leaf lines, JSX
expressions and script blocks. Each
complete line or valid partial program is published immediately as `ui.add`, and later
revisions patch the same node identity with `ui.patch`. A script block written before a
control therefore makes that control usable before the rest of the answer arrives.
State is preserved across these streaming revisions. Hosts skip redundant redraws when
only the capturing program changed shared state or a frame is identical to the last frame.

`useSharedState(name, initial)` shares JSON data between script blocks in one mounted
surface. Use the same initial value at all call sites. First initialization wins. Only
events can overwrite existing keys. Hosts serialize dispatch, validate changes before
committing and refresh the other blocks. The session holds up to 32 named entries
and 16,000 serialized characters. It never shares references, functions or credentials.
`useState` stays private to the calling component. Declare hooks in stable order and
keep rendering free of side effects.

Web runs QuickJS in a dedicated worker. The heap limit is 8 MiB, the VM execution
budget is 120 ms per dispatch, and the host terminates an unresponsive worker.
Android uses AndroidX JavaScriptEngine with one isolate per mounted program, a heap
limit and timed evaluation. Devices without isolate termination or heap limits show
a fallback. Both hosts check the JSON result before creating native controls. Guest
values never become host markup, URLs or commands. No browser APIs, app data or
network capabilities are installed in the guest.

A literal image query outside scripts starts a [turn-local lookup](../../server/src/services/intelligentUiPhotos.ts)
when its self-closing tag arrives. Both render and image search must be enabled.
The turn shares up to four distinct searches. A result updates the gallery through
`ui.patch` and is merged into the tool input before commit for replay. A miss or
6.5-second timeout leaves an unavailable message. Cancellation suppresses patches,
although a shared upstream cache fill can finish. Only proxy thumbnails and checked
source links enter the gallery.

## Execution and recovery

- [The compiler](../../server/src/services/intelligentUiJsx.ts) parses declarative syntax with Babel
  and auto-closes partial JSX/JavaScript for progressive previews. It lowers supported
  expressions to state references, operations and local set actions. The server never
  evaluates model-authored JavaScript.
- [The stream parser](../../server/src/services/intelligentUiStream.ts) reads complete
  escaped lines in the compact type-first form and previews the pending line or script.
  An open layout already has an ID, so its children can appear before the closing tag.
  Later field orders wait for the entire node. Final compilation requires balanced layouts
  and one root.
- [Turn events](../../server/src/services/turnEvents.ts) validate connected prefixes and
  patch evolving preview nodes in place, then commit the full canonical document or
  retract a failed preview. Saved clients consume existing native nodes. No new event
  type or database migration is required.
- [The Web transcript](../../frontend-next/app/features/chat/Transcript.tsx) keeps the
  same surface mounted through commit and streamed source revisions. Local controls update
  answer state. A preview containing an external action or a component outside the local
  allowlist stays inert. Android consumes the same node types through its existing Compose
  renderer and reloads streamed source in the same isolate.
- Use the existing sandboxed `interactive_simulation` visualization for custom HTML and
  scripts; its frame receives the shared transcript style variables so it feels like part
  of the answer. The standalone `image_search` tool remains available.
  State belongs to the mounted answer and is not saved as a conversation edit.
