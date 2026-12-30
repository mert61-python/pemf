/** Uygulama kanalı, Elmer durumları, yalıtılmış sayfa uyarlamaları, dosya ve bağlantı iletileri. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { AppError, createChannel } from "../src/channel";
import { filePayload, linkId } from "../src/downloads";
import { bytes, elmerView, jobFrom, pollEvery, studioApi } from "../src/elmer";
import { t, translate } from "../src/i18n";
import { turnsScene } from "../src/phone";
import { installShims, localizedNumberFormat, MemoryStorage, studioFetch, workerSource } from "../src/shims";

type Sent = { data: string; target?: string };
function page(native = false) {
  const listeners: ((event: object) => void)[] = [], sent: Sent[] = [];
  const parent = { postMessage: (data: string, target: string) => sent.push({ data, target }) };
  const target = { addEventListener: (_type: string, listener: (event: object) => void) => listeners.push(listener) };
  const host = { ...target, document: target, parent, ...(native ? { ReactNativeWebView: { postMessage: (data: string) => sent.push({ data }) } } : {}) };
  const emit = (event: object) => listeners.forEach((listener) => listener({ ports: [], ...event }));
  return { host: host as unknown as Window, parent, sent, emit };
}
const hello = '{"tur":"pemf.ikiz.kanal","surum":2}';
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
};

test("web: yalnız üst pencerenin ilk kapısı kabul edilir, bekleyen iletiler ondan gider, veri kapıdan gelir", async (context) => {
  const { host, parent, sent, emit } = page();
  const channel = createChannel(host, () => "süre doldu");
  const got: unknown[] = [];
  channel.on("pemf.ikiz.durum", (message) => got.push(message.x));
  channel.connect();
  assert.deepEqual(sent.map((item) => [JSON.parse(item.data).tur, item.target]), [["pemf.ikiz.hazir", "*"]]);
  channel.send({ tur: "pemf.studio.sayfa" });
  const first = new MessageChannel(), stranger = new MessageChannel();
  context.after(() => [first, stranger].forEach(({ port1 }) => port1.close()));
  const seen: string[] = [], stolen: string[] = [];
  first.port1.onmessage = ({ data }) => seen.push(String(data));
  stranger.port1.onmessage = ({ data }) => stolen.push(String(data));
  emit({ data: hello, source: {}, ports: [stranger.port2] });
  emit({ data: '{"tur":"pemf.ikiz.durum","x":0}', source: parent });
  emit({ data: hello, source: parent, ports: [first.port2] });
  emit({ data: hello, source: parent, ports: [stranger.port2] });
  first.port1.postMessage('{"tur":"pemf.ikiz.durum","x":1}');
  first.port1.postMessage("bozuk");
  channel.send({ tur: "pemf.studio.dokunus" });
  await until(() => got.length > 0 && seen.length > 1);
  assert.deepEqual(got, [1]);
  assert.deepEqual(seen.map((item) => JSON.parse(item).tur), ["pemf.studio.sayfa", "pemf.studio.dokunus"]);
  assert.deepEqual(stolen, []);
});

test("telefon: iletiler WebView köprüsünden, yanıt numarasıyla eşleşir, ret nedeniyle döner", async () => {
  const { host, sent, emit } = page(true);
  const channel = createChannel(host, () => "süre doldu");
  channel.connect();
  const ok = channel.request({ tur: "pemf.studio.elmer", is: "durum" }), bad = channel.request({ tur: "pemf.studio.elmer", is: "indir" });
  const [, first, second] = sent.map((item) => JSON.parse(item.data));
  emit({ data: JSON.stringify({ tur: "pemf.studio.yanit", no: second.no, tamam: false, kod: "disk_yeri", ileti: "Yer yok." }) });
  emit({ data: JSON.stringify({ tur: "pemf.studio.yanit", no: first.no, tamam: true, veri: { durum: "hazir" } }) });
  assert.deepEqual(await ok, { durum: "hazir" });
  await assert.rejects(bad, (error: AppError) => error.code === "disk_yeri" && error.message === "Yer yok.");
});

test("yanıt gelmezse istek 30 saniyede hatayla biter", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const channel = createChannel(page(true).host, () => "süre doldu");
  const lost = channel.request({ tur: "pemf.studio.elmer" });
  context.mock.timers.tick(30_000);
  await assert.rejects(lost, (error: AppError) => error.code === "sure" && error.message === "süre doldu");
});

const format = new Intl.NumberFormat("tr", { maximumFractionDigits: 1 });
test("Elmer durumları: ne yazar, hangi düğme görünür", () => {
  const see = (status: Parameters<typeof elmerView>[0]) => {
    const { kind, download, cancel, remove, solve, percent } = elmerView(status, format);
    return [kind, download, cancel, remove, solve, percent];
  };
  assert.deepEqual(see(null), ["checking", null, false, false, false, null]);
  assert.deepEqual(see("missing"), ["missing", null, false, false, false, null]);
  assert.deepEqual(see({ durum: "yok", boyut: 312e6, yarim: 0 }), ["absent", "Elmer’i indir (312 MB)", false, false, false, null]);
  assert.deepEqual(see({ durum: "bilinmeyen", boyut: 312e6, yarim: 100e6 }), ["absent", "İndirmeyi sürdür (212 MB kaldı)", false, false, false, null]);
  assert.deepEqual(see({ durum: "iniyor", boyut: 312e6, inen: 100e6, yuzde: 32.4 }), ["downloading", null, true, false, false, 32.4]);
  assert.deepEqual(see({ durum: "aciliyor" }), ["unpacking", null, false, false, false, null]);
  assert.deepEqual(see({ durum: "hazir", surum: "9.0" }), ["ready", null, false, true, true, null]);
  assert.deepEqual(see({ durum: "hazir", hesap: "seans" }), ["busy", null, false, false, false, null]);
  assert.deepEqual(see({ durum: "hata", ileti: "Disk dolu.", boyut: 312e6 }), ["failed", "Elmer’i indir (312 MB)", false, false, false, null]);
  assert.deepEqual(see({ durum: "desteklenmiyor" }), ["unsupported", null, false, false, false, null]);
  assert.equal(elmerView({ durum: "hata", ileti: "Disk dolu." }, format).text, "Disk dolu.");
  assert.equal(elmerView({ durum: "iniyor", boyut: 312e6, inen: 100e6, yuzde: 32.4 }, format).text, "Elmer iniyor: %32 · 100 MB / 312 MB");
  assert.equal(bytes(1.42e9, format), "1,4 GB");
});

test("Elmer durumu inerken saniyede, dururken 5 saniyede, bu bölümü olmayan sunucuya dakikada bir sorulur", () => {
  assert.deepEqual([{ durum: "iniyor" }, { durum: "aciliyor" }].map(pollEvery), [1000, 1000]);
  assert.deepEqual([{ durum: "hazir" }, { durum: "yok" }, null].map(pollEvery), [5000, 5000, 5000]);
  assert.equal(pollEvery("missing"), 60_000);
});

test("hesap durumu hocanın iş nesnesine çevrilir", () => {
  assert.deepEqual(jobFrom({ durum: "sirada", onunde: 2 }), { state: "running", message: "Hesap sırada. Önünde 2 hesap var." });
  assert.equal(jobFrom({ durum: "sirada", onunde: 0 }).message, "Hesap sırada. Birazdan başlar.");
  assert.equal(jobFrom({ durum: "hesapliyor" }).state, "running");
  assert.equal(jobFrom({ durum: "bitti" }).state, "complete");
  assert.deepEqual(jobFrom({ durum: "vazgecildi" }), { state: "failed", message: "Hesap iptal edildi." });
  assert.deepEqual(jobFrom({ durum: "hata", ileti: "Süre doldu." }), { state: "failed", message: "Süre doldu." });
  assert.equal(jobFrom({}).state, "failed");
});

test("hocanın hesap istekleri uygulamaya gider, veri dosyaları pakette kalır", async () => {
  const asked: object[] = [], started: string[] = [], id = "a".repeat(32);
  const channel = { request: async (message: object) => { asked.push(message); return { id, durum: "sirada", onunde: 0 } as never; } };
  const call = studioApi((async (url: string) => `paket:${url}`) as typeof api, channel, (run) => started.push(run));
  assert.equal(await call("api/cabinet"), "paket:api/cabinet");
  await call("api/cat-runs", { body: '{"length":300}' });
  assert.equal((await call(`api/runs/${id}`) as { state: string }).state, "running");
  await call(`api/runs/${id}/result`);
  assert.deepEqual(asked, [
    { tur: "pemf.studio.elmer", is: "hesapla", olcu: { length: 300 } }, { tur: "pemf.studio.elmer", is: "hesap", id }, { tur: "pemf.studio.elmer", is: "sonuc", id },
  ]);
  assert.deepEqual(started, [id]);
});

test("sayfa /api ve /ws adreslerine istek atmaz; bilinen dört veri paketten okunur", async () => {
  const asked: string[] = [];
  const request = studioFetch(((address: string) => { asked.push(address); return Promise.resolve(new Response("{}")); }) as typeof fetch, "http://pc:1/simulator/");
  await request("api/cabinet");
  await request("model/a.nii.gz");
  assert.deepEqual(asked, ["http://pc:1/simulator/data/cabinet.json", "http://pc:1/simulator/model/a.nii.gz"]);
  assert.deepEqual(await (await request("api/status")).json(), { solver: false, web: false, shared: false });
  for (const path of ["api/runs", "/api/patients", "ws/live"]) await assert.rejects(Promise.resolve().then(() => request(path)), TypeError);
  assert.equal(asked.length, 2);
});

test("bellek deposu değişikliği bildirir; sonradan gelen kopya bu oturumda yazılanın üstüne geçmez", () => {
  const written: string[] = [];
  const storage = new MemoryStorage((key, value) => written.push(`${key}=${value}`));
  storage.setItem("a", "1");
  assert.deepEqual(storage.restore({ a: "eski", b: "2", c: 3 }), ["b"]);
  assert.deepEqual([storage.getItem("a"), storage.getItem("b"), storage.getItem("c"), written], ["1", "2", null, ["a=1"]]);
  storage.removeItem("a");
  assert.equal(storage.getItem("a"), null);
});

test("İngilizce sayfada sayılar İngilizce biçimde; başka dil istenirse dokunulmaz", () => {
  const Format = localizedNumberFormat(Intl.NumberFormat, "en-US");
  assert.equal(new Format("tr-TR", { maximumFractionDigits: 1 }).format(1.25), new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(1.25));
  assert.equal(new Format("de-DE").format(1.5), "1,5");
});

/** İşçinin genel kapsamı burada: betik `addEventListener` / `dispatchEvent`'i oradan alır, tarayıcıdaki gibi. */
async function startWorker(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "studio-worker-")), scope = new EventTarget();
  mkdirSync(join(folder, "app"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  const failures: unknown[] = [];
  const source = workerSource("worker.mjs", `${pathToFileURL(folder).href}/`);
  const host = { log: [] as string[], scope };
  Object.assign(globalThis, { studioWorker: host });
  writeFileSync(join(folder, "start.mjs"), `const { scope } = globalThis.studioWorker, on = (name) => scope[name].bind(scope);
export default (setTimeout) => { const addEventListener = on("addEventListener"), removeEventListener = on("removeEventListener"), dispatchEvent = on("dispatchEvent");\n${source}\n};`);
  const start = (await import(pathToFileURL(join(folder, "start.mjs")).href)) as { default: (later: (run: () => void) => void) => void };
  start.default((run) => { try { run(); } catch (error) { failures.push(error); } });
  return { ...host, failures, send: (data: unknown) => scope.dispatchEvent(new MessageEvent("message", { data })), end: () => rmSync(folder, { recursive: true }) };
}
const listens = 'const { log, scope } = globalThis.studioWorker; log.push("işçi"); scope.addEventListener("message", ({ data }) => log.push(data));';

test("işçi: önce hazırlık, sonra hocanın dosyası; dosya inerken gelen iletiler sırasıyla, bir kez ulaşır", async () => {
  const worker = await startWorker({ "app/worker-prelude.js": 'globalThis.studioWorker.log.push("hazırlık");', "worker.mjs": listens });
  worker.send("yükle");
  worker.send("kesit");
  await until(() => worker.log.length > 3);
  worker.send("sonraki");
  worker.end();
  assert.deepEqual(worker.log, ["hazırlık", "işçi", "yükle", "kesit", "sonraki"]);
  assert.deepEqual(worker.failures, []);
});

test("işçi dosyası açılamazsa hata işçiden dışarı atılır, sayfa bunu gösterir", async () => {
  const worker = await startWorker({ "app/worker-prelude.js": "" });
  await until(() => worker.failures.length > 0);
  worker.end();
  assert.match(String(worker.failures[0]), /worker\.mjs/);
});

test("işçi klasik türde başlar: yalıtılmış sayfada tarayıcı modül işçisini açmaz", () => {
  const started: unknown[] = [];
  const host = { Worker: class { constructor(_url: string, options: unknown) { started.push(options); } }, Image: class {}, Intl: { NumberFormat: Intl.NumberFormat }, navigator: {}, fetch };
  installShims(host as unknown as Window & typeof globalThis, "http://pc/simulator/", "en", new MemoryStorage(() => {}));
  new host.Worker("voxel-worker.mjs", { type: "module" });
  assert.deepEqual(started, [{ name: "en" }]);
});

test("dosya iletisi: metin olduğu gibi, resim base64", async () => {
  assert.deepEqual(await filePayload("a.csv", "x,y", "text/csv;charset=utf-8"), { ad: "a.csv", mime: "text/csv", kodlama: "metin", veri: "x,y" });
  const big = new Uint8Array(70_000).fill(65);
  const file = await filePayload("a.png", new Blob([big]), "image/png");
  assert.deepEqual([file.kodlama, Buffer.from(file.veri, "base64").equals(Buffer.from(big))], ["base64", true]);
});

test("yalnız listedeki bağlantı tanınır", () => {
  assert.equal(linkId("https://creativecommons.org/licenses/by/4.0/"), "cc-by-4");
  assert.equal(linkId("LICENSE"), "studio-license");
  assert.equal(linkId("https://ornek.test/"), undefined);
});

test("parmak: yatay sürükleme sahneyi döndürür, dikey sayfayı kaydırır", () => {
  assert.deepEqual([turnsScene(20, 5), turnsScene(-20, 5), turnsScene(5, 1), turnsScene(20, 30)], [true, true, false, false]);
});

test("çeviri: sözlük, boşluklar, Türkçe düzeltme, bilinmeyen metin", () => {
  assert.equal(translate("Kuyruk", [], "en"), "Tail");
  assert.equal(translate("{0} ölçüm noktası eklendi.", [3], "en").includes("3"), true);
  assert.equal(translate("Bilinmeyen {0}", ["x"], "en"), "Bilinmeyen x");
  assert.match(translate("Fotoğraf tarayıcınızda kalır. Hesap için fotoğraftan çıkarılan gövde ölçüleri kullanılır.", [], "tr"), /bu cihazda kalır/);
  assert.equal(translate("toString", [], "en"), "toString");
  assert.equal(t("notice", undefined, "tr"), "Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez.");
});
