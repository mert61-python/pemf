/**
 * «Kedimin ölçüsü»: boy, kilo ve sırt yüksekliği → standart sfenks kedisinin biçimi ve kabindeki yeri (Y848).
 *
 * Baş ve ön bacaklar boyla, gövde kilo ve sırt yüksekliğiyle büyür; karın hep aynı düzlemdedir. Standart ölçü standart kedinin kendisidir.
 * Kilo hacimle orantılıdır: standart kedi 4 kg sayılır (hocanın modelinin adı). Biçim kuralının ikizi `simulation/own_cat.py` `reshape`dir
 * (ortak örnek: `tests/own-cat-cases.json`). Göğüs çevresi sorulmaz: boy ve kilo bilinince sonucu değiştirmez (`unit-fields/README.md`).
 */
import type { Placement, Points } from './scene';

export type Measure = 'length' | 'weight' | 'height';
/** cm, kg, cm. Yazılmayan ölçü ötekilerden kestirilir. */
export type Measures = Partial<Record<Measure, number>>;
export type Scale = readonly [length: number, height: number, width: number];
export type Shape = { scale: Scale; shift: readonly [frame: number, coils: number] };
export type Cabinet = { radius: number; halfHeight: number; coils: { center: number[]; axis: string }[]; beams: number[][] };

export const MEASURES: readonly Measure[] = ['length', 'weight', 'height'];
export const STANDARD: Readonly<Record<Measure, number>> = { length: 30, weight: 4, height: 14.6 };
/** Tam Elmer çözümüyle doğrulanan aralık (`unit-fields/README.md`): boy, ve gövdenin boya göre kalınlığı ile yassılığı. */
export const LENGTH_CM = [18, 38] as const;
const THICKNESS = [0.7, 1.35] as const;
const FLATNESS = [0.73, 1.35] as const;

const FLOOR = -265;
const BLEND = [20, 170] as const;
/** Standart gövde hacminde gövde payının (`trunkShare`) ve karesinin ortalaması (`tests/own-cat.test.ts` yeniden hesaplar). */
export const TRUNK = { mean: 0.764289, square: 0.71754 };

export function trunkShare(x: number): number {
  const u = Math.min(1, Math.max(0, (x - BLEND[0]) / (BLEND[1] - BLEND[0])));
  return 1 - u * u * (3 - 2 * u);
}

/** Hacim oranı = boy · (yükseklik · genişlik)'in gövde boyunca ortalaması. */
const volume = ([a, b, c]: Scale): number =>
  a * (a * a * (1 - 2 * TRUNK.mean + TRUNK.square) + a * (b + c) * (TRUNK.mean - TRUNK.square) + b * c * TRUNK.square);

export type Fitted = { scale: Scale; values: Record<Measure, number>; estimated: Measure[] };

const positive = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value > 0;

/** Ölçüler → biçim ve bütün ölçüler (kestirilenler dahil). Hiç ölçü yoksa ya da birlikte olanaksızlarsa `null`. */
export function fitScale(measures: Measures): Fitted | null {
  const given = MEASURES.filter((name) => positive(measures[name]));
  if (!given.length || MEASURES.some((name) => measures[name] !== undefined && !positive(measures[name]))) return null;
  const ratio = (name: Measure): number | null => (given.includes(name) ? measures[name]! / STANDARD[name] : null);
  const weight = ratio('weight'), height = ratio('height');
  // Boy yazılmadıysa kedi standart orantıdadır.
  const a = ratio('length') ?? (weight === null ? height! : height === null ? Math.cbrt(weight) : Math.sqrt(weight / height));
  let b = height ?? a, c = b;
  if (weight !== null) {
    // Hacim denklemi p·b·c + q·(b + c) + r = 0: yükseklik biliniyorsa genişlik, bilinmiyorsa ikisi eşit.
    const p = TRUNK.square, q = a * (TRUNK.mean - TRUNK.square), r = a * a * (1 - 2 * TRUNK.mean + TRUNK.square) - weight / a;
    if (height !== null) c = -(r + q * b) / (p * b + q);
    else b = c = (Math.sqrt(q * q - p * r) - q) / p;
  }
  if (!(b > 0) || !(c > 0)) return null;
  const scale: Scale = [a, b, c]; // standart ölçüde kök tam 1 çıkar (test)
  const all = { length: STANDARD.length * scale[0], weight: STANDARD.weight * volume(scale), height: STANDARD.height * scale[1] };
  return { scale, values: { ...all, ...Object.fromEntries(given.map((name) => [name, measures[name]])) }, estimated: MEASURES.filter((name) => !given.includes(name)) };
}

