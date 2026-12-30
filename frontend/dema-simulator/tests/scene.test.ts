/** Alan kaynağı: Elmer dosyası geç gelir, uymaz ya da hiç gelmez; torusta formül; farklı frekanslar kareler toplamıyla. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bodyGrid, combine, unitFields } from "../src/field-source";
import { electricProblem, sourceText } from "../src/field-panel";
import { createScene, type Points, type Scenario, scene, type UnitFields } from "../src/scene";
import { loadUnitFields } from "../src/unit-fields";
import * as formula from "../upstream/web/coil-field.mjs";

const load = (name: string) => JSON.parse(readFileSync(`upstream/model/${name}`, "utf8"));
const cabinet = load("cabinet.json"), cat = load("cat-sphinx.json");
const surface: Points = [[0, 0, 0], [10, 20, 30], [-40, 5, 60]];
const volume = formula.bodyGrid(cat).points;
const near = (a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 1e-9) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i += 97) assert.ok(Math.abs(a[i] - b[i]) <= tolerance * Math.max(1, Math.abs(b[i])), `${i}: ${a[i]} ≠ ${b[i]}`);
};

/** Sözleşmedeki sahte dosya: B = hocanın formülü × 2 (ayırt edilsin diye), E = frekans × 0,1 katı. */
const pretend = (matches = true): UnitFields & { asked: object[] } => {
  const asked: object[] = [];
  const at = (where: "surface" | "volume") => (where === "surface" ? surface : volume);
  return {
    asked,
    header: { cage: true, conductivity: 0.2, points: { surface: surface.length, volume: volume.length } },
    matches: (s, v) => matches && s === surface && v.length === volume.length,
    magnitude(request) {
      asked.push(request);
      const base = formula.combine(formula.unitFields(cabinet, request.placement, at(request.where)), request.coils);
      return base.map((value) => value * (request.quantity === "E" ? request.frequency * 0.1 : 2));
    },
    fields: (placement, _quantity, where) => ({ re: formula.unitFields(cabinet, placement, at(where)).map((field) => field.map((value) => 2 * value)), im: null }),
  };
};
const on = (current = 1, phase = 0, frequency?: number) => ({ on: true, current, phase, frequency });
const coils = Array.from({ length: 7 }, () => on());
const user: Scenario = { placement: "coils", lower: "ring", coils };

test("dosya geç gelir: ilk çizim formül, sonra sahne yeniden çizilir ve Elmer yazar", async () => {
  const late = createScene();
  let draws = 0, method = "";
  const draw = () => {
    late.shown(user, null);
    late.remember(surface);
    late.remember(volume);
    late.drawn([user]);
  };
  late.onDrawn = () => { draws += 1; method = late.method; };
  late.onFields = draw;
  let arrive: (fields: UnitFields) => void = () => {};
  const settled = loadUnitFields(late, "http://x/", true, () => new Promise((resolve) => { arrive = resolve; }));
  draw();
  assert.deepEqual([draws, method], [1, "formula"]);
  arrive(pretend());
  await settled;
  assert.deepEqual([draws, method], [2, "elmer"]);
});

test("dosya ilk çizimden önce gelirse noktalar öğrenilince bir kez daha çizilir", async () => {
  const early = createScene();
  const methods: string[] = [];
  const draw = () => {
    early.shown(user, null);
    early.remember(surface);
    early.remember(volume);
    early.drawn([user]);
  };
  early.onDrawn = () => methods.push(early.method);
  early.setElmer(pretend());
  early.onFields = draw;
  draw();
  await Promise.resolve();
  assert.deepEqual(methods, ["formula", "elmer"]);
});

test("okunamayan ya da noktaları tutmayan dosyada formül kalır", async () => {
  const other = createScene();
  const warn = console.warn;
  let warned = 0;
  console.warn = () => { warned += 1; };
  await loadUnitFields(other, "http://x/", true, () => Promise.reject(new Error("bozuk")));
  console.warn = warn;
  assert.deepEqual([other.elmer, warned], [null, 1]);
  await loadUnitFields(other, "http://x/", false, () => { throw new Error("çağrılmamalı"); });
  other.setElmer(pretend(false));
  other.remember(surface);
  other.remember(volume);
  other.shown(user, null);
  assert.equal(other.method, "formula");
});

