/** Alan kaynağı: |B| formülden, |E| dosyadan; dosya geç gelir, uymaz ya da hiç gelmez; torusta |E| yok; farklı frekanslar kareler toplamıyla. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { combine, statistics, torusFields, unitFields } from "../src/field-source";
import { electricProblem, sourceText } from "../src/field-panel";
import coilMap from "../src/coil-map.json";
import { createScene, type Points, type Scenario, scene, type UnitFields } from "../src/scene";
import { flat, loadUnitFields, packed, unpack } from "../src/unit-fields";
import * as formula from "../upstream/web/coil-field.mjs";

const load = (name: string) => JSON.parse(readFileSync(`upstream/model/${name}`, "utf8"));
const cabinet = load("cabinet.json"), cat = load("cat-sphinx.json");
const surface: Points = [[0, 0, 0], [10, 20, 30], [-40, 5, 60]];
const volume = formula.bodyGrid(cat).points;
const near = (a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 1e-9) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i += 97) assert.ok(Math.abs(a[i] - b[i]) <= tolerance * Math.max(1, Math.abs(b[i])), `${i}: ${a[i]} ≠ ${b[i]}`);
};

/** Sözleşmedeki sahte dosya: E = hocanın B formülünün frekans × 0,1 katı. |B| dosyaya hiç sorulmaz. */
const pretend = (matches = true): UnitFields & { asked: object[] } => {
  const asked: object[] = [];
  const at = (where: "surface" | "volume") => (where === "surface" ? surface : volume);
  return {
    asked,
    header: { conductivity: 0.3, points: { surface: surface.length, volume: volume.length } },
    matches: (s, v) => matches && s === surface && v.length === volume.length,
    magnitude(request) {
      asked.push(request);
      const base = formula.combine(formula.unitFields(cabinet, request.placement, at(request.where)), request.coils);
      return base.map((value) => value * request.frequency * 0.1);
    },
  };
};
const on = (current = 1, phase = 0, frequency?: number) => ({ on: true, current, phase, frequency });
const coils = Array.from({ length: 7 }, () => on());
/** Akımları bobinin ölçüm kazancıyla çarpar; `ideal` sıradakiler (torus) olduğu gibi kalır. */
const tuned = <T extends { current: number }>(list: T[], ideal: number[] = []): T[] =>
  list.map((coil, i) => ({ ...coil, current: coil.current * (ideal.includes(i) ? 1 : coilMap.coils.find((row) => row.studio === i + 1)!.gain) }));
const user: Scenario = { placement: "coils", lower: "ring", coils };

test("dosya geç gelir: ilk çizimde |E| kapalı, sonra sahne yeniden çizilir ve |E| açılır", async () => {
  const late = createScene();
  let draws = 0, electric = false;
  const draw = () => {
    late.shown(user, null);
    late.remember(surface);
    late.remember(volume);
    late.drawn([user]);
  };
  late.onDrawn = () => { draws += 1; electric = late.electric; };
  late.onFields = draw;
  let arrive: (fields: UnitFields) => void = () => {};
  const loaded = loadUnitFields(late, "http://x/", true, () => new Promise((resolve) => { arrive = resolve; }));
  draw();
  assert.deepEqual([draws, electric], [1, false]);
  arrive(pretend());
  await loaded;
  assert.deepEqual([draws, electric], [2, true]);
});

test("dosya ilk çizimden önce gelirse noktalar öğrenilince bir kez daha çizilir", async () => {
  const early = createScene();
  const seen: boolean[] = [];
  const draw = () => {
    early.shown(user, null);
    early.remember(surface);
    early.remember(volume);
    early.drawn([user]);
  };
  early.onDrawn = () => seen.push(early.electric);
  early.setFile(pretend());
  early.onFields = draw;
  draw();
  await Promise.resolve();
  assert.deepEqual(seen, [false, true]);
});

test("okunamayan ya da noktaları tutmayan dosyada |E| kapalı kalır", async () => {
  const other = createScene();
  const warn = console.warn;
  let warned = 0;
  console.warn = () => { warned += 1; };
  await loadUnitFields(other, "http://x/", true, () => Promise.reject(new Error("bozuk")));
  console.warn = warn;
  assert.deepEqual([other.file, warned], [null, 1]);
  await loadUnitFields(other, "http://x/", false, () => { throw new Error("çağrılmamalı"); });
  other.setFile(pretend(false));
  other.remember(surface);
  other.remember(volume);
  other.shown(user, null);
  assert.equal(other.electric, false);
});

test("dosya açılırken «kurulumda yok» denmez; açılamazsa denir", async () => {
  const slow = createScene();
  let fail = (_: Error) => {};
  const warn = console.warn;
  console.warn = () => {};
  const loading = loadUnitFields(slow, "http://x/", true, () => new Promise((_, reject) => { fail = reject; }));
  assert.equal(electricProblem(slow), "Elektrik alan hazırlanıyor…");
  fail(new Error("bozuk"));
  await loading;
  console.warn = warn;
  assert.equal(electricProblem(slow), "Elektrik alan için yedi bobinin alan dosyası gerekir. Bu kurulumda yok.");
});

