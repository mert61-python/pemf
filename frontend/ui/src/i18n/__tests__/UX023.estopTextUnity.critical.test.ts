/**
 * UX-023 metni (R243 D:G5-S; yerleşim A:G5-K karar 10) — Kontrol'de seans kartının "ACİL DURDUR"u ile yapışkan tüm-bobin düğmesi
 * AYNI işi farklı sözcük sırasıyla söylüyordu ("TÜM BOBİNLERİ ACİL DURDUR") → operatör "iki ayrı iş mi?" diye duraksıyordu. Metin birliği:
 * bütün bobinleri durduran HER düğme (seans kartı, Ana Ekran, Seans ekranı, kabuğun yüzen çubuğu) aynı adı taşır. Göz bulgusu R1-7 / R2-14:
 * kart "ACİL DURDUR", çubuk "ACİL DURDUR (1 bobin)" diyordu, ikincisi yalnız bir bobini durdurur sanılıyordu (Y562: iki düğme, aynı metin). Çeviriden BAĞIMSIZ yedek (`KRITIK_YEDEK`) kataloğun AYNISI.
 */
import { KRITIK_YEDEK } from "@/i18n/critical";
import trGuvenlik from "@/i18n/tr/safety.json";
import enGuvenlik from "@/i18n/en/safety.json";

const ANAHTAR = "guvenlik.acilDurdur.tumBobinlerDugme";

it("KRITIK UX-023: düğmenin adı kapsamı söyler; katalogda sayılı ya da kısa ikinci bir ad yok (TR + EN)", () => {
  expect(trGuvenlik.acilDurdur.tumBobinlerDugme).toBe("ACİL DURDUR — TÜM BOBİNLER");
  expect(enGuvenlik.acilDurdur.tumBobinlerDugme).toBe("EMERGENCY STOP — ALL COILS");
  for (const k of [trGuvenlik, enGuvenlik]) {
    const names = Object.entries(k.acilDurdur).filter(([key]) => key.startsWith("dugme")).map(([key]) => key);
    expect(names).toEqual(["dugmeBaglantiYok", "dugmeTeyitsiz"]); // yalnız durumu söyleyen iki ad
  }
});

it("KRITIK UX-023: çeviriden bağımsız yedek (KRITIK_YEDEK) kataloğun AYNISI — katalog bozukken de aynı metin", () => {
  expect((KRITIK_YEDEK.tr as Record<string, string>)[ANAHTAR]).toBe(trGuvenlik.acilDurdur.tumBobinlerDugme);
  expect((KRITIK_YEDEK.en as Record<string, string>)[ANAHTAR]).toBe(enGuvenlik.acilDurdur.tumBobinlerDugme);
});
