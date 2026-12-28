// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / BLD-K (D:G6a) — Ayarlar › Bildirimler kartı: hangi kanalın telefona düşeceği (Güvenlik · Seans · Bilgi) + BLD-5
 * "seansın bitmesine 2 dk kala" (seçimli, varsayılan AÇIK). Güvenlik kapatılabilir ama kart UYARIR (K-5 kritik metin). Uygulama içindeki zil
 * hep tüm bildirimleri gösterir. SettingsScreen "Bildirimler" bölümünde çizilir (yalnız bildirim gösterebilen Android uygulamasında).
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { InfoLine } from "@/components/ui/InfoLine";
import { List } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { SettingRow } from "@/components/ui/SettingRow";
import { Toggle } from "@/components/ui/Toggle";
import { useDesignStyles } from "@/hooks/useDesign";
import { bildirimSatirlari, VARSAYILAN_TERCIHLER, type BildirimTercihleri } from "@/services/cihazBildirimi";
import { tercihleriOku, tercihleriYaz } from "@/services/bildirimTercihleri";
import type { Design } from "@/theme/design";
import { sessionWatchSupported } from "../../../modules/session-watch";

/** `mod`: etkin profil. Bildirim almayan profilde (ev sahibi) `SettingsScreen` bölümü hiç çizmez (Y731 b). */
export function BildirimlerKarti({ mod }: { mod: string | null | undefined }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const satirlar = bildirimSatirlari(mod).filter((k) => k !== "arkaPlan" || sessionWatchSupported());
  const [tercih, setTercih] = useState<BildirimTercihleri | null>(null);
  // DA-30: "telefon bağlantısı" haberi yalnız seans izleme hizmeti açıkken gelir → Seans satırı ve sınır cümlesi ayarla birlikte değişir.
  const izlenir = tercih?.arkaPlan === true && satirlar.includes("arkaPlan");
  const etiket = (k: keyof BildirimTercihleri): string => (k === "seans" && izlenir ? t("bildirim.ayar.seansBaglantili") : t(`bildirim.ayar.${k}`));

  useEffect(() => {
    let canli = true;
    void tercihleriOku().then((tr) => {
      if (canli) setTercih(tr);
    });
    return () => {
      canli = false;
    };
  }, []);

  const degistir = (k: keyof BildirimTercihleri, v: boolean) => {
    const yeni = { ...(tercih ?? VARSAYILAN_TERCIHLER), [k]: v };
    setTercih(yeni);
    void tercihleriYaz(yeni);
  };

  return (
    <>
      <Panel title={t("bildirim.ayar.baslik")} testID="bildirim-tercihleri">
        <List>
          {satirlar.map((k) => (
            <View key={k} style={s.row}>
              <SettingRow title={etiket(k)} text={k === "arkaPlan" ? t("bildirim.ayar.arkaPlanAciklama") : undefined}>
                <Toggle value={tercih?.[k] === true} disabled={tercih === null || (k === "ikiDakika" && tercih.seans === false)} onChange={(v) => degistir(k, v)}
                  label={etiket(k)} testID={`bildirim-tercih-${k}`} />
              </SettingRow>
            </View>
          ))}
        </List>
        {tercih?.guvenlik === false ? <Notice tone="warn" live="assertive" text={t("bildirim.ayar.guvenlikKapaliUyari")} testID="bildirim-guvenlik-kapali-uyari" /> : null}
      </Panel>
      <InfoLine text={t("bildirim.ayar.aciklama")} />
      {/* INC-D-81 (3) (Y731): telefon kilitliyken / uygulama arkadayken bağlantı kapanır → haber gelmeyebilir; söz koşulsuz verilmez. */}
      <InfoLine text={izlenir ? t("bildirim.sinirIzlenirken") : t("bildirim.sinir")} testID="bildirim-sinir" />
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { paddingVertical: d.space.sm },
  });
