// Author: mertaygn, cglrgrkn
/**
 * TG2a kapısı — eski belirteçler yalnız AZALIR (RESPONSIVE.md: ekranlar ölçüyü elle yazdığı için kartların sol kenarı, eni, yazı boyu her
 * ekranda başkaydı).
 *   1. `useDesign` / `useDesignStyles` kullanan dosya TAM geçmiştir: eski ad, `rs()` / `rf()`, elle yazılmış renk ya da `maxWidth` kalmaz.
 *   2. Kalan dosyalardaki toplam kullanım aşağıdaki tavanı geçemez. Sayı düşünce tavan aynı commit'te DÜŞÜRÜLÜR.
 * ⚠️ Tavan yalnız BİRLEŞTİRME commit'inde yükselebilir (öteki dalın eski ekranlara eklediği satırlar); yeni kod için yükseltilmez → `useDesign`.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";

const ROOT = join(__dirname, "..", "..", "..");
const CEILING: Record<string, number> = {
  typography: 486, layoutMax: 16, "rs()": 416, "rf()": 290, spacing: 1086, colors: 1366, radius: 209, hex: 401, maxWidth: 3,
};
const PATTERNS: Record<string, RegExp> = {
  typography: /\btypography\.\w/g,
  layoutMax: /\blayoutMax\.\w/g,
  "rs()": /\brs\(/g,
  "rf()": /\brf\(/g,
  spacing: /\bspacing\.\w/g,
  colors: /\bcolors\.(?:bg|bgAlt|panel|panelSoft|border|textMuted|textSubtle|primary|primarySoft|primaryStrong|success|successSoft|warning|warningSoft|danger|dangerStrong|cyan|violet|magenta|white)\b/g,
  radius: /\bradius\.(?:sm|md|lg|xl|full|card|btn)\b/g,
  hex: /["'`]#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})["'`]/g,
  maxWidth: /\bmaxWidth: ?\d{3,}/g,
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}
const files = ["src", "app"].flatMap((d) => sources(join(ROOT, d)))
  .filter((f) => !f.includes(`${sep}theme${sep}`))
  .map((path) => ({ path: relative(ROOT, path), code: readFileSync(path, "utf-8").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, "$1") }));
const count = (code: string, re: RegExp) => (code.match(re) ?? []).length;

it("tarama boş değil: hem geçmiş hem geçmemiş dosya görülüyor", () => {
  expect(files.length).toBeGreaterThan(200);
  expect(files.filter((f) => /\buseDesign(Styles)?\(/.test(f.code)).length).toBeGreaterThan(8);
});

it("KRİTİK: yeni ölçülere geçen dosyada eski belirteç, elle renk ya da genişlik KALMAZ", () => {
  const mixed = files
    .filter((f) => /\buseDesign(Styles)?\(/.test(f.code))
    .flatMap((f) => Object.entries(PATTERNS).filter(([, re]) => count(f.code, re) > 0).map(([ad, re]) => `${f.path}: ${ad} × ${count(f.code, re)}`));
  expect(mixed).toEqual([]);
});

it.each(Object.keys(PATTERNS))("eski kullanım artmaz: %s", (ad) => {
  const total = files.reduce((n, f) => n + count(f.code, PATTERNS[ad]), 0);
  expect({ ad, total: total > CEILING[ad] ? `${total} > ${CEILING[ad]}: yeni kod useDesign kullanır` : "tamam" }).toEqual({ ad, total: "tamam" });
});
