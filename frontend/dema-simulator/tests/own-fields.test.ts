/** Ölçüsü yazılan kedi sahnede: noktalar, |B|, |E|'nin sunucuda çözülmesi (başlar, izlenir, bırakılır, başarısız olur) ve ekrandaki sözler. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AppError } from "../src/channel";
import { catLine, catName, problemText } from "../src/cat-text";
import type { ElmerRequest } from "../src/elmer";
import { combine, unitFields } from "../src/field-source";
import { electricProblem } from "../src/field-panel";
import { fitScale, reshape } from "../src/own-cat";
import { createOwnFields } from "../src/own-fields";
import { createScene, type Points, type Scenario, type Scene, scene as shared, type UnitFields } from "../src/scene";
import { openOwnFields } from "../src/unit-fields";
import * as formula from "../upstream/web/coil-field.mjs";
import { catSurface } from "./cat-surface";
import { same } from "./same";

const load = (name: string) => JSON.parse(readFileSync(`upstream/model/${name}`, "utf8"));
const cabinet = load("cabinet.json"), cat = load("cat-sphinx.json"), body = catSurface(cat), volume: Points = formula.bodyGrid(cat).points.slice(0, 300);
const coils = Array.from({ length: 7 }, () => ({ on: true, current: 1, phase: 0 }));
const standard: Scenario = { placement: "coils", lower: "ring", coils }, own: Scenario = { ...standard, cat: { length: 26, weight: 3 } }, long: Scenario = { ...standard, cat: { length: 34, weight: 7 } };
const file = (matches = true): UnitFields => ({ header: { conductivity: 0.3, points: { surface: body.points.length, volume: volume.length } }, matches: () => matches, magnitude: () => new Float64Array(3) });
const settled = async (turns = 12) => { for (let i = 0; i < turns; i++) await new Promise((resolve) => setTimeout(resolve, 1)); };

function open(): Scene {
  const scene = createScene();
  scene.remember(body.points);
  scene.remember(volume);
  scene.canSolve = true;
  scene.wanted = "E";
  return scene;
}
/** Sunucu taklidi: `states` sırayla verilir, sonuncusu yinelenir. */
function server(states: object[]) {
  const asked: ElmerRequest[] = [];
  let started = 0;
  const ask = async <T>(request: ElmerRequest): Promise<T> => {
    asked.push(request);
    if (request.is === "hesaplaKedi") return { id: `h${++started}`, durum: "sirada", onunde: 1, yuzde: 0 } as T;
    if (request.is === "sonuc") return { alan: "QQ==" } as T;
    if (request.is === "hesapIptal") return {} as T;
    const next = states.length > 1 ? states.shift() : states[0];
    if (next instanceof Error) throw next;
    return next as T;
  };
  return { ask, asked, names: () => asked.map((item) => item.is) };
}
const QUICK = { settle: 1, poll: 1 };

test("standart kedide hocanın noktaları olduğu gibi kalır; ölçülü kedide biçim ve kabindeki yer uygulanır", () => {
  const scene = open();
  scene.shown(long, standard, cabinet, body);
  assert.ok(scene.catPoints(standard, body.points) === body.points);
  assert.ok(scene.catPoints({ ...standard, cat: { length: 30, weight: 4 } }, body.points) === body.points, "standart ölçü yazılmış kedi standarttır");
  assert.ok(scene.catNormals(standard, body) === body.normals);
  const { scale } = fitScale(long.cat!)!, lying = scene.catPoints(long, body.points), standing = scene.catPoints({ ...long, placement: "frame" }, body.points);
  same(lying, reshape(body.points, scale));
  assert.ok(scene.catPoints(long, body.points) === lying, "bir kez hesaplanır");
  const shift = standing[0][0] - lying[0][0];
  assert.ok(shift > 10, "kirişlerin üstünde öne alınır");
  assert.deepEqual(scene.cats.shape(long.cat), { scale, shift: [Math.round(shift), 0] });
  assert.ok(scene.catNormals(long, body).some((normal, i) => normal.some((value, k) => value !== body.normals[i][k])));
  assert.deepEqual([scene.catKey(standard), scene.catKey(long) !== scene.catKey(own), scene.cats.shape(undefined)], ["", true, null]);
  scene.cat = long.cat;
  same(scene.outline(body.points.slice(0, 48)), lying.slice(0, 48));
});

