/** Sayfaların düzeni, pakete giren `index.html` üzerinde: hiçbir iş kaybolmaz, her sayfada tek iş görünür, düğmeler hocanın sahnesine basar. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { installCabin } from "../src/cabin";
import { build, button } from "../src/dom";
import { installHome, sessionLine } from "../src/home";
import type { LiveCoil } from "../src/live";
import { installLayout } from "../src/layout";
import { installMapState } from "../src/map-state";
import { createScene, type Scenario, type Scene } from "../src/scene";
import { installViews, type Views } from "../src/views";
import { assemble } from "../tools/studio-plugin";
import { type Element, openPage } from "./page";

const html = String(assemble(process.cwd()).get("index.html"));
const PLACES = ["Alt, baş", "Alt, kuyruk", "Yan", "Üst, kuyruk", "Üst, baş", "Baş ucu", "Kuyruk ucu"];
let page: Element, el: (id: string) => Element, views: Views, scene: Scene, home: ReturnType<typeof installHome>, cabin: ReturnType<typeof installCabin>;
let compare: Scenario | null, looks: object[], notices: string[], opened: string[], webgl: boolean, liveOpen: boolean;
const g = globalThis as unknown as Record<string, unknown> & { currentPage: string; activeWorkspace: string; catView: string; window: { setPage(page: string): void } };
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

const fields = () => el("coil-rows").querySelectorAll("tr").map((row) => row.querySelectorAll("input"));
const coils = () => fields().map(([on, current, phase]) => ({ on: on.checked, current: Number(current.value), phase: Number(phase.value) }));
/** Hocanın sahnesinin yerine geçen küçük hesap: ortalama = açık bobinlerin akım toplamı × 0,1; kulaklar yarısı, ön bacaklar iki katı. */
function draw(): void {
  if (!scene.visible()) return;
  const list = [coils(), ...(compare ? [compare.coils] : [])].map((all) => all.reduce((sum, coil) => sum + (coil.on ? coil.current : 0), 0) * 0.1);
  scene.drawn([]);
  for (const [region, share] of [["", 1], ["ear", 0.5], ["foreleg", 2]] as const) for (const value of list) scene.read(region, { mean: value * share, max: value * share * 2 });
  cabin?.drawn();
}
function setRows(next: { on: boolean; current: number; phase: number }[]): void {
  fields().forEach(([on, current, phase], i) => Object.assign(on, { checked: next[i].on }) && Object.assign(current, { value: String(next[i].current) }) && Object.assign(phase, { value: String(next[i].phase) }));
}

