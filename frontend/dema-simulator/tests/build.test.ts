/** Derleme kapısı: hocanın dosyaları değişmemiş, yamalar tutuyor, her ekran metni sözlükte, ürüne girmeyecek bağlantı kalmamış. */
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import en from "../src/i18n/en.json";
import tr from "../src/i18n/tr.json";
import dictionary from "../src/i18n/upstream.json";
import links from "../src/links.json";
import { createScene } from "../src/scene";
import { applyPatches, EXPECTED, EXPECTED_IDS, PATCHES } from "../tools/patches";
import { assemble, checkLinks, checkSums, untranslated } from "../tools/studio-plugin";
import { scanHtml, scanScript, translateScript } from "../tools/texts";
import { same } from "./same";

const root = process.cwd();
const files = assemble(root);
const text = (name: string): string => String(files.get(name));
const scripts = [...files.keys()].filter((name) => /\.m?js$/.test(name));
const near = (got: number[], wanted: number[]) => got.forEach((value, i) => assert.ok(Math.abs(value - wanted[i]) < 1e-9, `${got} ≠ ${wanted}`));

/** Hocanın dosyalarının kopyası; test onu bozar, ağaçtaki dosyaya dokunmaz. */
function copyOf(change: (folder: string) => void): string {
  const folder = mkdtempSync(path.join(tmpdir(), "studio-"));
  // `cpSync` Node 22'de ASCII dışı hedef yola kopyalamıyor (kullanıcı adı Türkçe harfliyse geçici klasör öyledir).
  for (const name of ["upstream", "src"]) for (const entry of readdirSync(path.join(root, name), { recursive: true, withFileTypes: true })) {
    const target = path.join(folder, path.relative(root, path.join(entry.parentPath, entry.name)));
    if (entry.isDirectory()) mkdirSync(target, { recursive: true });
    else { mkdirSync(path.dirname(target), { recursive: true }); copyFileSync(path.join(entry.parentPath, entry.name), target); }
  }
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

test("sayfalarımızın kullandığı her öğe ya hocanın sayfasında beklenir ya da bizim kodumuzda kurulur", () => {
  const code = readdirSync("src").filter((name) => name.endsWith(".ts")).map((name) => readFileSync(`src/${name}`, "utf8")).join("\n");
  const used = [...new Set([...code.matchAll(/\bel(?:<[^>]+>)?\('([\w-]+)'\)/g)].map(([, id]) => id))], ours = (id: string) => new RegExp(`\\bid(?:: | = )'${id}'|(?:tab|fold)\\('${id}'`).test(code);
  assert.deepEqual(used.filter((id) => !EXPECTED_IDS.includes(id) && !ours(id)), []);
  assert.deepEqual(EXPECTED_IDS.filter((id) => !code.includes(`'${id}'`)), [], "artık kullanılmayan beklenti");
  assert.throws(() => applyPatches("index.html", "", []), /beklediği satır yok: index\.html — id="/);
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

/** Köşe gölgelendiricisinin parçaya verdiği dikme: sayfaya giden metnin kendisi, dönme uygulanmadan, bileşen bileşen yürütülür. */
function shadedNormal(normal: number[]): number[] {
  const [, main] = /void main\(\) \{\n([\s\S]*?)\n    \}/.exec(text("cat-scene.mjs"))!;
  const code = main.split("\n").filter((line) => !/gl_Position|vec3 p =/.test(line)).join("\n").replaceAll("float ", "const ");
  const run = new Function("normal", "length", "rotation", "color", `let vNormal, vColor;${code}\nreturn vNormal;`);
  return normal.map((part) => run(part, () => Math.hypot(...normal), 1, 0) as number);
}

test("3B kedi telefonda bembeyaz çizilmez: yüzey dikmesi 16 bitlik parça gölgelendiricisine birim boyda gider, yönü aynı kalır", () => {
  const MEDIUMP_MAX = 65504;
  for (const normal of [[0, 4291, 0], [-1500, 1200, 1400], [300, -400, 280], [0.2, 0.1, -0.1]]) { // gövdenin en büyüğü … kulağın ucu
    const shaded = shadedNormal(normal), size = Math.hypot(...normal);
    assert.ok(shaded.reduce((sum, part) => sum + part * part, 0) < MEDIUMP_MAX, `length(${normal}) telefonda taşar`);
    near(shaded, normal.map((part) => part / size));
  }
  assert.deepEqual(shadedNormal([0, 0, 0]), [0, 0, 0]); // kafes çizgileri: parça gölgelendiricisi sıfırı kendisi karşılar
});

test("«dosyayı bu pencereye bırakabilirsiniz» kutusu yalnız dokunmatik ekranda gizlenir; metin sayfada durur", () => {
  // Telefonda iki satıra bölünen başlık («İleri örnekler: …») kutunun çizgilerine yapışmaz (göz T3-19).
  assert.match(readFileSync("src/studio.css", "utf8"), /^summary \{ min-height: 44px; padding: 8px 0;/m);
  const css = readFileSync("src/studio.css", "utf8"), coarse = /@media \(pointer: coarse\) \{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g;
  assert.match([...css.matchAll(coarse)].map(([, rules]) => rules).join(""), /\.drop-hint \{ display: none; \}/);
  assert.doesNotMatch(css.replace(coarse, ""), /drop-hint/);
  assert.match(text("index.html"), /<p class="drop-hint">Bir <code>\.pemf\.json<\/code> dosyasını/);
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

test("KRİTİK: kayıt dosyası kedinin ölçüsünü taşır; bozuk ölçülü dosya açılmaz, ölçüsüz eski dosya açılır", () => {
  const page = text("workspace.js"), start = page.indexOf("function validProject("), body = page.slice(start, page.indexOf("\nfunction activateProject("));
  assert.match(page, /cat: data\.cat \} = window\.catScene\.state\(\)/);
  const always = () => true;
  const valid = new Function("CAT_MODEL", "catDriveValid", "validCoils", "validLower", "validComparison", "CAT_PLACEMENTS", "CAT_VIEWS", "el", "studioScene", `${body}\nreturn validProject;`)(
    "cat-sphinx", always, always, always, always, { coils: "" }, { "3d": "" }, () => ({ options: [{ value: "" }] }), createScene()) as (data: object) => boolean;
  const old = { version: 3, model: "cat-sphinx", name: "Pamuk", placement: "coils", view: "3d", region: "" };
  assert.deepEqual([valid(old), valid({ ...old, cat: { length: 28, weight: 3.4 } }), valid({ ...old, cat: { length: "28" } }), valid({ ...old, compare: { cat: { girth: 3 } } })], [true, true, false, false]);
});

test("sahne: her kedinin alanı ve gövdesi kendi anahtarıyla saklanır; sunucunun okuyacağı ağ pakettedir", () => {
  const scene = text("cat-scene.mjs");
  for (const line of ["scenes[slot].torus === torus && scenes[slot].own === own) return", "(own && `|${own}`)", "scenarioFields({ placement, cat: scenario.cat })", "studioScene.cat = next.cat"]) assert.ok(scene.includes(line), line);
  same(files.get("unit-fields/cat-mesh.npz"), readFileSync(path.join(root, "unit-fields/cat-mesh.npz")), "cat-mesh.npz");
});
