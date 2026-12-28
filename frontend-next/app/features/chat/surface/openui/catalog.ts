/* Dependency-neutral OpenUI prompt catalog.
 *
 * This file is the production web app's ownership boundary for the declarative
 * component contract exposed to the model. The runtime renderer in this
 * directory implements these components; the server prompt artifact is
 * generated from this file by frontend-next/scripts/generate-openui-prompt.mjs.
 * Keep schema, positional signatures and renderer support in sync in the same
 * change. Do not import React or server modules here. */

export const OPENUI_PROMPT_BEFORE_GROUPS =
  'OpenUI Lang 1.0 is declarative, not JavaScript. Use it for working calculators, forms, charts, study cards and diagrams. An openui node has {id, type:"openui", source:<program>}.\nReturn tool arguments as {"version":1,"nodes":[{"id":"app","type":"openui","source":"root = Col([Text(\\"Ready\\")])"}]}. The source is a string containing OpenUI assignments, never JSX, Markdown fences or a JSON component tree. Use only the supplied component and function signatures; do not invent components or methods. Keep each source under 50000 characters; prefer a small complete program over a large truncated one.\nWrite root first, then referenced statements. One assignment per line. Declare mutable state as $count = 5. Bind an input\'s first argument to $count; other components read it. Expressions support arithmetic, comparisons, ternary, string concatenation and @functions. References are bare identifiers. Arrays/objects use JSON syntax. Escape backslashes twice across the two string layers: a LaTeX backslash must survive both the tool JSON string and the OpenUI text string. Every displayed formula must use LaTeX with paired dollar delimiters, including learning cards, questions, answers, hints, table headers/cells/captions, controls, chart axes, legends, tooltips and diagram annotations. Keep executable expressions and numeric data in machine syntax. Use body-sized text and compact spacing; do not enlarge definitions, questions or computed results. Put formulas inside Text, Title, Flashcard or table strings with paired dollar delimiters; formula dollars inside quoted strings are text, not $state declarations. null skips an optional positional argument. Repeat with @Each(list, "item", expression); use item.field or list[index] to read data. Built-ins include @Count(list), @Sum(list), @Avg(list), @Round(number, decimals), @Filter(list, "field", "==", value). Use condition ? a : b, not @If. Chain actions with Action([@Set($count, 1), @ToAssistant("Continue")]). No JavaScript, imports, functions or handlers.\nFor a pocket calculator use root = Col([Calculator("Calculator")]); it already implements arithmetic and input handling. For every tool, plan input -> state -> action/derived value -> displayed result before emitting UI. Every input must feed displayed content or an explicit Form submission. Every action must affect a visible result or submitted field; never create unused state or hardcoded result placeholders. Deterministic calculations, filtering, sorting, list edits and resets run locally; never replace them with a chat request. Every enabled Button needs an explicit action. Use @ToAssistant only for intentional chat requests. Declare all $state variables. Bind every input to $state and derive displayed results from that state; do not hardcode results. Guard division by zero, invalid square roots/logarithms and non-finite results. Declare units, use radians for trigonometry, and verify initial, boundary and reset values. Curves, metrics and annotations must derive from the same current state. Use native {id,type:"learning",kind,...} nodes in render_intelligent_ui for quizzes, questions, knowledge cards and recall cards; do not invent learning-card OpenUI functions (Quiz, QuizCard, Question, QuestionCard, KnowledgeCard, MCQ). Use render_intelligent_ui for every reader-facing visual, whether static or interactive. For static charts and diagrams prefer a native {id,type:"visualization",template,title,payload,accessibilitySummary} node. Use an OpenUI Visualization component only when payload expressions need $state. The payload is the template inner data, for example {"categories":["A"],"series":[{"name":"n","data":[1]}]}, never a versioned visualization envelope, and payload expressions may read $state. Payload values are JSON numbers (12.5, not "12.5" or "12.5%"), null marks a missing value, series is always an array of {name,data} objects, and each series stays under 5000 points (about 200 reads best). Put rows of facts in Table rather than a chart. Do not use a separate visualization tool call or legacy viz fence.';
export const OPENUI_COMPONENT_GROUP_NOTES =
  'gap/padding use 4px steps. Prefer compact, borderless article-like composition: group related controls directly above their chart, avoid nesting Cards, repeated headings and decorative Dividers. Card is a borderless semantic group; use its soft variant only when separation matters. Use default spacing or gap=2 for closely related controls. Use semantic colors: ink, muted, faint, surface, info, success, warning, danger, purple, pink, chart1 through chart6.\nPlace headings and explanatory paragraphs in Col, not side by side in Row. Row wraps by default. Grid uses up to the requested columns and reflows below its default 180px minimum child width; minChildWidth=0 is only for deliberately compact grids such as keypads.\nKeep essential results in view. Put supporting derivations or assumptions in a single Disclosure; avoid nested disclosures.\nUse at most two direct actions in a surface. Make only the main continuation solid primary, render reset and secondary choices ghost or soft, and keep buttons compact unless a form submission must span the layout.\nUse ViewSwitcher to compare alternative presentations of the same subject. Example: ViewSwitcher("Representation", [{id:"chart",label:"Graph",children:[plot]},{id:"table",label:"Data",children:[measurements]}]).\nUse Grid with Metric cards for summaries, Meter for values with known bounds, and Visualization for trends or comparisons. Bind derived values to the same state as the chart. Example: root = Col([Slider($done, 0, 12, 1, "Tasks completed"), Meter("Tasks", $done, 12), Metric("Remaining", 12 - $done)]). Declare $done = 4 on the next line.\nUse ComparisonBars to scan a short list of measurements on the same zero-based scale. Example: ComparisonBars([{label:"Actual",value:$hours},{label:"Target",value:8}],"h",12).\nEnable Table sorting for ranked or exploratory data with Table(columns, rows, caption, true). Pass numbers as numbers for numeric ordering. Leave sorting off for prose-like tables or fixed sequences.\nThe first input argument binds to a $state variable. Every control must update a displayed result or submit a Form with @ToAssistant.\nUse Slider to explore a range and NumberField to enter exact values. Example: NumberField($hours,"Hours",0,12,0.25). Start with the single input most useful to the reader.\nUse StepPlayer for discrete frames of a worked example. Initialize $step = 0 and derive quantities by indexing an array, such as Metric("Active value", [2, 4, 8][$step]). StepPlayer($step, ["Start","Double","Double again"], "Worked example", 1500) gives manual stepping and optional playback.';
export const OPENUI_PROMPT_EXAMPLE_AND_RULES =
  'Example:\nroot = Col([Card([Title("Study planner"), hours, result])])\n$hours = 2\nhours = Slider($hours, 1, 8, 1, "Hours per day")\nresult = Text("Weekly hours: " + ($hours * 7))\nActions: @Set($count, $count + 1), @Reset($count), @ToAssistant("Help me with my answers"), @OpenUrl("https://example.com"). Form([fields, Button("Continue", @ToAssistant("Help me choose"))]) submits field values to chat. Local changes update immediately without model calls. No Query/Mutation or network tools are exposed inside OpenUI. Results are embedded in the answer: never add workbench, fullscreen, source-code, data-view or display-mode buttons.\nAll visible labels use the user\'s language. Use SearchImage(query) for real photographs; the server finds images and renders attribution. For maps, prefer MapMarker(label, null, null, category, null, "landmark, city, country") so the server resolves coordinates. Never guess coordinates or image URLs. Map(markers, true, $selected) adds a driving route overview, not walking directions. No Query/Mutation is needed for Map or SearchImage. Never invent factual data.\n';
