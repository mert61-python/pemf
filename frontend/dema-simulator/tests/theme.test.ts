/** Sayfanın renkleri programınkidir: hocanın her rengi çevrilir ya da bilerek durur, yabancı renk derlemeyi durdurur. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assemble } from "../tools/studio-plugin";
import { COLOURS, KEPT, recolour } from "../tools/theme";

const tokens = readFileSync("../ui/src/theme/tokens.ts", "utf8");

test("çevrilen renk programın renk tablosundadır", () => {
  const known = new Set((tokens.match(/#[0-9A-F]{6}\b/gi) ?? []).map((name) => name.toLowerCase()));
  assert.deepEqual([...new Set(Object.values(COLOURS))].filter((name) => !known.has(name)), ["#ffd27a"]); // düğmenin üstüne gelince: vurgunun açığı
});

test("saydamlık korunur, tuvalde vurgu veri rengi olur, oyunun kuralları ve resimleri çevrilmez, bilinmeyen renk durdurur", () => {
  assert.equal(recolour("a.css", "a{color:#79DED0;background:#18212bdd}.play-layout { color: #ff9db5 }"), "a{color:#ffc24b;background:#0c2628dd}.play-layout { color: #ff9db5 }");
  assert.equal(recolour("a.js", 'c.font = "12px Segoe UI, sans-serif"; c.fillStyle = "#79ded0"; d = "#f6db74";'), 'c.font = "13px system-ui, Segoe UI, sans-serif"; c.fillStyle = "#62aeaa"; d = "#f6db74";');
  assert.equal(recolour("a.js", 'c.font = "12px system-ui";'), 'c.font = "13px system-ui";');
  assert.equal(recolour("puzzle-cat.mjs", '"#123456"'), '"#123456"');
  assert.equal(recolour("cat-room.webp", "#123456"), "#123456");
  assert.throws(() => recolour("a.js", '"#123456"'), /Programda karşılığı olmayan renk: a\.js — #123456/);
});

test("pakette hocanın eski zemini ve vurgusu kalmaz; yazı tipi bilgisayarınkidir, pakete dosya konmaz", () => {
  const files = assemble(process.cwd()), css = String(files.get("style.css")), page = css.slice(0, css.indexOf(".play-layout {"));
  for (const old of Object.keys(COLOURS)) assert.ok(!page.toLowerCase().includes(old), old);
  assert.ok([...KEPT].every((name) => !COLOURS[name]), "bir renk iki listede olamaz");
  const own = String(files.get("app/studio.css"));
  const stack = readFileSync("../ui/src/theme/fonts.ts", "utf8").match(/WEB_FONT_STACK = '([^']+)'/)![1];
  assert.ok(own.includes(`--font: ${stack};`), "yığın programınkiyle aynı değil");
  assert.doesNotMatch(own, /@font-face/);
  assert.deepEqual([...files.keys()].filter((name) => /\.(woff2?|ttf|otf)$|fonts\//.test(name)), []);
});

test("yükseklikler `vh` ile verilmez: çerçeve içerik boyundadır, `vh` sayfanın tamamı demek olur", () => {
  const css = readFileSync("src/studio.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), upstream = readFileSync("upstream/web/style.css", "utf8");
  assert.doesNotMatch(css, /\d(?:vh|dvh|svh)\b/);
  const page = upstream.slice(0, upstream.indexOf(".play-layout {"));
  for (const [, selector] of page.matchAll(/^([^{}@]+)\{[^}]*height:[^;}]*vh/gm)) {
    for (const part of selector.split(",").map((item) => item.trim()).filter((item) => item !== "canvas")) assert.ok(new RegExp(`${part}[^{}]*\\{[^}]*height:`).test(css), `${part}: hocanın vh yüksekliği ezilmeli`);
  }
});