/** `src/panels.ts` ile aynı sıra; hocanın genel işlevlerinin yerinde sayfa durumunu tutan karşılıkları. */
beforeEach(() => {
  ({ page, el } = openPage(html));
  [compare, looks, notices, opened, webgl, liveOpen] = [null, [], [], [], true, false];
  scene = createScene();
  const setPage = (name: string) => {
    g.currentPage = name;
    const cat = g.activeWorkspace === "cat";
    el("home-page").hidden = name !== "home";
    el("play-page").hidden = name !== "play";
    el("work-page").hidden = name !== "work" || cat;
    el("cat-page").hidden = name !== "work" || !cat;
    el("cat-results-page").hidden = name !== "results";
    if (name === "work" && cat) draw();
  };
  const catScene = {
    render: draw, works: () => webgl, look: (angle: object) => looks.push(angle), compared: () => compare,
    load: (next: Scenario["coils"], kept: Scenario | null) => { compare = kept; setRows(next); draw(); },
    state: () => ({ placement: el("cat-placement").value, lower: "ring", coils: coils() }),
  };
  Object.assign(globalThis, {
    currentPage: "home", activeWorkspace: "cat", projectName: "", catView: "3d", renderCat: draw, openResults: () => g.window.setPage("results"),
    notice: (text: string) => notices.push(text), window: { setPage, catScene },
  });
  for (const id of ["home", "work", "play"]) el(`nav-${id}`).addEventListener("click", () => g.window.setPage(id));
  el("nav-results").addEventListener("click", () => g.window.setPage("results"));
  el("cat-voxel-toggle").addEventListener("click", () => { el("cat-voxels").hidden = !el("cat-voxels").hidden; });
  el("coil-rows").append(...PLACES.map((place, i) => {
    const field = (type: string, limits: object) => Object.assign(build("input", { type }), { validity: { valid: true } }, limits);
    const row = build("tr", {}, build("span", { textContent: `${i + 1} · ${place}` }), field("checkbox", { checked: true }), field("number", { value: "1", min: "0", max: "10" }), field("number", { value: "0", min: "-360", max: "360" }));
    (row as unknown as Element).children[0].setAttribute("data-name", "");
    row.addEventListener("input", draw);
    return row as unknown as Element;
  }));
  el("region-rows").append(...["", "ear", "foreleg"].map((region) => { const row = build("tr"); row.dataset.region = region; return row as unknown as Element; }));
  el("cat-placement").addEventListener("change", draw);
  el("example-list").append(...["vet-placements", "vet-drive", "cw-ft-50"].map((id) => { const card = button(id, () => opened.push(id)); card.dataset.example = id; return build("li", {}, card) as unknown as Element; }));
  // Bizim panellerimizin koyduğu öğeler.
  el("scene-summary").before(build("div", { id: "field-panel" }, build("p", { id: "field-source" })) as unknown as Element, build("section", { id: "live-panel" }, build("p", { id: "live-status" })) as unknown as Element);
  el("cat-view-title").after(button("Canlı seansa geç", () => {}) as unknown as Element);
  (el("cat-view-title").parentElement as Element).children[1].id = "live-toggle";
  el("solve-cat-field").before(build("div", { id: "elmer-panel" }) as unknown as Element);
  page.querySelector("body")!.append(build("footer", { id: "studio-credit" }, "PEMF / DEMA Studio · Adnan Kaya · MIT") as unknown as Element);
  installLayout();
  cabin = installCabin(scene);
  views = installViews(scene, { get open() { return liveOpen; }, enter() { liveOpen = true; views.refresh(); }, leave() { liveOpen = false; views.refresh(); } });
  home = installHome(views.go, true);
  installMapState();
});

test("hocanın sayfasındaki hiçbir düğme, kutu ya da çizim kaybolmaz; kalkan beşinin işi başka yerdedir", () => {
  const MOVED: Record<string, string> = {
    "home-photo": "cat-photo", "hero-new": "menu-new", "hero-open": "recent-open", // tanıtım bölümünün düğmeleri
    "cat-drive-jump": "cat-drive-settings", // aynı sayfada aşağı atlıyordu; bölüm artık kendi sayfasında
    "scene-home": "cabin-views", // «İlk bakış»
  };
  const controls = [...html.matchAll(/<(?:button|input|select|canvas|table|progress|output|dialog)\b[^>]*\bid="([^"]+)"/g)].map(([, id]) => id);
  assert.ok(controls.length > 100);
  assert.deepEqual(controls.filter((id) => !el(id)), Object.keys(MOVED));
  for (const id of Object.values(MOVED)) assert.ok(el(id), id);
  for (const name of ["cat-view", "voxel-plane", "view", "play-pet"]) {
    const count = (text: string) => text.split(`data-${name}="`).length - 1;
    assert.equal(page.querySelectorAll(`button[data-${name}]`).length, count(html), name);
  }
});

const SECTIONS = ["home-page", "cabin-view", "measure-view", "slices-view", "cat-results-page", "play-page", "work-page"];
const HINT = "Bir bobini kapatın ya da kedinin yerini değiştirin: ne değiştiği burada yazar.";
const visible = () => SECTIONS.filter((id) => el(id).shown);

test("her sekme yalnız kendi sayfasını açar, seçili sekme odur; başlangıçta geri düğmesi yoktur", () => {
  assert.deepEqual([visible(), el("nav-back").hidden], [["home-page"], true]);
  for (const [tab, section] of [["nav-work", "cabin-view"], ["nav-measure", "measure-view"], ["nav-slices", "slices-view"], ["nav-play", "play-page"], ["nav-live", "cabin-view"], ["nav-home", "home-page"]]) {
    el(tab).click();
    assert.deepEqual(visible(), [section], tab);
    const chosen = el("nav-home").parentElement!.children.filter((item) => item.getAttribute("aria-current") === "page").map((item) => item.id);
    assert.deepEqual([chosen, el("nav-back").hidden], [[tab], tab === "nav-home"], tab);
  }
});

