/** Canlı tablonun kendisi (en küçük belge taklidiyle): cihazın bobin numarası, Kontrol'deki faz ayarı ve akımın kaynağı. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel, Message } from "../src/channel";
import { installLivePanel } from "../src/live-panel";
import type { Scene } from "../src/scene";

class Element {
  children: (Element | string)[] = [];
  dataset: Record<string, string> = {};
  classList = { toggle: () => {} };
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

test("canlı tablo cihazın bobin sırasıyla, kullanıcının faz ayarını ve hesaplanan akımı (*) yazar; kapatılınca gizlenir", (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  const page = new Element(), nodes = new Map<string, Element>(), listeners = new Map<string, (message: Message) => void>();
  const el = (id: string) => nodes.get(id) ?? nodes.set(id, new Element(page)).get(id)!;
  el("coil-rows").names = [1, 2, 3, 4, 5, 6, 7].map((device) => Object.assign(new Element(), { textContent: `${device} · yer ${device}` }));
  Object.assign(globalThis, { el, catView: "3d", renderCat: () => {}, window: { activateProject: () => {} }, document: { createElement: () => new Element(), body: new Element() } });
  const scene = { live: null } as unknown as Scene;
  installLivePanel(scene, { on: (type: string, run: (message: Message) => void) => listeners.set(type, run) } as unknown as Channel);
  const toggle = page.children.at(-1) as Element;
  assert.deepEqual(page.lines, [toggle.textContent]);

  toggle.click();
  const coil = { aktif: true, frekansHz: 100, dutyYuzde: 25, surusKipi: "cift" };
  listeners.get("pemf.ikiz.durum")!({ cihazBagli: true, acilDurdur: false, bobinler: [{ ...coil, bobin: 3, fazDerece: 90 }, { ...coil, bobin: 1, fazDerece: 0 }] } as unknown as Message);
  const lines = page.lines, row = (device: number) => lines.slice(lines.indexOf(`${device} · yer ${device}`), lines.indexOf(`${device} · yer ${device}`) + 5);
  assert.deepEqual(row(1).slice(1, 4), ["100 Hz", "%25", "0°"]);
  assert.deepEqual(row(3).slice(1, 4), ["100 Hz", "%25", "90°"]);
  assert.match(row(3)[4], /^\d,\d+ A \*$/);
  assert.deepEqual(row(2).slice(1), ["—", "—", "—", "kapalı"]);
  assert.equal(scene.live!.coils.filter((item) => item.on).length, 2);

  toggle.click();
  assert.deepEqual(page.lines, [toggle.textContent]);
  assert.equal(scene.live, null);
});
