/** Telefonda sayfa kendisi kaymaz ve geri tuşunu uygulamadan alır: bölüm gösterme, dosya seçici, oyun sahnesi, geri. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installBack } from "../src/back";
import type { Channel, Message } from "../src/channel";
import { installPhone } from "../src/phone";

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
  installPhone(channel);
  const title = element("photo-title");
  title.top = 900.4;
  title.scrollIntoView();
  assert.deepEqual(shown(), [["pemf.studio.sayfa", 1500, 900, 48]]);
  assert.deepEqual(sent.findIndex((message) => message.yukseklik === 1500 && !("yer" in message)), 0);
});

test("KRİTİK: yazı alanına girilince (Android) alanın yeri söylenir; düğmede ve iPhone'da söylenmez", () => {
  open(ANDROID);
  installPhone(channel);
  for (const [kind, top] of [["text", 700], ["number", 800], ["checkbox", 10], ["range", 20], ["", 30]] as const) focus(Object.assign(new FakeElement(kind, kind), { top }));
  assert.deepEqual(shown().map(([, , yer]) => yer), [700, 800]);
  open(IPHONE);
  installPhone(channel);
  focus(new FakeElement("ad", "text"));
  assert.deepEqual(shown(), []);
});

test("yazı alanı adıyla birlikte gösterilir: ad üstte de altta da olsa ikisi görünür", () => {
  open(ANDROID);
  installPhone(channel);
  for (const name of [660, 760]) focus(Object.assign(new FakeElement("ad", "text"), { top: 700, labels: [Object.assign(new FakeElement("etiket"), { top: name })] }));
  assert.deepEqual(shown().map(([, , yer, boy]) => [yer, boy]), [[660, 88], [700, 108]]);
});

test("oyun başlayınca kedi gösterilir, durdurulunca sayfa oynamaz", () => {
  open(ANDROID);
  installPhone(channel);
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
    installPhone(channel);
    return files.map((input) => input.getAttribute("accept"));
  };
  assert.deepEqual(accepts(ANDROID), ["image/jpeg,image/png", "application/*,text/*"]);
  assert.deepEqual(accepts(IPHONE), ["image/jpeg,image/png", null]);
});

test("KRİTİK: geri tuşu önce kayıt penceresini, sonra voksel bölümünü kapatır, sonra ana sayfaya döner; ana sayfada tuş uygulamanındır", () => {
  open(ANDROID);
  const [home, cat, voxels, dialog] = ["home-page", "cat-page", "cat-voxels", "save-dialog"].map(element);
  [cat.hidden, voxels.hidden] = [true, true];
  installBack(channel);
  const changed = () => observers.forEach((seen) => seen());
  const told = () => sent.filter((message) => message.tur === "pemf.studio.konum").map((message) => message.ic);
  const back = () => listeners["pemf.studio.geri"]();
  changed();
  assert.deepEqual(told(), []);
  [home.hidden, cat.hidden, voxels.hidden, dialog.open] = [true, false, false, true];
  changed();
  assert.deepEqual(told(), [true]);
  back();
  assert.deepEqual([dialog.open, clicked], [false, []]);
  back();
  assert.deepEqual(clicked, ["cat-voxel-toggle"]);
  voxels.hidden = true;
  back();
  assert.deepEqual(clicked, ["cat-voxel-toggle", "nav-home"]);
  [home.hidden, cat.hidden, voxels.hidden] = [false, true, false]; // voksel bölümü açık kalsa da ana sayfadayken geri tuşu uygulamanındır
  changed();
  assert.deepEqual(told(), [true, false]);
});
