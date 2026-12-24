// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — cihaz bildirimi ABONELİĞİ: WS `cihaz_bildirimi` (LiveDataContext `cihazBildirimiDinle`) → saf karar
 * (`bildirimKarari`: profil · tercih · ön plan · hasta adı çıkarma) → yerel bildirim (`bildirimGoster`). Kanallar bir kez kurulur.
 *
 * ⚠️ BAĞLAMA YOK (istem 136 D:G6a): bu kanca hiçbir ekrana / PemfApp'e TAKILMAZ — G6b (izin kartı Kontrol'e, Bildirimler Ayarlar'a)
 * ya da ilk açılış sırasının TEK yeri A:G8.1 bağlar ([KOORDİNATÖR]). `UserModeProvider` altında çağrılmalı (profil okunur).
 * Web'de / iOS'ta köprü `null` → hiçbir şey göstermez (zil aynen).
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode } from "@/context/UserModeContext";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";
import { bildirimKarari, VARSAYILAN_TERCIHLER, type BildirimTercihleri, type Ceviri, type CihazBildirimi } from "@/services/cihazBildirimi";
import { bildirimGoster, expoBildirimModulu, kanallariKur, type ExpoBildirimModulu } from "@/services/bildirimKoprusu";
import { tercihDinle, tercihleriOku } from "@/services/bildirimTercihleri";

export function useCihazBildirimi(mod: ExpoBildirimModulu | null = expoBildirimModulu()): void {
  const { cihazBildirimiDinle, snapshot } = useLiveData();
  const { userMode } = useUserMode();
  const { t: ceviriT, i18n } = useTranslation();
  // Anahtar dinamik (`bildirim.kanal.<kanal>`) → katalog tipinden bağımsız dar imza.
  const t: Ceviri = (anahtar, secenek) => String(ceviriT(anahtar as never, secenek as never));
  const onPlanda = useSayfaGorunur();
  const tercihRef = useRef<BildirimTercihleri>({ ...VARSAYILAN_TERCIHLER });
  const baglamRef = useRef({ userMode, onPlanda, t, dil: i18n.language, ad: snapshot.patient?.name, sahip: snapshot.patient?.owner });
  baglamRef.current = { userMode, onPlanda, t, dil: i18n.language, ad: snapshot.patient?.name, sahip: snapshot.patient?.owner };

  useEffect(() => {
    let canli = true;
    void tercihleriOku().then((tr) => {
      if (canli) tercihRef.current = tr;
    });
    const birak = tercihDinle((tr) => {
      tercihRef.current = tr;
    });
    return () => {
      canli = false;
      birak();
    };
  }, []);

  // INC-D-53 (PLT-4): kayıtlı dil açılışta GEÇ gelir ve Ayarlar'dan değişebilir → kanal adları (telefonun bildirim ayarlarında görünür)
  // dil her değiştiğinde yeniden yazılır; aynı kimlikli kanal yalnız adını günceller.
  useEffect(() => {
    if (mod) void kanallariKur(baglamRef.current.t, mod);
  }, [mod, i18n.language]);

  useEffect(() => {
    if (!mod || !cihazBildirimiDinle) return undefined;
    return cihazBildirimiDinle((b: CihazBildirimi) => {
      const c = baglamRef.current;
      const karar = bildirimKarari(b, {
        mod: c.userMode,
        tercih: tercihRef.current,
        onPlanda: c.onPlanda,
        dil: c.dil,
        t: c.t,
        gizliAdlar: [c.ad, c.sahip],
      });
      if (karar) void bildirimGoster(karar, mod);
    });
  }, [mod, cihazBildirimiDinle]);
}
