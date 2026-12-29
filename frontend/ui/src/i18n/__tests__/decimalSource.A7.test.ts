// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A7 · YENİ-B6 — ekrandaki ondalık yalnız `i18n/lang.ts:ondalikMetni`'nden geçer: Türkçede "1.426" binlik okunur.
 *  - Kaynakta çıplak `toFixed(` / `toPrecision(` yalnız aşağıdaki gerekçeli listede (ekrana yazılmayan değer). Kullanılmayan istisna da kırmızı.
 *  - Türkçe katalog metninde noktalı ondalık yalnız gerekçeli listede.
 */
import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";
import { TR } from "./sourceText";

const SRC = join(__dirname, "..", "..");

/** `dosya`da `parca`yı içeren satır ekrana yazılmaz. */
const KAYNAK_ISTISNA: { dosya: string; parca: string; neden: string }[] = [
  { dosya: "screens/AiHubScreen.tsx", parca: "Number(c[0].toFixed(2))", neden: "CSV hücresi (sayı; ayracı resultExport yazar)" },
  { dosya: "screens/AiHubScreen.tsx", parca: "Number((r.area_mm2 as number).toFixed(1))", neden: "CSV hücresi (sayı; ayracı resultExport yazar)" },
  { dosya: "screens/AiHubScreen.tsx", parca: 'logAiResult(hasta, "Hastalık Analizi"', neden: "kayda yazılan özet (veri)" },
  { dosya: "utils/axisSteps.ts", parca: "Number((min + i * adim).toFixed(basamak + 3))", neden: "eksen değeri hesabı; etiketi ondalikMetni yazar" },
];
const KATALOG_ISTISNA: Record<string, string> = {
  "ayarlar.baglanti.manuelAciklama": "IP adresi",
  "ayarlar.baglanti.manuelIpucu": "IP adresi",
};

/** Yorumsuz kaynakta çıplak biçimleme yapan satırlar. */
const ciplakBicim = (kaynak: string): string[] =>
  kaynak.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).map((l) => l.replace(/(^|\s)\/\/.*$/, "").trim()).filter((l) => /\.to(Fixed|Precision)\(/.test(l));
const noktaliOndalik = (metin: string): boolean => /\d\.\d/.test(metin);

function kaynaklar(dizin: string): string[] {
  return readdirSync(dizin, { withFileTypes: true }).flatMap((g) => {
    if (g.isDirectory()) return g.name.startsWith("__") ? [] : kaynaklar(join(dizin, g.name));
    return /\.tsx?$/.test(g.name) ? [join(dizin, g.name)] : [];
  });
}
const SATIRLAR = kaynaklar(SRC).flatMap((yol) =>
  ciplakBicim(readFileSync(yol, "utf8")).map((satir) => ({ dosya: relative(SRC, yol).replace(/\\/g, "/"), satir })));

it("KRİTİK: görünen metinde çıplak toFixed yok", () => {
  const istisna = (s: { dosya: string; satir: string }) => KAYNAK_ISTISNA.some((i) => i.dosya === s.dosya && s.satir.includes(i.parca));
  expect(SATIRLAR.filter((s) => !istisna(s))).toEqual([]);
});

it("bayat istisna kalmaz (kaynak ve katalog)", () => {
  expect(KAYNAK_ISTISNA.filter((i) => !SATIRLAR.some((s) => s.dosya === i.dosya && s.satir.includes(i.parca)))).toEqual([]);
  expect(Object.keys(KATALOG_ISTISNA).filter((k) => !noktaliOndalik(TR[k] ?? ""))).toEqual([]);
});

it("KRİTİK: Türkçe katalog metninde noktalı ondalık yok", () => {
  expect(Object.entries(TR).filter(([k, v]) => noktaliOndalik(v) && !(k in KATALOG_ISTISNA))).toEqual([]);
});

it("KARŞIT: tarama kör değil", () => {
  expect(kaynaklar(SRC).length).toBeGreaterThan(200);
  expect(Object.keys(TR).length).toBeGreaterThan(1000);
  expect(ciplakBicim('const a = `${v.toFixed(2)} mT`;\n// x.toFixed(1)\n/* y.toFixed(1)\n z.toFixed(1) */\nconst b = n.toPrecision(3); // not')).toEqual([
    "const a = `${v.toFixed(2)} mT`;", "const b = n.toPrecision(3);",
  ]);
  expect(["varsayılan 0.6", "eşik 1.250 mT"].every(noktaliOndalik)).toBe(true);
  expect(["varsayılan 0,6", "2. adım", "5 dk.", "1.dosya"].some(noktaliOndalik)).toBe(false);
});
