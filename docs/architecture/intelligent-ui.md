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
anchors the surface at the fence's UTF-16 offset (including zero) and forwards body
fragments as soon as they cannot be a closing delimiter. The same incremental compiler
consumes these fragments and decoded tool arguments, so
`ui.begin`/`ui.add`/`ui.patch`/`ui.commit` events are identical in shape for both paths.
At end of stream, an unclosed fence commits the usable, validated program or preview
if one exists. A rejected inline program is not a completed answer merely because
its source remains in the Markdown; legacy JSON/JSONL fallback is retained. A closed
rejected program with no useful result gets the existing bounded prose retry. An
unfinished rejected program instead fails honestly if the turn has no other answer:
appending prose inside the open fence would hide that prose too. Backtick and tilde
code blocks shield nested examples. The Web client skips the source at matched
inline slots and omits obsolete rejected-program placeholders in recovered or
incomplete turns, using the original text coordinates. This keeps later citation
anchors intact on replay, including tool-only shares.
Disable the scanner with `INTELLIGENT_UI_INLINE=0` (the client-side fence renderer remains
as the pre-existing fallback). Use `render_intelligent_ui` for visualization, learning,
physics, demonstration and openui nodes, and surface patching.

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
text, button, slider, checkbox (toggle), choice, metric, chart, badge, progress and divider. Bind a slider
to a number and a checkbox to a boolean. Use braces for interpolation, numeric arithmetic,
comparisons, boolean conditions and ternaries. Numeric operations require finite numeric operands; a missing or undefined operand or non-finite result remains unavailable instead of turning into zero or an arithmetic identity. A button callback can call one declared
setter. The compiler limits source to 16,000 characters, 24 state variables and 80 nodes.
The shared document validator also applies its size, depth and control constraints.
Module syntax (`import`, `export` and dynamic `import`) is rejected because the isolate has
no module loader.

A choice binds to one of up to eight distinct literals of the same type as the initial
value. Use a label/value pair for a more readable name. A small bar or line chart accepts
up to 50 label/expression pairs; a literal `null` preserves a missing observation as a gap. Both lower to native nodes, with no embedded JavaScript.
Data tables retain the represented numeric value, including scientific notation; compact readouts must never turn nonzero measurements into zero.
Arrays are specific to these two properties. Use `when` for conditional visibility.

```jsx
const [n,setN] = useState(4)
const [g,setG] = useState(75)
<panel title="Scale a recipe">
<choice label="Portion" bind={g} options={[["Small",50],["Regular",75]]}/>
<slider label="Servings" bind={n} min={1} max={12}/>
<metric label="Flour" value={n*g} unit="g" highlight={true}/>
<chart kind="bar" title="Flour (g)" points={[["One",g],["All",n*g]]}/>
<text when={n>8}>Bake in two batches.</text>
</panel>
```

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
6.5-second lookup timeout leaves an unavailable message. Inline commit waits at most
two additional seconds after the fence closes, preserving hits and settling unfinished
queries so replay never leaves a pending image. Cancellation suppresses patches,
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
  answer state. Sliders support direct number entry with Enter or blur to apply and
  Escape to discard. Bound plots merge data into the same chart instance. Preview hides
  conversation actions and keeps plot controls inert while local inputs stay usable.
  Components outside the local allowlist still make the preview inert. Android consumes the same node types through its existing Compose
  renderer and reloads streamed source in the same isolate.
- Use the existing sandboxed `interactive_simulation` visualization for custom HTML and
  scripts; its frame receives the shared transcript style variables so it feels like part
  of the answer. The standalone `image_search` tool remains available.
  State belongs to the mounted answer and is not saved as a conversation edit.

## Native simulation playback

The Web simulation worker keeps the numerical solution for the current parameters
and reuses time-independent plot samples and preset values when the reader plays
or scrubs the timeline. History and trajectory views advance with the same clock
as scenes and metrics. For adaptive ODEs, `dynamics.events` gives the timeline
solver-detected crossing times. Jumping to a crossing pauses playback and reads
the model state at that time, after any event reset. The next chat turn can receive
that event's ordinal and the visible metrics through the widget context.

Web simulations with plots or metrics can capture up to four saved comparison
runs from current inputs or resolved presets. Each snapshot retains its
parameters and solver settings. The worker caches the reference solutions and
samples their curves and metrics on the active clock. Each run uses its own integration duration.
The chart extends its displayed bounds to fit the displayed runs and marks the
latest sample on live time histories and phase portraits. AI authors can request
the `teaching` demonstration contract for runnable classroom examples.

Parameters accept exact decimal or scientific notation values within their
authored bounds. The slider retains its authored step for coarse exploration.
The Web settings disclosure offers denser curve sampling within the per-curve
point limit and shows measured solver statistics when `diagnostics:true` is
authored. Density changes resample the current and reference solutions in the
worker. Discrete point and stem series retain their authored sample counts.
Time histories include samples on either side of solver events so a state reset
appears at the detected crossing instead of across a display sampling interval.

For authored ODEs with initial values and derivatives, the Web settings can
override the integration method, step and adaptive tolerances for the current
run. Method choices respect event support, state dimension and solver limits.
The worker validates the overridden model with the shared compiler. Specialized
model solvers continue to use their authored configuration.

The Web Experiment tools disclosure scans one declared parameter over 2–9
evenly spaced values and evaluates one authored metric at the selected time.
Models with two adjustable parameters can switch to a 2D grid scan (2–9
points per axis) rendered as a heatmap with a sequential or zero-centered
diverging color scale, keyboard cell navigation, a hover/focus readout, and
a table view. The worker holds other inputs and solver settings fixed,
reports progress and each run's actual reached time, and reuses cached
results for repeated requests. The scan dimension toggle, compact axis
fields, and heatmap use borderless controls, no per-cell numbers, and a
single readout so the data stays visually dominant. Scan data and the
sampled curves and metrics from the current comparison frame export as CSV.

Versioned experiment JSON files (version 2; version 1 files still load)
contain the model source, current parameters, time, sampling density, solver
overrides, comparison runs, the last completed 1D and 2D scan inputs, and the
active scan mode. Restore a file on a card with the same model and use
Repeat saved scan to reproduce the table or heatmap.

Experiment tools also reuse the existing Library artifact store for
cross-conversation reproduction. Save to Library stores the experiment
snapshot as a `socrates-experiment` artifact; Copy share link publishes it
as an unlisted artifact and copies `/a/:token`, which renders the experiment
interactively in read-only mode. The Library preview renders experiment
artifacts interactively too. Pasting an `/a/:token` link or raw experiment
JSON into another conversation's Experiment tools restores it inline when
the model source matches (key order is ignored) or opens the imported model
in a separate modal view when it differs. Restoring validates parameter
ranges, scan bounds, metric selection and solver support against the card
before applying state.
