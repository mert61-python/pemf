// Author: mertaygn, cglrgrkn
/**
 * KAYAN ACİL DURDUR NEDEN GEREKLİ — tek kaynak (INC-A-61 (2), Y708 / Y709; Y221 / A-59 "ACİL DURDUR her zaman görünür").
 *
 * GlobalEmergencyStop (çubuk), gözlem notu penceresi (`useGozlemNotuGosterilebilir` — çubuğu örtmesin) ve tanıtım kipi (`useTanitimEngeli` —
 * çubuk gerekirken sahte kart gösterilmesin) aynı nedenleri okur. Eskiden her biri kendi listesini taşıyordu: tanıtımın listesinde geliştirici
 * modülü ve TEYİTSİZ durdurma yoktu. Çapraz kapılar: `INCA39` (pencere) + `tanitimEngeli.INCA61.capraz` (tanıtım), ikisi de GERÇEK çubuğu çizer.
 *
 * ⚠️ GÜVENLİK LİMİTİ DEĞİLDİR: STOP yolunu hiçbir koşulda kapılamaz (Ö.4-Y8) — yalnız "durdurma görünür olmalı mı" sorusunun yanıtı.
 */
import { useSyncExternalStore } from "react";
import type { DashboardSnapshot } from "@/types/domain";

export type AcilDurdurNedeni = "suruyor" | "belirsiz" | "teyitsiz" | "modul";

/** D1.E04 + Y227: son durdurma TEYİTSİZ ve durdurma anında bobin / seans vardı (ya da bilinmiyor — alan yoksa eski backend). */
export function estopTeyitsizMi(s: Partial<DashboardSnapshot>): boolean {
  return s.estopTeyit?.teyitli === false && s.estopTeyit?.calisiyordu !== false;
}

export interface NedenGirdileri {
  /** `useStmBelirsiz` / uygulama boyu `donanimBelirsiz` (A-59: belirsiz = çalışıyor). */
  belirsiz: boolean;
  /** `useModulSuruyor()` — geliştirici modülü sürüşü canlı anlık görüntüde YOK. */
  modulSuruyor: boolean;
  /** `useYerelTeyitsiz()` — bu istemcideki basış doğrulanamadı (backend iletisi gelmese de). */
  yerelTeyitsiz: boolean;
}

/** Çubuğun görünme nedeni; `null` = gerekli değil. */
export function acilDurdurNedeni(s: Partial<DashboardSnapshot>, g: NedenGirdileri): AcilDurdurNedeni | null {
  if ((s.coils ?? []).some((c) => c?.running) || s.activeTreatment?.isActive === true) return "suruyor";
  if (g.modulSuruyor) return "modul";
  if (g.belirsiz) return "belirsiz";
  return estopTeyitsizMi(s) || g.yerelTeyitsiz ? "teyitsiz" : null;
}

/* YEREL TEYİTSİZLİK: çubuğun kendi basışı doğrulanamadıysa bayrak o çubuktadır (`useState`). Öteki okuyanlar için burada duyurulur. */
const teyitsizCubuklar = new Set<object>();
const izleyenler = new Set<() => void>();

/** Çubuk kendi teyitsizliğini duyurur (`cubuk` = o çubuğa özgü nesne; sökülünce `false`). */
export function yerelTeyitsizDuyur(cubuk: object, teyitsiz: boolean): void {
  if (teyitsizCubuklar.has(cubuk) === teyitsiz) return;
  if (teyitsiz) teyitsizCubuklar.add(cubuk);
  else teyitsizCubuklar.delete(cubuk);
  izleyenler.forEach((f) => f());
}

const abone = (f: () => void) => {
  izleyenler.add(f);
  return () => {
    izleyenler.delete(f);
  };
};
const oku = () => teyitsizCubuklar.size > 0;

/** Bu istemcide doğrulanamamış bir durdurma basışı var mı? */
export function useYerelTeyitsiz(): boolean {
  return useSyncExternalStore(abone, oku, oku);
}
