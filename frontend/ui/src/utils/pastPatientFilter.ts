// Author: mertaygn, cglrgrkn
/**
 * UX-013 (Y562, R243 D:G5b-4b) — Seans Geçmişi'nin TEK KULLANIMLIK hasta süzgeci isteği.
 * =========================================================================================
 * KUSUR: Seans Geçmişi açılınca arama kutusuna son seçilen hastanın adı KENDİLİĞİNDEN yazılıyordu (`AppNav.selectedPatient` — Kontrol'de
 * seçilen hasta) → 13 seanstan 3'ü görünüyor, kullanıcı süzgeci fark etmiyordu. Artık: süzgeç YALNIZ bilerek istenince (hasta sayfasındaki
 * "Tüm seansları Geçmiş'te gör") ve GÖRÜNÜR çip olarak ("Hasta: Boncuk ✕"); menüden açılan Geçmiş süzgeçsiz.
 * İstek bellekte (kalıcı DEĞİL — "profil seçimi kalıcı değil" ilkesi) ve ekran AÇILINCA SİLİNİR (sonraki ziyaret süzgeçsiz). AppNavContext A'nın
 * dosyası → bu küçük modül (D:G5b-4b UX-013 "AppNavContext'e YAZMAZ").
 */
import type { SeansHastasi } from "@/utils/sessionPatient";

/** INC-D-69: süzgeç KİMLİK taşır (aynı adlı iki hayvan karışmaz) + hasta sayfasının KAPSAMI ("Tüm Klinik"te görülen seans Geçmiş'te kaybolmaz). */
export interface GecmisHastaSuzgeci extends SeansHastasi {
  kapsam: "mine" | "all";
}

let bekleyen: GecmisHastaSuzgeci | null = null;

/** Hasta sayfası Geçmiş'e geçmeden ÖNCE çağırır. Boş ad istek değildir. */
export function gecmisHastaSuzgeciIste(istek: GecmisHastaSuzgeci): void {
  const ad = istek.ad.trim();
  bekleyen = ad ? { ...istek, ad } : null;
}

/** Seans Geçmişi'nin ilk çizimi — YALNIZ okur. INC-D-73 (4): çizim sırasında silinirse React'in attığı / yinelediği ilk çizim isteği yutar,
 *  çip hiç görünmez (HistoryScreen'in açılış sekmesi isteğiyle aynı desen: başlatıcıda oku, etkide temizle). */
export function gecmisHastaSuzgeciOku(): GecmisHastaSuzgeci | null {
  return bekleyen;
}

/** Ekran gerçekten kurulunca (etki) istek silinir — tek kullanımlık. */
export function gecmisHastaSuzgeciTemizle(): void {
  bekleyen = null;
}
