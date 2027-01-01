/** Ölçü → biçim → kabindeki yer: standart ölçü standart kedidir, kilo hacme uyar, aralık dışı ve sığmayan kedi söylenir. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findPlace, fitScale, LENGTH_CM, type Measures, rangeProblem, reshape, reshapeNormals, type Scale, STANDARD, TRUNK, trunkShare, validMeasures } from "../src/own-cat";
import type { Points } from "../src/scene";
import * as formula from "../upstream/web/coil-field.mjs";
import cases from "./own-cat-cases.json";
import { catSurface } from "./cat-surface";

const load = (name: string) => JSON.parse(readFileSync(`upstream/model/${name}`, "utf8"));
const cabinet = load("cabinet.json"), cat = load("cat-sphinx.json");
const volume: Points = formula.bodyGrid(cat).points, surface = catSurface(cat);
const near = (a: number, b: number, tolerance: number, note = "") => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} ≠ ${b}`);
/** Biçimlendirilmiş kedinin hacmi ÷ standart kedininki, noktaların taşıdığı hacimden (dönüşümün kısmi türevlerinin çarpımı). */
const volumeRatio = (scale: Scale) => {
  const step = 1e-3, moved = (point: number[], k: number) => reshape([point.map((v, i) => (i === k ? v + step : v))], scale)[0][k];
  return volume.reduce((sum, point) => sum + [0, 1, 2].reduce((product, k) => (product * (moved(point, k) - reshape([point], scale)[0][k])) / step, 1), 0) / volume.length;
};

test("standart ölçü standart kedidir: tam yazılınca da, bir kısmı yazılınca da", () => {
  for (const measures of [STANDARD, { length: 30 }, { weight: 4 }, { height: 14.6 }, { length: 30, weight: 4 }, { weight: 4, height: 14.6 }] as Measures[]) {
    assert.deepEqual(fitScale(measures)!.scale, [1, 1, 1], JSON.stringify(measures));
    assert.equal(rangeProblem(measures), null);
  }
  assert.deepEqual(reshape([[12.5, -170.25, 33]], [1, 1, 1]), [[12.5, -170.25, 33]]);
});

test("gövde payının ortalamaları standart kedinin hacminden gelir", () => {
  const shares = volume.map(([x]) => trunkShare(x)), mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  near(TRUNK.mean, mean(shares), 1e-6);
  near(TRUNK.square, mean(shares.map((v) => v * v)), 1e-6);
  assert.deepEqual([trunkShare(-150), trunkShare(20), trunkShare(95), trunkShare(170), trunkShare(230)], [1, 1, 0.5, 0, 0]);
});

test("yazılan kilo modelin hacmine, boy ve sırt kendi oranlarına uyar", () => {
  for (const measures of [{ length: 34, weight: 7 }, { length: 18, weight: 1 }, { length: 26, weight: 2.9, height: 11.6 }, { length: 38, weight: 5 }, { weight: 6 }] as Measures[]) {
    const { scale, values } = fitScale(measures)!;
    near(volumeRatio(scale) * STANDARD.weight, measures.weight!, 2e-4 * measures.weight!, JSON.stringify(measures));
    near(values.length, scale[0] * 30, 1e-9);
    near(values.height, scale[1] * 14.6, 1e-9);
  }
});

test("boş ölçü ötekilerden kestirilir ve kestirildiği bilinir", () => {
  const only = fitScale({ length: 24 })!, both = fitScale({ length: 24, weight: 3 })!, tall = fitScale({ height: 17 })!, noLength = fitScale({ weight: 5, height: 14.6 })!;
  assert.deepEqual([only.estimated, both.estimated, tall.estimated], [["weight", "height"], ["height"], ["length", "weight"]]);
  assert.deepEqual(only.scale, [0.8, 0.8, 0.8]);
  near(only.values.weight, 4 * 0.8 ** 3, 1e-5);
  assert.equal(both.scale[1], both.scale[2]);
  assert.ok(both.scale[1] > 0.8, "standarttan ağır kedi kalındır");
  assert.equal(tall.scale[0], tall.scale[1]);
  near(noLength.scale[0], Math.sqrt(1.25), 1e-12);
  assert.equal(noLength.values.height, 14.6);
  assert.deepEqual([fitScale({}), fitScale({ length: NaN }), fitScale({ length: 20, weight: 0 }), fitScale({ length: 30, weight: 4, height: 400 })], [null, null, null, null]);
});

