/* plotly.js-basic-dist-min ships no types. The renderer narrows the default
   export through its own minimal PlotlyLike interface, so `unknown` is the
   honest ambient shape here. */
declare module 'plotly.js-basic-dist-min' {
  const plotly: unknown;
  export default plotly;
}
