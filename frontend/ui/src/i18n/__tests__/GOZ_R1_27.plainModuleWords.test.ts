// Author: mertaygn, cglrgrkn
/** Göz bulgusu R1 27 (2.4.5): analiz kartlarının ve doku derecesinin Türkçesi yarı İngilizceydi («Grade 0 = en hafif», «RNA-seq → KIRC»). */
import tr from "@/i18n/tr/ai.json";
import en from "@/i18n/en/ai.json";

const cards = (c: typeof tr): string[] => Object.values(c.modul).filter((m) => typeof m === "object").map((m) => m.aciklama);

it("Türkçe kart açıklamalarında ve derecelerde İngilizce terim yok", () => {
  const texts = [...cards(tr), ...Object.values(tr.patoloji.derece), tr.patoloji.ipucuDerece, tr.rna.aciklama];
  expect(cards(tr).length).toBeGreaterThan(10);
  expect(texts.filter((m) => /grade|seq|lokalizasyon|segmentasyon|metrik|CKD|→/i.test(m))).toEqual([]);
  expect(Object.values(tr.patoloji.derece)).toEqual(["Derece 0 (en hafif)", "Derece 1", "Derece 2", "Derece 3", "Derece 4 (en ileri)"]);
});

it("kısaltma yalnız açık adının yanında durur, iki dilde", () => {
  const kirc = (c: typeof tr) => [c.modul.bobrekRna.aciklama, c.rna.aciklama];
  for (const m of kirc(tr)) expect(m).toContain("böbrek kanseri (KIRC)");
  for (const m of kirc(en)) expect(m).toContain("idney cancer (KIRC)");
  expect(tr.modul.yaraKapanma.aciklama).toContain("Çizik (scratch)");
});
