// Author: mertaygn, cglrgrkn
/**
 * estopWarning — teyit edilemeyen ACİL DURDUR'un uyarı metni. Kararın TEK yeri: `GlobalEmergencyStop`, `useSessionControl`, `useTeardownGuard`.
 *
 * Y885 (sahip onaylı metin): kart yazılımı yazılırken kart STOP'a yanıt veremez; «cihazı güç düğmesinden kapatın» ise yazmayı yarıda keser. Yeni gövde
 * YALNIZ şunların HEPSİ doğruysa gösterilir, en küçük kuşkuda eski uyarı kalır:
 *   · sunucu bu STOP'un her yanıtında «yazılıyor» dedi (`kartYaziliyor`) ve durdurma ANINDA çalışan bir şey olmadığını bildirdi
 *     (yazma penceresi bobinler durmadan açılmaz, mandal STOP'tan önce kurulur: metindeki iki söz bunlara dayanır),
 *   · canlı bağlantı açık ve ŞU ANKİ kart durumu `guncelleniyor` (`yarim_kaldi` / `basarisiz` / bilinmiyor değil).
 * Yalnız METNİ seçer: gönderim, yineleme, teyit ve mandal burada değişmez.
 */
import type { performEmergencyStop } from "@/services/emergencyStop";
import { liveState } from "@/services/liveState";
import { kritikMetin } from "@/i18n/critical";

type StopResult = Awaited<ReturnType<typeof performEmergencyStop>>;

/** ACİL DURDUR yanıtı geldiği anda çağrılır (canlı durum o an okunur). */
export function estopWarning({ kartReddetti, kartYaziliyor, calisiyordu }: StopResult): { baslik: string; govde: string } {
  // TD3: kart STOP'u reddetti → eylem: gücü kes / USB'yi çıkar.
  if (kartReddetti) return { baslik: kritikMetin("guvenlik.acilDurdur.kartRedBaslik"), govde: kritikMetin("guvenlik.acilDurdur.kartRedGovde") };
  const live = liveState();
  const updating = kartYaziliyor === true && calisiyordu === false && live?.connected === true && live.snapshot.kartGuncelleme?.durum === "guncelleniyor";
  return {
    baslik: kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"),
    govde: updating ? kritikMetin("guvenlik.acilDurdur.kartYaziliyorGovde") : kritikMetin("guvenlik.acilDurdur.teyitsizGovde"),
  };
}