/** `noLength`: boy yazılmadı ve ötekilerden kestirilen kedi aralıkta değil; kilonun ya da sırtın sınırı boyla birlikte kayacağından boy istenir.
 *  `tall`: kilo yazılmadı, sırtın sınırı yalnız boydan gelir. `flat`: boy ve kilodan gelir.
 *  `apart`: bu boy ve kiloda hiçbir sırt yüksekliği aralıkta değil. Sınırlar ekranda yazdığı gibi bir ondalıktır: yazılan sınır kabul edilir. */
export type RangeProblem = { why: 'length' | 'thin' | 'thick' | 'tall' | 'flat' | 'apart' | 'noLength'; low: number; high: number };

/** Doğrulanan aralığın dışındaysa nedeni ve düzeltilecek ölçünün sınırları (boy cm, kilo kg, sırt cm); içindeyse `null`. */
export function rangeProblem(measures: Measures): RangeProblem | null {
  const problem = limits(measures);
  return problem && measures.length === undefined ? { why: 'noLength', low: LENGTH_CM[0], high: LENGTH_CM[1] } : problem;
}

function limits(measures: Measures): RangeProblem | null {
  const fitted = fitScale(measures), slack = 1e-6;
  const [low, high] = LENGTH_CM;
  if (fitted && (fitted.values.length < low - slack || fitted.values.length > high + slack)) return { why: 'length', low, high };
  if (!fitted && measures.length !== undefined && !(measures.length >= low && measures.length <= high)) return { why: 'length', low, high };
  const a = fitted?.scale[0] ?? (measures.length ?? STANDARD.length) / STANDARD.length;
  const kilos = THICKNESS.map((ratio) => STANDARD.weight * volume([a, a * ratio, a * ratio])) as [number, number];
  if (measures.weight !== undefined && !(measures.weight >= kilos[0] - slack && measures.weight <= kilos[1] + slack)) {
    return { why: measures.weight > kilos[1] ? 'thick' : 'thin', ...inward(kilos[0], kilos[1]) };
  }
  if (measures.weight === undefined) {
    // Kilo yoksa kesit standart orantıdadır: yassılık 1, yalnız kalınlık denetlenir.
    const tall = inward(THICKNESS[0] * a * STANDARD.height, THICKNESS[1] * a * STANDARD.height);
    return measures.height === undefined || (measures.height >= tall.low - slack && measures.height <= tall.high + slack) ? null : { why: 'tall', ...tall };
  }
  if (!fitted) return heights(a, measures.weight);
  const [, b, c] = fitted.scale;
  if (b / c >= FLATNESS[0] - slack && b / c <= FLATNESS[1] + slack && [b, c].every((side) => side / a >= THICKNESS[0] - slack && side / a <= THICKNESS[1] + slack)) return null;
  return heights(a, fitted.values.weight);
}

/** Aralığın içine doğru bir ondalığa yuvarlanır. */
const inward = (low: number, high: number) => ({ low: Math.ceil(low * 10 - 1e-6) / 10, high: Math.floor(high * 10 + 1e-6) / 10 });

/** Verilen boy ve kiloda aralığın içinde kalan sırt yükseklikleri (cm). */
function heights(a: number, weight: number): RangeProblem {
  const p = TRUNK.square, q = a * (TRUNK.mean - TRUNK.square), r = a * a * (1 - 2 * TRUNK.mean + TRUNK.square) - weight / STANDARD.weight / a;
  const fits: number[] = [];
  for (let b = a * THICKNESS[0]; b <= a * THICKNESS[1]; b += 0.002) {
    const c = -(r + q * b) / (p * b + q);
    if (b / c >= FLATNESS[0] && b / c <= FLATNESS[1] && c / a >= THICKNESS[0] && c / a <= THICKNESS[1]) fits.push(b * STANDARD.height);
  }
  const { low, high } = inward(fits[0] ?? 1, fits[fits.length - 1] ?? 0);
  return { why: low > high ? 'apart' : 'flat', low, high };
}

