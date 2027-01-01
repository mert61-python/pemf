/** Hocanın sahnesinin yüzey noktaları (`cat-scene.mjs` → `bodySurface`), belge açmadan. */
import { readFileSync } from "node:fs";
import type { Points } from "../src/scene";

const SIDES = 24;
type Part = [string, string, unknown[], string];
const { catPrimitive } = new Function(`${readFileSync("upstream/web/cat-model.js", "utf8")}\nreturn { catPrimitive };`)() as { catPrimitive(kind: string, parameters: unknown[]): Points };

function rings(flat: Points): Points[] {
  const list = Array.from({ length: flat.length / SIDES }, (_, i) => flat.slice(i * SIDES, (i + 1) * SIDES));
  if (list.length !== 2) return list;
  const [a, b] = list, steps = Math.ceil(Math.max(...a[0].map((v, i) => Math.abs(b[0][i] - v))) / 8);
  const cap = (ring: Points) => ring.map(() => [0, 1, 2].map((k) => ring.reduce((sum, q) => sum + q[k], 0) / SIDES));
  return [cap(a), ...Array.from({ length: steps + 1 }, (_, s) => a.map((q, i) => q.map((v, k) => v + ((b[i][k] - v) * s) / steps))), cap(b)];
}

export function catSurface(cat: { parts: Part[] }): { points: Points; normals: Points; regions: string[] } {
  const all = cat.parts.flatMap(([, kind, parameters, region]) => rings(catPrimitive(kind, parameters)).flat().map((point) => ({ point, region })));
  return { points: all.map(({ point }) => point), normals: all.map(() => [0, 1, 0]), regions: all.map(({ region }) => region) };
}