test("|E| yalnız alan dosyasıyla; torus seçiliyken |B|, nedeni yazılır", () => {
  const picked = createScene();
  picked.wanted = "E";
  picked.shown(user, null);
  assert.deepEqual([picked.quantity, picked.unit(), electricProblem(picked)], ["B", "mT", "Elektrik alan için yedi bobinin alan dosyası gerekir. Bu kurulumda yok."]);
  picked.setFile(pretend());
  picked.remember(surface);
  picked.remember(volume);
  picked.shown(user, null);
  assert.deepEqual([picked.quantity, picked.unit(), electricProblem(picked)], ["E", "mV/m", ""]);
  picked.shown(user, { ...user, lower: "spft" });
  assert.deepEqual([picked.electric, picked.quantity, electricProblem(picked)], [false, "B", "Alt bobinler SP-FT-180 iken elektrik alan gösterilemez."]);
  picked.shown({ ...user, placement: "frame", lower: "spft" }, null); // Konum 1'de torus yok
  assert.equal(picked.electric, true);
});

test("kaynak satırı: formül ya da dokuda hesap, kabin ölçümüyle ayarlı; torusta ideal hesap; denetlendiği yalnız dosya varken", () => {
  const format = new Intl.NumberFormat("tr", { maximumFractionDigits: 3 });
  const base = { file: null, frequency: 60, live: null, quantity: "B", torus: false } as const, file = pretend();
  const adjusted = "Formül alüminyum kafesi ve dokuyu içermez; değerler kabinde yapılan ölçümlerle ayarlanmıştır.";
  assert.equal(sourceText(base, format), `Kaynak: formül (havada ince tel). ${adjusted}`);
  assert.equal(sourceText({ ...base, live: user }, format), sourceText(base, format)); // canlıda ve elle ayarda aynı kural
  assert.equal(sourceText({ ...base, file }, format), `Kaynak: formül (havada ince tel), Elmer ile denetlendi. ${adjusted}`);
  assert.match(sourceText({ ...base, file, torus: true }, format), /^Kaynak: formül \(havada ince tel\)\. .*iki SP-FT-180 kabinde ölçülmedi, ideal bobin olarak hesaplanır; öteki beş bobinin değerleri kabinde yapılan ölçümlerle/);
  const electric = sourceText({ ...base, file, quantity: "E" }, format);
  assert.equal(electric, "Kaynak: kedi dokusunda sayısal hesap (60 Hz sinüs akımı), Elmer ile denetlendi. Alüminyum kafes dahil değildir, dokunun iletkenliği her yerde 0,3 S/m alınır. Değerler kabinde yapılan manyetik alan ölçümleriyle ayarlanmıştır.");
  assert.match(sourceText({ ...base, file, quantity: "E", live: user }, format), /\(akımın en hızlı değiştiği an\)/);
});

test("|E| tablosu tek noktanın en büyüğünü değil noktaların %99'unun altında kaldığı değeri yazar, başlığı da bunu söyler", () => {
  const values = Float64Array.from({ length: 201 }, (_, i) => (i === 7 ? 5000 : (i * 37) % 201)), regions = Array.from(values, (_, i) => (i % 2 ? "ear" : "torso"));
  const single = ["Bölge", "Ortalama", "En yüksek"], both = ["Bölge", "A ort.", "B ort.", "Fark", "A en yük.", "B en yük."];
  assert.deepEqual([statistics(values, regions, "").max, single.map(scene.heading), both.map(scene.heading)], [5000, single, both]);
  scene.quantity = "E";
  const all = statistics(values, regions, "");
  assert.deepEqual([all.max, all.mean], [199, formula.statistics(values, regions, "").mean]);
  const ears = Array.from(values).filter((_, i) => i % 2).sort((a, b) => a - b);
  assert.equal(statistics(values, regions, "ear").max, ears[98]);
  assert.equal(statistics(values, regions, "tail").max, 0);
  assert.deepEqual([single.map(scene.heading), both.map(scene.heading)], [["Bölge", "Ortalama", "%99"], ["Bölge", "A ort.", "B ort.", "Fark", "A %99", "B %99"]]);
  scene.quantity = "B";
});

test("canlı seans kullanıcının ayarı yerine geçer, yerleşim listeden gelir, karşılaştırma çizilmez", () => {
  const live = createScene();
  live.live = { placement: "coils", lower: "ring", coils: coils.map(() => on(0.5)) };
  const [first, ...rest] = live.shown({ ...user, placement: "frame" }, user);
  assert.deepEqual([rest.length, first.placement, first.coils[0].current], [0, "frame", 0.5]);
  live.live = null;
  assert.deepEqual(live.shown(user, null), [user]);
});

test("bobinler cihazdaki numaralarıyla ve o sırayla yazılır", () => {
  assert.deepEqual(coils.map((_, index) => scene.coilNumber(index)), [1, 2, 4, 5, 3, 7, 6]);
  assert.deepEqual(scene.coilOrder.map(scene.coilNumber), [1, 2, 3, 4, 5, 6, 7]);
});