test("|B| ölçülü kedinin kendi noktalarında hesaplanır, |E| kendi dosyasından okunur", () => {
  shared.remember(body.points);
  shared.shown(own, null, cabinet, body);
  const moved = shared.catPoints(own, body.points), fields = unitFields(cabinet, "coils", moved), direct = formula.unitFields(cabinet, "coils", reshape(body.points, fitScale(own.cat!)!.scale));
  fields.forEach((field, k) => same(field, direct[k], `bobin ${k}`));
  const asked: string[] = [], named = (name: string): UnitFields => ({ ...file(), magnitude: () => (asked.push(name), new Float64Array(3)) });
  shared.setFile(named("standart"));
  shared.ownFiles.set(shared.catKey(own), named("ölçülü"));
  shared.wanted = "E";
  shared.shown(own, standard);
  combine(fields, coils);
  assert.deepEqual([shared.quantity, asked], ["B", []], "standart yanın dosyası daha denetlenemedi: iki yan da |B|");
  shared.remember(volume);
  shared.setFile(shared.file);
  shared.shown(own, standard);
  combine(fields, coils);
  combine(unitFields(cabinet, "coils", body.points), coils);
  assert.deepEqual([shared.quantity, asked], ["E", ["ölçülü", "standart"]]);
  shared.wanted = "B";
  shared.setFile(null);
  shared.ownFiles.clear();
});

test("KRİTİK: ölçülü kedide |E| çözülmeden gösterilmez; istenince bir kez başlar, bitince sahne yeniden çizilir", async () => {
  const scene = open(), { ask, asked, names } = server([{ durum: "sirada", onunde: 2 }, { durum: "hesapliyor", yuzde: 40 }, { durum: "bitti", yuzde: 100 }]), texts: string[] = [];
  let draws = 0;
  const fields = createOwnFields(scene, ask, async (base64) => (assert.equal(base64, "QQ=="), file()), () => { const view = fields.view(); if (view) texts.push(view.text); }, QUICK);
  const draw = () => { draws += 1; scene.shown(own, null, cabinet, body); scene.drawn([]); fields.drawn(); };
  scene.onFields = draw;
  draw();
  assert.deepEqual([scene.quantity, electricProblem(scene), fields.view()], ["B", "", { text: "Elektrik alan bu kedi için hesaplanıyor: %0. O zamana dek manyetik alan gösterilir.", percent: 0 }]);
  fields.drawn();
  await settled(40);
  assert.deepEqual(names(), ["hesaplaKedi", "hesap", "hesap", "hesap", "sonuc"]);
  assert.deepEqual(asked[0], { is: "hesaplaKedi", bicim: scene.cats.shape(own.cat) });
  assert.deepEqual([draws, scene.quantity, fields.view()], [2, "E", null]);
  assert.ok(texts.includes("Hesap sırada. Önünde 2 hesap var.") && texts.some((text) => text.includes("%40")), texts.join("|"));
  draw();
  await settled();
  assert.equal(names().length, 5, "çözülen kedi yeniden çözülmez");
});