/** Standart kedinin noktaları → biçimlendirilmiş, kaydırılmış kedi. */
export function reshape(points: Points, [length, height, width]: Scale, shift = 0): Points {
  return points.map(([x, y, z]) => {
    const share = trunkShare(x);
    return [length * x + shift, FLOOR + (length + (height - length) * share) * (y - FLOOR), (length + (width - length) * share) * z];
  });
}

/** Yüzey dikmeleri aynı biçim için: dönüşümün türevinin devriğinin tersi (boyları önemsizdir, sahne birim yapar). */
export function reshapeNormals(points: Points, normals: Points, [length, height, width]: Scale): Points {
  const step = 0.5;
  return points.map(([x, y, z], i) => {
    const share = trunkShare(x), slope = (trunkShare(x + step) - trunkShare(x - step)) / (2 * step);
    const ny = normals[i][1] / (length + (height - length) * share), nz = normals[i][2] / (length + (width - length) * share);
    return [(normals[i][0] - (height - length) * slope * (y - FLOOR) * ny - (width - length) * slope * z * nz) / length, ny, nz];
  });
}

const toCabinet = (placement: Placement, [x, y, z]: number[]): number[] => (placement === 'coils' ? [y + 115, -x, z] : [x - 30, y, z]);

/** Kedinin en yakın olduğu şey: bobin (cabinet.json sırası) ya da kafes kirişi (`null`); eksi değer içine girer. */
type Clearance = { gap: number; coil: number | null; region: string };

function clearance(cabinet: Cabinet, placement: Placement, points: Points, regions: string[], shift: number): Clearance {
  let best: Clearance = { gap: Infinity, coil: null, region: '' };
  points.forEach((point, i) => {
    // Kuyruk esnektir, bobinin yanından kıvrılır (standart kedide de değer).
    if (regions[i] === 'tail') return;
    const p = toCabinet(placement, [point[0] + shift, point[1], point[2]]);
    cabinet.coils.forEach(({ center, axis }, k) => {
      const n = 'xyz'.indexOf(axis), u = (n + 1) % 3, w = (n + 2) % 3;
      const gap = Math.hypot(Math.hypot(p[u] - center[u], p[w] - center[w]) - cabinet.radius, p[n] - center[n]) - cabinet.halfHeight;
      if (gap < best.gap) best = { gap, coil: k, region: regions[i] };
    });
    for (const beam of cabinet.beams) {
      const inside = Math.min(p[0] - beam[0], p[1] - beam[1], p[2] - beam[2], beam[3] - p[0], beam[4] - p[1], beam[5] - p[2]);
      if (inside > 0 && -inside < best.gap) best = { gap: -inside, coil: null, region: regions[i] };
    }
  });
  return best;
}

export type Place = { shift: number; touches: null | { coil: number | null; region: string } };

/** Denenen kaymalar, mm: kirişlerin üstünde kedi yalnız öne alınır (arkası bobine dayalıdır), alt bobinlerin üstünde iki yana. En yakın yer önce. */
const STEPS: Record<Placement, number[]> = {
  frame: Array.from({ length: 21 }, (_, i) => 2 * i),
  coils: Array.from({ length: 41 }, (_, i) => (i % 2 ? -1 : 1) * 2 * Math.ceil(i / 2)),
};

/** Biçimlendirilmiş kedinin kabindeki yeri: bobine ve kafese değmeyen en yakın yer; yoksa neye değdiği. `points` kaymasızdır. */
export function findPlace(cabinet: Cabinet, placement: Placement, points: Points, regions: string[]): Place {
  let closest: Clearance | null = null;
  for (const shift of STEPS[placement]) {
    const found = clearance(cabinet, placement, points, regions, shift);
    if (found.gap > 0) return { shift, touches: null };
    if (!closest || found.gap > closest.gap) closest = found;
  }
  return { shift: 0, touches: { coil: closest!.coil, region: closest!.region } };
}

const LIMITS: Record<Measure, readonly [number, number]> = { length: [1, 100], weight: [0.1, 30], height: [1, 50] };

/** Kayıt dosyasındaki ölçü: tanınmayan alan ya da sayı olmayan değer varsa geçersiz. Aralık dışı ölçü açılır, ekran nedenini söyler. */
export function validMeasures(value: unknown): value is Measures {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([name, amount]) =>
    MEASURES.includes(name as Measure) && typeof amount === 'number' && amount >= LIMITS[name as Measure][0] && amount <= LIMITS[name as Measure][1]);
}
