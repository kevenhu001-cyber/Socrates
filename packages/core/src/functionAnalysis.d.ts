export interface Extremum {
  x: number;
  y: number;
  kind: 'min' | 'max';
}
export interface Intersection {
  x: number;
  y: number;
}
export interface Tangent {
  x: number;
  y: number;
  slope: number;
}
export interface IntegralResult {
  from: number;
  to: number;
  value: number | null;
}
export interface AnalysisOptions {
  zeros?: boolean;
  extrema?: boolean;
  tangents?: number[];
  integrals?: Array<[number, number]>;
}
export interface AnalysisResult {
  zeros?: number[];
  extrema?: Extremum[];
  tangents?: Tangent[];
  integrals?: IntegralResult[];
}
export function derivative(f: (x: number) => number, x: number): number | null;
export function findZeros(f: (x: number) => number, a: number, b: number): number[];
export function findExtrema(f: (x: number) => number, a: number, b: number): Extremum[];
export function findIntersections(
  f: (x: number) => number,
  g: (x: number) => number,
  a: number,
  b: number,
): Intersection[];
export function integrate(f: (x: number) => number, from: number, to: number): number | null;
export function analyseExpression(
  expression: string,
  a: number,
  b: number,
  options: AnalysisOptions | null,
): AnalysisResult;
