// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — bildirim İZİN kartı: izin İLK seansta, NEDENİ SÖYLENEREK istenir (Y554). Kart yalnız BİLEŞEN — ControlScreen'e
 * G6b bağlar (istem 136: G6a'da ekranlara BAĞLANMAZ). Sistem penceresi YALNIZ kullanıcı "İzin ver"e basınca açılır; açılışta
 * kendiliğinden sorulmaz. Desteklenmeyen platformda (web / iOS) hiçbir şey çizmez. İzin verilmişse kart kendini gizler.
 * INC-D-56 (VG-2): izin telefonun ayarlarından değişebilir → uygulama her öne geldiğinde yeniden okunur.
 */
import { useEffect, useState } from "react";
import { Linking, StyleSheet, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";
import { expoBildirimModulu, izinDurumu, izinIste, type ExpoBildirimModulu, type IzinDurumu } from "@/services/bildirimKoprusu";
import { colors, rf, rs, spacing } from "@/theme/tokens";

export function BildirimIzinKarti({
  mod = expoBildirimModulu(),
  onSonuc,
}: {
  mod?: ExpoBildirimModulu | null;
  onSonuc?: (durum: IzinDurumu) => void;
}) {
  const { t } = useTranslation();
  const [durum, setDurum] = useState<IzinDurumu | null>(null);
  const onPlanda = useSayfaGorunur();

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
      <Text style={styles.metin}>{t("bildirim.izin.neden")}</Text>
      {durum === "reddedildi" ? (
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
