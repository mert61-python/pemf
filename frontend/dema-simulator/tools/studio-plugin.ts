/**
 * Hocanın dosyaları (`upstream/`, değişmez) + uyarlama katmanı (`src/`) → `dist`. Her yapıda:
 *  1. kaynak dosyalar `upstream/SHA256SUMS` ile karşılaştırılır (elle değişmişse derleme durur),
 *  2. yamalar uygulanır (`patches.ts`; tutmayan yama derlemeyi durdurur),
 *  3. ekran metinleri sözlüğe bağlanır (`texts.ts`; çevirisi olmayan metin derlemeyi durdurur), renkler programınkine çevrilir (`theme.ts`),
 *  4. model verisi, resimler, lisans ve varsa yedi bobinin Elmer alan dosyası pakete konur.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { applyPatches } from "./patches";
import { scanHtml, scanScript, translateScript } from "./texts";
import { recolour } from "./theme";

export type Dictionary = { texts: Record<string, { en: string; tr?: string }>; neutral: string[] };
type Files = Map<string, string | Buffer>;

const MODELS = { "cat-sphinx.json": "cat-sphinx.json", "cabinet.json": "cabinet.json", "geometry.json": "geometry.json", "reference.json": "reference.json" };
const SPARC = "model/sparc/CatSpine3_predicted.nii.gz";
/** Paketteki adres: hocanın işçisi örneği `model/` altından ister. */
const SPARC_IN_PACKAGE = "model/CatSpine3_predicted.nii.gz";
/** Üçüncüsünü sayfa değil sunucu okur: ölçüsü yazılan kedinin hazır ağı (`simulation/own_cat.py`). */
const UNIT_FIELDS = ["unit-fields.bin", "unit-fields.mjs", "cat-mesh.npz"];

export function checkSums(root: string): void {
  const upstream = path.join(root, "upstream");
  const listed = readFileSync(path.join(upstream, "SHA256SUMS"), "utf8").trim().split("\n").map((line) => line.split(" *") as [string, string]);
  for (const [sum, name] of listed) {
    const actual = createHash("sha256").update(readFileSync(path.join(upstream, name))).digest("hex");
    if (actual !== sum) throw Error(`Hocanın dosyası değişmiş: upstream/${name}. Değişiklik tools/patches.ts içine yazılır (UPSTREAM.md).`);
  }
  const names = new Set(listed.map(([, name]) => name));
  const extra = readdirSync(upstream, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(upstream, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")).filter((name) => name !== "SHA256SUMS" && !names.has(name));
  if (extra.length) throw Error(`SHA256SUMS listesinde olmayan dosya: upstream/${extra.join(", upstream/")}`);
}

/** Ekrana çıkabilecek ama ne sözlükte ne de teknik ad listesinde olan metinler. Harf ya da yüzde içermeyen parça metin sayılmaz. */
export function untranslated(texts: string[], dictionary: Dictionary): string[] {
  const neutral = new Set(dictionary.neutral);
  return [...new Set(texts)].filter((text) => /[\p{L}%]/u.test(text.replace(/\{\d+\}/g, "")) && !text.includes("gl_") && !Object.hasOwn(dictionary.texts, text) && !neutral.has(text));
}

/** Sayfada kalan dış adresler `src/links.json` ile birebir olmalıdır: uygulama yalnız o adresleri açar. */
export function checkLinks(html: string, links: Record<string, string>): void {
  const inPage = new Set([...html.matchAll(/(?:href|src)="(https?:[^"]+)"/g)].map(([, address]) => address.replaceAll("&amp;", "&")));
  const known = new Set(Object.values(links).filter((address) => /^https?:/.test(address)));
  const wrong = [...inPage].filter((address) => !known.has(address)).concat([...known].filter((address) => !inPage.has(address)));
  if (wrong.length) throw Error(`Dış bağlantı listesi (src/links.json) sayfayla uyuşmuyor: ${wrong.join(", ")}`);
}

export function assemble(root: string): Files {
  checkSums(root);
  const read = (name: string) => readFileSync(path.join(root, name));
  const json = (name: string) => JSON.parse(read(name).toString("utf8"));
  const dictionary = json("src/i18n/upstream.json") as Dictionary;
  const files: Files = new Map();
  const missing: string[] = [];
  for (const name of readdirSync(path.join(root, "upstream/web")).sort()) {
    const raw = read(`upstream/web/${name}`);
    if (!/\.(html|css|js|mjs)$/.test(name)) {
      files.set(name, raw);
      continue;
    }
    const patched = applyPatches(name, raw.toString("utf8"));
    const script = /\.m?js$/.test(name);
    const texts = script ? scanScript(patched).map((item) => item.text) : name.endsWith(".html") ? scanHtml(patched) : [];
    missing.push(...untranslated(texts, dictionary).map((text) => `${name}: ${JSON.stringify(text)}`));
    if (name.endsWith(".html")) checkLinks(patched, json("src/links.json"));
    files.set(name, recolour(name, script ? translateScript(patched, (text) => Object.hasOwn(dictionary.texts, text)) : patched));
  }
  if (missing.length) throw Error(`Çevirisi olmayan ${missing.length} metin (src/i18n/upstream.json → texts ya da neutral):\n  ${missing.join("\n  ")}`);
  for (const [name, source] of Object.entries(MODELS)) files.set(`data/${name}`, read(`upstream/model/${source}`));
  files.set(SPARC_IN_PACKAGE, read(`upstream/${SPARC}`));
  files.set("LICENSE", read("upstream/LICENSE"));
  files.set("app/studio.css", read("src/studio.css"));
  for (const name of readdirSync(path.join(root, "src/fonts")).sort()) files.set(`app/fonts/${name}`, read(`src/fonts/${name}`));
  if (hasUnitFields(root)) for (const name of UNIT_FIELDS) files.set(`unit-fields/${name}`, read(`unit-fields/${name}`));
  return files;
}

export const hasUnitFields = (root: string): boolean => UNIT_FIELDS.every((name) => existsSync(path.join(root, "unit-fields", name)));

export function studio(root: string): Plugin {
  return {
    name: "pemf-studio",
    config: () => ({ define: { __UNIT_FIELDS__: JSON.stringify(hasUnitFields(root)) } }),
    generateBundle() {
      for (const [fileName, source] of assemble(root)) this.emitFile({ type: "asset", fileName, source });
    },
  };
}