export const OPENUI_POSITIONAL_SIGNATURES =
  'Rayleigh(title: string, separation?: number, wavelength?: number, aperture?: number)\nSimulation(title: string, speed?: number, angle?: number, gravity?: number)\nCalculator(label?: string)\nVisualization(template: string, title: string, payload: Record<string, any>, accessibilitySummary?: string, caption?: string)\nCol(children: Node[], gap?: number, align?: "start" | "center" | "end" | "stretch")\nRow(children: Node[], gap?: number, align?: "start" | "center" | "end" | "stretch", justify?: "start" | "center" | "end" | "between", wrap?: boolean)\nBox(children?: Node[], direction?: "row" | "col", gap?: number, padding?: number, background?: Color, radius?: Radius, border?: boolean, width?: Length, height?: Length, flex?: number, align?: "start" | "center" | "end" | "stretch", justify?: "start" | "center" | "end" | "between", wrap?: boolean)\nGrid(children: Node[], columns?: number, minChildWidth?: number, gap?: number)\nCard(children: Node[], variant?: "outline" | "soft", padding?: number, gap?: number)\nDisclosure(label: string, children: Node[], defaultOpen?: boolean)\nViewSwitcher(label: string, views: {id: string, label: string, children: Node[]}[])\nDivider()\nSpacer()\nForm(children: Node[])\nButton(label: string, action?: ActionExpression, variant?: "solid" | "outline" | "soft" | "ghost", color?: "primary" | "danger" | "success", size?: "sm" | "md" | "lg", icon?: string, disabled?: boolean, block?: boolean)\nCheckbox(checked: $binding<boolean>, label: string, lineThrough?: boolean)\nDatePicker(value: $binding<string>, label?: string, min?: string, max?: string)\nInput(value: $binding<string | number>, label?: string, type?: "text" | "number", placeholder?: string)\nNumberField(value: $binding<number>, label: string, min?: number, max?: number, step?: number)\nRadioGroup(value: $binding<string>, options: (string | {value: string, label: string, description?: string})[], label?: string, variant?: "list" | "pills" | "cards")\nSegmentedControl(value: $binding<string>, options: (string | {value: string, label: string})[], block?: boolean)\nSelect(value: $binding<string>, options: (string | {value: string, label: string})[], label?: string, placeholder?: string)\nSlider(value: $binding<number>, min: number, max: number, step?: number, label?: string, unit?: string, marks?: {value: number, label: string}[])\nTextArea(value: $binding<string>, label?: string, placeholder?: string, rows?: number)\nTimer(seconds: $binding<number>, label?: string)\nStepPlayer(index: $binding<number>, steps: string[], label: string, intervalMs?: number)\nBadge(text: string, color?: "neutral" | "info" | "success" | "warning" | "danger" | "purple" | "pink")\nCaption(text: string)\nCarousel(children: Node[])\nFlashcard(front: string, back: string, label?: string)\nImage(src: string, alt: string, caption?: string)\nLabel(text: string)\nLink(text: string, url: string)\nTable(columns: {key: string, label: string}[], rows: Record<string, any>[], caption?: string, sortable?: boolean)\nText(text: string, size?: "xs" | "sm" | "md" | "lg", color?: Color, weight?: "normal" | "medium" | "semibold")\nTitle(text: string, size?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl", color?: Color)\nChart(type: "bar" | "line" | "area" | "pie" | "donut" | "scatter", data: Record<string, string | number>[], x?: string, series?: string[], format?: "number" | "currency" | "percent", currency?: string, stacked?: boolean, height?: number)\nMetric(label: string, value: number | string, detail?: string, highlight?: boolean)\nMeter(label: string, value: number, max: number, min?: number, unit?: string)\nComparisonBars(items: {label: string, value: number}[], unit?: string, scaleMax?: number)\nSearchImage(query: string, aspectRatio?: number, radius?: Radius, fit?: "cover" | "contain")\nMap(markers: MapMarker[], route?: boolean, selected?: $binding<string>, height?: number)\nMapMarker(label: string, lat?: number, lng?: number, category?: string, icon?: string, place?: string)\nSvg(children: Node[], viewBox: string, width?: Length, height?: Length)\nCircle(cx: number, cy: number, r: number, fill?: Color, stroke?: Color, strokeWidth?: number, opacity?: number)\nEllipse(cx: number, cy: number, rx: number, ry: number, fill?: Color, stroke?: Color, strokeWidth?: number, opacity?: number)\nRect(x: number, y: number, width: number, height: number, fill?: Color, stroke?: Color, strokeWidth?: number, opacity?: number, rx?: number)\nLine(x1: number, y1: number, x2: number, y2: number, stroke?: Color, strokeWidth?: number, opacity?: number)\nPath(d: string, fill?: Color, stroke?: Color, strokeWidth?: number, opacity?: number)\nPolyline(points: string, stroke?: Color, strokeWidth?: number, fill?: Color, opacity?: number)\nPolygon(points: string, fill?: Color, stroke?: Color, strokeWidth?: number, opacity?: number)\nG(children: Node[], transform?: string, opacity?: number)\nSvgText(text: string, x: number, y: number, size?: number, fill?: Color, anchor?: "start" | "middle" | "end", weight?: "normal" | "medium" | "semibold")\nAppend(list: any[], item: any) → any[]\nPrepend(list: any[], item: any) → any[]\nConcat(list: any[], more: any[]) → any[]\nRemove(list: any[], field: string, value: any) → any[]\nRemoveAt(list: any[], index: number) → any[]\nUpdate(list: any[], field: string, value: any, setField: string, setValue: any) → any[]\nToggle(list: any[], item: any) → any[]\nIncludes(list: any[] | string, item: any) → boolean\nFind(list: any[], field: string, value: any) → any\nIndexOf(list: any[], item: any) → number\nTake(list: any[], n: number) → any[]\nSlice(list: any[] | string, start: number, end?: number) → any[] | string\nUnique(list: any[]) → any[]\nReverse(list: any[]) → any[]\nRange(start: number, end: number, step?: number) → number[]\nPick(list: any[]) → any\nShuffle(list: any[]) → any[]\nFlatten(list: any[]) → any[]\nChunk(list: any[], size: number) → any[][]\nPow(base: number, exponent: number) → number\nSqrt(number: number) → number\nRandom(min: number, max: number, integer?: boolean) → number\nClamp(number: number, min: number, max: number) → number\nPercent(part: number, total: number) → number\nLerp(a: number, b: number, t: number) → number\nAllocate(total: number, weights: number[], decimals?: number) → number[]\nPayment(principal: number, rate: number, periods: number) → number\nConvert(value: number, from: string, to: string) → number\nFormat(value: number, kind?: "number" | "currency" | "percent" | "compact", decimals?: number, currency?: string) → string\nJoin(list: any[], sep?: string, field?: string) → string\nPlural(n: number, word: string, plural?: string) → string\nPad(value: string | number, length: number, char?: string) → string\nUpper(text: string) → string\nLower(text: string) → string\nTrim(text: string) → string\nCapitalize(text: string) → string\nSplit(text: string, sep?: string) → string[]\nReplace(text: string, find: string, replacement: string) → string\nDuration(seconds: number, style?: "short" | "clock") → string\nDefault(value?: any, fallback: any) → any\nMixColor(from: string, to: string, t: number) → string\nNow() → string\nToday() → string\nFormatDate(date: string | number, style?: "date" | "short" | "long" | "weekday" | "month" | "time" | "datetime" | "iso") → string\nAddDays(date: string | number, days: number) → string\nAddMonths(date: string | number, months: number) → string\nDaysBetween(from: string | number, to: string | number) → number\nMonthsBetween(from: string | number, to: string | number) → number\nStartOf(date: string | number, unit: "week" | "month" | "year") → string\nGroupBy(rows: any[], key: string, field?: string, agg?: "sum" | "avg" | "count" | "min" | "max") → {key: string | number, value: number}[]\nPivot(rows: any[], rowKey: string, colKey: string, field?: string, agg?: "sum" | "avg" | "count" | "min" | "max") → Record<string, string | number>[]\nTop(rows: any[], field: string, n: number, direction?: "desc" | "asc") → any[]\nBetween(rows: any[], field: string, min?: any, max?: any) → any[]\nBucket(rows: any[], dateField: string, unit: "day" | "week" | "month", field?: string, agg?: "sum" | "avg" | "count" | "min" | "max") → {key: string | number, value: number}[]\nCumulative(rows: any[], field: string) → any[]\nMovingAvg(rows: any[], field: string, window: number) → any[]\nChange(current: number, previous: number) → number\nHistogram(values: number[], bins: number, min?: number, max?: number) → {key: string, value: number, start: number, end: number}[]\nStats(values: number[]) → {count: number, min: number, max: number, mean: number, median: number, stdev: number}';