test("başlangıçtaki iş düğmeleri: canlı, kabin, karşılaştırma örneği, ölçü, kesitler, oyun", () => {
  for (const [job, view] of [["job-live", "live"], ["job-try", "cabin"], ["job-measure", "measure"], ["job-slices", "slices"], ["job-play", "play"]] as const) {
    el(job).click();
    assert.equal(views.current(), view, job);
    views.go("home");
  }
  el("job-compare").click();
  assert.deepEqual(opened, ["vet-placements"]);
});

test("geri: haritadan ölçüye, ötekilerden başlangıca; düğmenin adı gittiği yeri söyler", () => {
  views.go("map");
  assert.deepEqual([visible(), el("nav-back").textContent], [["cat-results-page"], "Ölçüye dön"]);
  el("nav-back").click();
  assert.deepEqual([visible(), el("nav-back").textContent], [["measure-view"], "Başlangıç"]);
  el("nav-back").click();
  assert.deepEqual(visible(), ["home-page"]);
});

test("canlı görünümden başka sayfaya geçince canlı kapanır, sekmesi geri açar", () => {
  views.go("live");
  assert.deepEqual([liveOpen, views.current()], [true, "live"]);
  el("nav-measure").click();
  assert.deepEqual([liveOpen, visible()], [false, ["measure-view"]]);
  el("nav-live").click();
  el("nav-work").click();
  assert.deepEqual([liveOpen, views.current()], [false, "cabin"]);
});

test("bobin örneğinden sonra «Kabinde dene» yine kediyi açar", () => {
  g.activeWorkspace = "coil";
  g.window.setPage("work");
  assert.deepEqual([views.current(), visible()], ["coil", ["work-page"]]);
  el("nav-work").click();
  assert.deepEqual([g.activeWorkspace, views.current(), visible()], ["cat", "cabin", ["cabin-view"]]);
});

test("hocanın kodunun göstermek istediği bölüm açılır: sayfası ve kapalı bölümü", () => {
  views.go("cabin");
  assert.equal(el("cat-frequency").shown, false);
  views.reveal(el("cat-drive-settings") as unknown as globalThis.Element);
  assert.deepEqual([visible(), el("cat-frequency").shown], [["measure-view"], true]);
  el("menu-new").click();
  assert.equal(el("new-work").open, true);
});

test("kabin sekmesine basınca sahne bir kez çizilir: ağır hesap iki kez yapılmaz", () => {
  let draws = 0;
  const { drawn } = scene;
  scene.drawn = (list) => { draws += 1; drawn(list); };
  el("nav-work").click();
  assert.equal(draws, 1);
});

test("sahne yalnız kabin sayfası açıkken çizilir", () => {
  assert.equal(scene.visible(), false);
  views.go("cabin");
  assert.equal(scene.visible(), true);
  views.go("measure");
  assert.equal(scene.visible(), false);
});

test("bobin düğmeleri hocanın kutucuklarına basar; sonuç cümlesi ve «önce» satırı yenilenir, geri alınır", async () => {
  views.go("cabin");
  await settled();
  const chips = page.querySelectorAll(".coil-chip"), line = () => [el("cabin-answer").textContent, el("cabin-before").textContent];
  assert.deepEqual(chips.map((chip) => chip.textContent), PLACES.map((place, i) => `${i + 1}${place}`));
  assert.deepEqual(line(), ["Vücut ortalaması 0,700 mT. En çok: Ön bacaklar (1,400). En az: Kulaklar (0,350).", HINT]);
  assert.equal(el("cabin-undo").disabled, true);
  chips[1].click();
  await settled();
  assert.deepEqual([coils()[1].on, chips[1].getAttribute("aria-pressed"), chips[1].getAttribute("aria-label")], [false, "false", "Bobin 2 · Alt, kuyruk, kapalı"]);
  assert.deepEqual(line(), ["Vücut ortalaması 0,600 mT. En çok: Ön bacaklar (1,200). En az: Kulaklar (0,300).", "Son değişiklikten önce 0,700 mT idi: %14 azaldı."]);
  assert.deepEqual(el("region-rows").children.map((row) => (row.style as { values: Map<string, string> }).values.get("--share")), ["50%", "25%", "100%"]);
  el("cabin-undo").click();
  await settled();
  assert.deepEqual([coils()[1].on, line()[0].slice(0, 26), line()[1], el("cabin-undo").disabled], [true, "Vücut ortalaması 0,700 mT.", "Son değişiklikten önce 0,600 mT idi: %17 arttı.", true]);
});

