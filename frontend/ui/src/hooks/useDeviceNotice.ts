// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — cihaz bildirimi ABONELİĞİ: WS `cihaz_bildirimi` (LiveDataContext `cihazBildirimiDinle`) → saf karar
 * (`bildirimKarari`: profil · tercih · ön plan · hasta adı çıkarma) → yerel bildirim (`bildirimGoster`). Telefonun KENDİ olayları da
 * aynı süzgeçten geçer: BLD-9 bağlantı (`useConnectionNotice`) ve BLD-11 yeni sürüm (`useNewVersionNotice`).
 *
 * TAKILDIĞI YER (INC-D-76 (1), D:G6b): `LiveDataProvider` içinde `DeviceNoticeSource` — uygulamanın en dışı; ekran, profil ya da hesap
 * değişince SÖKÜLMEZ. Canlı veri bu yüzden bağlamdan değil argümandan gelir (içe aktarma döngüsü olmaz); profil, telefonun cihaza
 * bildirdiği etkin profildir (`X-PEMF-Profil`) ve her haberde YENİDEN okunur — profil sonradan seçilir, menüden yerinde değişir.
 * Web'de / iOS'ta köprü `null` → hiçbir şey göstermez (zil aynen).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LiveDataContextValue } from "@/context/LiveDataContext";
import { usePageVisible } from "@/hooks/usePageVisible";
import { useConnectionNotice } from "@/hooks/useConnectionNotice";
import { useSessionWatch } from "@/hooks/useSessionWatch";
import { useNewVersionNotice } from "@/hooks/useNewVersionNotice";
import { authHeaders, PROFIL_BASLIGI } from "@/services/apiClient";
import { bildirimKarari, cihazBildirimiAlirMi, VARSAYILAN_TERCIHLER, type BildirimTercihleri, type Ceviri, type CihazBildirimi } from "@/services/deviceNotice";
import { bildirimGoster, bildirimKaldir, expoBildirimModulu, izinDurumu, kanallariKur, type ExpoBildirimModulu } from "@/services/noticeBridge";
import { gecenSn } from "@/services/twinBridge";
import { tercihDinle, tercihleriOku } from "@/services/noticePrefs";
import { sessionWatchSupported } from "../../modules/session-watch";

export type CanliBildirimKaynagi = Pick<LiveDataContextValue, "cihazBildirimiDinle" | "snapshot" | "gercekSnapshot" | "wsConnected" | "donanimBelirsiz">;

/** Telefonun cihaza bildirdiği etkin profil (`UserModeProvider` eşzamanlı yazar); seçilmemişse / oturum kapalıysa `null` → haber YOK. */
const etkinProfil = (): string | null => authHeaders()[PROFIL_BASLIGI] ?? null;

export function useDeviceNotice(canli: CanliBildirimKaynagi, mod: ExpoBildirimModulu | null = expoBildirimModulu()): void {
  const { cihazBildirimiDinle, snapshot, gercekSnapshot, wsConnected, donanimBelirsiz } = canli;
  // Tanıtım kipinde `snapshot` örnek veridir: gizlenecek ad ve seans durumu GERÇEK karttan okunur.
  const gercek = gercekSnapshot ?? snapshot;
  const { t: ceviriT, i18n } = useTranslation();
  // Anahtar dinamik (`bildirim.kanal.<kanal>`) → katalog tipinden bağımsız dar imza.
  const t: Ceviri = (anahtar, secenek) => String(ceviriT(anahtar as never, secenek as never));
  const onPlanda = usePageVisible();
  const tercihRef = useRef<BildirimTercihleri>({ ...VARSAYILAN_TERCIHLER });
  const [arkaPlan, setArkaPlan] = useState(VARSAYILAN_TERCIHLER.arkaPlan);
  // Seansın hastası seçili hastadan başka olabilir; bitiş bildirimi seans kapandıktan sonra gelir → son seansın adı tutulur.
  const seansAdi = useRef("");
  seansAdi.current = gercek.activeTreatment?.hastaAdi || seansAdi.current;
  const baglamRef = useRef({ onPlanda, t, dil: i18n.language, gizliAdlar: [] as (string | undefined)[] });
  baglamRef.current = { onPlanda, t, dil: i18n.language, gizliAdlar: [gercek.patient?.name, gercek.patient?.owner, seansAdi.current] };

  useEffect(() => {
    let canli = true;
    const uygula = (tr: BildirimTercihleri) => {
      tercihRef.current = tr;
      setArkaPlan(tr.arkaPlan);
    };
    void tercihleriOku().then((tr) => {
      if (canli) uygula(tr);
    });
    const birak = tercihDinle(uygula);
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

  const gonder = useCallback(async (b: CihazBildirimi, gecikmeSn?: number): Promise<boolean> => {
    const c = baglamRef.current;
    const karar = mod && bildirimKarari(b, {
      mod: etkinProfil(),
      tercih: tercihRef.current,
      onPlanda: c.onPlanda,
      dil: c.dil,
      t: c.t,
      gizliAdlar: c.gizliAdlar,
    });
    return karar ? bildirimGoster(karar, mod, gecikmeSn) : false;
  }, [mod]);

  useEffect(() => {
    if (!mod || !cihazBildirimiDinle) return undefined;
    return cihazBildirimiDinle((b: CihazBildirimi) => void gonder(b));
  }, [mod, cihazBildirimiDinle, gonder]);

  const seans = gercek.activeTreatment;
  const seansSuruyor = seans?.isActive === true;
  // DA-27 (INC-D-82 GUV-2): sunucu `elapsedSec`i yalnız alan ölçümü değişince yeniler → sensörsüz seansta donar; gelişten bu yana geçen eklenir.
  const kalanSn = seansSuruyor && seans.durationSec > 0 ? seans.durationSec - (gecenSn(seans, Date.now() / 1000) ?? 0) : null;
  const izleniyor = useSessionWatch({
    enabled: arkaPlan && mod !== null && sessionWatchSupported() && cihazBildirimiAlirMi(etkinProfil()),
    sessionRunning: seansSuruyor, remainingSec: kalanSn, clockRunning: !seansSuruyor || seans.sureIsliyor !== false, inForeground: onPlanda, t,
    canNotify: async () => (await izinDurumu(mod)) === "verildi",
  });
  useConnectionNotice({ acik: izleniyor, bagli: wsConnected, seansSuruyor, onPlanda, t, gonder, kalanSn, kaldir: (kimlik) => bildirimKaldir(kimlik, mod) });
  useNewVersionNotice({
    onPlanda, t, gonder,
    mesgul: seansSuruyor || donanimBelirsiz === true || (gercek.coils ?? []).some((c) => c.running),
    istenir: mod !== null && tercihRef.current.bilgi && cihazBildirimiAlirMi(etkinProfil()),
  });
}