test("ölçü değişince süren hesap bırakılır, yenisi başlar; manyetik alana dönünce ve vazgeçince de bırakılır", async () => {
  const scene = open(), { ask, asked } = server([{ durum: "hesapliyor", yuzde: 5 }]);
  const fields = createOwnFields(scene, ask, async () => file(), () => {}, QUICK), draw = (item: Scenario) => { scene.shown(item, null, cabinet, body); fields.drawn(); };
  const stopped = () => asked.filter((item) => item.is === "hesapIptal").map((item) => (item as { id: string }).id), started = () => asked.filter((item) => item.is === "hesaplaKedi").length;
  draw(own);
  await settled();
  draw(own);
  await settled();
  assert.deepEqual([started(), stopped()], [1, []], "sürerken yeniden çizilince ikinci hesap başlamaz");
  draw(long);
  await settled();
  assert.deepEqual([started(), stopped()[0]], [2, "h1"]);
  fields.cancel();
  assert.deepEqual([scene.wanted, stopped().includes("h2")], ["B", true]);
  draw(long);
  await settled();
  assert.deepEqual([started(), fields.view()], [2, null]);
  scene.wanted = "E";
  draw(own);
  await settled();
  draw(standard);
  assert.deepEqual([started(), stopped().includes("h3")], [3, true], "standart kedinin dosyası pakettedir");
});

test("başlatma yanıtı gelmeden vazgeçilirse sunucudaki hesap yine durdurulur", async () => {
  const scene = open(), asked: string[] = [];
  let answer: (value: unknown) => void = () => {};
  const fields = createOwnFields(scene, (request) => (asked.push(`${request.is} ${"id" in request ? request.id : ""}`.trim()), request.is === "hesaplaKedi" ? new Promise((resolve) => { answer = resolve as typeof answer; }) : Promise.resolve({})) as never, async () => file(), () => {}, QUICK);
  scene.shown(own, null, cabinet, body);
  fields.drawn();
  await settled();
  fields.cancel();
  answer({ id: "geç", durum: "sirada" });
  await settled();
  assert.deepEqual([asked, scene.ownFiles.size], [["hesaplaKedi", "hesapIptal geç"], 0]);
});

test("KRİTİK: hesap sürerken yeniden çizildi, sonra hesap başarısız oldu: kendiliğinden yeniden başlamaz", async () => {
  const scene = open(); let started = 0;
  const ask = async (request: { is: string }) => (request.is === "hesaplaKedi" ? (started += 1, { id: "h", durum: "hesapliyor" }) : { id: "h", durum: "hata", ileti: "AI Pro çalışıyor." });
  const fields = createOwnFields(scene, ask as never, async () => file(), () => {}, { settle: 60, poll: 90 });
  scene.shown(own, null, cabinet, body);
  fields.drawn(); // 60. ms'de başlar, 150. ms'de başarısız olur
  await new Promise((resolve) => setTimeout(resolve, 110));
  fields.drawn(); // sürerken çizim: bekleyen başlatma 170. ms'ye kurulur
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.deepEqual([started, fields.view()?.text], [1, "AI Pro çalışıyor."]);
});

test("olmayan hesap: nedeni yazar, kendiliğinden yinelemez, yeniden basınca dener", async () => {
  for (const [state, text] of [[{ durum: "hata", ileti: "AI Pro çalışıyor." }, "AI Pro çalışıyor."], [{ durum: "vazgecildi" }, "Elektrik alan hesaplanamadı. Yeniden denemek için «Elektrik alan»a basın."],
    [new AppError("x", "yok"), "Bu sunucu sürümü ölçüsü yazılan kedinin elektrik alanını hesaplamıyor. Bilgisayardaki programı güncelleyin."], [new Error("Bağlantı yok."), "Bağlantı yok."], [new Error(""), "Elektrik alan hesaplanamadı. Yeniden denemek için «Elektrik alan»a basın."]] as const) {
    const scene = open(), { ask, names } = server([state]), fields = createOwnFields(scene, ask, async () => file(), () => {}, QUICK);
    const draw = () => { scene.shown(own, null, cabinet, body); fields.drawn(); };
    draw();
    await settled();
    draw();
    await settled();
    assert.deepEqual([fields.view(), names().filter((name) => name === "hesaplaKedi").length], [{ text, percent: null }, 1]);
    fields.retry();
    draw();
    await settled();
    assert.equal(names().filter((name) => name === "hesaplaKedi").length, 2);
  }
});

