/**
 * UX-023 metni (R243 D:G5-S; yerleşim A:G5-K karar 10) — Kontrol'de seans kartının "🚨 ACİL DURDUR"u ile yapışkan tüm-bobin düğmesi
 * AYNI işi farklı sözcük sırasıyla söylüyordu ("TÜM BOBİNLERİ ACİL DURDUR") → operatör "iki ayrı iş mi?" diye duraksıyordu. Metin birliği:
 * iki düğme de "🚨 ACİL DURDUR" ile BAŞLAR; tüm-bobin düğmesi kapsamı ekler ("— TÜM BOBİNLER"). Anlam yumuşatılmadı / kısaltılmadı (K-5):
 * tüm bobinleri durdurur. Çeviriden BAĞIMSIZ yedek (`KRITIK_YEDEK`) kataloğun AYNISI.
 */
import { KRITIK_YEDEK } from "@/i18n/kritik";
import trGuvenlik from "@/i18n/tr/guvenlik.json";
import enGuvenlik from "@/i18n/en/guvenlik.json";

const ANAHTAR = "guvenlik.acilDurdur.tumBobinlerDugme";

it("KRITIK UX-023: tüm-bobin düğmesi kartın ACİL DURDUR'uyla AYNI sözcükle başlar ve kapsamı söyler (TR + EN)", () => {
  expect(trGuvenlik.acilDurdur.tumBobinlerDugme).toBe("🚨 ACİL DURDUR — TÜM BOBİNLER");
  expect(enGuvenlik.acilDurdur.tumBobinlerDugme).toBe("🚨 EMERGENCY STOP — ALL COILS");
  expect(trGuvenlik.acilDurdur.tumBobinlerDugme.startsWith(trGuvenlik.acilDurdur.dugme)).toBe(true);
  expect(enGuvenlik.acilDurdur.tumBobinlerDugme.startsWith(enGuvenlik.acilDurdur.dugme)).toBe(true);
});

it("KRITIK UX-023: çeviriden bağımsız yedek (KRITIK_YEDEK) kataloğun AYNISI — katalog bozukken de aynı metin", () => {
  expect((KRITIK_YEDEK.tr as Record<string, string>)[ANAHTAR]).toBe(trGuvenlik.acilDurdur.tumBobinlerDugme);
  expect((KRITIK_YEDEK.en as Record<string, string>)[ANAHTAR]).toBe(enGuvenlik.acilDurdur.tumBobinlerDugme);
});
