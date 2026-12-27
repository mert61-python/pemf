// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / BLD-K (D:G6a) — Ayarlar › Bildirimler kartı: hangi kanalın telefona düşeceği (Güvenlik · Seans · Bilgi) + BLD-5
 * "seansa 2 dk kala" (seçimli, varsayılan AÇIK). Güvenlik kapatılabilir ama kart UYARIR (K-5 kritik metin). Uygulama içindeki zil
 * hep tüm bildirimleri gösterir. SettingsScreen "Bildirimler" bölümünde çizilir (yalnız bildirim gösterebilen Android uygulamasında).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { bildirimSatirlari, VARSAYILAN_TERCIHLER, type BildirimTercihleri } from "@/services/cihazBildirimi";
import { tercihleriOku, tercihleriYaz } from "@/services/bildirimTercihleri";
import { colors, rf, rs, spacing, touch } from "@/theme/tokens";
import { sessionWatchSupported } from "../../../modules/session-watch";

/** `mod`: etkin profil — yalnız o profilin alabileceği bildirimlerin satırları çizilir (X-G6a-3). */
export function BildirimlerKarti({ mod }: { mod: string | null | undefined }) {
  const { t } = useTranslation();
  const satirlar = bildirimSatirlari(mod).filter((k) => k !== "arkaPlan" || sessionWatchSupported());
  const [tercih, setTercih] = useState<BildirimTercihleri | null>(null);
  // DA-30: "telefon bağlantısı" haberi yalnız seans izleme hizmeti açıkken gelir → Seans satırı ve sınır cümlesi ayarla birlikte değişir.
  const izlenir = tercih?.arkaPlan === true && satirlar.includes("arkaPlan");
  const evSahibi = !satirlar.includes("seans"); // yalnız "analiz hazır" haberi alır → seans anlatan metin çizilmez (DA-31)
  const etiket = (k: keyof BildirimTercihleri): string => {
    if (k === "bilgi" && evSahibi) return t("bildirim.ayar.bilgiEvSahibi");
    return k === "seans" && izlenir ? t("bildirim.ayar.seansBaglantili") : t(`bildirim.ayar.${k}`);
  };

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
    <Card style={styles.kart}>
      <Text style={styles.baslik} accessibilityRole="header">
        {t("bildirim.ayar.baslik")}
      </Text>
      <Text style={styles.aciklama}>{t("bildirim.ayar.aciklama")}</Text>
      {/* INC-D-81 (3) (Y731): telefon kilitliyken / uygulama arkadayken bağlantı kapanır → haber gelmeyebilir; söz koşulsuz verilmez. */}
      <Text style={styles.sinir} testID="bildirim-sinir">{evSahibi ? t("bildirim.sinirEvSahibi") : izlenir ? t("bildirim.sinirIzlenirken") : t("bildirim.sinir")}</Text>
      {satirlar.map((k) => (
        <View key={k} style={styles.satir}>
          <View style={styles.yazi}>
            <Text style={styles.etiket}>{etiket(k)}</Text>
            {k === "arkaPlan" ? <Text style={styles.aciklama}>{t("bildirim.ayar.arkaPlanAciklama")}</Text> : null}
          </View>
          <Switch
            value={tercih?.[k] === true}
            disabled={tercih === null || (k === "ikiDakika" && tercih.seans === false)}
            onValueChange={(v) => degistir(k, v)}
            accessibilityLabel={etiket(k)}
            testID={`bildirim-tercih-${k}`}
          />
        </View>
      ))}
      {tercih?.guvenlik === false && satirlar.includes("guvenlik") && (
        <Text style={styles.uyari} testID="bildirim-guvenlik-kapali-uyari" accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {t("bildirim.ayar.guvenlikKapaliUyari")}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  kart: { gap: rs(8), marginTop: spacing.md },
  baslik: { color: colors.text, fontSize: rf(15), fontWeight: "700" },
  aciklama: { color: colors.textMuted, fontSize: rf(12) },
  sinir: { color: colors.text, fontSize: rf(13) },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: touch.min },
  yazi: { flex: 1, gap: rs(2) },
  etiket: { color: colors.text, fontSize: rf(14) },
  uyari: { color: colors.warning, fontSize: rf(13), fontWeight: "700" },
});