test("KRİTİK: doğrulanan aralığın dışı söylenir; sınır değeri yazılınca kabul edilir", () => {
  const why = (measures: Measures) => rangeProblem(measures)?.why ?? "";
  assert.deepEqual([why({ length: 17.9 }), why({ length: 38.1 }), why({ length: 18 }), why({ length: 38 }), why({ length: NaN })], ["length", "length", "", "", "length"]);
  assert.deepEqual([why({ length: 30, weight: 2.3 }), why({ length: 30, weight: 7 }), why({ length: 30, weight: NaN }), why({ length: 30, weight: 6 })], ["thin", "thick", "thin", ""]);
  const thick = rangeProblem({ length: 30, weight: 7 })!;
  assert.deepEqual([why({ length: 30, weight: thick.high }), why({ length: 30, weight: thick.low })], ["", ""]);
  const flat = rangeProblem({ length: 26, weight: 3, height: 9 })!;
  assert.equal(flat.why, "flat");
  assert.ok(flat.low > 9 && flat.high < 18 && flat.low < flat.high);
  for (const height of [flat.low + 0.03, (flat.low + flat.high) / 2, flat.high - 0.03]) assert.equal(why({ length: 26, weight: 3, height }), "", String(height));
  assert.deepEqual([why({ length: 26, weight: 3, height: flat.low - 0.2 }), why({ length: 26, weight: 3, height: flat.high + 0.2 }), why({ length: 26, weight: 3, height: 400 }), why({}), why({ height: NaN })], ["flat", "flat", "flat", "", "noLength"]);
  assert.deepEqual(LENGTH_CM, [18, 38]);
});

test("KB-1: söylenen sınır yazılınca kabul edilir; boy yazılmadıysa sınır değil boy istenir", () => {
  // Boy kilodan kestirilince sınır da kilo değiştikçe kayar: 3,3 kg + 19,7 cm için söylenen «1,2–3,1» yazılınca yine reddediliyordu.
  for (const measures of [{ weight: 3.3, height: 19.7 }, { weight: 0.5 }, { height: 25 }, { weight: 9, height: 9 }] as Measures[]) assert.equal(rangeProblem(measures)?.why, "noLength", JSON.stringify(measures));
  assert.equal(rangeProblem({ weight: 3.3, height: 14 }), null);
  let asked = 0;
  for (let length = 18; length <= 38; length += 2.5) for (let weight = 0.4; weight < 14; weight += 0.7) for (const height of [undefined, 8, 12, 16, 20]) {
    const problem = rangeProblem({ length, weight, ...(height && { height }) });
    if (!problem || problem.why === "apart") continue;
    assert.ok(problem.low <= problem.high, JSON.stringify({ length, weight, height, problem }));
    // Ekranda yazan sayının kendisi: bir ondalığa yuvarlanmış sınır.
    assert.deepEqual([problem.low, problem.high].map((v) => Math.round(v * 10) / 10), [problem.low, problem.high]);
    const name = problem.why === "flat" ? "height" : "weight";
    for (const value of [problem.low, (problem.low + problem.high) / 2, problem.high]) {
      const next = rangeProblem({ length, weight, ...(height && { height }), [name]: value });
      // Kilo düzeltilince geriye en çok sırt sorusu kalabilir; ya söylenen sınırla ya da sırt boş bırakılınca biter.
      const height2 = name === "weight" && height && (next?.why === "flat" || next?.why === "apart");
      assert.ok(!next || height2, `${JSON.stringify({ length, weight, height })} → ${name} ${value}: ${JSON.stringify(next)}`);
      if (height2) assert.equal(rangeProblem({ length, weight: value }), null, "sırt boş bırakılınca kabul edilir");
    }
    asked += 1;
  }
  assert.ok(asked > 300, String(asked));
  // KB-4: kilo yazılmadıysa kilodan söz edilmez; sırtın sınırı boydan gelir ve yazılınca kabul edilir.
  for (const [length, height] of [[30, 20], [30, 9], [18, 15], [38, 30], [26, NaN], [26, 400]]) {
    const { why, low, high } = rangeProblem({ length, height })!;
    assert.deepEqual([why, low < high], ["tall", true], `${length} ${height}`);
    for (const value of [low, high]) assert.equal(rangeProblem({ length, height: value }), null, `${length} ${value}`);
    for (const value of [low - 0.1, high + 0.1]) assert.equal(rangeProblem({ length, height: value })?.why, "tall", `${length} ${value}`);
  }
  // KB-2: uygun sırt aralığı bir ondalıktan dar kalınca «22,2 ile 22,1 arasında» yazıyordu; o boy ve kilo birlikte olmuyor.
  assert.equal(rangeProblem({ length: 33.7, weight: 9.2, height: 11.6 })?.why, "apart");
});

