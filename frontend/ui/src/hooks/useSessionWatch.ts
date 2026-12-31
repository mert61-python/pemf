// Author: mertaygn, cglrgrkn
/**
 * DA-30 (BLD-12, sahip kararı Y771) — seans sürerken telefon kilitliyken de haber gelsin: Android ön plan hizmetini NE ZAMAN başlatıp
 * bitireceğinin kuralı (`modules/session-watch`). Ayar isteğe bağlı, varsayılan KAPALI; seans yokken hizmet ÇALIŞMAZ (pil).
 *  - Android hizmeti yalnız uygulama ÖNDEYKEN başlatmaya izin verir → seans başlarken uygulama açık olmalı (ayarın metni söyler). Reddedilirse
 *    uygulama yeniden öne gelince denenir. Bildirim izni yoksa başlatılmaz: haber zaten gösterilemez.
 *  - Seans bitince hemen durmaz: "seans bitti" haberi canlı durumla aynı anda gelir, `END_GRACE_MS` boyunca beklenir.
 *  - Bağlantı kopup seansın bittiği hiç öğrenilemezse planlanan bitiş + `MARGIN_SEC` sonra biter. AI Pro duraklayınca bitiş ileri kayar (BG60) →
 *    süre her durup yeniden işlediğinde baştan kurulur; yoksa uzun duraklamadan sonra hizmet seans sürerken biterdi.
 * GEÇ GELEN VERİ: ayar, profil, izin ve seans durumu sonradan gelir → kural her değişimde yeniden değerlendirilir.
 */
import { useEffect, useRef, useState } from "react";
import type { Ceviri } from "@/services/deviceNotice";
import { onSessionWatchChange, startSessionWatch, stopSessionWatch } from "../../modules/session-watch";

export const END_GRACE_MS = 45_000;
export const MARGIN_SEC = 30 * 60;
/** Planlanan bitiş bilinmiyorsa: ürünün en uzun seansı (`_AI_PRO_MAX_DURATION_MIN`). */
export const UNKNOWN_REMAINING_SEC = 120 * 60;

export interface SessionWatchInput {
  /** Ayar açık ve bu profil seans haberi alıyor. */
  enabled: boolean;
  /** Son gerçek veride seans sürüyor mu. */
  sessionRunning: boolean;
  /** Planlanan bitişe kalan süre (sn); bilinmiyorsa `null`. */
  remainingSec: number | null;
  /** Seansın süresi şu an işliyor mu (AI Pro duraklarken false). */
  clockRunning: boolean;
  inForeground: boolean;
  /** Telefonun bildirim izni verilmiş mi. */
  canNotify: () => Promise<boolean>;
  t: Ceviri;
}

/** Takılı kök sayısı: Android ekranı yeniden kurunca eski kök yenisinden SONRA sökülür; yeninin sürdürdüğü hizmeti kapatmaz. */
let mounted = 0;

/** Hizmet şu an GERÇEKTEN çalışıyor mu. */
export function useSessionWatch(g: SessionWatchInput): boolean {
  const ref = useRef(g);
  ref.current = g;
  const [active, setActive] = useState(false);
  const expired = useRef(false);
  const shownTitle = useRef<string | null>(null);
  const { enabled, sessionRunning, clockRunning, inForeground } = g;
  const title = g.t("bildirim.izleme.baslik"); // kayıtlı dil açılışta geç gelir → dil değişince süren hizmetin bildirimi yeniden yazılır

  useEffect(() => onSessionWatchChange(setActive), []);

  useEffect(() => {
    expired.current = false;
    if (!enabled) {
      stopSessionWatch();
      return undefined;
    }
    const id = sessionRunning
      ? setTimeout(() => {
          expired.current = true;
          stopSessionWatch();
        }, ((ref.current.remainingSec ?? UNKNOWN_REMAINING_SEC) + MARGIN_SEC) * 1000)
      : setTimeout(stopSessionWatch, END_GRACE_MS);
    return () => clearTimeout(id);
  }, [enabled, sessionRunning, clockRunning]);

  useEffect(() => {
    if (!enabled || !sessionRunning || !inForeground || expired.current || (active && shownTitle.current === title)) return undefined;
    let valid = true;
    void (async () => {
      if (!(await ref.current.canNotify()) || !valid) return;
      const { t } = ref.current;
      shownTitle.current = title;
      await startSessionWatch({ title, text: t("bildirim.izleme.metin"), channelName: t("bildirim.izleme.kanal") });
    })();
    return () => {
      valid = false;
    };
  }, [enabled, sessionRunning, inForeground, active, title]);

  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      if (mounted === 0) stopSessionWatch();
    };
  }, []);
  return active;
}
