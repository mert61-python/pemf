// Author: mertaygn, cglrgrkn
/**
 * DA-21 — Geçmişe kayıt yazan HER sonuç kartında "Geçmişe kaydet" işareti var (biri unutulursa o kartın kaydı karttan silinemez).
 * Kapı koddan türetilir: `AiHubScreen.tsx`'te `logAiResult(` çağıran her işlevin çizdiği kart. Yeni modül işaretsiz eklenirse KIRMIZI.
 */
import { readFileSync } from "fs";
import { resolve } from "path";

const KAYNAK = readFileSync(resolve(__dirname, "../AiHubScreen.tsx"), "utf8").replace(/\r\n/g, "\n");
/** Üst düzey işlevler: ad → gövde. */
const islevler = new Map<string, string>();
for (const p of KAYNAK.split(/^(?=(?:export )?(?:async )?function )/m).slice(1)) islevler.set(/function (\w+)/.exec(p)![1], p);
const yazanlar = [...islevler].filter(([ad, g]) => ad !== "logAiResult" && g.includes("logAiResult(")).map(([ad]) => ad);
/** Yalnız kaydeden yardımcı (küçük harfli: `evFotografiDegerlendir` …) → sonucunu çizen kartlar, onu çağıran bileşenlerdir. */
const kartlar = yazanlar.flatMap((ad) => (/^[A-Z]/.test(ad) ? [ad] : [...islevler].filter(([k, g]) => k !== ad && g.includes(`${ad}(`)).map(([k]) => k)));

it("kaynakta kayıt yazan 13 kart bulunur (ölçü boşa düşmesin)", () => {
  expect(new Set(kartlar).size).toBe(13);
  expect(kartlar).toHaveLength(13);
});

it.each(kartlar)("%s: sonuç kartında işaret VAR", (ad) => {
  const kart = islevler.get(ad)!;
  expect(kart.match(/<HistorySaveToggle sonuc=\{result!?\}/g)).toHaveLength(1);
});
