// Author: mertaygn, cglrgrkn
/**
 * UX-041 (R243 E:G5-H; hasta.json kolu — ai.json kolu B'nin `UX041.arastirmaTerimleri.test.ts`): araştırma profilinde aynı şeye dört ad
 * (örnek · hasta · numune · denek; "sahipsiz örnek"). Karar: tek sözcük "örnek"; "sahipsiz" → "örneğe bağlanmamış". KALICI KAPI: hasta
 * kataloğunun araştırma sözlüğü (`sozluk.arastirma.*`) ve araştırma sayaçları (`liste.*Arastirma*`) "numune" / "denek" / "sahipsiz" /
 * "hasta" içermez; İngilizcesi "subject" / "unowned" / "patient" içermez. İstisna: `gozlem.*Numune` (A:G1 → A:G5b-2'nin — rapor K-e).
 * Kapsam dışı yeni araştırma anahtarı bu dillerden birini taşırsa burada KIRMIZI.
 */
import tr from "@/i18n/tr/hasta.json";
import en from "@/i18n/en/hasta.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

const ARASTIRMA = (k: string) => k.startsWith("sozluk.arastirma.") || (k.startsWith("liste.") && /Arastirma/.test(k));

describe("UX-041 — hasta kataloğunda araştırma terimi tek sözcük: 'örnek'", () => {
  it("KRİTİK: araştırma sözlüğü (TR) 'numune' / 'denek' / 'sahipsiz' / 'hasta' içermez", () => {
    const anahtarlar = duzlestir(tr as Record<string, unknown>).filter(([k]) => ARASTIRMA(k));
    expect(anahtarlar.length).toBeGreaterThan(20); // ARA DOĞRULAMA: süzgeç gerçekten sözlüğü buldu
    expect(anahtarlar.filter(([, v]) => /numune|denek|sahipsiz|\bhasta/i.test(v))).toEqual([]);
  });

  it("KRİTİK: araştırma sözlüğü (EN) 'subject' / 'unowned' / 'patient' içermez", () => {
    const anahtarlar = duzlestir(en as Record<string, unknown>).filter(([k]) => ARASTIRMA(k));
    expect(anahtarlar.length).toBeGreaterThan(20);
    expect(anahtarlar.filter(([, v]) => /subject|unowned|patient/i.test(v))).toEqual([]);
  });

  it("karar metinleri: 'Örnek' · 'Örnek Veritabanı' · 'Örneğe bağlanmamış' (EN 'Sample' · 'Sample Database' · 'Not linked to a sample')", () => {
    const t = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
    const e = Object.fromEntries(duzlestir(en as Record<string, unknown>));
    expect([t["sozluk.arastirma.tekil"], t["sozluk.arastirma.veritabani"], t["sozluk.arastirma.sahipsizKayit"]]).toEqual([
      "Örnek", "Örnek Veritabanı", "Örneğe bağlanmamış",
    ]);
    expect([e["sozluk.arastirma.tekil"], e["sozluk.arastirma.veritabani"], e["sozluk.arastirma.sahipsizKayit"]]).toEqual([
      "Sample", "Sample Database", "Not linked to a sample",
    ]);
    // KARŞIT: klinik sözlüğü AYNEN (yalnız araştırma terimi değişti)
    expect([t["sozluk.klinik.tekil"], t["sozluk.klinikEkran.veritabani"]]).toEqual(["Hasta", "Hasta Veritabanı"]);
  });
});
