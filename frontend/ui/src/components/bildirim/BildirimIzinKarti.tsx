// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — bildirim İZİN kartı: izin NEDENİ SÖYLENEREK istenir (Y554). Seans ekranında ACİL DURDUR'un altında, Ayarlar ›
 * Bildirimler'de en üstte. Sistem penceresi YALNIZ kullanıcı "İzin ver"e basınca açılır; açılışta
 * kendiliğinden sorulmaz. Desteklenmeyen platformda (web / iOS) hiçbir şey çizmez. İzin verilmişse kart kendini gizler.
 *
 * ⚠️ HASTA GÜVENLİĞİ — INC-D-81 (1) (Y731 · Y221): "İzin ver" telefonun kendi penceresini, "Ayarları aç" telefonun ayarlarını açar; ikisi de
 * uygulamanın ACİL DURDUR'unu ÖRTER ve uygulama onları kapatamaz. Bobinler sürülürken / durumları bilinmezken düğme ÇİZİLMEZ: Seans
 * ekranında kart hiç yok (izin ilk seanstan ÖNCE ya da seans BİTİNCE istenir), Ayarlar'da düğmenin yerinde nedeni yazar. Bobinlerin durduğu
 * BİLİNMELİ: bağlantı ya da ilk gerçek veri gelmeden iki ekranda da düğme yok (DA-24, INC-D-83 DG-2 / GUV-1); Seans ekranında kart (STM)
 * bağlı değilken de çizilmez (DA-25, TD-1). Tanıtımda (örnek seans) iki ekranda da çizilmez.
 * DA-26 (K-d67 / K-d74): izin KALICI reddedildiyse Seans ekranında kart durmaz (düğmesi zaten yalnız telefonun ayarlarına götürür);
 * durum ve yol yalnız Ayarlar › Bildirimler'de yazar.
 * INC-D-56 (VG-2): izin telefonun ayarlarından değişebilir → uygulama her öne geldiğinde yeniden okunur.
 */
import { useEffect, useState } from "react";
import { Linking, StyleSheet, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useLiveData } from "@/context/LiveDataContext";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";
import { useDonanimSuruluyorYaDaBelirsiz } from "@/hooks/useSurusteKapananPencere";
import { expoBildirimModulu, izinDurumu, izinIste, type ExpoBildirimModulu, type IzinDurumu } from "@/services/bildirimKoprusu";
import { colors, rf, rs, spacing } from "@/theme/tokens";

export function BildirimIzinKarti({
  mod = expoBildirimModulu(),
  onSonuc,
  seansEkrani = false,
  evSahibi = false,
}: {
  mod?: ExpoBildirimModulu | null;
  /** Seans ekranındaki kopya: sürüşte (ya da bobinlerin durduğu bilinmezken) kart hiç çizilmez; Ayarlar'daki kopya nedenini yazar. */
  seansEkrani?: boolean;
  /** DA-31 (R4a-22 MET-3): ev sahibine yalnız "analiz hazır" haberi gider → seans / bobin anlatan veteriner metni çizilmez. */
  evSahibi?: boolean;
  onSonuc?: (durum: IzinDurumu) => void;
}) {
  const { t } = useTranslation();
  const [durum, setDurum] = useState<IzinDurumu | null>(null);
  const onPlanda = useSayfaGorunur();
  const { tanitimAcik, wsConnected, haveRealData, snapshot } = useLiveData();
  const suruste = useDonanimSuruluyorYaDaBelirsiz();

  useEffect(() => {
    if (!onPlanda) return undefined;
    let canli = true;
    void izinDurumu(mod).then((d) => {
      if (canli) setDurum(d);
    });
    return () => {
      canli = false;
    };
  }, [mod, onPlanda]);

  if (durum === null || durum === "desteklenmiyor" || durum === "verildi") return null;
  if (tanitimAcik) return null;
  const canli = wsConnected && haveRealData;
  if (seansEkrani && (durum === "reddedildi" || suruste || !canli || snapshot.stm !== "online")) return null;

  const iste = async () => {
    const d = await izinIste(mod);
    setDurum(d);
    onSonuc?.(d);
  };

  return (
    <Card style={styles.kart}>
      <Text style={styles.baslik} accessibilityRole="header">
        {t("bildirim.izin.baslik")}
      </Text>
      <Text style={styles.metin}>{evSahibi ? t("bildirim.izin.nedenEvSahibi") : t("bildirim.izin.neden")}</Text>
      {/* INC-D-81 (3): haberin sınırı. Ayarlar'da aynı cümle hemen alttaki `BildirimlerKarti`nda — iki kez yazılmaz. */}
      {seansEkrani ? <Text style={styles.metin}>{t("bildirim.sinir")}</Text> : null}
      {suruste ? (
        <Text style={styles.uyari} testID="bildirim-izin-suruste">
          {evSahibi ? t("bildirim.izin.surusteEvSahibi") : t("bildirim.izin.suruste")}
        </Text>
      ) : !canli ? (
        <Text style={styles.uyari} testID="bildirim-izin-baglanti-yok">
          {evSahibi ? t("bildirim.izin.baglantiYokEvSahibi") : t("bildirim.izin.baglantiYok")}
        </Text>
      ) : durum === "reddedildi" ? (
        <>
          <Text style={styles.uyari} testID="bildirim-izin-reddedildi">
            {t("bildirim.izin.reddedildi")}
          </Text>
          <Button variant="secondary" label={t("ai.izin.ayarlariAc")} onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        </>
      ) : (
        <Button label={t("bildirim.izin.dugme")} onPress={() => void iste()} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  kart: { gap: rs(8), marginTop: spacing.md },
  baslik: { color: colors.text, fontSize: rf(15), fontWeight: "700" },
  metin: { color: colors.textMuted, fontSize: rf(13) },
  uyari: { color: colors.warning, fontSize: rf(13), fontWeight: "700" },
});