test("alan: |E| dosyadan, |B| dosya varken de hocanın formülünden, ikisi de bobinin ölçüm kazancıyla", () => {
  const fields = unitFields(cabinet, "coils", surface);
  const inside = unitFields(cabinet, "frame", volume);
  near(combine(fields, coils), formula.combine(fields, tuned(coils)));
  const file = pretend();
  scene.setFile(file);
  scene.shown(user, null);
  near(combine(fields, coils), formula.combine(fields, tuned(coils)));
  assert.deepEqual([scene.electric, file.asked], [true, []]);
  scene.wanted = "E";
  scene.shown(user, null);
  near(combine(fields, coils), formula.combine(fields, tuned(coils)).map((value) => value * scene.frequency * 0.1));
  near(combine(inside, coils), formula.combine(inside, tuned(coils)).map((value) => value * scene.frequency * 0.1));
  near(combine(fields, coils.map((item) => ({ ...item, swing: 3 }))), formula.combine(fields, tuned(coils)).map((value) => 3 * value * scene.frequency * 0.1));
  scene.wanted = "B";
  scene.setFile(null);
  scene.shown(user, null);
});

test("SP-FT-180 kabinde ölçülmedi: alanı ideal hesap kalır, yanındaki beş bobininki kazançla çarpılır", () => {
  const rings = unitFields(cabinet, "coils", surface), torus = [...torusFields(cabinet, surface), ...rings.slice(2)];
  near(combine(torus, coils), formula.combine(torus, tuned(coils, [0, 1])));
});

test("farklı frekanslar faz toplamıyla değil kareler toplamıyla birleşir; aynı frekans fazlı toplanır", () => {
  const fields = unitFields(cabinet, "coils", surface);
  const pair = (phase: number, frequency: number) => coils.map((_, k) => (k === 0 ? on(1, 0, 50) : k === 1 ? on(1, phase, frequency) : { on: false, current: 0, phase: 0 }));
  const alone = [0, 1].map((k) => formula.combine(fields, tuned(coils.map((_, i) => ({ on: i === k, current: 1, phase: 0 })))));
  near(combine(fields, pair(180, 60)), alone[0].map((value, i) => Math.hypot(value, alone[1][i])));
  near(combine(fields, pair(0, 60)), combine(fields, pair(180, 60)));
  near(combine(fields, pair(180, 50)), formula.combine(fields, tuned(pair(180, 50))));
});

test("karşılaştırma başlığı kedinin yerini düğmelerdeki sözle yazar", () => {
  const { sideTitle } = createScene();
  assert.equal(sideTitle(0, "coils", "Konum 2 · 7 bobin, 1 A"), "A · Sakladığınız ayar\nAlt bobinlerin üstünde · 7 bobin, 1 A");
  assert.equal(sideTitle(1, "frame", "Konum 1 · SP-FT-180 · bobinler kapalı"), "B · Şimdiki ayar\nKafes kirişlerinin üstünde · SP-FT-180 · bobinler kapalı");
});

test("işçide açılan |E| dosyası çözücünün kendisiyle aynı büyüklüğü verir; başka noktalara uygulanmaz", async () => {
  const { decodeUnitFields } = await import("../unit-fields/unit-fields.mjs" as string), bytes = readFileSync("unit-fields/unit-fields.bin");
  const decoded = await decodeUnitFields(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), cat = JSON.parse(readFileSync("upstream/model/cat-sphinx.json", "utf8"));
  const inner = formula.bodyGrid(cat).points, skin: Points = Array.from({ length: decoded.header.points.surface }, () => [0, 0, 0]);
  assert.equal(unpack(decoded, [flat(skin), flat(inner)]).fits, false, "yüzey noktaları tutmuyor");
  assert.equal(unpack(decoded, [flat(inner)]).fits, false, "yüzey hiç gönderilmedi");
  const same = { ...decoded, matches: (a: Points, b: Points) => a.length === skin.length && b.length === inner.length && b.every((point, i) => point.join() === inner[i].join()) };
  const file = packed(structuredClone(unpack(same, [flat(skin), flat(inner)])), [skin, inner]);
  assert.deepEqual([file.matches(skin, inner), file.matches([...skin], inner), file.matches(skin, [...inner])], [true, false, false]);
  const seven = [1, 0.7, 1.2, 0, 1, 2, 0.4].map((current, i) => ({ on: i !== 4, current, phase: 40 * i, swing: 9 }));
  for (const placement of ["coils", "frame"] as const) for (const where of ["surface", "volume"] as const) {
    const request = { placement, where, quantity: "E" as const, frequency: 78, coils: seven }, mine = file.magnitude(request), theirs = decoded.magnitude(request);
    assert.equal(mine.length, theirs.length);
    assert.ok(mine.every((value: number, i: number) => Math.abs(value - theirs[i]) <= 1e-12 * theirs[i]), `${placement} ${where}`);
  }
});
