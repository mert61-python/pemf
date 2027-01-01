// Author: mertaygn, cglrgrkn
/**
 * BG14 (INC-E-47 DG-1'in ekrandaki kolu) — seans bitince / durdurulunca hangi ekranda olunursa olsun kısa ileti: "Seans tamamlandı" ya da
 * "Seans durduruldu". Önce tek belirti seans kartının kaybolmasıydı; sayfanın altındaki kullanıcı fark etmiyordu.
 *  - Kaynak GERÇEK canlı durum (elle, hazır ayar, AI Pro, başka cihazdan durdurma — hepsi). Tanıtımın örnek seansı sayılmaz.
 *  - "Bitti" yalnız bobinlerin durduğu BİLİNİRKEN denir: ACİL DURDUR'un gerektiği hiçbir durumda (teyitsiz, belirsiz, süren bobin, mandal)
 *    gösterilmez — kural gözlem notuyla ortak (`useGozlemNotuGosterilebilir`). `/session/stop` 409'u canlı durumda görünmez, sunucunun
 *    Güvenlik haberiyle gelir (BLD-1): `SETTLE_MS` onu bekler, haber gelirse ileti susar (nedenini zil ve uyarı penceresi söyler).
 *  - GEÇ GELEN VERİ: koşul sonradan sağlanırsa `WINDOW_MS` içinde gösterilir; eski bitiş dakikalar sonra haber olmaz.
 *  - YENİ-C3: ACİL DURDUR kilidiyle biten seans haber OLMAZ (nedenini bant söyler): bekleyen haber kilit kalkınca çıkıp «Kilit açıldı» onayının
 *    yerine geçiyordu. Kilit bitişten önce de sonra da görülebilir.
 *  - YENİ-C9: seans bağlantı kopukken bittiyse nasıl bittiği bilinmez (program kapanmış olabilir) → ileti yok. Yeniden bağlanınca seansın
 *    sürdüğü görülürse bitişi yine söylenir.
 *  - H4-2.4: ekranda hata iletisi varken bilgi iletisi çizilmez (`showToast` → false) → harcanmaz, hata kalkana dek beklenir.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/components/ui/ToastProvider";
import { useLiveData } from "@/context/LiveDataContext";
import { useGozlemNotuGosterilebilir } from "@/hooks/useObsNoteEdge";
import { inResearchProfile } from "@/services/activeProfile";
import { gecenSn } from "@/services/twinBridge";
import type { ActiveTreatment } from "@/types/domain";

export const SETTLE_MS = 1000;
export const WINDOW_MS = 15_000;
/** Hata iletisi en çok 20 sn ekranda kalır (`tostSuresi`); bitiş haberi onu bu süreye dek bekler. */
export const BLOCKED_WINDOW_MS = 30_000;
export const RETRY_MS = 500;
/** Sunucu ile telefon arasındaki küçük kayma: planlanan bitişe bu kadar kala biten seans "tamamlandı" sayılır. */
export const TOLERANCE_SEC = 5;

export function useSessionEndNotice(): void {
  const { snapshot, gercekSnapshot, wsConnected, gercekWsConnected, haveRealData, tanitimAcik, cihazBildirimiDinle } = useLiveData();
  const live = gercekSnapshot ?? snapshot;
  const safe = useGozlemNotuGosterilebilir(live);
  const { showToast } = useToast();
  const { t } = useTranslation();
  const session = live.activeTreatment;
  const running = session?.isActive === true;
  const connected = gercekWsConnected ?? wsConnected;
  const latched = live.estopMandali?.aktif === true;
  /** Süren seansın son haberi; `silent`: sürerken kilit görüldü. `lost`: o haberden sonra bağlantı koptu. */
  const last = useRef<{ session: ActiveTreatment; silent: boolean; lost: boolean } | null>(null);
  const safetyAt = useRef(-Infinity);
  const latchedAt = useRef(-Infinity);
  const [ended, setEnded] = useState<{ completed: boolean; at: number } | null>(null);

  useEffect(() => cihazBildirimiDinle?.((b) => {
    if (b.kanal !== "guvenlik") return;
    safetyAt.current = Date.now();
    setEnded(null);
  }), [cihazBildirimiDinle]);

  useEffect(() => {
    const prev = last.current;
    if (running) {
      // Sürerken `safe` yanlış: bekleyen ileti çıkmaz; bitince yenisi yazılır. Sunucunun her haberi yeni nesnedir.
      last.current = { session, silent: latched || prev?.silent === true, lost: !connected || (prev?.lost === true && prev.session === session) };
      return;
    }
    last.current = null;
    const now = Date.now();
    if (latched) latchedAt.current = now;
    if (!prev || latched || prev.silent || !connected || prev.lost || now - safetyAt.current < WINDOW_MS) return;
    const s = prev.session;
    setEnded({ completed: s.durationSec > 0 && (gecenSn(s, now / 1000) ?? 0) >= s.durationSec - TOLERANCE_SEC, at: now });
  }, [running, session, latched, connected]);

  const visible = safe && connected && haveRealData && !tanitimAcik;
  useEffect(() => {
    if (!ended || !visible || latchedAt.current >= ended.at) return undefined; // bitişten sonra kilit görüldü → haber düşer
    let limit = WINDOW_MS;
    const tryShow = () => {
      const text = inResearchProfile()
        ? ended.completed ? t("seans.bitis.tamamlandiArastirma") : t("seans.bitis.durdurulduArastirma")
        : ended.completed ? t("seans.bitis.tamamlandi") : t("seans.bitis.durduruldu");
      const blocked = Date.now() - ended.at <= limit && showToast(text, "success") === false;
      if (!blocked) return setEnded(null);
      limit = BLOCKED_WINDOW_MS;
      id = setTimeout(tryShow, RETRY_MS);
    };
    let id = setTimeout(tryShow, Math.max(0, ended.at + SETTLE_MS - Date.now()));
    return () => clearTimeout(id);
  }, [ended, visible, showToast, t]);
}
