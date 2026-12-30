/** Derleme kapısı: hocanın dosyaları değişmemiş, yamalar tutuyor, her ekran metni sözlükte, ürüne girmeyecek bağlantı kalmamış. */
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import en from "../src/i18n/en.json";
import tr from "../src/i18n/tr.json";
import dictionary from "../src/i18n/upstream.json";
import links from "../src/links.json";
import { applyPatches, EXPECTED, PATCHES } from "../tools/patches";
import { assemble, checkLinks, checkSums, untranslated } from "../tools/studio-plugin";
import { scanHtml, scanScript, translateScript } from "../tools/texts";

const root = process.cwd();
const files = assemble(root);
const text = (name: string): string => String(files.get(name));
const scripts = [...files.keys()].filter((name) => /\.m?js$/.test(name));

/** Hocanın dosyalarının kopyası; test onu bozar, ağaçtaki dosyaya dokunmaz. */
function copyOf(change: (folder: string) => void): string {
  const folder = mkdtempSync(path.join(tmpdir(), "studio-"));
  for (const name of ["upstream", "src"]) cpSync(path.join(root, name), path.join(folder, name), { recursive: true });
  change(folder);
  return folder;
}
function failsWith(pattern: RegExp, change: (folder: string) => void): void {
  const folder = copyOf(change);
  try {
    assert.throws(() => assemble(folder), pattern);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("elle değişen kaynak dosya derlemeyi durdurur", () => {
  checkSums(root);
  failsWith(/Hocanın dosyası değişmiş: upstream\/web\/voxel\.js/, (folder) => appendFileSync(path.join(folder, "upstream/web/voxel.js"), "\n"));
});

test("listede olmayan kaynak dosya derlemeyi durdurur", () => {
  failsWith(/SHA256SUMS listesinde olmayan dosya: upstream\/web\/extra\.js/, (folder) => writeFileSync(path.join(folder, "upstream/web/extra.js"), "0;"));
});

test("yeni sürümde tutmayan yama derlemeyi durdurur", () => {
  const patch = { file: "a.js", why: "deneme", find: "eski", replace: "yeni" };
  assert.equal(applyPatches("a.js", "eski kod", [patch], []), "yeni kod");
  assert.throws(() => applyPatches("a.js", "kod", [patch], []), /Yama tutmuyor: a\.js — deneme \(aranan metin 0 kez/);
  assert.throws(() => applyPatches("a.js", "eski eski", [patch], []), /aranan metin 2 kez/);
  assert.throws(() => applyPatches("a.js", "kod", [], [["a.js", "function el("]]), /beklediği satır yok: a\.js — function el\(/);
});

test("hocanın sırasındaki bobin numarası hiçbir ekrana yazılmaz, cihazın numarası yazılır", () => {
  const raw = /\$\{(?:k|next\.coil|faulty) \+ 1\}|textContent = k \+ 1|\[k \+ 1,/;
  for (const [name, places] of [["cat-scene.mjs", 4], ["puzzle-play.mjs", 5]] as const) {
    assert.doesNotMatch(text(name), raw, name);
    assert.equal(text(name).split("studioScene.coilNumber(").length - 1, places, name);
  }
});

test("her yama ve beklenen satır var olan bir dosyaya aittir", () => {
  for (const file of [...PATCHES.map((patch) => patch.file), ...EXPECTED.map(([file]) => file)]) assert.ok(files.has(file), file);
});

test("çevirisi olmayan metin bulunur: betikte, şablonda, sayfada ve özniteliklerde", () => {
  const script = scanScript('el("kimlik").textContent = "Yeni metin"; x = `${n} sarım`; import("./a.mjs"); throw Error("Olmadı.");').map((item) => item.text);
  assert.deepEqual(script, ["Yeni metin", "{0} sarım", "Olmadı."]);
  const page = scanHtml('<p title="İpucu">Bir <b>iki</b></p><optgroup label="Küme"><!-- not --><script>"x"</script>');
  assert.deepEqual(page, ["İpucu", "Bir", "iki", "Küme"]);
  assert.deepEqual(untranslated(["Yeni metin", "Bilinen", "12 · 3", "{0}", "teknik", "Yeni metin"], { texts: { Bilinen: { en: "Known" } }, neutral: ["teknik"] }), ["Yeni metin"]);
});

test("sözlükte karşılığı olmayan ekran metni derlemeyi durdurur", () => {
  const [missing] = Object.keys(dictionary.texts);
  failsWith(/Çevirisi olmayan 1 metin/, (folder) => {
    const texts = { ...dictionary.texts, [missing]: undefined };
    writeFileSync(path.join(folder, "src/i18n/upstream.json"), JSON.stringify({ ...dictionary, texts }));
  });
});

test("çevrilen dizgi sözlük çağrısı olur, boşlukların kendi metni de çevrilir", () => {
  const known = (word: string) => ["{0} bobin", "açık"].includes(word);
  assert.equal(translateScript('a = `${on ? "açık" : "x"} bobin`;', known), 'a = __t("{0} bobin", (on ? __t("açık") : "x"));');
});

test("pakette GitHub, github.io, WhatsApp ve H köprüsü sayfası bağlantısı yok", () => {
  for (const name of [...scripts, "index.html"]) assert.doesNotMatch(text(name), /github\.(com|io)|wa\.me|puzzle-whatsapp|project-feedback/, name);
  assert.doesNotMatch(text("index.html"), /Content-Security-Policy/);
});

test("kalan dış bağlantılar uygulamanın açtığı listeyle birebir", () => {
  checkLinks(text("index.html"), links);
  assert.throws(() => checkLinks('<a href="https://ornek.test/x">', links), /ornek\.test/);
  assert.throws(() => checkLinks("", { a: "https://ornek.test/y" }), /ornek\.test\/y/);
});

test("uyarlama betikleri hocanınkilerden önce ve sonra yüklenir", () => {
  const order = [...text("index.html").matchAll(/<script src="([^"]+)"/g)].map(([, name]) => name);
  assert.equal(order[0], "app/bridge.js");
  assert.equal(order.at(-1), "app/panels.js");
});

test("sahne alanı uyarlama katmanından, bulmaca hocanın formülünden alır; |E| başlığı sahneden gelir", () => {
  assert.match(text("cat-scene.mjs"), /unitFields } from "\.\/app\/field-source\.js"/);
  assert.doesNotMatch(text("cat-scene.mjs"), /from "\.\/coil-field\.mjs"/);
  assert.match(text("cat-scene.mjs"), /\]\)\.map\(studioScene\.heading\)\.map\(text =>/);
  assert.match(text("field-puzzle.mjs"), /unitFields } from "\.\/coil-field\.mjs"/);
});

const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;
const NAMES = /Boncuk|Anıl|Kaya/g;
const holes = (value: string): string[] => (value.match(/\{\{?\w+\}?\}/g) ?? []).sort();
const flat = (tree: object, prefix = ""): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) => (typeof value === "string" ? [[prefix + key, value] as [string, string]] : flat(value as object, `${prefix}${key}.`)));

