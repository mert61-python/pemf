// Author: mertaygn, cglrgrkn
/**
 * INC-A-52 (Y695 · erken inceleme B:G5b-4a2 XS-1) — ev sahibi karşılamasının 2. adımı (`hasta.kapi.karsilama.adim2`, PatientGate UX-071) "galeriden
 * seçin" diyordu; web / masaüstünde aynı ekranın düğmesi "Dosya seç" (B'nin `galeriEtiketi()` — `ai.ortak.dosyaSec` / `ai.ortak.galeridenSec`).
 * Karşılama metni platforma göre DALLANMAZ (PatientGate bu aşamanın zincirinde değil) → metin platformdan BAĞIMSIZ: "bir fotoğraf seçin".
 * KALICI KAPI: karşılama adımları TR'de "galeri", EN'de "gallery" demez (iki platformda da doğru).
 */
import tr from "@/i18n/tr/patient.json";
import en from "@/i18n/en/patient.json";

type K = { kapi: { karsilama: Record<string, string> } };

describe("INC-A-52 — ev sahibi karşılaması platformdan bağımsız", () => {
  it("KRİTİK: karşılama adımları 'galeri' / 'gallery' demez", () => {
    expect(Object.values((tr as unknown as K).kapi.karsilama).filter((v) => /galeri/i.test(v))).toEqual([]);
    expect(Object.values((en as unknown as K).kapi.karsilama).filter((v) => /gallery/i.test(v))).toEqual([]);
  });

  it("2. adım fotoğraf ÇEKMEYİ ya da SEÇMEYİ söyler (anlam aynen)", () => {
    expect((tr as unknown as K).kapi.karsilama.adim2).toBe("2. Fotoğrafını çekin ya da bir fotoğraf seçin.");
    expect((en as unknown as K).kapi.karsilama.adim2).toBe("2. Take a photo or choose one.");
  });
});
