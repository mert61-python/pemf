/** Kabin sayfasının mantığı: adımlar, sonuç cümlesi, «önce» satırı, sayfa adı, doku penceresi. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerText, beforeText, changeText, createHistory, type Reading, refusedText, shares, type Snapshot } from "../src/cabin-model";
import { t } from "../src/i18n";
import { createSliceFrame } from "../src/slice-frame";
import { backFrom, createArrival, currentView, tabOf } from "../src/view-model";
import { warmUp } from "../src/warm-up";

const format = new Intl.NumberFormat("tr", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const step = (current: number, region = ""): Snapshot => ({ scenario: { placement: "coils", lower: "ring", coils: [{ on: true, current, phase: 0 }] }, compare: null, region });

test("geri alma: her değişiklik bir adım, aynı kutuda yazılan sayı tek adım, aynı durum adım değil", () => {
  const history = createHistory(), box = {}, other = {};
  assert.equal(history.canUndo, false);
  assert.deepEqual([history.commit(step(1)), history.commit(step(1)), history.canUndo], ["step", "same", false]);
  assert.deepEqual([history.commit(step(2), box), history.commit(step(25), box), history.commit(step(3), other)], ["step", "typing", "step"]);
  assert.deepEqual([history.undo(), history.undo(), history.undo()], [step(25), step(1), null]);
  assert.equal(history.commit(step(1)), "same", "geri alınan durum yeniden çizilince adım olmaz");
  history.commit(step(4), box);
  history.undo();
  assert.equal(history.commit(step(5), box), "step", "geri almadan sonra aynı kutu yeni adımdır");
  history.clear();
  assert.deepEqual([history.canUndo, history.undo()], [false, null]);
});

test("geri alma sınırı: en eski adım düşer", () => {
  const history = createHistory(2);
  for (const current of [1, 2, 3, 4]) history.commit(step(current));
  assert.deepEqual([history.undo(), history.undo(), history.undo()], [step(3), step(2), null]);
});

test("değişimin adı", () => {
  assert.deepEqual([[1, 0.72], [1, 1.25], [1, 1.004], [0, 0], [0, 1], [1, 0]].map(([before, now]) => changeText(before, now)),
    ["%28 azaldı", "%25 arttı", "neredeyse aynı", "neredeyse aynı", "alan oluştu", "%100 azaldı"]);
});

const readings = (entries: Record<string, number[]>) => new Map(Object.entries(entries).map(([region, means]) => [region, means.map((mean): Reading => ({ mean, max: 2 * mean }))]));
const names = { head: "Baş", ear: "Kulaklar", tail: "Kuyruk" };

test("sonuç cümlesi: ortalama, en çok, en az; karşılaştırma; bütün bobinler kapalı; henüz çizilmemiş", () => {
  assert.equal(answerText(readings({ "": [0.455], ear: [0.249], head: [0.87], tail: [0.5] }), names, "mT", format), "Vücut ortalaması 0,455 mT. En çok: Baş (0,870). En az: Kulaklar (0,249).");
  assert.equal(answerText(readings({ "": [0.569, 0.455] }), names, "mT", format), "Vücut ortalaması A’da 0,455 mT, B’de 0,569 mT (%25 arttı). En yüksek değer A’da 0,910 mT, B’de 1,138 mT.");
  assert.match(answerText(readings({ "": [2, 1] }), names, "mV/m", format, "%99 değeri"), /%99 değeri A’da 2,000 mV\/m, B’de 4,000 mV\/m\.$/);
  assert.equal(answerText(readings({ "": [0], ear: [0] }), names, "mT", format), "Bobinlerden akım geçmiyor: kediye düşen alan yok."); // bobin açık, akımı 0 olabilir
  assert.equal(answerText(new Map(), names, "mT", format), "");
});

test("«önce» satırı: karşılaştırmada ve önceki değer yokken yazılmaz", () => {
  const now = readings({ "": [0.325] });
  assert.equal(beforeText(0.455, now, "mT", format), "Son değişiklikten önce 0,455 mT idi: %29 azaldı.");
  assert.deepEqual([beforeText(null, now, "mT", format), beforeText(0.4, readings({ "": [1, 2] }), "mT", format), beforeText(0.4, new Map(), "mT", format)], ["", "", ""]);
});

test("alınmayan sayı: sınır dışı ve boş kutu nedenini söyler, geçerli sayı söylemez", () => {
  const field = (value: string, valid: boolean) => ({ value, min: "-360", max: "360", validity: { valid, badInput: false } }), plain = new Intl.NumberFormat("tr");
  assert.match(refusedText(field("999", false), 90, plain), /-360 ile 360 arasında.*önceki değer \(90\)/);
  assert.match(refusedText(field("", true), 0, plain), /Bu değer alınmadı/);
  assert.equal(refusedText(field("45", true), 90, plain), "");
});

test("tablo çubukları en yüksek ortalamaya göre; karşılaştırmada ve alan yokken çubuk yok", () => {
  assert.deepEqual([...shares(readings({ "": [0.5], ear: [0.25], head: [1] }))], [["", 0.5], ["ear", 0.25], ["head", 1]]);
  assert.equal(shares(readings({ "": [1, 2], ear: [1, 2] })).size, 0);
  assert.deepEqual([...shares(readings({ "": [0], ear: [0] })).values()], [0, 0]);
});

test("sayfanın adı, sekmesi ve geri dönüşü", () => {
  const at = (page: string, more = {}) => currentView({ page, coil: false, section: "cabin", live: false, measuring: false, ...more });
  assert.deepEqual([at("home", { live: true }), at("play", { coil: true }), at("work"), at("work", { live: true }), at("work", { section: "slices", live: true, measuring: true }), at("results"), at("work", { coil: true }), at("results", { coil: true }), at("work", { measuring: true }), at("work", { measuring: true, live: true }), at("work", { section: "single" })],
    ["home", "play", "cabin", "live", "slices", "map", "coil", "coil", "measure", "live", "single"]);
  assert.deepEqual([tabOf("map"), tabOf("single"), tabOf("coil"), tabOf("live"), tabOf("measure"), backFrom("map"), backFrom("single"), backFrom("live")], ["home", "home", "home", "live", "measure", "single", "home", "home"]);
});

test("süren seansta sayfa canlı açılır: yalnız ilk kesin durumda, başlangıçtayken ve kullanıcı bir şeye dokunmadan", () => {
  const late = createArrival();
  assert.deepEqual([late.opensLive("waiting", "home"), late.opensLive("running", "home"), late.opensLive("running", "home")], [false, true, false]);
  const idle = createArrival();
  assert.deepEqual([idle.opensLive("stopped", "home"), idle.opensLive("running", "home")], [false, false], "sonradan başlayan seans kimseyi yerinden almaz");
  const busy = createArrival();
  busy.touched();
  assert.equal(busy.opensLive("running", "home"), false);
  assert.equal(createArrival().opensLive("running", "cabin"), false);
});

/** `rows`: her karakter bir nokta, `.` boş. */
const slice = (rows: string[]) => ({ pixels: Uint8Array.from(rows.join("").replaceAll(".", "0")), width: rows[0].length, height: rows.length, spacing: [0.05, 0.1], mm: 7 });
const blank = (count: number, width: number) => Array.from({ length: count }, () => ".".repeat(width));

