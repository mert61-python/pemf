/** Uygulamanın içinde sayfa kendisi kaymaz (bilgisayarda çerçeve, telefonda WebView) ve geri tuşunu uygulamadan alır: bölüm gösterme, dosya seçici, oyun sahnesi, geri. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installBack } from "../src/back";
import type { Channel, Message } from "../src/channel";
import { installFrame } from "../src/frame";

class FakeElement extends EventTarget {
  hidden = false;
  open = false;
  top = 0;
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  style = { setProperty() {} };
  classList = { add() {} };
  constructor(readonly id: string, readonly kind = "") { super(); }
  matches(selector: string) { return this.kind !== "" && selector.includes(`[type="${this.kind}"]`); }
  contains(other: unknown) { return other === this; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  getBoundingClientRect() { const height = this.id === "body" ? 1500 : 48; return { top: this.top, height, bottom: this.top + height }; }
  click() { clicked.push(this.id); this.dispatchEvent(new Event("click")); }
  close() { this.open = false; }
  scrollIntoView() { throw new Error("tarayıcının kendi kaydırması"); }
}

let elements: Record<string, FakeElement>, sent: Message[], clicked: string[], observers: (() => void)[], listeners: Record<string, () => void>;
let page: EventTarget;
const channel = {
  native: true,
  send: (message: Message) => sent.push(message),
  on: (type: string, listener: () => void) => { listeners[type] = listener; },
} as unknown as Channel;
const element = (id: string) => (elements[id] ??= new FakeElement(id));

function open(userAgent: string, files: FakeElement[] = []) {
  [elements, sent, clicked, observers, listeners] = [{}, [], [], [], {}];
  page = Object.assign(new EventTarget(), { body: element("body"), documentElement: element("html"), querySelectorAll: () => files });
  class Observer { constructor(readonly seen: () => void) {} observe() { observers.push(this.seen); } }
  const globals = { el: element, document: page, window: {}, Element: FakeElement, ResizeObserver: Observer, MutationObserver: Observer, navigator: { userAgent } };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const ANDROID = "Mozilla/5.0 (Linux; Android 17; wv)", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
/** Tarayıcıda `focusin` belgeye kabarır; sahte öğelerin belgesi yoktur. */
const focus = (target: FakeElement) => {
  const event = new Event("focusin");
  Object.defineProperty(event, "target", { value: target });
  page.dispatchEvent(event);
};
const shown = () => sent.filter((message) => "yer" in message).map(({ tur, yukseklik, yer, boy }) => [tur, yukseklik, yer, boy]);
let kept: typeof FakeElement.prototype.scrollIntoView;
beforeEach(() => {
  kept ??= FakeElement.prototype.scrollIntoView;
  FakeElement.prototype.scrollIntoView = kept;
});

test("KRİTİK: bir bölümü göstermek sayfayı kendi içinde kaydırmaz, yerini uygulamaya söyler; sayfa boyu ondan önce bildirilir", () => {
  open(ANDROID);
  installFrame(channel);
  const title = element("photo-title");
  title.top = 900.4;
  title.scrollIntoView();
  assert.deepEqual(shown(), [["pemf.studio.sayfa", 1500, 900, 48]]);
  assert.deepEqual(sent.findIndex((message) => message.yukseklik === 1500 && !("yer" in message)), 0);
});

test("KRİTİK: yazı alanına girilince (Android) alanın yeri söylenir; düğmede ve iPhone'da söylenmez", () => {
  open(ANDROID);
  installFrame(channel);
  for (const [kind, top] of [["text", 700], ["number", 800], ["checkbox", 10], ["range", 20], ["", 30]] as const) focus(Object.assign(new FakeElement(kind, kind), { top }));
  assert.deepEqual(shown().map(([, , yer]) => yer), [700, 800]);
  open(IPHONE);
  installFrame(channel);
  focus(new FakeElement("ad", "text"));
  assert.deepEqual(shown(), []);
});