test("«En başa al» yerleşimi, akımları, karşılaştırmayı ve bakışı döndürür; o da geri alınır", async () => {
  views.go("cabin");
  await settled();
  const [first] = fields();
  first[1].value = "3";
  first[1].dispatchEvent({ type: "input" });
  await settled();
  page.querySelectorAll(".choice")[1].click(); // kafes kirişlerinin üstünde
  await settled();
  assert.deepEqual([el("cat-placement").value, el("place-note").textContent !== ""], ["frame", true]);
  compare = { placement: "coils", lower: "ring", coils: coils() };
  draw();
  await settled();
  assert.match(String(el("cabin-answer").textContent), /^Vücut ortalaması A’da 0,900 mT, B’de 0,900 mT \(neredeyse aynı\)\. En yüksek değer/);
  assert.deepEqual([el("place-label").textContent, el("cabin-before").textContent], ["B’de kedi nerede yatıyor?", ""]);
  el("cabin-reset").click();
  await settled();
  assert.deepEqual([el("cat-placement").value, coils()[0].current, compare, looks.at(-1), notices.length], ["coils", 1, null, {}, 1]);
  el("cabin-undo").click();
  await settled();
  assert.deepEqual([el("cat-placement").value, coils()[0].current, (compare as Scenario | null)?.placement], ["frame", 3, "coils"]);
});

test("bakış düğmeleri sahneyi çevirir; WebGL yoksa ölçekli çizimi açar", () => {
  views.go("cabin");
  const [side, top, front, first] = el("cabin-views").querySelectorAll("button");
  for (const choice of [side, top, front, first]) choice.click();
  assert.deepEqual(looks, [{ yaw: 0, pitch: 0 }, { yaw: 0, pitch: Math.PI / 2 }, { yaw: -Math.PI / 2, pitch: 0 }, {}]);
  g.catView = "side";
  top.click();
  assert.equal(g.catView, "3d", "çizim açıkken bakış düğmesi 3B sahneye döner");
  webgl = false;
  front.click();
  assert.deepEqual([g.catView, looks.length], ["front", 5]);
});

test("alınmayan sayı nedeniyle birlikte söylenir, düzeltilince ileti kalkar", () => {
  views.go("cabin");
  const [, current] = fields()[0], number = Object.assign(current, { valueAsNumber: 1 });
  number.focus();
  number.dispatchEvent({ type: "focus" });
  Object.assign(number, { value: "99", valueAsNumber: 99, validity: { valid: false } });
  number.dispatchEvent({ type: "input" });
  number.dispatchEvent({ type: "change" });
  assert.equal(el("cabin-refused").textContent, "Bu değer alınmadı. 0 ile 10 arasında bir sayı yazın; önceki değer (1) duruyor.");
  assert.equal(number.attributes.has("data-refused"), true);
  Object.assign(number, { value: "2", valueAsNumber: 2, validity: { valid: true } });
  number.dispatchEvent({ type: "input" });
  number.dispatchEvent({ type: "change" });
  assert.deepEqual([el("cabin-refused").textContent, number.attributes.has("data-refused")], ["", false]);
});

test("«Kaydet» basılan yerde de yanıt verir: üç saniye «Kaydedildi» yazar; kaydedilemediyse yazmaz", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const save = el("save-cat"), label = save.textContent;
  save.click();
  assert.equal(save.textContent, "Kaydedildi ✓");
  context.mock.timers.tick(3000);
  assert.equal(save.textContent, label);
  el("cat-notice").classList.toggle("error", true);
  save.click();
  assert.equal(save.textContent, label);
});

