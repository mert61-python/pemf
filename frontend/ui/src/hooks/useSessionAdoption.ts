// Author: mertaygn, cglrgrkn
/**
 * BAŞKA YERDE BAŞLAYAN SEANSI BENİMSEME — Ana Ekran + Kontrol ORTAK kural (Y212 · S-D67.11; DA-01 / INC-A-78 TD-G86-4).
 *
 *  1. Ekran boştayken canlı görüntüde seans YOK → VAR: seans başka istemcide / AI Pro'da başladı → kart benimser. Açılıştaki seans geçiş
 *     sayılmaz (`/session/active` okur); yerel başlatma / durdurma / ACİL DURDUR sürerken geçiş TÜKETİLİR (geç tik durdurulanı geri getirmez).
 *  2. DA-01: ekran bir seansı izlerken BAŞKA seans başladı ve ilkinin bittiği hiç görülmedi (telefon arkada / iki mutabakat arası — `isActive`
 *     düşmez). Ad canlı görüntüden hemen, seans no'su 2 sn'lik mutabakattan gelir; arada durdurulursa not yeni hayvanın adıyla ÖNCEKİNİN kaydına
 *     yazılıyordu. Yeni seans yeniden benimsenir → eski no hemen düşer. İşaretler: görüntü boşalıp yeniden doldu · hayvanın adı değişti ·
 *     sunucunun geçen süresi GERİ gitti (aynı adlı hayvan). Yanlış sezilse bile zararsız: no en çok 2 sn bilinmez, sunucu biten seansı kendi bulur.
 *     İstek uçuştayken karar BEKLER: durdurma başarılıysa düşer (`isActive` düşer), başarısızsa yeni seans benimsenir.
 */
import { useEffect, useRef } from "react";
import type { ActiveTreatment } from "@/types/domain";

export interface BenimsemeGirdisi {
  /** Canlı görüntüdeki ETKİN seans; yoksa null. */
  wsSeans: ActiveTreatment | null;
  /** Canlı görüntüdeki hayvan adı ("" = bilinmiyor). */
  hastaAdi: string;
  /** Bu ekrandan başlatılan seansın hayvanı — canlı ad ilk kez bununla gelirse aynı seanstır. */
  baslatilanAd?: string;
  isActive: boolean;
  /** `useSessionControl().seansNesli` — ekranın izlediği seans yenilendi. */
  seansNesli?: number;
  /** Başlatma / durdurma / ACİL DURDUR isteği uçuşta. */
  mesgul: boolean;
  benimse: (ws: ActiveTreatment) => void;
}

/** BG60: AI Pro duraklayınca sunucunun geçen süresi son sürüşe döner — en çok bir tur kadar geri gider; bu yeni seans DEĞİLDİR. */
export const PAUSE_STEP_BACK_SEC = 5;

export function useSessionAdoption({ wsSeans, hastaAdi, baslatilanAd = "", isActive, seansNesli, mesgul, benimse }: BenimsemeGirdisi): void {
  const vardiRef = useRef(wsSeans !== null);
  /** İzlenen seansın canlı görüntüde EN SON görülen hâli; null = bu seans henüz canlı görüntüde görülmedi. */
  const izlenenRef = useRef<{ ad: string; gecen: number } | null>(null);
  const nesilRef = useRef(seansNesli);
  const bekleyenRef = useRef(false);

  useEffect(() => {
    const gecis = wsSeans !== null && !vardiRef.current;
    vardiRef.current = wsSeans !== null;
    if (!isActive || nesilRef.current !== seansNesli) {
      nesilRef.current = seansNesli;
      izlenenRef.current = null;
      bekleyenRef.current = false;
    }
    if (wsSeans === null) return;
    if (!isActive) {
      if (gecis && !mesgul) benimse(wsSeans);
      return;
    }
    const izlenen = izlenenRef.current;
    const adDegisti = hastaAdi !== "" && hastaAdi !== (izlenen?.ad || baslatilanAd);
    const pay = wsSeans.sureIsliyor === false ? PAUSE_STEP_BACK_SEC : 0;
    if (izlenen && (gecis || adDegisti || wsSeans.elapsedSec < izlenen.gecen - pay)) bekleyenRef.current = true;
    izlenenRef.current = { ad: hastaAdi || izlenen?.ad || "", gecen: wsSeans.elapsedSec };
    if (bekleyenRef.current && !mesgul) benimse(wsSeans); // benimseme nesli artırır → karar yukarıda düşer
  }, [wsSeans, hastaAdi, baslatilanAd, isActive, seansNesli, mesgul, benimse]);
}
