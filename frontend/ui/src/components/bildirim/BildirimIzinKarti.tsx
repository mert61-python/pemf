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
import { Bell, ExternalLink } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";
import { useDonanimSuruluyorYaDaBelirsiz } from "@/hooks/useSurusteKapananPencere";
import { expoBildirimModulu, izinDurumu, izinIste, type ExpoBildirimModulu, type IzinDurumu } from "@/services/bildirimKoprusu";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function BildirimIzinKarti({
  mod = expoBildirimModulu(),
  onSonuc,
  seansEkrani = false,
}: {
  mod?: ExpoBildirimModulu | null;
  /** Seans ekranındaki kopya: sürüşte (ya da bobinlerin durduğu bilinmezken) kart hiç çizilmez; Ayarlar'daki kopya nedenini yazar. */
  seansEkrani?: boolean;
  onSonuc?: (durum: IzinDurumu) => void;
}) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const [durum, setDurum] = useState<IzinDurumu | null>(null);
  const onPlanda = useSayfaGorunur();
  const { tanitimAcik, wsConnected, haveRealData, snapshot } = useLiveData();
  const suruste = useDonanimSuruluyorYaDaBelirsiz();

  useEffect(() => {
    if (!onPlanda) return undefined;
    let canli = true;
    void izinDurumu(mod).then((x) => {
      if (canli) setDurum(x);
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
    const sonuc = await izinIste(mod);
    setDurum(sonuc);
    onSonuc?.(sonuc);
  };

  const ayarlariAc = durum === "reddedildi" && canli && !suruste;
  return (
    <Panel title={t("bildirim.izin.baslik")} testID="bildirim-izin">
      <Text style={s.text}>{t("bildirim.izin.neden")}</Text>
      {/* INC-D-81 (3): haberin sınırı. Ayarlar'da aynı cümle hemen alttaki `BildirimlerKarti`nda — iki kez yazılmaz. */}
      {seansEkrani ? <Text style={s.text}>{t("bildirim.sinir")}</Text> : null}
      {suruste ? (
        <Notice tone="warn" text={t("bildirim.izin.suruste")} testID="bildirim-izin-suruste" />
      ) : !canli ? (
        <Notice tone="warn" text={t("bildirim.izin.baglantiYok")} testID="bildirim-izin-baglanti-yok" />
      ) : durum === "reddedildi" ? (
        <>
          <Notice tone="warn" text={t("bildirim.izin.reddedildi")} testID="bildirim-izin-reddedildi" />
          <Button variant="secondary" size="lg" block={d.phone} icon={<ExternalLink />} label={t("ai.izin.ayarlariAc")} onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        </>
      ) : (
        <Button size="lg" block={d.phone} icon={<Bell />} label={t("bildirim.izin.dugme")} onPress={() => void iste()} />
      )}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    text: { color: colors.text, fontSize: d.type.body },
  });
