// A runnable recipe for get_ui_contract, also exercised in the chat browser test.
export const OPENUI_DASHBOARD_EXAMPLE = [
  'root = Col([Title("Study hours"), Select($group, [{value:"*",label:"All groups"},"Physics","Circuits","Mathematics"], "Subject"), summary, results], 3)',
  '$group = "*"',
  'rows = [{subject:"Physics",topic:"Waves",hours:4},{subject:"Physics",topic:"Optics",hours:2},{subject:"Circuits",topic:"RLC",hours:5}]',
  'visible = $group == "*" ? rows : @Filter(rows, "subject", "==", $group)',
  'summary = Grid([Metric("Sessions", @Count(visible)), Metric("Study hours total", @Sum(@Each(visible, "session", session.hours)), "Hours")], 2)',
  'totals = @GroupBy(visible, "topic", "hours", "sum")',
  'plot = Visualization("bar", "Hours by topic", {categories:@Each(totals, "topic", topic.key),series:[{name:"Hours",data:@Each(totals, "topic", topic.value)}],yLabel:"Hours"})',
  'results = @Count(visible) == 0 ? Text("No sessions match this subject.", "sm", "muted") : Col([plot, Table([{key:"topic",label:"Topic"},{key:"hours",label:"Hours"}], visible, "Study sessions", true)])',
].join('\n');

export const OPENUI_DASHBOARD_GUIDANCE = [
  'Use render_intelligent_ui with one openui node. Use this focused recipe for an interactive table and chart with the same filters, not a static single chart.',
  'Example rows and categories below are illustrative. Replace them with the user-provided or tool-verified rows, real units and actual filter labels in the user language; do not fabricate or silently truncate records. Choose a distinct internal value for the unfiltered option.',
  'Declare rows once, derive a filtered subset with @Filter, and compute every metric, chart series and table from that same subset. Use @GroupBy when categories repeat. Use a readable legend/axis label when multiple series have different meanings. If nothing matches, show an honest empty state. Keep the control above the results; the app provides expansion when needed.',
  'Example tool arguments: ' +
    JSON.stringify({ nodes: [{ type: 'openui', source: OPENUI_DASHBOARD_EXAMPLE }] }),
].join('\n');
