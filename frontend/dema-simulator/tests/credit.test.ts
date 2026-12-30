/** Sayfanın altı: kaynak satırı ve lisansın tam metni sayfanın içinde (kurulu programda paketteki dosyanın adresi tarayıcıda açılmaz). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { creditFooter } from "../src/credit";

type Built = { tag: string; textContent?: string; children: (Built | string)[] };

test("lisans metni eksiksiz sayfanın içinde, dışarı bağlantı yok", () => {
  const createElement = (tag: string): Built & { append(...children: (Built | string)[]): void } => ({ tag, children: [], append(...children) { this.children.push(...children); } });
  Object.assign(globalThis, { document: { createElement } });
  const footer = creditFooter() as unknown as Built;
  const flat = (item: Built | string): Built[] => (typeof item === "string" ? [] : [item, ...item.children.flatMap(flat)]);
  const items = flat(footer);
  assert.deepEqual(items.map((item) => item.tag), ["footer", "details", "summary", "pre"]);
  assert.equal(footer.children[0], "PEMF / DEMA Studio · Adnan Kaya · MIT");
  assert.equal(items[2].textContent, "Lisans");
  assert.equal(items[3].textContent, readFileSync("upstream/LICENSE", "utf8"));
  assert.match(items[3].textContent ?? "", /MIT License[\s\S]+Permission is hereby granted[\s\S]+WARRANTY OF ANY KIND/);
});