test("ilk hesap bitmeden sonuç satırının yeri doludur: bobin düğmeleri sonradan kaymaz", async () => {
  await settled();
  assert.deepEqual([el("cabin-answer").textContent, el("cabin-before").textContent], ["Renkler hesaplanıyor…", HINT]);
  views.go("cabin");
  await settled();
  assert.match(String(el("cabin-answer").textContent), /^Vücut ortalaması/);
});

test("yeni çalışma açılınca eski adımlar geri alınmaz ve «önce» söylenmez", async () => {
  views.go("cabin");
  await settled();
  page.querySelectorAll(".coil-chip")[0].click();
  await settled();
  cabin.opened();
  await settled();
  assert.deepEqual([el("cabin-undo").disabled, el("cabin-before").textContent], [true, HINT]);
});

test("canlıda sonuç, seçili yatış yerine bağlı söylenir; alan yokken ya da bilinmiyorken cümle yoktur, elle ayarın adımları değişmez", async () => {
  views.go("cabin");
  await settled();
  scene.live = { placement: "coils", lower: "ring", coils: [] };
  draw();
  await settled();
  const answer = () => String(el("cabin-answer").textContent);
  assert.match(answer(), /^Kedi alt bobinlerin üstünde yatıyorsa: Vücut ortalaması 0,700 mT\./);
  assert.deepEqual([el("cabin-before").textContent, el("place-note").textContent], ["", "Kedinin yerini cihaz bilmez: yatış yerini siz seçin."]);
  page.querySelectorAll(".choice")[1].click();
  await settled();
  assert.match(answer(), /^Kedi kafes kirişlerinin üstünde yatıyorsa:/);
  assert.equal(el("cabin-undo").disabled, true);
  for (const [on] of fields()) on.checked = false;
  draw();
  await settled();
  assert.equal(answer(), "");
});

test("ilk bakışta iki kabin örneği durur, ötekiler kapalı «İleri örnekler»dedir", () => {
  assert.deepEqual(el("example-list").querySelectorAll("button").map((card) => card.textContent), ["vet-placements", "vet-drive"]);
  assert.deepEqual(el("example-more").querySelectorAll("button").map((card) => [card.textContent, card.shown]), [["cw-ft-50", false]]);
});

test("harita hazır olunca ölçü sayfasında düğmesi çıkar, ölçü değişince kalkar", () => {
  views.go("measure");
  assert.deepEqual([el("nav-results").hidden, el("map-state").textContent], [true, "Hesap bitince harita burada açılır."]);
  el("cat-field-result").hidden = false;
  assert.deepEqual([el("nav-results").hidden, el("nav-results").textContent, el("map-state").textContent], [false, "Haritayı aç", "Harita hazır."]);
  el("nav-results").click();
  assert.deepEqual(visible(), ["cat-results-page"]);
  el("cat-field-result").hidden = true;
  assert.equal(el("nav-results").hidden, true);
});

const coil = (device: number, running: boolean) => ({ device, running }) as LiveCoil;
test("süren seans düğmesi: kaç bobin çalışıyor; durma doğrulanmadıysa «çalışmıyor» demez", () => {
  const line = () => el("job-live").querySelector("span")!.textContent;
  home.session("running", [coil(1, true), coil(2, false), coil(5, true)]);
  assert.deepEqual([line(), el("job-live").dataset.state], ["2 bobin çalışıyor. Alanın kedinin neresine düştüğünü görün.", "running"]);
  assert.match(sessionLine("stopped", []), /^Şu an çalışan bobin yok/);
  for (const state of ["waiting", "stale", "offline", "stopping", "unconfirmed"] as const) assert.doesNotMatch(sessionLine(state, []), /çalışan bobin yok|kapalı/, state);
});

test("KRİTİK: bobinlerin ne yaptığı bilinmiyorken sahne, tablo, sonuç cümlesi ve renk ölçeği görünmez", () => {
  const rule = /\.live-unknown :is\((.+)\), [^{]*\{ display: none; \}/.exec(readFileSync("src/studio.css", "utf8"));
  const hidden = rule![1].split(", ");
  for (const id of ["cat-scene", "scene-labels", "scene-summary", "cabin-answer", "scene-max"]) assert.ok(hidden.some((selector) => el(id).closest(selector)), id);
  assert.ok(!hidden.some((selector) => el("live-status").closest(selector)), "durum cümlesi görünür kalır");
});