test("yazı alanı adıyla birlikte gösterilir: ad üstte de altta da olsa ikisi görünür", () => {
  open(ANDROID);
  installFrame(channel);
  for (const name of [660, 760]) focus(Object.assign(new FakeElement("ad", "text"), { top: 700, labels: [Object.assign(new FakeElement("etiket"), { top: name })] }));
  assert.deepEqual(shown().map(([, , yer, boy]) => [yer, boy]), [[660, 88], [700, 108]]);
});

test("oyun başlayınca kedi gösterilir, durdurulunca sayfa oynamaz", () => {
  open(ANDROID);
  installFrame(channel);
  const stage = element("play-stage");
  stage.top = 300;
  stage.dataset.state = "idle";
  element("play-start").click();
  assert.deepEqual(shown(), []);
  stage.dataset.state = "running";
  element("play-start").click();
  assert.deepEqual(shown().map(([, , yer]) => yer), [300]);
});

test("dosya seçici: Android'de belge türleri (kamera çıkmaz), iPhone'da süzgeç yok; fotoğraf alanına dokunulmaz", () => {
  const inputs = () => ["image/jpeg,image/png", ".json,application/json"].map((accept) => {
    const input = new FakeElement(accept, "file");
    input.setAttribute("accept", accept);
    return input;
  });
  const accepts = (userAgent: string) => {
    const files = inputs();
    open(userAgent, files);
    installFrame(channel);
    return files.map((input) => input.getAttribute("accept"));
  };
  assert.deepEqual(accepts(ANDROID), ["image/jpeg,image/png", "application/*,text/*"]);
  assert.deepEqual(accepts(IPHONE), ["image/jpeg,image/png", null]);
});

test("bilgisayarda çerçeve de boyunu bildirir ve bölümü uygulamaya söyler; telefona özgü işler yapılmaz", () => {
  const input = new FakeElement("dosya", "file");
  input.setAttribute("accept", ".json,application/json");
  open(ANDROID, [input]);
  installFrame({ ...channel, native: false } as unknown as Channel);
  assert.deepEqual(sent, [{ tur: "pemf.studio.sayfa", yukseklik: 1500 }]);
  assert.equal(input.getAttribute("accept"), ".json,application/json");
  Object.assign(element("cat-field-map"), { top: 640 }).scrollIntoView();
  assert.deepEqual(shown(), [["pemf.studio.sayfa", 1500, 640, 48]]);
  focus(Object.assign(new FakeElement("ad", "text"), { top: 700 }));
  assert.equal(shown().length, 1, "yazı alanını tarayıcı kendisi gösterir");
  const down = (type: string, clientX: number) => page.dispatchEvent(Object.assign(new Event(type), { clientX, clientY: 0, pageY: 0 }));
  Object.defineProperty(Event.prototype, "target", { configurable: true, get: () => element("cat-scene") });
  down("pointerdown", 0);
  down("pointermove", 90);
  assert.deepEqual(sent.filter((message) => message.tur === "pemf.studio.dokunus"), []);
});

test("KRİTİK: geri tuşu önce kayıt penceresini kapatır, sonra bir önceki sayfaya döner; başlangıçta tuş uygulamanındır", () => {
  open(ANDROID);
  const [home, dialog] = ["home-page", "save-dialog"].map(element);
  let returned = 0;
  installBack(channel, () => { returned += 1; });
  const changed = () => observers.forEach((seen) => seen());
  const told = () => sent.filter((message) => message.tur === "pemf.studio.konum").map((message) => message.ic);
  const back = () => listeners["pemf.studio.geri"]();
  changed();
  assert.deepEqual(told(), []);
  [home.hidden, dialog.open] = [true, true];
  changed();
  assert.deepEqual(told(), [true]);
  back();
  assert.deepEqual([dialog.open, returned], [false, 0]);
  back();
  assert.equal(returned, 1);
  home.hidden = false;
  changed();
  assert.deepEqual(told(), [true, false]);
});
