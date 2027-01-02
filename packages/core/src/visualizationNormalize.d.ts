export {
  VISUALIZATION_TEMPLATES,
  CATEGORY_TEMPLATES,
  GRAPH_TEMPLATES,
} from './visualizationTemplates.js';
export type { VisualizationTemplate } from './visualizationTemplates.js';

/** One point limit for the direct tool, intelligent UI nodes and prompt text. */
export declare const MAX_VISUALIZATION_POINTS: 5000;
export declare const VISUALIZATION_ITEM_LIMITS: Readonly<
  Record<'timeline' | 'process' | 'number_line' | 'comparison', readonly [number, number]>
>;

/** A finite number, `null` for an explicit gap, or `undefined` when not numeric. */
export declare function coerceNumber(value: unknown): number | null | undefined;

/** Rewrite hand-written expressions (`y = 2x²`, `3sin(x)`) to the parser's syntax. */
export declare function normalizeFunctionExpression(source: unknown): string;

/**
 * Substitute `{key}` placeholders in a formula with live panel state values.
 * Numeric substitutions are parenthesised; unknown or non-scalar keys keep
 * their literal braces.
 */
export declare function bindingKey(state: Record<string, unknown>, key: string): string;
export declare function bindFunctionExpression(
  source: string,
  state: Readonly<Record<string, unknown>>,
): string;
export declare function hasUninitializedBinding(
  source: string,
  state: Readonly<Record<string, unknown>>,
): boolean;

export interface NormalizedVisualization {
  /** The canonical spec; a non-object input is returned unchanged. */
  spec: unknown;
  /** Short English notes about every lossy repair. */
  warnings: string[];
}

/** Normalize an untrusted visualization spec without mutating it. Never throws.
 * `bindings` (live panel state) keeps `{key}` formula templates templated. */
export declare function normalizeVisualizationSpec(
  input: unknown,
  bindings?: Readonly<Record<string, unknown>>,
): NormalizedVisualization;

/** Finite, strictly increasing x coordinates on a declared line/area value axis. */
export declare function numericLineAxis(
  template: string,
  payload: { categories?: unknown; xAxisType?: unknown },
): number[] | null;

/** Header row plus data rows for the "view as table" fallback; [] when none. */
export declare function visualizationTableRows(
  input: unknown,
): Array<Array<string | number | null>>;
