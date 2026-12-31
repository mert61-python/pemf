/**
 * Hocanın `bodyGrid`'inin aynısı, hızlısı: gövdenin içindeki noktalar ve bölgeleri. Hocanın işlevi 320 bin hücrenin her birini bütün parçalarla
 * dener; burada her parça yalnız kendi kutusundaki hücrelere bakar. İçeride olma koşulu aynı ifadedir, noktaların sırası aynıdır
 * (`tests/body-grid.test.ts` ikisini nokta nokta karşılaştırır). Kabin sayfasının ilk açılışını zayıf bilgisayarda belirleyen iş buydu.
 */
import { REGIONS } from '../upstream/web/coil-field.mjs';

type Part = [name: string, kind: string, parameters: unknown[], region: string];
const LOW = [-157, -267, -117], HIGH = [235, -48, 117];

/** Parçanın içinde olma koşulu (hocanın `inside`'ı) ve onu saran kutu. */
function shape(kind: string, parameters: unknown[]): { box: [number, number][]; inside(p: number[]): boolean } {
  if (kind === 'sphere') {
    const [c, r] = parameters as [number[], number];
    return { box: c.map((v) => [v - r, v + r]), inside: ([x, y, z]) => Math.hypot(x - c[0], y - c[1], z - c[2]) <= r };
  }
  const [axis, center, span, lower, upper] = (kind === 'cone' ? ['y', ...parameters] : parameters) as [string, number[], number[] | number, number, number | undefined];
  const n = 'xyz'.indexOf(axis), [a, b] = [0, 1, 2].filter((i) => i !== n), box: [number, number][] = [[0, 0], [0, 0], [0, 0]];
  if (kind === 'spheroid') {
    const across = span as number, along = lower;
    for (const [i, size] of [[n, along], [a, across], [b, across]]) box[i] = [center[i] - size, center[i] + size];
    return { box, inside: (p) => ((p[n] - center[n]) / along) ** 2 + ((p[a] - center[a]) ** 2 + (p[b] - center[b]) ** 2) / across ** 2 <= 1 };
  }
  const [from, to] = span as number[], end = upper ?? lower, widest = Math.max(lower, end);
  box[n] = [Math.min(from, to), Math.max(from, to)];
  [a, b].forEach((i, k) => { box[i] = [center[k] - widest, center[k] + widest]; });
  return {
    box,
    inside(p) {
      const t = (p[n] - from) / (to - from);
      return t >= 0 && t <= 1 && Math.hypot(p[a] - center[0], p[b] - center[1]) <= lower + (end - lower) * t;
    },
  };
}

export function bodyGrid(model: { parts: Part[] }, step = 4): { points: number[][]; regions: string[] } {
  const count = LOW.map((low, i) => Math.floor((HIGH[i] - low) / step) + 1), found = new Uint8Array(count[0] * count[1] * count[2]).fill(255);
  for (const [, kind, parameters, region] of model.parts) {
    const { box, inside } = shape(kind, parameters), rank = REGIONS.indexOf(region);
    // Kenardaki hücre yuvarlamayla kaçmasın: kutu bir hücre geniş alınır.
    const [x, y, z] = box.map(([low, high], i) => [Math.max(0, Math.floor((low - LOW[i]) / step) - 1), Math.min(count[i] - 1, Math.ceil((high - LOW[i]) / step) + 1)]);
    for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) {
      const cell = (i * count[1] + j) * count[2] + k;
      if (rank < found[cell] && inside([LOW[0] + step * i, LOW[1] + step * j, LOW[2] + step * k])) found[cell] = rank;
    }
  }
  const points: number[][] = [], regions: string[] = [];
  found.forEach((rank, cell) => {
    if (rank === 255) return;
    const k = cell % count[2], rest = (cell - k) / count[2], j = rest % count[1];
    points.push([LOW[0] + (step * (rest - j)) / count[1], LOW[1] + step * j, LOW[2] + step * k]);
    regions.push(REGIONS[rank]);
  });
  return { points, regions };
}
