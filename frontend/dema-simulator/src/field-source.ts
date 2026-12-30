/**
 * Hocanın `coil-field.mjs` modülünün yerine geçer (yama: `cat-scene.mjs`, `field-puzzle.mjs`): aynı adlar, aynı değişkenler.
 *
 * Yedi bobinin Elmer dosyası varsa ve noktaları tutuyorsa alan ondan gelir, yoksa hocanın formülü çalışır. Farklı frekanstaki bobinler faz
 * toplamıyla toplanmaz: her frekans kendi içinde fazlı toplanır, frekansların büyüklükleri kareler toplamıyla birleşir.
 */
import * as formula from '../upstream/web/coil-field.mjs';
import type { SceneCoil } from './live';
import { type Placement, type Points, scene } from './scene';

export const { cabinetToCat, statistics, torusFields, torusRings } = formula;

type Cabinet = Parameters<typeof formula.unitFields>[0];
type Grid = ReturnType<typeof formula.bodyGrid>;
const origin = new WeakMap<object, { placement: Placement; points: Points }>();
let fineGrid: Grid | undefined;
/** Bulmaca herkese aynı olsun: kullanıcının seçtiği frekanstan bağımsız. */
const PUZZLE_FREQUENCY = 100;

export function bodyGrid(model: unknown, step = 4): Grid {
  const grid = formula.bodyGrid(model, step);
  if (step === 4) fineGrid = grid;
  else fineGrid ??= formula.bodyGrid(model, 4);
  return grid;
}

/** Bulmacanın 8 mm ızgarası Elmer dosyasının 4 mm ızgarasının içindedir: aynı noktaların alanı dosyadan alınır. */
function sampledFromElmer(placement: Placement, points: Points): Float32Array[] | null {
  const elmer = scene.elmer;
  if (!elmer || (scene.pointsOf('surface') && !scene.elmerFits()) || !fineGrid || points === fineGrid.points || fineGrid.points.length !== elmer.header.points.volume) return null;
  const index = new Map(fineGrid.points.map((point: number[], i: number) => [point.join(), i]));
  const places = points.map((point) => index.get(point.join()));
  if (places.includes(undefined)) return null;
  return elmer.fields(placement, 'B', 'volume', PUZZLE_FREQUENCY).re.map((field) =>
    Float32Array.from({ length: 3 * points.length }, (_, i) => field[3 * (places[Math.floor(i / 3)] as number) + (i % 3)]));
}

export function unitFields(cabinet: Cabinet, placement: Placement, points: Points): Float32Array[] {
  scene.remember(points);
  const fields = sampledFromElmer(placement, points) ?? formula.unitFields(cabinet, placement, points);
  origin.set(fields, { placement, points });
  return fields;
}

const OFF: SceneCoil = { on: false, current: 0, phase: 0 };

export function combine(fields: Float32Array[], coils: SceneCoil[]): Float64Array {
  const source = origin.get(fields);
  const where = source && (['surface', 'volume'] as const).find((name) => scene.pointsOf(name) === source.points);
  const magnitude = (group: SceneCoil[], frequency: number): Float64Array =>
    scene.method === 'elmer' && source && where
      ? scene.elmer!.magnitude({ placement: source.placement, quantity: scene.quantity, where, frequency, coils: group })
      : formula.combine(fields, group);
  const frequencies = [...new Set(coils.filter((coil) => coil.on && coil.current).map((coil) => coil.frequency ?? scene.frequency))];
  if (frequencies.length < 2) return magnitude(coils, frequencies[0] ?? scene.frequency);
  const parts = frequencies.map((frequency) =>
    magnitude(coils.map((coil) => ((coil.frequency ?? scene.frequency) === frequency ? coil : OFF)), frequency));
  return parts[0].map((_, i) => Math.hypot(...parts.map((part) => part[i])));
}