test("çözülen dosyalar birikmez: ekrandakiler ve son ikisi kalır", async () => {
  const scene = open(), { ask } = server([{ durum: "bitti" }]), fields = createOwnFields(scene, ask, async () => file(), () => {}, QUICK), keys: string[] = [];
  for (const length of [20, 22, 24, 26, 28]) {
    const item: Scenario = { ...standard, cat: { length } };
    scene.shown(item, null, cabinet, body);
    keys.push(scene.catKey(item));
    fields.drawn();
    await settled(20);
  }
  assert.deepEqual([...scene.ownFiles.keys()], keys.slice(-3));
  const cache: Record<string, unknown> = { coils: 1, frame: 1, torus: 1, ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`coils|${i}`, i])) };
  scene.trimFields(cache, "coils|0");
  assert.deepEqual(Object.keys(cache), ["coils", "frame", "torus", "coils|0", ...[4, 5, 6, 7, 8].map((i) => `coils|${i}`)]);
});

test("sunucunun dosyası sahnenin noktalarına uymuyorsa alınmaz", async () => {
  const scene = open(), got: number[] = [];
  const ok = await openOwnFields(scene, btoa("abc"), async (_base, sets, bytes) => (got.push(sets.length, bytes.byteLength), file()));
  assert.deepEqual([got, ok.header.conductivity], [[2, 3], 0.3]);
  await assert.rejects(openOwnFields(scene, "", async () => file(false)), /Elektrik alan hesaplanamadı/);
  await assert.rejects(openOwnFields(scene, "", async () => ({ ...file(), header: { conductivity: 0.3, points: { surface: 1, volume: 2 } } })), /Elektrik alan hesaplanamadı/);
});

test("KRİTİK: aralık dışı ya da sığmayan kedide alan yoktur, nedeni söylenir; hesap da başlamaz", async () => {
  const scene = open(), { ask, asked } = server([{ durum: "bitti" }]), fields = createOwnFields(scene, ask, async () => file(), () => {}, QUICK);
  const say = (item: Scenario, pinned: Scenario | null = null) => { scene.shown(item, pinned, cabinet, body); fields.drawn(); return scene.blocked ? problemText(scene.blocked) : ""; };
  assert.equal(say({ ...standard, cat: { length: 45 } }), "Omuz–sağrı uzunluğu 18 ile 38 cm arasında olmalı. Alan yalnız bu aralıkta doğrulandı, dışında gösterilmez.");
  assert.equal(say({ ...standard, cat: { length: 30, weight: 9 } }), "Bu boydaki kedide kilo 2,5 ile 6,4 kg arasında olmalı. Alan yalnız bu aralıkta doğrulandı, dışında gösterilmez.");
  assert.match(say({ ...standard, cat: { length: 26, weight: 3, height: 25 } }), /^Bu boy ve kiloda sırt yüksekliği 11,\d ile 1\d(,\d)? cm arasında olmalı\. Yeniden ölçün ya da boş bırakın\.$/);
  assert.equal(say({ ...standard, cat: { length: 30, weight: NaN } }).slice(0, 30), "Bu boydaki kedide kilo 2,5 ile");
  assert.equal(say({ ...standard, cat: { length: 30, height: 20 } }), "Bu boydaki kedide sırt yüksekliği 10,3 ile 19,7 cm arasında olmalı. Yeniden ölçün ya da boş bırakın.");
  assert.equal(say({ ...standard, cat: { weight: 3.3, height: 19.7 } }), "Omuz–sağrı uzunluğunu da yazın: yalnız bu ölçülerden doğrulanan aralıkta (18–38 cm) bir kedi kestirilemiyor.");
  const big = { ...standard, placement: "frame" as const, cat: { length: 38, weight: 9 } };
  assert.match(say(big), /^Bu ölçüdeki kedi kafes kirişlerinin üstüne sığmıyor: (ön|arka) bacağı \d numaralı bobine değiyor\. Bu yüzden alan gösterilmiyor; öteki yatış yerini seçin\.$/);
  assert.match(say(standard, big), /sığmıyor/, "saklanan yan da denetlenir");
  await settled();
  assert.deepEqual([asked, scene.quantity, fields.view()], [[], "B", null]);
  assert.equal(say({ ...big, placement: "coils" }), "");
  // Aynı kedi alt bobinlerin üstünde çözülmüş olabilir: kirişlerin üstüne sığmadığı için orada yine gösterilmez.
  scene.ownFiles.set(scene.catKey(big), file());
  assert.deepEqual([scene.electric, (say({ ...big, placement: "coils" }), scene.quantity), (say(big), scene.quantity), scene.electric], [false, "E", "B", false]);
  assert.match(problemText({ kind: "place", placement: "coils", place: { shift: 0, touches: { coil: null, region: "head" } } }), /^Bu ölçüdeki kedi alt bobinlerin üstüne sığmıyor: başı kafese değiyor\./);
  assert.equal(problemText({ kind: "range", problem: { why: "apart", low: 1, high: 0 } }), "Bu boy ve kilo birlikte olmuyor. İkisini yeniden ölçün ya da sırt yüksekliğini boş bırakın.");
});

