/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * TG2b — `reset.html` / `verified.html` uygulamanın giriş ekranıyla aynı görünür. Sayfalar derlenmez, renkler elle yazılıdır:
 *  - koyu zeminin renkleri uygulamanın belirteçleridir (`theme/tokens.ts` değişirse bu dosya kırmızı);
 *  - açık ve koyu zeminde her yazı kendi zemininde ≥ 4,5 : 1, kutu kenarı ≥ 3 : 1;
 *  - yazı tipi uygulamadaki gibi sistemindir (Y871): sayfa yazı tipi taşımaz; dışarıdan yalnız sürümü ve özeti (SRI) sabit supabase-js gelir.
 */
import fs from "fs";
import path from "path";
import { WEB_FONT_STACK } from "@/theme/fonts";
import { colors } from "@/theme/tokens";

const PAGES = ["reset.html", "verified.html"] as const;
const read = (page: string) => fs.readFileSync(path.resolve(__dirname, "..", page), "utf8");
const vars = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2].toUpperCase()]));
function themes(page: string): { dark: Record<string, string>; light: Record<string, string> } {
  const css = read(page);
  const [dark, light] = [css.match(/:root\{color-scheme[^}]*\}/), css.match(/prefers-color-scheme:light\)\{:root\{[^}]*\}/)].map((m) => vars(m![0]));
  return { dark, light: { ...dark, ...light } };
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(PAGES)("%s", (page) => {
  it("koyu zemin: renkler uygulamanın belirteçleri", () => {
    const c = colors as unknown as Record<string, string>;
    const expected = { bg: "background", surface: "surface", field: "background", line: "line", control: "controlLine", fg: "text", muted: "textSecondary", hint: "textTertiary", accent: "accent", "on-accent": "onAccent", mark: "accent", good: "good", danger: "dangerText" };
    expect(themes(page).dark).toEqual(Object.fromEntries(Object.entries(expected).map(([k, token]) => [k, c[token].toUpperCase()])));
  });

  it.each(["dark", "light"] as const)("%s: her yazı okunur, kutunun kenarı seçilir", (theme) => {
    const v = themes(page)[theme];
    const pairs: [string, string, number][] = [["fg", "bg", 4.5], ["fg", "surface", 4.5], ["muted", "surface", 4.5], ["fg", "field", 4.5], ["hint", "field", 4.5], ["on-accent", "accent", 4.5], ["good", "surface", 4.5], ["danger", "surface", 4.5], ["mark", "surface", 3], ["control", "field", 3], ["control", "surface", 3]];
    expect(pairs.filter(([a, b, min]) => contrast(v[a], v[b]) < min)).toEqual([]);
  });

  it("dışarıdan yazı tipi, görsel ya da stil çekmez; eski ışıma ve geçiş renkleri yok", () => {
    const html = read(page);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const loaded = [...doc.querySelectorAll("link[href], img[src], script[src]")].map((e) => e.getAttribute("href") ?? e.getAttribute("src")!);
    const outside = loaded.filter((u) => /^(https?:)?\/\//.test(u));
    expect(outside).toEqual(page === "reset.html" ? ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.108.1"] : []);
    expect(html).not.toMatch(/url\(|@font-face|@import|gradient|blur\(|googleapis|gstatic/);
  });

  it("yazı tipi uygulamanınkiyle aynı yığındır: telefonda ve bilgisayarda ne seçiliyse o", () => {
    expect(read(page).match(/body\{[^}]*font:16px\/1\.5 ([^;]+);/)?.[1]).toBe(WEB_FONT_STACK);
  });

  it("kutu ve düğmeler parmakla basılacak boyda (≥ 44 px)", () => {
    const heights = [...read(page).matchAll(/(?:input|button,\.btn-link|\.btn)\{[^}]*min-height:(\d+)px/g)].map((m) => Number(m[1]));
    expect(heights).toHaveLength(page === "reset.html" ? 2 : 1);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  });
});

it("KRİTİK: betiğin satır içi yeşili açık zeminde okunmaz → başarı başlığının rengini sayfanın stili belirler", () => {
  expect(read("reset.html")).toMatch(/#form h1\{[^}]*color:var\(--good\) !important;/);
});