export const OPENUI_CATALOG_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    Rayleigh: {
      $ref: '#/$defs/Rayleigh',
    },
    Simulation: {
      $ref: '#/$defs/Simulation',
    },
    Calculator: {
      $ref: '#/$defs/Calculator',
    },
    Visualization: {
      $ref: '#/$defs/Visualization',
    },
    Col: {
      $ref: '#/$defs/Col',
    },
    Row: {
      $ref: '#/$defs/Row',
    },
    Box: {
      $ref: '#/$defs/Box',
    },
    Grid: {
      $ref: '#/$defs/Grid',
    },
    Card: {
      $ref: '#/$defs/Card',
    },
    Disclosure: {
      $ref: '#/$defs/Disclosure',
    },
    ViewSwitcher: {
      $ref: '#/$defs/ViewSwitcher',
    },
    Divider: {
      $ref: '#/$defs/Divider',
    },
    Spacer: {
      $ref: '#/$defs/Spacer',
    },
    Form: {
      $ref: '#/$defs/Form',
    },
    Button: {
      $ref: '#/$defs/Button',
    },
    Checkbox: {
      $ref: '#/$defs/Checkbox',
    },
    DatePicker: {
      $ref: '#/$defs/DatePicker',
    },
    Input: {
      $ref: '#/$defs/Input',
    },
    NumberField: {
      $ref: '#/$defs/NumberField',
    },
    RadioGroup: {
      $ref: '#/$defs/RadioGroup',
    },
    SegmentedControl: {
      $ref: '#/$defs/SegmentedControl',
    },
    Select: {
      $ref: '#/$defs/Select',
    },
    Slider: {
      $ref: '#/$defs/Slider',
    },
    TextArea: {
      $ref: '#/$defs/TextArea',
    },
    Timer: {
      $ref: '#/$defs/Timer',
    },
    StepPlayer: {
      $ref: '#/$defs/StepPlayer',
    },
    Badge: {
      $ref: '#/$defs/Badge',
    },
    Caption: {
      $ref: '#/$defs/Caption',
    },
    Carousel: {
      $ref: '#/$defs/Carousel',
    },
    Flashcard: {
      $ref: '#/$defs/Flashcard',
    },
    Image: {
      $ref: '#/$defs/Image',
    },
    Label: {
      $ref: '#/$defs/Label',
    },
    Link: {
      $ref: '#/$defs/Link',
    },
    Table: {
      $ref: '#/$defs/Table',
    },
    Text: {
      $ref: '#/$defs/Text',
    },
    Title: {
      $ref: '#/$defs/Title',
    },
    Chart: {
      $ref: '#/$defs/Chart',
    },
    Metric: {
      $ref: '#/$defs/Metric',
    },
    Meter: {
      $ref: '#/$defs/Meter',
    },
    ComparisonBars: {
      $ref: '#/$defs/ComparisonBars',
    },
    SearchImage: {
      $ref: '#/$defs/SearchImage',
    },
    Map: {
      $ref: '#/$defs/Map',
    },
    MapMarker: {
      $ref: '#/$defs/MapMarker',
    },
    Svg: {
      $ref: '#/$defs/Svg',
    },
    Circle: {
      $ref: '#/$defs/Circle',
    },
    Ellipse: {
      $ref: '#/$defs/Ellipse',
    },
    Rect: {
      $ref: '#/$defs/Rect',
    },
    Line: {
      $ref: '#/$defs/Line',
    },
    Path: {
      $ref: '#/$defs/Path',
    },
    Polyline: {
      $ref: '#/$defs/Polyline',
    },
    Polygon: {
      $ref: '#/$defs/Polygon',
    },
    G: {
      $ref: '#/$defs/G',
    },
    SvgText: {
      $ref: '#/$defs/SvgText',
    },
  },
  required: [
    'Rayleigh',
    'Simulation',
    'Calculator',
    'Visualization',
    'Col',
    'Row',
    'Box',
    'Grid',
    'Card',
    'Disclosure',
    'ViewSwitcher',
    'Divider',
    'Spacer',
    'Form',
    'Button',
    'Checkbox',
    'DatePicker',
    'Input',
    'NumberField',
    'RadioGroup',
    'SegmentedControl',
    'Select',
    'Slider',
    'TextArea',
    'Timer',
    'StepPlayer',
    'Badge',
    'Caption',
    'Carousel',
    'Flashcard',
    'Image',
    'Label',
    'Link',
    'Table',
    'Text',
    'Title',
    'Chart',
    'Metric',
    'Meter',
    'ComparisonBars',
    'SearchImage',
    'Map',
    'MapMarker',
    'Svg',
    'Circle',
    'Ellipse',
    'Rect',
    'Line',
    'Path',
    'Polyline',
    'Polygon',
    'G',
    'SvgText',
  ],
  additionalProperties: false,
  $defs: {
    Rayleigh: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
        },
        separation: {
          type: 'number',
          minimum: 0.2,
          maximum: 3,
        },
        wavelength: {
          type: 'number',
          minimum: 380,
          maximum: 750,
        },
        aperture: {
          type: 'number',
          minimum: 10,
          maximum: 300,
        },
      },
      required: ['title'],
      additionalProperties: false,
      description:
        'Compatibility adapter for stored OpenUI Rayleigh programs. Uses the same Intelligence UI demonstration program, controls, field and plot renderer as all physics. New physical models should use a native demonstration node with freely composed mathematical views. Arguments: title, separation in reference Airy radii (default 2.4), wavelength in nm (default 550), aperture diameter in mm (default 100). Equal incoherent source intensities add through an ideal circular pupil; no network or generated executable code.',
    },
    Simulation: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
        },
        speed: {
          type: 'number',
          minimum: 1,
          maximum: 50,
        },
        angle: {
          type: 'number',
          minimum: 5,
          maximum: 85,
        },
        gravity: {
          type: 'number',
          minimum: 1,
          maximum: 25,
        },
      },
      required: ['title'],
      additionalProperties: false,
      description:
        'Interactive ideal projectile lab without air resistance. Arguments: title, initial speed (1–50 m/s, default 20), angle (5–85 degrees, default 45), gravity (1–25 m/s², default 9.81). Editable parameters, trajectory, position/time readout, play/pause, scrub and reset run locally. Compose with Text, Chart and Card for physics lessons. Not a general physics engine.',
    },
    Calculator: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
      },
      additionalProperties: false,
      description:
        'A working local pocket calculator with decimal input, + − × ÷, clear, backspace and keyboard support. Prefer this over drawing calculator buttons.',
    },
    Visualization: {
      type: 'object',
      properties: {
        template: {
          type: 'string',
        },
        title: {
          type: 'string',
        },
        payload: {
          type: 'object',
          propertyNames: {
            type: 'string',
          },
          additionalProperties: {},
        },
        accessibilitySummary: {
          type: 'string',
        },
        caption: {
          type: 'string',
        },
      },
      required: ['template', 'title', 'payload'],
      additionalProperties: false,
      description:
        'Embed a native visual card from the existing template set. Use this component for static and interactive charts, function graphs, diagrams, timelines, comparisons, simulations and illustrations. The arguments are the template name, a short title, the template payload and an accessibility summary, in that order; the summary and caption are optional. The payload is the template inner data, for example {"categories":["A","B"],"series":[{"name":"Values","data":[1,2]}]}. Write values as JSON numbers (12.5, not "12.5" or "12.5%"), use null for a missing value, keep series an array of {name,data} objects, and keep each series under 5000 points (about 200 reads best). For rows of facts use Table instead. Never pass a versioned visualization envelope here: template, title, payload and accessibilitySummary are separate arguments. Payload expressions can read $state; compose this component with controls when interaction helps.',
    },
    Col: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        gap: {
          type: 'number',
        },
        align: {
          type: 'string',
          enum: ['start', 'center', 'end', 'stretch'],
        },
      },
      required: ['children'],
      additionalProperties: false,
      description: 'Vertical layout. Without gap it spaces blocks like an article.',
    },
    Node: {},
    Row: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        gap: {
          type: 'number',
        },
        align: {
          type: 'string',
          enum: ['start', 'center', 'end', 'stretch'],
        },
        justify: {
          type: 'string',
          enum: ['start', 'center', 'end', 'between'],
        },
        wrap: {
          type: 'boolean',
        },
      },
      required: ['children'],
      additionalProperties: false,
      description:
        'Horizontal layout; items are vertically centered and wrap on narrow screens. Use Col for a heading followed by explanatory text. Set wrap=false only for deliberately compact rows.',
    },
    Box: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        direction: {
          type: 'string',
          enum: ['row', 'col'],
        },
        gap: {
          type: 'number',
        },
        padding: {
          type: 'number',
        },
        background: {
          $ref: '#/$defs/Color',
        },
        radius: {
          $ref: '#/$defs/Radius',
        },
        border: {
          type: 'boolean',
        },
        width: {
          $ref: '#/$defs/Length',
        },
        height: {
          $ref: '#/$defs/Length',
        },
        flex: {
          type: 'number',
        },
        align: {
          type: 'string',
          enum: ['start', 'center', 'end', 'stretch'],
        },
        justify: {
          type: 'string',
          enum: ['start', 'center', 'end', 'between'],
        },
        wrap: {
          type: 'boolean',
        },
      },
      additionalProperties: false,
      description: 'Flex container, a column by default. radius also clips the content.',
    },
    Color: {
      type: 'string',
    },
    Radius: {
      anyOf: [
        {
          type: 'string',
          enum: ['sm', 'md', 'lg', 'xl', 'full'],
        },
        {
          type: 'number',
        },
      ],
    },
    Length: {
      type: ['number', 'string'],
    },
    Grid: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        columns: {
          type: 'number',
        },
        minChildWidth: {
          type: 'number',
        },
        gap: {
          type: 'number',
        },
      },
      required: ['children'],
      additionalProperties: false,
      description:
        'Equal columns (default 2), dropping columns on narrow screens. minChildWidth defaults to 180px; set it to 0 only for deliberately compact grids such as keypads.',
    },
    Card: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        variant: {
          type: 'string',
          enum: ['outline', 'soft'],
        },
        padding: {
          type: 'number',
        },
        gap: {
          type: 'number',
        },
      },
      required: ['children'],
      additionalProperties: false,
      description:
        'Borderless semantic group with compact spacing. Prefer plain Col for a continuous explanation; soft adds a subtle filled surface for a distinct summary. Avoid nesting cards.',
    },
    Disclosure: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        defaultOpen: {
          type: 'boolean',
        },
      },
      required: ['label', 'children'],
      additionalProperties: false,
      description:
        'Expandable supporting content. Use for derivation steps, assumptions or optional controls; keep the primary result visible.',
    },
    ViewSwitcher: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        views: {
          minItems: 2,
          maxItems: 4,
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
              },
              label: {
                type: 'string',
              },
              children: {
                type: 'array',
                items: {
                  $ref: '#/$defs/Node',
                },
              },
            },
            required: ['id', 'label', 'children'],
            additionalProperties: false,
          },
        },
      },
      required: ['label', 'views'],
      additionalProperties: false,
      description:
        'Switch between 2–4 alternative views of the same subject, such as a chart and its dataset, or two scenarios. Each view needs a distinct stable id and a short label. The first view opens by default. Keep primary controls outside the switcher if they apply to every view.',
    },
    Divider: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    Spacer: {
      type: 'object',
      properties: {},
      additionalProperties: false,
      description: 'Fills the free space in a Row.',
    },
    Form: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
      },
      required: ['children'],
      additionalProperties: false,
      description: 'Groups fields; their values go with any @ToAssistant inside.',
    },
    Button: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        action: {
          $ref: '#/$defs/ActionExpression',
        },
        variant: {
          type: 'string',
          enum: ['solid', 'outline', 'soft', 'ghost'],
        },
        color: {
          type: 'string',
          enum: ['primary', 'danger', 'success'],
        },
        size: {
          type: 'string',
          enum: ['sm', 'md', 'lg'],
        },
        icon: {
          type: 'string',
        },
        disabled: {
          type: 'boolean',
        },
        block: {
          type: 'boolean',
        },
      },
      required: ['label'],
      additionalProperties: false,
      description:
        'icon is a registry glyph name. Reserve solid primary for the single main action; use ghost or soft for reset and secondary actions, and use block only for deliberate full-width form submission.',
    },
    ActionExpression: {
      anyOf: [
        {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              const: 'open_url',
            },
            url: {
              type: 'string',
            },
          },
          required: ['type', 'url'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              const: 'continue_conversation',
            },
            context: {
              type: 'string',
            },
          },
          required: ['type'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            type: {
              type: 'string',
            },
            params: {
              type: 'object',
              propertyNames: {
                type: 'string',
              },
              additionalProperties: {},
            },
          },
          required: ['type'],
          additionalProperties: false,
        },
      ],
    },
    Checkbox: {
      type: 'object',
      properties: {
        checked: {
          type: 'boolean',
        },
        label: {
          type: 'string',
        },
        lineThrough: {
          type: 'boolean',
        },
      },
      required: ['checked', 'label'],
      additionalProperties: false,
      description: 'lineThrough strikes the label when checked, for to-do lists.',
    },
    DatePicker: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
        },
        label: {
          type: 'string',
        },
        min: {
          type: 'string',
        },
        max: {
          type: 'string',
        },
      },
      required: ['value'],
      additionalProperties: false,
      description: 'Dates are "YYYY-MM-DD".',
    },
    Input: {
      type: 'object',
      properties: {
        value: {
          type: ['string', 'number'],
        },
        label: {
          type: 'string',
        },
        type: {
          type: 'string',
          enum: ['text', 'number'],
        },
        placeholder: {
          type: 'string',
        },
      },
      required: ['value'],
      additionalProperties: false,
      description: 'Text or number field; a number field stores numbers.',
    },
    NumberField: {
      type: 'object',
      properties: {
        value: {
          type: 'number',
        },
        label: {
          type: 'string',
        },
        min: {
          type: 'number',
        },
        max: {
          type: 'number',
        },
        step: {
          type: 'number',
          exclusiveMinimum: 0,
        },
      },
      required: ['value', 'label'],
      additionalProperties: false,
      description:
        'Precise numeric input with keyboard stepping. Bind the first argument to numeric state. Initial value must be within the optional inclusive bounds. Omit bounds with null and put units in the label.',
    },
    RadioGroup: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
        },
        options: {
          type: 'array',
          items: {
            anyOf: [
              {
                type: 'string',
              },
              {
                type: 'object',
                properties: {
                  value: {
                    type: 'string',
                  },
                  label: {
                    type: 'string',
                  },
                  description: {
                    type: 'string',
                  },
                },
                required: ['value', 'label'],
                additionalProperties: false,
              },
            ],
          },
        },
        label: {
          type: 'string',
        },
        variant: {
          type: 'string',
          enum: ['list', 'pills', 'cards'],
        },
      },
      required: ['value', 'options'],
      additionalProperties: false,
      description: 'pills for short choices; cards for choices that need a description line.',
    },
    SegmentedControl: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
        },
        options: {
          type: 'array',
          items: {
            anyOf: [
              {
                type: 'string',
              },
              {
                type: 'object',
                properties: {
                  value: {
                    type: 'string',
                  },
                  label: {
                    type: 'string',
                  },
                },
                required: ['value', 'label'],
                additionalProperties: false,
              },
            ],
          },
        },
        block: {
          type: 'boolean',
        },
      },
      required: ['value', 'options'],
      additionalProperties: false,
      description: '2 to 4 short choices in a row.',
    },
    Select: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
        },
        options: {
          type: 'array',
          items: {
            anyOf: [
              {
                type: 'string',
              },
              {
                type: 'object',
                properties: {
                  value: {
                    type: 'string',
                  },
                  label: {
                    type: 'string',
                  },
                },
                required: ['value', 'label'],
                additionalProperties: false,
              },
            ],
          },
        },
        label: {
          type: 'string',
        },
        placeholder: {
          type: 'string',
        },
      },
      required: ['value', 'options'],
      additionalProperties: false,
      description: 'Dropdown, for long option lists.',
    },
    Slider: {
      type: 'object',
      properties: {
        value: {
          type: 'number',
        },
        min: {
          type: 'number',
        },
        max: {
          type: 'number',
        },
        step: {
          type: 'number',
        },
        label: {
          type: 'string',
        },
        unit: {
          type: 'string',
        },
        marks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              value: {
                type: 'number',
              },
              label: {
                type: 'string',
              },
            },
            required: ['value', 'label'],
            additionalProperties: false,
          },
        },
      },
      required: ['value', 'min', 'max'],
      additionalProperties: false,
      description: 'Shows label and value; unit like "%" or "$" formats the value.',
    },
    TextArea: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
        },
        label: {
          type: 'string',
        },
        placeholder: {
          type: 'string',
        },
        rows: {
          type: 'number',
        },
      },
      required: ['value'],
      additionalProperties: false,
    },
    Timer: {
      type: 'object',
      properties: {
        seconds: {
          type: 'number',
        },
        label: {
          type: 'string',
        },
      },
      required: ['seconds'],
      additionalProperties: false,
      description:
        'Countdown with start, pause and reset. It counts the bound seconds down to 0, so other statements can react, e.g. $left == 0.',
    },
    StepPlayer: {
      type: 'object',
      properties: {
        index: {
          type: 'number',
        },
        steps: {
          minItems: 2,
          maxItems: 32,
          type: 'array',
          items: {
            type: 'string',
          },
        },
        label: {
          type: 'string',
        },
        intervalMs: {
          type: 'number',
          minimum: 400,
          maximum: 10000,
        },
      },
      required: ['index', 'steps', 'label'],
      additionalProperties: false,
      description:
        'Navigate a worked example frame by frame, or play it once. Bind index to a zero-based numeric $state variable initialized to 0. Use that variable to select data for a separate chart, metric or explanation.',
    },
    Badge: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
        color: {
          type: 'string',
          enum: ['neutral', 'info', 'success', 'warning', 'danger', 'purple', 'pink'],
        },
      },
      required: ['text'],
      additionalProperties: false,
      description: 'Short status or numeric score. Use warning for an orange rating/score tone.',
    },
    Caption: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
      },
      required: ['text'],
      additionalProperties: false,
      description: 'Small secondary text.',
    },
    Carousel: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
      },
      required: ['children'],
      additionalProperties: false,
      description:
        'Horizontally scrolling result cards. For place, product or media results make each child a plain Col: Image, Row([Title(name,"sm"), Badge(score,"warning")]), Caption(location), Caption(one-sentence description), then at most two compact actions. Omit the Badge when no score exists; do not wrap the child in Card.',
    },
    Flashcard: {
      type: 'object',
      properties: {
        front: {
          type: 'string',
        },
        back: {
          type: 'string',
        },
        label: {
          type: 'string',
        },
      },
      required: ['front', 'back'],
      additionalProperties: false,
      description: 'A study card that flips on click.',
    },
    Image: {
      type: 'object',
      properties: {
        src: {
          type: 'string',
        },
        alt: {
          type: 'string',
        },
        caption: {
          type: 'string',
        },
      },
      required: ['src', 'alt'],
      additionalProperties: false,
      description: 'Image from a known web URL. Never invent image URLs.',
    },
    Label: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
      },
      required: ['text'],
      additionalProperties: false,
      description: 'Field or group label.',
    },
    Link: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
        url: {
          type: 'string',
        },
      },
      required: ['text', 'url'],
      additionalProperties: false,
      description: 'Opens a web URL.',
    },
    Table: {
      type: 'object',
      properties: {
        columns: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: {
                type: 'string',
              },
              label: {
                type: 'string',
              },
            },
            required: ['key', 'label'],
            additionalProperties: false,
          },
        },
        rows: {
          type: 'array',
          items: {
            type: 'object',
            propertyNames: {
              type: 'string',
            },
            additionalProperties: {},
          },
        },
        caption: {
          type: 'string',
        },
        sortable: {
          type: 'boolean',
        },
      },
      required: ['columns', 'rows'],
      additionalProperties: false,
      description:
        'Data table. columns are {key,label}; rows use those keys. Set sortable=true to let readers reorder by any column. Only the first 100 supplied rows are shown and sortable.',
    },
    Text: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
        size: {
          type: 'string',
          enum: ['xs', 'sm', 'md', 'lg'],
        },
        color: {
          $ref: '#/$defs/Color',
        },
        weight: {
          type: 'string',
          enum: ['normal', 'medium', 'semibold'],
        },
      },
      required: ['text'],
      additionalProperties: false,
      description: 'Plain text paragraph. Use expressions for live results.',
    },
    Title: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
        size: {
          type: 'string',
          enum: ['sm', 'md', 'lg', 'xl', '2xl', '3xl'],
        },
        color: {
          $ref: '#/$defs/Color',
        },
      },
      required: ['text'],
      additionalProperties: false,
      description: 'Compact heading. The default sm size is the media-card title size.',
    },
    Chart: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['bar', 'line', 'area', 'pie', 'donut', 'scatter'],
        },
        data: {
          type: 'array',
          items: {
            type: 'object',
            propertyNames: {
              type: 'string',
            },
            additionalProperties: {
              type: ['string', 'number'],
            },
          },
        },
        x: {
          type: 'string',
        },
        series: {
          type: 'array',
          items: {
            type: 'string',
          },
        },
        format: {
          type: 'string',
          enum: ['number', 'currency', 'percent'],
        },
        currency: {
          type: 'string',
        },
        stacked: {
          type: 'boolean',
        },
        height: {
          type: 'number',
        },
      },
      required: ['type', 'data'],
      additionalProperties: false,
      description:
        'Rows of data; x is the category key (a number key for scatter), series the value keys (default: every number key). percent values are like 45; currency is a code like "EUR".',
    },
    Metric: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        value: {
          type: ['number', 'string'],
        },
        detail: {
          type: 'string',
        },
        highlight: {
          type: 'boolean',
        },
      },
      required: ['label', 'value'],
      additionalProperties: false,
      description:
        'Show a measured or computed value compactly. Group related metrics in Grid. Keep units in the label or value; reserve highlight for the single key result.',
    },
    Meter: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        value: {
          type: 'number',
        },
        max: {
          type: 'number',
        },
        min: {
          type: 'number',
        },
        unit: {
          type: 'string',
        },
      },
      required: ['label', 'value', 'max'],
      additionalProperties: false,
      description:
        'Show a measured or computed value as a horizontal bar against a stated range. Min defaults to 0 and max must exceed min. Unit is an optional display suffix.',
    },
    ComparisonBars: {
      type: 'object',
      properties: {
        items: {
          minItems: 1,
          maxItems: 12,
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: {
                type: 'string',
              },
              value: {
                type: 'number',
                minimum: 0,
              },
            },
            required: ['label', 'value'],
            additionalProperties: false,
          },
        },
        unit: {
          type: 'string',
        },
        scaleMax: {
          type: 'number',
          exclusiveMinimum: 0,
        },
      },
      required: ['items'],
      additionalProperties: false,
      description:
        'Compare up to 12 nonnegative values in the same units. Bars share a zero baseline and a maximum equal to the largest value, or scaleMax when it is higher. Use scaleMax to hold the scale steady while inputs change.',
    },
    SearchImage: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
        },
        aspectRatio: {
          type: 'number',
        },
        radius: {
          $ref: '#/$defs/Radius',
        },
        fit: {
          type: 'string',
          enum: ['cover', 'contain'],
        },
      },
      required: ['query'],
      additionalProperties: false,
      description:
        'Find real photographs by a precise subject and city. Results are resolved on the server and include source links. Do not invent image URLs.',
    },
    Map: {
      type: 'object',
      properties: {
        markers: {
          type: 'array',
          items: {
            $ref: '#/$defs/MapMarker',
          },
        },
        route: {
          type: 'boolean',
        },
        selected: {
          type: 'string',
        },
        height: {
          type: 'number',
        },
      },
      required: ['markers'],
      additionalProperties: false,
      description:
        'Interactive street map with category filters, selectable places and optional driving route in marker order. Bind selected to $place. This is a route overview, not walking or turn-by-turn navigation.',
    },
    MapMarker: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
        },
        lat: {
          type: 'number',
        },
        lng: {
          type: 'number',
        },
        category: {
          type: 'string',
        },
        icon: {
          type: 'string',
        },
        place: {
          type: 'string',
        },
      },
      required: ['label'],
      additionalProperties: false,
      description:
        'A named place. Use place="landmark, city, country" to resolve real coordinates. Supply lat/lng only when verified; never guess. Max 12 markers per map.',
    },
    Svg: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        viewBox: {
          type: 'string',
        },
        width: {
          $ref: '#/$defs/Length',
        },
        height: {
          $ref: '#/$defs/Length',
        },
      },
      required: ['children', 'viewBox'],
      additionalProperties: false,
      description:
        'A drawing for steps, parts, mechanisms, diagrams and layouts. Scales to its width; its shapes take expressions, so state can move them.',
    },
    Circle: {
      type: 'object',
      properties: {
        cx: {
          type: 'number',
        },
        cy: {
          type: 'number',
        },
        r: {
          type: 'number',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['cx', 'cy', 'r'],
      additionalProperties: false,
    },
    Ellipse: {
      type: 'object',
      properties: {
        cx: {
          type: 'number',
        },
        cy: {
          type: 'number',
        },
        rx: {
          type: 'number',
        },
        ry: {
          type: 'number',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['cx', 'cy', 'rx', 'ry'],
      additionalProperties: false,
    },
    Rect: {
      type: 'object',
      properties: {
        x: {
          type: 'number',
        },
        y: {
          type: 'number',
        },
        width: {
          type: 'number',
        },
        height: {
          type: 'number',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
        rx: {
          type: 'number',
        },
      },
      required: ['x', 'y', 'width', 'height'],
      additionalProperties: false,
    },
    Line: {
      type: 'object',
      properties: {
        x1: {
          type: 'number',
        },
        y1: {
          type: 'number',
        },
        x2: {
          type: 'number',
        },
        y2: {
          type: 'number',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['x1', 'y1', 'x2', 'y2'],
      additionalProperties: false,
    },
    Path: {
      type: 'object',
      properties: {
        d: {
          type: 'string',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['d'],
      additionalProperties: false,
    },
    Polyline: {
      type: 'object',
      properties: {
        points: {
          type: 'string',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['points'],
      additionalProperties: false,
      description: 'points like "0,0 10,5 20,0".',
    },
    Polygon: {
      type: 'object',
      properties: {
        points: {
          type: 'string',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        stroke: {
          $ref: '#/$defs/Color',
        },
        strokeWidth: {
          type: 'number',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['points'],
      additionalProperties: false,
    },
    G: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: {
            $ref: '#/$defs/Node',
          },
        },
        transform: {
          type: 'string',
        },
        opacity: {
          type: 'number',
        },
      },
      required: ['children'],
      additionalProperties: false,
      description: 'Group; transform like "rotate(30 50 50)" or "translate(10 0)".',
    },
    SvgText: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
        },
        x: {
          type: 'number',
        },
        y: {
          type: 'number',
        },
        size: {
          type: 'number',
        },
        fill: {
          $ref: '#/$defs/Color',
        },
        anchor: {
          type: 'string',
          enum: ['start', 'middle', 'end'],
        },
        weight: {
          type: 'string',
          enum: ['normal', 'medium', 'semibold'],
        },
      },
      required: ['text', 'x', 'y'],
      additionalProperties: false,
    },
  },
  functions: {
    Append: {
      description: 'Copy of the list with item added at the end',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          item: {},
        },
        required: ['list', 'item'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Prepend: {
      description: 'Copy of the list with item added at the start',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          item: {},
        },
        required: ['list', 'item'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Concat: {
      description: 'Joins two lists',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          more: {
            type: 'array',
            items: {},
          },
        },
        required: ['list', 'more'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Remove: {
      description:
        'Copy without the items whose field equals value; field "" compares the items themselves',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          value: {},
        },
        required: ['list', 'field', 'value'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    RemoveAt: {
      description: 'Copy without the item at index (0-based; negative counts from the end)',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          index: {
            type: 'number',
          },
        },
        required: ['list', 'index'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Update: {
      description: 'Copy where items whose field equals value get setField set to setValue',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          value: {},
          setField: {
            type: 'string',
          },
          setValue: {},
        },
        required: ['list', 'field', 'value', 'setField', 'setValue'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Toggle: {
      description: 'Adds item if missing, removes it if present (a set of strings or numbers)',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          item: {},
        },
        required: ['list', 'item'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Includes: {
      description: 'True if the list has item, or the text contains it',
      params: {
        type: 'object',
        properties: {
          list: {
            anyOf: [
              {
                type: 'array',
                items: {},
              },
              {
                type: 'string',
              },
            ],
          },
          item: {},
        },
        required: ['list', 'item'],
        additionalProperties: false,
      },
      returns: {
        type: 'boolean',
      },
    },
    Find: {
      description: 'First item whose field equals value, or null',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          value: {},
        },
        required: ['list', 'field', 'value'],
        additionalProperties: false,
      },
      returns: {},
    },
    IndexOf: {
      description: 'Index of item in the list, or -1',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          item: {},
        },
        required: ['list', 'item'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Take: {
      description: 'The first n items; a negative n takes the last n',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          n: {
            type: 'number',
          },
        },
        required: ['list', 'n'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Slice: {
      description:
        'Items, or characters of text, from start up to end (not included); negative counts from the end',
      params: {
        type: 'object',
        properties: {
          list: {
            anyOf: [
              {
                type: 'array',
                items: {},
              },
              {
                type: 'string',
              },
            ],
          },
          start: {
            type: 'number',
          },
          end: {
            type: 'number',
          },
        },
        required: ['list', 'start'],
        additionalProperties: false,
      },
      returns: {
        anyOf: [
          {
            type: 'array',
            items: {},
          },
          {
            type: 'string',
          },
        ],
      },
    },
    Unique: {
      description: 'Distinct items in first-seen order',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Reverse: {
      description: 'Copy in reverse order',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Range: {
      description:
        'Numbers from start up to end (not included) by step (default 1), e.g. @Range(0, 3) is [0, 1, 2]',
      params: {
        type: 'object',
        properties: {
          start: {
            type: 'number',
          },
          end: {
            type: 'number',
          },
          step: {
            type: 'number',
          },
        },
        required: ['start', 'end'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'number',
        },
      },
    },
    Pick: {
      description:
        'A random item, or null for an empty list; draws anew each time, so call it inside @Set',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {},
    },
    Shuffle: {
      description: 'Copy in random order; call it inside @Set',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Flatten: {
      description: 'One list from a list of lists, e.g. [[1, 2], [3]] is [1, 2, 3]',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Chunk: {
      description: 'The list cut into lists of size items, e.g. for weeks of 7 days or pages',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          size: {
            type: 'number',
          },
        },
        required: ['list', 'size'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'array',
          items: {},
        },
      },
    },
    Pow: {
      description: 'base raised to exponent',
      params: {
        type: 'object',
        properties: {
          base: {
            type: 'number',
          },
          exponent: {
            type: 'number',
          },
        },
        required: ['base', 'exponent'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Sqrt: {
      description: 'Square root; null for a negative number',
      params: {
        type: 'object',
        properties: {
          number: {
            type: 'number',
          },
        },
        required: ['number'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Random: {
      description:
        'Random number from min to max (integer true: a whole number, max included); draws anew each time, so call it inside @Set',
      params: {
        type: 'object',
        properties: {
          min: {
            type: 'number',
          },
          max: {
            type: 'number',
          },
          integer: {
            type: 'boolean',
          },
        },
        required: ['min', 'max'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Clamp: {
      description: 'number kept between min and max',
      params: {
        type: 'object',
        properties: {
          number: {
            type: 'number',
          },
          min: {
            type: 'number',
          },
          max: {
            type: 'number',
          },
        },
        required: ['number', 'min', 'max'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Percent: {
      description: 'part / total * 100, e.g. @Percent(3, 4) is 75; 0 when total is 0',
      params: {
        type: 'object',
        properties: {
          part: {
            type: 'number',
          },
          total: {
            type: 'number',
          },
        },
        required: ['part', 'total'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Lerp: {
      description: 'The value a fraction t of the way from a to b',
      params: {
        type: 'object',
        properties: {
          a: {
            type: 'number',
          },
          b: {
            type: 'number',
          },
          t: {
            type: 'number',
          },
        },
        required: ['a', 'b', 't'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Allocate: {
      description:
        'Splits total in proportion to weights, rounded to decimals (default 2), so the parts add up to exactly total, e.g. @Allocate(100, [1, 1, 1]) is [33.34, 33.33, 33.33]',
      params: {
        type: 'object',
        properties: {
          total: {
            type: 'number',
          },
          weights: {
            type: 'array',
            items: {
              type: 'number',
            },
          },
          decimals: {
            type: 'number',
          },
        },
        required: ['total', 'weights'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'number',
        },
      },
    },
    Payment: {
      description:
        'Payment per period that repays principal over periods at rate percent per period, e.g. a 30-year loan at 6% a year: @Payment(300000, 6 / 12, 360)',
      params: {
        type: 'object',
        properties: {
          principal: {
            type: 'number',
          },
          rate: {
            type: 'number',
          },
          periods: {
            type: 'number',
          },
        },
        required: ['principal', 'rate', 'periods'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Convert: {
      description:
        'value from one unit to another: mm cm m km in ft yd mi; mg g kg oz lb st; ml l tsp tbsp floz cup pt qt gal (US); m/s km/h mph kn; m2 km2 ft2 ha acre; c f k',
      params: {
        type: 'object',
        properties: {
          value: {
            type: 'number',
          },
          from: {
            type: 'string',
          },
          to: {
            type: 'string',
          },
        },
        required: ['value', 'from', 'to'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    Format: {
      description:
        'Number as text: "number" 12,345.6, "currency" $12,345.68 (currency is a code like "EUR"), "percent" 45 -> 45%, "compact" 1.2M ($1.2M with a currency)',
      params: {
        type: 'object',
        properties: {
          value: {
            type: 'number',
          },
          kind: {
            type: 'string',
            enum: ['number', 'currency', 'percent', 'compact'],
          },
          decimals: {
            type: 'number',
          },
          currency: {
            type: 'string',
          },
        },
        required: ['value'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Join: {
      description:
        'Joins the items (or their field) into text with sep (default ", "), skipping nulls',
      params: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            items: {},
          },
          sep: {
            type: 'string',
          },
          field: {
            type: 'string',
          },
        },
        required: ['list'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Plural: {
      description:
        'Count and word: @Plural(1, "guest") is "1 guest", 3 gives "3 guests"; plural defaults to word + "s"',
      params: {
        type: 'object',
        properties: {
          n: {
            type: 'number',
          },
          word: {
            type: 'string',
          },
          plural: {
            type: 'string',
          },
        },
        required: ['n', 'word'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Pad: {
      description: 'Pads the start of value to length with char (default "0"), e.g. 7 -> "07"',
      params: {
        type: 'object',
        properties: {
          value: {
            type: ['string', 'number'],
          },
          length: {
            type: 'number',
          },
          char: {
            type: 'string',
          },
        },
        required: ['value', 'length'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Upper: {
      description: 'Text in upper case',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
        },
        required: ['text'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Lower: {
      description: 'Text in lower case',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
        },
        required: ['text'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Trim: {
      description: 'Text without spaces at the start and end',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
        },
        required: ['text'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Capitalize: {
      description: 'Each word with a capital first letter, e.g. "new york" is "New York"',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
        },
        required: ['text'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Split: {
      description:
        'List of the parts of text between sep (default ","), each trimmed, empty parts dropped, e.g. @Split("a, b,,c") is ["a", "b", "c"]',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
          sep: {
            type: 'string',
          },
        },
        required: ['text'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'string',
        },
      },
    },
    Replace: {
      description: 'Text with every find replaced by replacement',
      params: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
          },
          find: {
            type: 'string',
          },
          replacement: {
            type: 'string',
          },
        },
        required: ['text', 'find', 'replacement'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Duration: {
      description: 'Seconds as text: "short" 1h 20m, 4m 05s, 45s (default); "clock" 1:20:00, 4:05',
      params: {
        type: 'object',
        properties: {
          seconds: {
            type: 'number',
          },
          style: {
            type: 'string',
            enum: ['short', 'clock'],
          },
        },
        required: ['seconds'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Default: {
      description:
        'value, or fallback when value is null, "" or not a number, e.g. an empty number input: @Default($weight, 0)',
      params: {
        type: 'object',
        properties: {
          value: {},
          fallback: {},
        },
        required: ['fallback'],
        additionalProperties: false,
      },
      returns: {},
    },
    MixColor: {
      description:
        'The hex color a fraction t of the way from one hex color to another, e.g. @MixColor("#ffffff", "#0285ff", 0.5) for a heatmap or a tint',
      params: {
        type: 'object',
        properties: {
          from: {
            type: 'string',
          },
          to: {
            type: 'string',
          },
          t: {
            type: 'number',
          },
        },
        required: ['from', 'to', 't'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Now: {
      description: 'The current date and time as an ISO string',
      params: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    Today: {
      description: 'Today\'s date in the viewer\'s time zone, as "YYYY-MM-DD"',
      params: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    FormatDate: {
      description:
        'A date as text: "date" Oct 9, 2026 (default), "short" Oct 9, "long" Friday, October 9, 2026, "weekday" Fri, "month" Oct 2026, "time" 9:30 PM, "datetime", "iso" 2026-10-09. Dates are "YYYY-MM-DD", ISO or a timestamp',
      params: {
        type: 'object',
        properties: {
          date: {
            type: ['string', 'number'],
          },
          style: {
            type: 'string',
            enum: ['date', 'short', 'long', 'weekday', 'month', 'time', 'datetime', 'iso'],
          },
        },
        required: ['date'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    AddDays: {
      description: 'The date days later (negative: earlier), as "YYYY-MM-DD"',
      params: {
        type: 'object',
        properties: {
          date: {
            type: ['string', 'number'],
          },
          days: {
            type: 'number',
          },
        },
        required: ['date', 'days'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    AddMonths: {
      description:
        'The date months later (negative: earlier), kept within the month (Jan 31 + 1 is Feb 28), as "YYYY-MM-DD"; 12 months is a year',
      params: {
        type: 'object',
        properties: {
          date: {
            type: ['string', 'number'],
          },
          months: {
            type: 'number',
          },
        },
        required: ['date', 'months'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    DaysBetween: {
      description: 'Calendar days from one date to another (negative if to is earlier)',
      params: {
        type: 'object',
        properties: {
          from: {
            type: ['string', 'number'],
          },
          to: {
            type: ['string', 'number'],
          },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    MonthsBetween: {
      description:
        'Whole months from one date to another (negative if to is earlier); @Floor(@MonthsBetween(birthday, @Today()) / 12) is an age',
      params: {
        type: 'object',
        properties: {
          from: {
            type: ['string', 'number'],
          },
          to: {
            type: ['string', 'number'],
          },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
      returns: {
        type: 'number',
      },
    },
    StartOf: {
      description: 'First day of the date\'s "week" (Monday), "month" or "year", as "YYYY-MM-DD"',
      params: {
        type: 'object',
        properties: {
          date: {
            type: ['string', 'number'],
          },
          unit: {
            type: 'string',
            enum: ['week', 'month', 'year'],
          },
        },
        required: ['date', 'unit'],
        additionalProperties: false,
      },
      returns: {
        type: 'string',
      },
    },
    GroupBy: {
      description:
        'One row per distinct key, in first-seen order; value is agg of field (default "sum"), or the row count without a field',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          key: {
            type: 'string',
          },
          field: {
            type: 'string',
          },
          agg: {
            type: 'string',
            enum: ['sum', 'avg', 'count', 'min', 'max'],
          },
        },
        required: ['rows', 'key'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            key: {
              type: ['string', 'number'],
            },
            value: {
              type: 'number',
            },
          },
          required: ['key', 'value'],
          additionalProperties: false,
        },
      },
    },
    Pivot: {
      description:
        'One row per rowKey value with a column per colKey value holding agg of field, for stacked or grouped charts',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          rowKey: {
            type: 'string',
          },
          colKey: {
            type: 'string',
          },
          field: {
            type: 'string',
          },
          agg: {
            type: 'string',
            enum: ['sum', 'avg', 'count', 'min', 'max'],
          },
        },
        required: ['rows', 'rowKey', 'colKey'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'object',
          propertyNames: {
            type: 'string',
          },
          additionalProperties: {
            type: ['string', 'number'],
          },
        },
      },
    },
    Top: {
      description: 'The n rows with the largest field ("asc": the smallest)',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          n: {
            type: 'number',
          },
          direction: {
            type: 'string',
            enum: ['desc', 'asc'],
          },
        },
        required: ['rows', 'field', 'n'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Between: {
      description:
        'Rows whose field is from min to max, both included; compares numbers, or text such as "YYYY-MM-DD" dates. Leave min or max null for an open end',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          min: {},
          max: {},
        },
        required: ['rows', 'field'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Bucket: {
      description:
        'Rows per day, week (from Monday) or month of dateField, in date order, empty periods 0 for sum and count; key is "YYYY-MM-DD", or "YYYY-MM" for months',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          dateField: {
            type: 'string',
          },
          unit: {
            type: 'string',
            enum: ['day', 'week', 'month'],
          },
          field: {
            type: 'string',
          },
          agg: {
            type: 'string',
            enum: ['sum', 'avg', 'count', 'min', 'max'],
          },
        },
        required: ['rows', 'dateField', 'unit'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            key: {
              type: ['string', 'number'],
            },
            value: {
              type: 'number',
            },
          },
          required: ['key', 'value'],
          additionalProperties: false,
        },
      },
    },
    Cumulative: {
      description:
        'Copy of the rows with field replaced by its running total (field "" for a list of numbers)',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
        },
        required: ['rows', 'field'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    MovingAvg: {
      description:
        'Copy of the rows with field replaced by the average of its last window values (field "" for a list of numbers)',
      params: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {},
          },
          field: {
            type: 'string',
          },
          window: {
            type: 'number',
          },
        },
        required: ['rows', 'field', 'window'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {},
      },
    },
    Change: {
      description:
        'Percent change from previous to current, e.g. @Change(120, 100) is 20; null when previous is 0',
      params: {
        type: 'object',
        properties: {
          current: {
            type: 'number',
          },
          previous: {
            type: 'number',
          },
        },
        required: ['current', 'previous'],
        additionalProperties: false,
      },
      returns: {
        type: ['number', 'null'],
      },
    },
    Histogram: {
      description:
        "Counts numbers into equal-width bins (value is the count); min and max fix the range, default the data's",
      params: {
        type: 'object',
        properties: {
          values: {
            type: 'array',
            items: {
              type: 'number',
            },
          },
          bins: {
            type: 'number',
          },
          min: {
            type: 'number',
          },
          max: {
            type: 'number',
          },
        },
        required: ['values', 'bins'],
        additionalProperties: false,
      },
      returns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            key: {
              type: 'string',
            },
            value: {
              type: 'number',
            },
            start: {
              type: 'number',
            },
            end: {
              type: 'number',
            },
          },
          required: ['key', 'value', 'start', 'end'],
          additionalProperties: false,
        },
      },
    },
    Stats: {
      description: 'Summary of numbers, all zeros for an empty list',
      params: {
        type: 'object',
        properties: {
          values: {
            type: 'array',
            items: {
              type: 'number',
            },
          },
        },
        required: ['values'],
        additionalProperties: false,
      },
      returns: {
        type: 'object',
        properties: {
          count: {
            type: 'number',
          },
          min: {
            type: 'number',
          },
          max: {
            type: 'number',
          },
          mean: {
            type: 'number',
          },
          median: {
            type: 'number',
          },
          stdev: {
            type: 'number',
          },
        },
        required: ['count', 'min', 'max', 'mean', 'median', 'stdev'],
        additionalProperties: false,
      },
    },
  },
} as const;
