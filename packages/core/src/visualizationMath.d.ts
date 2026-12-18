export type FunctionPoint = [number, number | null];
export interface FunctionSample {
  /** Drawing points: the uniform grid plus bounded adaptive refinements. */
  points: FunctionPoint[];
  /** Honest uniform-grid evaluations (exact endpoints included) for tables/CSV. */
  measurements: FunctionPoint[];
  extent: [number, number];
  domain: [number, number];
  evaluator: (x: number) => number;
}

export function parseFunctionExpression(source: string): (x: number) => number;
export function robustExtent(values: number[]): [number, number];
export function sampleFunction(
  expression: string,
  domain?: [number, number],
  count?: number,
): FunctionSample;
