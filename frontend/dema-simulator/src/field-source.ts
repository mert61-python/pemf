/**
 * Hocanın `coil-field.mjs` modülünün 3B sahnedeki yerine geçer (yama: `cat-scene.mjs`): aynı adlar, aynı değişkenler.
 *
 * |B| hocanın formülüyle, |E| kedinin alan dosyasıyla (`scene.fileFor`) hesaplanır; ikisi de bobin başına AI Pro'nun ölçüm kazancıyla çarpılır (Y816).
 * SP-FT-180 kabinde ölçülmedi: onun alanı ideal hesap olarak kalır. Farklı frekanstaki bobinler faz toplamıyla toplanmaz: her frekans
 * kendi içinde fazlı toplanır, frekansların büyüklükleri kareler toplamıyla birleşir.
 */
import * as formula from '../upstream/web/coil-field.mjs';
import { COIL_MAP, type SceneCoil } from './live';
import { type Placement, type Points, scene } from './scene';

export { bodyGrid } from './body-grid';
export const { cabinetToCat, torusRings } = formula;

const origin = new WeakMap<object, { placement: Placement; count: number; cat: string }>();
const OFF: SceneCoil = { on: false, current: 0, phase: 0 };
const unmeasured = new WeakSet<Float32Array>();
/** Sahne sırasıyla (cabinet.json) kazançlar. */
const GAINS = [...COIL_MAP].sort((a, b) => a.studio - b.studio).map((coil) => coil.gain);

export function torusFields(cabinet: object, points: Points): Float32Array[] {
  const fields = formula.torusFields(cabinet, points);
  for (const field of fields) unmeasured.add(field);
  return fields;
}

export function unitFields(cabinet: object, placement: Placement, points: Points): Float32Array[] {
  const { key, base } = scene.cats.source(points);
  scene.remember(base);
  const fields = formula.unitFields(cabinet, placement, points);
  origin.set(fields, { placement, count: points.length, cat: key });
  return fields;
}

export function combine(fields: Float32Array[], settings: SceneCoil[]): Float64Array {
  const coils = settings.map((coil, i) => {
    const gain = unmeasured.has(fields[i]) ? 1 : GAINS[i];
    return { ...coil, current: coil.current * gain, swing: coil.swing === undefined ? undefined : coil.swing * gain };
  });
  const magnitude = (group: SceneCoil[], frequency: number): Float64Array => {
    if (scene.quantity === 'B') return formula.combine(fields, group);
    const { placement, count, cat } = origin.get(fields)!, file = scene.fileFor(cat)!;
    const swings = group.map((coil) => ({ ...coil, current: coil.swing ?? coil.current }));
    return file.magnitude({ placement, quantity: 'E', where: count === file.header.points.surface ? 'surface' : 'volume', frequency, coils: swings });
  };
  const frequencies = [...new Set(coils.filter((coil) => coil.on && coil.current).map((coil) => coil.frequency ?? scene.frequency))];
  if (frequencies.length < 2) return magnitude(coils, frequencies[0] ?? scene.frequency);
  const parts = frequencies.map((frequency) =>
    magnitude(coils.map((coil) => ((coil.frequency ?? scene.frequency) === frequency ? coil : OFF)), frequency));
  return parts[0].map((_, i) => Math.hypot(...parts.map((part) => part[i])));
}

/** |E|'nin tek noktadaki en büyüğü sivri girintilerde hesap ağına göre %20–50 oynar: yerine noktaların %99'unun altında kaldığı değer verilir. */
export function statistics(values: Float64Array, regions: string[], region: string): { mean: number; max: number } {
  const all = formula.statistics(values, regions, region);
  if (scene.quantity === 'B') return scene.read(region, all);
  const sorted = values.filter((_, i) => !region || regions[i] === region).sort();
  return scene.read(region, { ...all, max: sorted[Math.floor(0.99 * (sorted.length - 1))] ?? 0 });
}
