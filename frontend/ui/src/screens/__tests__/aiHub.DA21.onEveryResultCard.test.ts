// Author: mertaygn, cglrgrkn
/**
 * DA-21 — Geçmişe kayıt yazan HER sonuç kartında "Geçmişe kaydet" işareti var (biri unutulursa o kartın kaydı karttan silinemez).
 * İşaret tek yerdedir: `SonucPaneli`. Kapı koddan türetilir: `AiHubScreen.tsx`'te `logAiResult(` çağıran her modülün çizdiği sonuç bileşeni her
 * dalında `<SonucPaneli sonuc={…}>` döndürür ve kart (`ResultPanel`) başka yerde elle çizilmez. Yeni modül işaretsiz eklenirse KIRMIZI.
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

/** Modülün yan sütununda çizdiği sonuç: kendi içindeki `<SonucPaneli` ya da sonuç bileşeni (`<…Sonucu`). */
const sonucu = (ad: string) => {
  const govde = islevler.get(ad)!;
  return govde.includes("<SonucPaneli") ? ad : /\bresult \? \(?\s*<(\w+Sonucu)\b/.exec(govde)?.[1];
};

it("kaynakta kayıt yazan 13 kart bulunur (ölçü boşa düşmesin)", () => {
  expect(new Set(kartlar).size).toBe(13);
  expect(kartlar).toHaveLength(13);
});

it("işaret tek yerde: SonucPaneli, kartın eylem şeridinde — kart başka yerde elle çizilmez", () => {
  expect(KAYNAK.match(/<HistorySaveToggle\b/g)).toHaveLength(1);
  expect(islevler.get("SonucPaneli")).toMatch(/<ResultPanel \{\.\.\.panel\}[^\n]* actions=\{<>\{eylemler\}<HistorySaveToggle sonuc=\{sonuc\} onDegis=\{onKayit\} \/><\/>\}/);
  expect(KAYNAK.match(/<ResultPanel\b/g)).toHaveLength(1);
});

it.each(kartlar)("%s: sonuç kartı işaretli kartla (SonucPaneli) çizilir — her dalında, kendi sonuç nesnesiyle", (ad) => {
  const bilesen = sonucu(ad);
  expect(bilesen).toBeTruthy();
  const govde = islevler.get(bilesen!)!;
  const paneller = govde.match(/<SonucPaneli\b/g) ?? [];
  expect(paneller.length).toBeGreaterThan(0);
  expect(govde.match(/<SonucPaneli\s+sonuc=\{(?:result|sonuclar)\}/g)).toHaveLength(paneller.length);
  if (bilesen === ad) return; // modül kartı kendi içinde çiziyor: `result ? <SonucPaneli`
  // Sonuç bileşeninin her dönüşü kartlıdır (kartsız erken dönüş yok).
  const donusler = govde.split(/\breturn (?=[(<])/).slice(1).filter((d) => !/^\([^<]*=>/.test(d));
  const kartsiz = donusler.filter((d) => !d.slice(0, 1600).includes("<SonucPaneli"));
  expect(kartsiz).toEqual([]);
});
