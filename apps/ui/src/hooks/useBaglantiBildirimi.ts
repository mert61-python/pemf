// Author: mertaygn, cglrgrkn
/**
 * BLD-9 (Y567 · SHP-22, D:G6a2) — seans sürerken TELEFON cihazla bağlantısını kaybetti / geri kazandı. Kaynak telefonun kendisidir (sunucu
 * bilemez): canlı bağlantı kopmadan önce seans sürüyorduysa ve bağlantı 30 sn dönmezse bir kez haber verilir. Dönünce AYNI bildirim
 * "yeniden bağlandı"ya döner; uygulama öndeyse kaldırılır (ekran zaten doğruyu gösterir). 30 sn'den kısa kopmalar sessizdir (sel yok).
 *
 * Android uygulamayı uyutunca zamanlayıcı da uyur: uyanınca geç çalışan zamanlayıcı "30 sn koptu" DEMEZ, eşiği yeniden sayar.
 */
import { useEffect, useRef } from "react";
import type { CihazBildirimi, Ceviri } from "@/services/cihazBildirimi";

export const KOPMA_ESIGI_MS = 30_000;
/** Zamanlayıcı bundan geç çalışırsa uygulama uyumuştur → süre ölçülmüş sayılmaz. */
export const UYKU_PAYI_MS = 5_000;
export const BAGLANTI_KIMLIGI = "yerel-baglanti";

export interface BaglantiBildirimiGirdisi {
  bagli: boolean;
  /** Son gerçek veride seans sürüyor mu (kopukken son bilinen değer). */
  seansSuruyor: boolean;
  onPlanda: boolean;
  t: Ceviri;
  /** Bildirimi süzgeçlerden geçirip gösterir; gerçekten gösterildiyse `true`. */
  gonder: (b: CihazBildirimi) => Promise<boolean>;
  kaldir: (kimlik: string) => void;
}

export function useBaglantiBildirimi(g: BaglantiBildirimiGirdisi): void {
  const ref = useRef(g);
  ref.current = g;
  const seansRef = useRef(false);
  const bildirildi = useRef(false);
  if (g.bagli) seansRef.current = g.seansSuruyor;

  useEffect(() => {
    const ileti = (anahtar: string): CihazBildirimi => {
      const metin = ref.current.t(anahtar);
      return { kimlik: BAGLANTI_KIMLIGI, tur: "BLD-9", kanal: "seans", mesajlar: { tr: metin, en: metin } };
    };
    if (g.bagli) {
      if (bildirildi.current) {
        bildirildi.current = false;
        if (ref.current.onPlanda) ref.current.kaldir(BAGLANTI_KIMLIGI);
        else void ref.current.gonder(ileti("bildirim.baglanti.dondu"));
      }
      return undefined;
    }
    if (!seansRef.current || bildirildi.current) return undefined;
    let sayac: ReturnType<typeof setTimeout>;
    const kur = () => {
      const bas = Date.now();
      sayac = setTimeout(() => {
        if (Date.now() - bas > KOPMA_ESIGI_MS + UYKU_PAYI_MS) return kur();
        void ref.current.gonder(ileti("bildirim.baglanti.koptu")).then((gosterildi) => {
          if (!ref.current.bagli) bildirildi.current = gosterildi;
          else if (gosterildi) ref.current.kaldir(BAGLANTI_KIMLIGI); // gösterilirken bağlantı döndü: eski haber kalmasın
        });
      }, KOPMA_ESIGI_MS);
    };
    kur();
    return () => clearTimeout(sayac);
  }, [g.bagli]);
}