test("|E| yalnız Elmer alanıyla; torus seçiliyken formül ve |B|, nedeni yazılır", () => {
  const picked = createScene();
  picked.wanted = "E";
  picked.shown(user, null);
  assert.deepEqual([picked.quantity, picked.unit(), electricProblem(picked)], ["B", "mT", "|E| için yedi bobinin Elmer alan dosyası gerekir. Bu kurulumda yok."]);
  picked.setElmer(pretend());
  picked.remember(surface);
  picked.remember(volume);
  picked.shown(user, null);
  assert.deepEqual([picked.quantity, picked.unit(), electricProblem(picked)], ["E", "mV/m", ""]);
  picked.shown(user, { ...user, lower: "spft" });
  assert.deepEqual([picked.method, picked.quantity, electricProblem(picked)], ["formula", "B", "Alt bobinler SP-FT-180 iken |E| gösterilemez."]);
  picked.shown({ ...user, placement: "frame", lower: "spft" }, null); // Konum 1'de torus yok
  assert.equal(picked.method, "elmer");
});

test("kaynak satırı: formül, Elmer + frekans, kafes, doku", () => {
  const format = new Intl.NumberFormat("tr", { maximumFractionDigits: 3 });
  const base = { elmer: null, frequency: 100, live: null } as const;
  assert.match(sourceText({ ...base, method: "formula" }, "B", format), /formül/);
  const elmer = { ...base, method: "elmer" as const, elmer: pretend() };
  assert.equal(sourceText(elmer, "B", format), "Kaynak: Elmer hesabı, 100 Hz. Alüminyum kafes dahildir.");
  assert.match(sourceText(elmer, "E", format), /0,2 S\/m/);
  assert.match(sourceText({ ...elmer, live: user }, "B", format), /kendi frekansında/);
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

test("alan: Elmer yöntemi dosyadan, formül yöntemi hocanın hesabından", () => {
  const fields = unitFields(cabinet, "coils", surface);
  bodyGrid(cat);
  unitFields(cabinet, "coils", volume);
  near(combine(fields, coils), formula.combine(fields, coils));
  const file = pretend();
  scene.setElmer(file);
  scene.shown(user, null);
  assert.equal(scene.method, "elmer");
  near(combine(fields, coils), formula.combine(fields, coils).map((value) => 2 * value));
  scene.wanted = "E";
  scene.shown(user, null);
  near(combine(fields, coils), formula.combine(fields, coils).map((value) => value * scene.frequency * 0.1));
  scene.wanted = "B";
  scene.setElmer(null);
  scene.shown(user, null);
});

test("farklı frekanslar faz toplamıyla değil kareler toplamıyla birleşir; aynı frekans fazlı toplanır", () => {
  const fields = unitFields(cabinet, "coils", surface);
  const pair = (phase: number, frequency: number) => coils.map((_, k) => (k === 0 ? on(1, 0, 50) : k === 1 ? on(1, phase, frequency) : { on: false, current: 0, phase: 0 }));
  const alone = [0, 1].map((k) => formula.combine(fields, coils.map((_, i) => ({ on: i === k, current: 1, phase: 0 }))));
  near(combine(fields, pair(180, 60)), alone[0].map((value, i) => Math.hypot(value, alone[1][i])));
  near(combine(fields, pair(0, 60)), combine(fields, pair(180, 60)));
  near(combine(fields, pair(180, 50)), formula.combine(fields, pair(180, 50)));
});

test("bulmacanın seyrek ızgarası dosyadan aynı noktaları alır; uymayan dosyada formül", () => {
  const grid = bodyGrid(cat, 8);
  const plain = formula.unitFields(cabinet, "coils", grid.points);
  near(unitFields(cabinet, "coils", grid.points)[0], plain[0]);
  scene.setElmer(pretend());
  near(unitFields(cabinet, "coils", grid.points)[6], plain[6].map((value) => 2 * value), 1e-6);
  scene.setElmer(pretend(false));
  near(unitFields(cabinet, "coils", grid.points)[6], plain[6]);
  scene.setElmer(null);
});
