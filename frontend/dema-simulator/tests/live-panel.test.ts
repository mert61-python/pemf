/** Canlı tablonun kendisi (en küçük belge taklidiyle): cihazın bobin numarası, Kontrol'deki faz ayarı ve akımın kaynağı. */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Channel, Message } from "../src/channel";
import { installLivePanel } from "../src/live-panel";
import type { Scene } from "../src/scene";

class Element {
  children: (Element | string)[] = [];
  dataset: Record<string, string> = {};
  classes = new Set<string>();
  classList = { toggle: (name: string, on: boolean) => void (on ? this.classes.add(name) : this.classes.delete(name)) };
  hidden = false;
  textContent = "";
  value = "";
  names: Element[] = [];
  #click = () => {};
  readonly parentElement: Element | null;
  constructor(parentElement: Element | null = null) {
    this.parentElement = parentElement;
  }
  append(...children: (Element | string)[]) {
    this.children.push(...children);
  }
  before(...children: (Element | string)[]) {
    this.parentElement?.append(...children);
  }
  replaceChildren(...children: (Element | string)[]) {
    this.children = children;
  }
  setAttribute() {}
  querySelectorAll() {
    return this.names;
  }
  addEventListener(_type: string, run: () => void) {
    this.#click = run;
  }
  click() {
    this.#click();
  }
  /** Ekranda okunan satırlar: gizli bölüm sayılmaz. */
  get lines(): string[] {
    if (this.hidden) return [];
    const inner = this.children.flatMap((child) => (typeof child === "string" ? child : child.lines));
    return this.textContent ? [this.textContent, ...inner] : inner;
  }
}

function open(context: TestContext) {
  context.mock.timers.enable({ apis: ["setInterval", "Date"] });
  const page = new Element(), body = new Element(), nodes = new Map<string, Element>(), listeners = new Map<string, (message: Message) => void>();
  const el = (id: string) => nodes.get(id) ?? nodes.set(id, new Element(page)).get(id)!;
  el("coil-rows").names = [1, 2, 3, 4, 5, 6, 7].map((device) => Object.assign(new Element(), { textContent: `${device} · yer ${device}` }));
  Object.assign(globalThis, { el, catView: "3d", renderCat: () => {}, window: { activateProject: () => {} }, document: { createElement: () => new Element(), body } });
  const scene = { live: null } as unknown as Scene;
  installLivePanel(scene, { on: (type: string, run: (message: Message) => void) => listeners.set(type, run) } as unknown as Channel);
  const toggle = page.children.at(-1) as Element;
  const send = (message: object) => listeners.get("pemf.ikiz.durum")!(message as Message);
  const row = (device: number) => page.lines.slice(page.lines.indexOf(`${device} · yer ${device}`), page.lines.indexOf(`${device} · yer ${device}`) + 5);
  return { page, body, scene, toggle, send, row };
}

test("canlı tablo cihazın bobin sırasıyla, kullanıcının faz ayarını ve hesaplanan akımı (*) yazar; kapatılınca gizlenir", (context) => {
  const { page, scene, toggle, send, row } = open(context);
  assert.deepEqual(page.lines, [toggle.textContent]);

  toggle.click();
  const coil = { aktif: true, frekansHz: 100, dutyYuzde: 25, surusKipi: "cift" };
  send({ cihazBagli: true, acilDurdur: false, bobinler: [{ ...coil, bobin: 3, fazDerece: 90 }, { ...coil, bobin: 1, fazDerece: 0 }] });
  assert.deepEqual(row(1).slice(1, 4), ["100 Hz", "%25", "0°"]);
  assert.deepEqual(row(3).slice(1, 4), ["100 Hz", "%25", "90°"]);
  assert.match(row(3)[4], /^\d,\d+ A \*$/);
  assert.deepEqual(row(2).slice(1), ["—", "—", "—", "kapalı"]);
  assert.equal(scene.live!.coils.filter((item) => item.on).length, 2);

  toggle.click();
  assert.deepEqual(page.lines, [toggle.textContent]);
  assert.equal(scene.live, null);
});

test("2.4.5 #6: çalışan bobinin doluluğu 0 bildirilirse satır «kapalı» demez, değerlerini yazar; çalışmayan bobin kapalıdır", (context) => {
  // Kart yanıtı doluluğu tam sayıya kırpar: %1'in altındaki bobin `aktif`, doluluk 0 gelir (sunucu `_parse_stm_ok`).
  const { page, toggle, send, row } = open(context);
  toggle.click();
  const coil = { frekansHz: 50, dutyYuzde: 0, surusKipi: "cift", fazDerece: 30 };
  send({ cihazBagli: true, acilDurdur: false, bobinler: [{ ...coil, bobin: 1, aktif: true }, { ...coil, bobin: 2, aktif: false }] });
  assert.match(page.lines[0], /^Canlı/);
  assert.deepEqual(row(1).slice(1), ["50 Hz", "%0", "30°", "0 A *"]);
  assert.deepEqual(row(2).slice(1), ["—", "—", "—", "kapalı"]);
});

test("teyit sonradan gelir: ekran her seferinde yeniden yazılır, bilinmeyen alan ve kapalı bobin iddia edilmez", (context) => {
  const { page, body, toggle, send, row } = open(context);
  const off = [1, 2, 3, 4, 5, 6, 7].map((bobin) => ({ bobin, aktif: false, frekansHz: 50, dutyYuzde: 25, fazDerece: 0, surusKipi: "cift" }));
  const shown = () => ({ text: page.lines[0], row: row(1).slice(1), noField: body.classes.has("live-unknown") });
  const unknown = ["—", "—", "—", "—"], known = ["—", "—", "—", "kapalı"];
  toggle.click();
  assert.deepEqual([shown().row, shown().noField], [unknown, true], "veri daha gelmedi");
  const steps: [string | null, RegExp, string[]][] = [
    ["bekleniyor", /^Durduruluyor/, unknown], ["yok", /hâlâ çalışıyor olabilir/, unknown], [null, /Bobinler kapalı, alan sıfır/, known], ["yok", /hâlâ çalışıyor olabilir/, unknown],
  ];
  for (const [durdurmaTeyidi, text, cells] of steps) {
    send({ cihazBagli: true, acilDurdur: true, durdurmaTeyidi, bobinler: off });
    assert.match(shown().text, text);
    assert.deepEqual([shown().row, shown().noField], [cells, cells === unknown], String(durdurmaTeyidi));
  }
  toggle.click();
  assert.equal(body.classes.has("live-unknown"), false, "elle ayara dönünce alan yine görünür");
});
