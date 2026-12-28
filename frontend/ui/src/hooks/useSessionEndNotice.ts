// Author: mertaygn, cglrgrkn
/**
 * BG14 (INC-E-47 DG-1'in ekrandaki kolu) — seans bitince / durdurulunca hangi ekranda olunursa olsun kısa ileti: "Seans tamamlandı" ya da
 * "Seans durduruldu". Önce tek belirti seans kartının kaybolmasıydı; sayfanın altındaki kullanıcı fark etmiyordu.
 *  - Kaynak GERÇEK canlı durum (elle, hazır ayar, AI Pro, başka cihazdan durdurma — hepsi). Tanıtımın örnek seansı sayılmaz.
 *  - "Bitti" yalnız bobinlerin durduğu BİLİNİRKEN denir: ACİL DURDUR'un gerektiği hiçbir durumda (teyitsiz, belirsiz, süren bobin, mandal)
 *    gösterilmez — kural gözlem notuyla ortak (`useGozlemNotuGosterilebilir`). `/session/stop` 409'u canlı durumda görünmez, sunucunun
 *    Güvenlik haberiyle gelir (BLD-1): `SETTLE_MS` onu bekler, haber gelirse ileti susar (nedenini zil ve uyarı penceresi söyler).
 *  - GEÇ GELEN VERİ: koşul sonradan sağlanırsa `WINDOW_MS` içinde gösterilir; eski bitiş dakikalar sonra haber olmaz.
 *  - H4-2.4: ekranda hata iletisi varken bilgi iletisi çizilmez (`showToast` → false) → harcanmaz, hata kalkana dek beklenir.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/components/ui/ToastProvider";
import { useLiveData } from "@/context/LiveDataContext";
import { useGozlemNotuGosterilebilir } from "@/hooks/useGozlemNotuKenari";
import { gecenSn } from "@/services/ikizKoprusu";
import type { ActiveTreatment } from "@/types/domain";

export const SETTLE_MS = 1000;
export const WINDOW_MS = 15_000;
/** Hata iletisi en çok 20 sn ekranda kalır (`tostSuresi`); bitiş haberi onu bu süreye dek bekler. */
export const BLOCKED_WINDOW_MS = 30_000;
export const RETRY_MS = 500;
/** Sunucu ile telefon arasındaki küçük kayma: planlanan bitişe bu kadar kala biten seans "tamamlandı" sayılır. */
export const TOLERANCE_SEC = 5;

export function useSessionEndNotice(): void {
  const { snapshot, gercekSnapshot, wsConnected, haveRealData, tanitimAcik, cihazBildirimiDinle } = useLiveData();
  const live = gercekSnapshot ?? snapshot;
  const safe = useGozlemNotuGosterilebilir(live);
  const { showToast } = useToast();
  const { t } = useTranslation();
  const session = live.activeTreatment;
  const running = session?.isActive === true;
  const last = useRef<ActiveTreatment | null>(null);
  const safetyAt = useRef(-Infinity);
  const [ended, setEnded] = useState<{ completed: boolean; at: number } | null>(null);

  useEffect(() => cihazBildirimiDinle?.((b) => {
    if (b.kanal !== "guvenlik") return;
    safetyAt.current = Date.now();
    setEnded(null);
  }), [cihazBildirimiDinle]);

  useEffect(() => {
    if (running) {
      last.current = session; // sürerken `safe` yanlış: bekleyen ileti çıkmaz; bitince yenisi yazılır
      return;
    }
    const s = last.current;
    last.current = null;
    const now = Date.now();
    if (!s || now - safetyAt.current < WINDOW_MS) return;
    setEnded({ completed: s.durationSec > 0 && (gecenSn(s, now / 1000) ?? 0) >= s.durationSec - TOLERANCE_SEC, at: now });
  }, [running, session]);

  const visible = safe && wsConnected && haveRealData && !tanitimAcik;
  useEffect(() => {
    if (!ended || !visible) return undefined;
    let limit = WINDOW_MS;
    const tryShow = () => {
      const blocked = Date.now() - ended.at <= limit
        && showToast(ended.completed ? t("seans.bitis.tamamlandi") : t("seans.bitis.durduruldu"), "success") === false;
      if (!blocked) return setEnded(null);
      limit = BLOCKED_WINDOW_MS;
      id = setTimeout(tryShow, RETRY_MS);
    };
    let id = setTimeout(tryShow, Math.max(0, ended.at + SETTLE_MS - Date.now()));
    return () => clearTimeout(id);
  }, [ended, visible, showToast, t]);
}