test("hangi kediye bakıldığı: standart, ölçülü, kestirilen ölçü; karşılaştırmada iki yanın kedisi", () => {
  assert.deepEqual([catName(undefined), catName({ length: 26, weight: 3 }), catLine(undefined)], ["Standart kedi", "26 cm, 3 kg", "Gösterilen: standart kedi (30 cm, yaklaşık 4 kg)."]);
  assert.equal(catLine({ length: 26, weight: 3 }), "Gösterilen: kedinizin ölçüsü (26 cm, 3 kg, sırt 13,9 cm kestirildi).");
  const scene = open();
  scene.shown(standard, own, cabinet, body);
  assert.deepEqual([scene.sideTitle(0, "coils", "Konum 2 · 7 bobin, 1 A", own.cat), scene.sideTitle(1, "coils", "Konum 2 · 7 bobin, 1 A", undefined)],
    ["A · Sakladığınız ayar · 26 cm, 3 kg\nAlt bobinlerin üstünde · 7 bobin, 1 A", "B · Şimdiki ayar · Standart kedi\nAlt bobinlerin üstünde · 7 bobin, 1 A"]);
  assert.deepEqual([catLine(undefined, own), catLine(own.cat, standard), catLine(undefined, standard)], ["Gösterilen: A 26 cm, 3 kg, B Standart kedi.", "Gösterilen: A Standart kedi, B 26 cm, 3 kg.", "Gösterilen: standart kedi (30 cm, yaklaşık 4 kg)."]);
});

test("canlı seansta seçili kedi kullanılır; tarayıcıda (uygulama yokken) ölçülü kedinin |E|'si kapalıdır, nedeni yazılır", () => {
  const scene = open();
  scene.live = { ...standard, coils: coils.map((coil) => ({ ...coil, current: 0.5 })) };
  assert.deepEqual(scene.shown({ ...own, placement: "frame" }, null, cabinet, body).map((item) => [item.cat, item.placement, item.coils[0].current]), [[own.cat, "frame", 0.5]]);
  scene.canSolve = false;
  assert.equal(electricProblem(scene), "Ölçüsü yazılan kedinin elektrik alanı yalnız programın içinde hesaplanır.");
  assert.deepEqual([scene.validCat({}), scene.validCat({ cat: { length: 30 }, compare: { cat: { weight: "4" } } }), scene.validCat({ cat: { length: 30 }, compare: {} })], [true, false, true]);
});