test("İngilizce karşılıklar dolu, Türkçe harfsiz ve aynı boşluklarla", () => {
  for (const [source, { en: english, tr: turkish }] of Object.entries(dictionary.texts as Record<string, { en: string; tr?: string }>)) {
    assert.ok(english.trim(), source);
    assert.doesNotMatch(english.replace(NAMES, ""), TURKISH, `İngilizcede Türkçe harf: ${source}`);
    assert.deepEqual(holes(english), holes(source), `boşluklar ayrı: ${source}`);
    if (turkish) assert.deepEqual(holes(turkish), holes(source), `boşluklar ayrı (tr): ${source}`);
  }
  const english = Object.fromEntries(flat(en));
  for (const [key, value] of flat(tr)) {
    assert.ok(english[key], key);
    assert.doesNotMatch(english[key].replace(NAMES, ""), TURKISH, key);
    assert.deepEqual(holes(english[key]), holes(value), key);
  }
});

test("çevrilmeyecek diye ayrılan listede Türkçe metin yok", () => {
  assert.deepEqual(dictionary.neutral.filter((item) => TURKISH.test(item)), []);
});

test("Türkçe ekranda 'tedavi' sözcüğü yok", () => {
  const shown = Object.entries(dictionary.texts as Record<string, { en: string; tr?: string }>).map(([source, entry]) => entry.tr ?? source);
  assert.deepEqual([...shown, ...flat(tr).map(([, value]) => value)].filter((item) => /tedavi/i.test(item)), []);
});
