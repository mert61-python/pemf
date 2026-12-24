// Author: mertaygn, cglrgrkn
/**
 * TEL-5 · UX-054 · UX-068 — FGS bant tablosu SUNUCUNUN `compute_fgs` bantlarıyla AYNI (0–1 / 2–3 / 4–6 / 7–10; `pain = fgs >= 4`).
 * Sınır değerler TEST SABİTİDİR (ürün tablosundan okunmaz).
 */
import { FGS_TON, fgsBandi, fgsVeterinerGerekir } from "@/utils/fgsBandi";

it.each([
  [0, "agriYok"],
  [1, "agriYok"],
  [2, "hafif"],
  [3, "hafif"],
  [4, "orta"],
  [6, "orta"],
  [7, "siddetli"],
  [10, "siddetli"],
])("FGS %s → %s (sunucu bantlarıyla aynı)", (s, bant) => {
  expect(fgsBandi({ fgs_total: s, detected: true })).toBe(bant);
});

it("KRİTİK: yüz bulunamadıysa 'ağrı yok' güvencesi VERİLMEZ — detected false · puan yok · negatif · sayı değil", () => {
  expect(fgsBandi({ fgs_total: 0, detected: false })).toBe("tespitYok");
  expect(fgsBandi({ fgs_total: null })).toBe("tespitYok");
  expect(fgsBandi({})).toBe("tespitYok");
  expect(fgsBandi({ fgs_total: -1 })).toBe("tespitYok");
  expect(fgsBandi({ fgs_total: Number.NaN })).toBe("tespitYok");
  expect(fgsBandi(null)).toBe("tespitYok");
  expect(fgsBandi(undefined)).toBe("tespitYok");
  // `detected` alanı olmayan (eski) yanıt puana göre
  expect(fgsBandi({ fgs_total: 1 })).toBe("agriYok");
});

it("veteriner çağrısı sunucunun pain eşiğinden (≥ 4) — hafifte YOK, ortada VAR", () => {
  expect(fgsVeterinerGerekir("tespitYok")).toBe(false);
  expect(fgsVeterinerGerekir("agriYok")).toBe(false);
  expect(fgsVeterinerGerekir("hafif")).toBe(false);
  expect(fgsVeterinerGerekir("orta")).toBe(true);
  expect(fgsVeterinerGerekir("siddetli")).toBe(true);
});

it("ton tablosu: ağrı yok yeşil (positive), şiddetli kırmızı (critical); her bandın simgesi var", () => {
  expect(FGS_TON.agriYok.ton).toBe("positive");
  expect(FGS_TON.siddetli.ton).toBe("critical");
  expect(FGS_TON.orta.ton).toBe("alert");
  expect(FGS_TON.hafif.ton).toBe("info");
  for (const v of Object.values(FGS_TON)) expect(v.emoji.length).toBeGreaterThan(0);
});