test("doku penceresi: boş çevre atılır, voksel aralığı durur, pencere dokuyu aynı boyda izler", () => {
  const frame = createSliceFrame(), study = {}, wide = (row: number, text: string, at: number) => {
    const rows = blank(60, 80);
    rows[row] = rows[row].slice(0, at) + text + rows[row].slice(at + text.length);
    return slice(rows);
  };
  const first = frame(wide(20, "1234", 30), study, 0);
  assert.deepEqual([first.width, first.height, first.spacing, first.mm], [16, 13, [0.05, 0.1], 7]);
  assert.deepEqual([...first.pixels.slice(6 * 16 + 6, 6 * 16 + 10)], [1, 2, 3, 4]);
  const moved = frame(wide(40, "56", 60), study, 0);
  assert.deepEqual([moved.width, moved.height, [...moved.pixels].filter(Boolean)], [16, 13, [5, 6]], "küçük kesitte ölçek değişmez");
  assert.equal(frame(wide(20, "1".repeat(20), 30), study, 0).width, 32, "büyük kesitte pencere büyür");
  assert.equal(frame(wide(20, "12", 30), study, 1).width, 14, "öteki düzlem baştan ölçülür");
  const edge = frame(wide(0, "12", 0), {}, 1);
  assert.deepEqual([edge.width, [...edge.pixels.slice(0, 2)]], [14, [1, 2]], "kenardaki doku kesilmez");
  const empty = slice(blank(3, 3));
  assert.equal(frame(empty, study, 0), empty);
});

test("ön hesap: adımlar boş zamanda sırayla koşar, verisi gelmeyen adım sonra yeniden sorulur", () => {
  const log: string[] = [], queue: (() => void)[] = [];
  let ready = false;
  const idle = (run: () => void) => { log.push("boş"); queue.push(run); }, later = (run: () => void) => { log.push("sonra"); queue.push(run); };
  warmUp([() => (log.push("gövde"), ready), () => (log.push("alan"), true)], idle, later);
  assert.deepEqual(log, ["boş"], "çağrı sırasında hesap yapılmaz");
  queue.shift()!();
  ready = true;
  while (queue.length) queue.shift()!();
  assert.deepEqual(log, ["boş", "gövde", "sonra", "boş", "gövde", "boş", "alan"]);
});

test("omurga kesitinin yön harfleri dört ayaklı hayvana göre: A karın, P sırt («ön» baş tarafı sanılırdı)", () => {
  assert.equal(t("slices.letters"), "A karın tarafı · P sırt tarafı · L sol · R sağ · S baş tarafı · I kuyruk tarafı");
});