test("biçim kuralı sunucununkiyle aynıdır (ortak örnek; ikizi `test_simulation_own_cat.py`)", () => {
  for (const { scale, points, moved } of cases) {
    reshape(points, scale as unknown as Scale).forEach((point, i) => point.forEach((value, k) => near(value, moved[i][k], 1e-9, `${scale} ${i}`)));
  }
});

test("dikmeler biçimlendirilmiş yüzeye diktir", () => {
  const scale: Scale = [1.1, 1.4, 0.8], points = surface.points.filter((_, i) => i % 7 === 0), h = 1e-4;
  // Her noktada iki teğet seçilir; dikme onların görüntüsüne dik kalmalıdır.
  const normals = points.map((_, i) => [Math.sin(i), Math.cos(i), 0.3]), turned = reshapeNormals(points, normals, scale);
  points.forEach((point, i) => {
    const n = normals[i], tangent = [n[1], -n[0], 0], other = [n[2], 0, -n[0]];
    for (const t of [tangent, other]) {
      const [a, b] = reshape([point, point.map((v, k) => v + h * t[k])], scale), image = b.map((v, k) => (v - a[k]) / h);
      near(image.reduce((sum, v, k) => sum + v * turned[i][k], 0) / (Math.hypot(...image) * Math.hypot(...turned[i])), 0, 0.02);
    }
  });
});

test("kabindeki yer: standart ve küçük kedi yerinde kalır, uzun kedi değmeyen en yakın yere alınır, sığmayan söylenir", () => {
  const at = (measures: Measures) => (["frame", "coils"] as const).map((placement) => findPlace(cabinet, placement, reshape(surface.points, fitScale(measures)!.scale), surface.regions));
  const stays = { shift: 0, touches: null };
  assert.deepEqual([at({ length: 30 }), at({ length: 18, weight: 1 })], [[stays, stays], [stays, stays]]);
  const [frame, coils] = at({ length: 34, weight: 7 });
  assert.deepEqual([frame.touches, frame.shift > 10 && frame.shift <= 40, coils], [null, true, stays]);
  const [none, back] = at({ length: 38, weight: 9 });
  assert.deepEqual([none.shift, none.touches !== null, back.touches, back.shift < 0], [0, true, null, true]);
  assert.ok(["foreleg", "hindleg", "torso", "head"].includes(none.touches!.region));
});

test("kiriş: içinde kalan nokta değme sayılır, kuyruk sayılmaz", () => {
  const box = { radius: 1, halfHeight: 0, coils: [{ center: [1e4, 0, 0], axis: "x" }], beams: [[-1e3, -1e3, -1e3, 1e3, 1e3, 1e3]] };
  assert.deepEqual(findPlace(box, "frame", [[0, 0, 0]], ["head"]), { shift: 0, touches: { coil: null, region: "head" } });
  assert.deepEqual(findPlace(box, "frame", [[0, 0, 0]], ["tail"]), { shift: 0, touches: null });
});

test("kayıttaki ölçü: yokluğu geçerli, tanınmayan alan ve saçma sayı geçersiz", () => {
  for (const good of [undefined, {}, { length: 45 }, { length: 30, weight: 4, height: 14 }]) assert.equal(validMeasures(good), true, JSON.stringify(good));
  for (const bad of [null, [], "30", { length: "30" }, { length: 0 }, { weight: 31 }, { height: Infinity }, { girth: 40 }]) assert.equal(validMeasures(bad), false, JSON.stringify(bad));
});
