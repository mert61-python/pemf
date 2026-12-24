// Author: mertaygn, cglrgrkn
/**
 * INC-C-25 M3 (R4a2-M3 · UX-066 / UX-096, DÜŞÜK; A kolu) — kurtarma kodu bandı aynı şeye iki ad veriyordu: başlık / açıklama "yedek anahtar"
 * ("…yalnız bu anahtarla açılır"), pencere ve doğrulama "Kurtarma kodu" / "kod". Telefonda başlık YOK: açıklamanın "bu anahtar"ının öncülü
 * yoktu ve hemen ardından "Kodu görmek…" geliyordu. Başlık sahip onaylı (Y562 / SORULAR 7 a) → DEĞİŞMEZ; doğrulayıcının düzeltmesi: açıklama
 * iki terimi KÖPRÜLER — "bu yedek anahtar (kurtarma kodu)" (KULLANICI-DOSTU-UX terim tablosu: "Yedek anahtarı (kurtarma kodu)").
 */
import tr from "@/i18n/tr/bant.json";
import en from "@/i18n/en/bant.json";

type K = { kurtarma: Record<string, string> };

describe("INC-C-25 M3 — kurtarma bandı açıklaması iki terimi köprüler", () => {
  it("KRİTİK: TR açıklama 'yedek anahtar (kurtarma kodu)' der; telefon satırının 2. cümlesi 'kod' der — öncül kurulur", () => {
    const k = (tr as unknown as K).kurtarma;
    expect(k.aciklamaSade).toMatch(/yedek anahtar\w* \(kurtarma kodu\)/);
    expect(k.ekranUyarisi).toMatch(/Kodu/);
  });

  it("KRİTİK: EN eşi 'backup key (recovery code)'", () => {
    expect((en as unknown as K).kurtarma.aciklamaSade).toMatch(/backup key \(recovery code\)/);
  });

  it("KARŞIT: sahip onaylı başlık AYNEN (Y562)", () => {
    expect((tr as unknown as K).kurtarma.baslik).toBe("Kayıtlarınızın yedek anahtarını saklayın");
    expect((en as unknown as K).kurtarma.baslik).toBe("Keep a backup key for your records");
  });
});
