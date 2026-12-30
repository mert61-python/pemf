/** Canlı görünümün kendisi (en küçük belge taklidiyle): açılınca ne görünür. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel } from "../src/channel";
import en from "../src/i18n/en.json";
import tr from "../src/i18n/tr.json";
import { installLivePanel } from "../src/live-panel";
import type { Scene } from "../src/scene";

class Element {
  children: (Element | string)[] = [];
  dataset: Record<string, string> = {};
  classList = { toggle: () => {} };
  hidden = false;
  textContent = "";
  value = "";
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
    return [];
  }
  addEventListener(_type: string, run: () => void) {
    this.#click = run;
  }
  click() {
    this.#click();
  }
  /** Ekranda okunan metin: gizli bölüm sayılmaz. */
  get shown(): string {
    return this.hidden ? "" : [this.textContent, ...this.children.map((child) => (typeof child === "string" ? child : child.shown))].join(" ");
  }
}

test("canlı görünüm ideal bobin hesabı olduğunu ve AI Pro'nun ölçümle ayarlı değerinden ayrılabileceğini iki dilde yazar (Y815)", (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  const page = new Element(), nodes = new Map<string, Element>();
  const el = (id: string) => nodes.get(id) ?? nodes.set(id, new Element(page)).get(id)!;
  Object.assign(globalThis, { el, catView: "3d", renderCat: () => {}, window: { activateProject: () => {} }, document: { createElement: () => new Element(), body: new Element() } });
  installLivePanel({ live: null } as unknown as Scene, { on: () => {} } as unknown as Channel);
  const toggle = page.children.at(-1) as Element;
  assert.ok(!page.shown.includes(tr.live.ideal));
  toggle.click();
  assert.ok(page.shown.includes(tr.live.ideal));
  toggle.click();
  assert.ok(!page.shown.includes(tr.live.ideal));
  assert.match(tr.live.ideal, /ideal bobin.*AI Pro ölçümle ayarlanmış değer.*az ya da çok/);
  assert.match(en.live.ideal, /ideal coils.*AI Pro shows values adjusted by measurement.*lower or higher/);
});
