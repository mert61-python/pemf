declare module '*/examples.mjs' {
  type Scenario = import('./scene').Scenario;
  export const EXAMPLES: { id: string; text: string; project?: Scenario & { region?: string; compare?: Scenario } }[];
}
declare module '*/coil-field.mjs' {
  type Coil = { on: boolean; current: number; phase: number };
  type Points = number[][];
  type Grid = { points: Points; regions: string[] };
  export const REGIONS: string[];
  export function bodyGrid(model: unknown, step?: number): Grid;
  export function cabinetToCat(placement: string, point: number[]): number[];
  export function combine(fields: Float32Array[], coils: Coil[]): Float64Array;
  export function statistics(values: Float64Array, regions: string[], region: string): { mean: number; max: number };
  export function torusFields(cabinet: object, points: Points): Float32Array[];
  export function torusRings(torus: object, center: number[]): Points[];
  export function unitFields(cabinet: object, placement: string, points: Points): Float32Array[];
}
declare module '*?raw' {
  const text: string;
  export default text;
}
