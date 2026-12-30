// Author: mertaygn, cglrgrkn
// Studio sahnesinin alan çizdiği noktalar (kedi koordinatı, mm): yüzey = `cat-scene.mjs`in `body.points` sırası, hacim = `bodyGrid` 4 mm.
//   node scene_points.mjs <upstream klasörü> <çıktı.json>
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SIDES = 24;

/** `cat-scene.mjs`in parçayı çizerken böldüğü halkalar (8 mm'den uzun parçaya ara halka, uçlara kapak). */
function rings(flat) {
  const list = Array.from({ length: flat.length / SIDES }, (_, i) => flat.slice(i * SIDES, (i + 1) * SIDES));
  if (list.length !== 2) return list;
  const [a, b] = list;
  const steps = Math.ceil(Math.max(...a[0].map((v, i) => Math.abs(b[0][i] - v))) / 8);
  const body = Array.from({ length: steps + 1 }, (_, s) => a.map((q, i) => q.map((v, k) => v + ((b[i][k] - v) * s) / steps)));
  const cap = (ring) => {
    const middle = [0, 1, 2].map((k) => ring.reduce((sum, q) => sum + q[k], 0) / SIDES);
    return ring.map(() => middle);
  };
  return [cap(a), ...body, cap(b)];
}

export async function scenePoints(upstream) {
  const { bodyGrid } = await import(pathToFileURL(path.resolve(upstream, "web/coil-field.mjs")));
  const cat = JSON.parse(readFileSync(path.join(upstream, "model/cat-sphinx.json"), "utf8"));
  const { catPrimitive } = new Function(`${readFileSync(path.join(upstream, "web/cat-model.js"), "utf8")}\nreturn { catPrimitive };`)();
  const surface = cat.parts.flatMap(([, kind, parameters, region]) => rings(catPrimitive(kind, parameters)).flat().map((point) => [point, region]));
  const { points, regions } = bodyGrid(cat);
  return { surface: surface.map(([p]) => p), surfaceRegions: surface.map(([, r]) => r), volume: points, volumeRegions: regions };
}

if (process.argv[1] === import.meta.filename) writeFileSync(process.argv[3], JSON.stringify(await scenePoints(process.argv[2])));
