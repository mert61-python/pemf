// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — Ayarlar → "Dijital ikize canlı kamera görüntüsü" anahtarı. VARSAYILAN KAPALI; cihaz başına
 * (`services/ikizKameraAyari`). Açıkken ve Simülasyon sekmesi görünürken kabin kamerasının canlı görüntüsü dijital ikize aktarılır (kayıt
 * yok; AI Pro kamerayı kullanırken öncelik AI Pro'da). Kart YALNIZ dijital ikiz paketi kuruluyken görünür (paketsiz üründe anlamsız anahtar
 * yok — Simülasyon sekmesi orada DEMA'dır).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import { serviceConfig } from "@/services/config";
import { ikizPaketiVarMi } from "@/services/ikizKoprusu";
import { ikizKameraAyarinaAbone, ikizKameraAyariOku, ikizKameraAyariYaz } from "@/services/ikizKameraAyari";
import { colors, rf, rs, spacing } from "@/theme/tokens";

export function IkizKamerasiKarti() {
  const { t } = useTranslation();
  const [paket, setPaket] = useState(false);
  const [acik, setAcik] = useState<boolean | null>(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    let canli = true;
    const taban = serviceConfig.apiBaseUrl.replace(/\/api\/?$/, "").replace(/\/$/, "");
    void ikizPaketiVarMi(taban).then((v) => {
      if (canli) setPaket(v);
    });
    void ikizKameraAyariOku().then((v) => {
      if (canli) setAcik(v);
    });
    const birak = ikizKameraAyarinaAbone(setAcik);
    return () => {
      canli = false;
      birak();
    };
  }, []);

  if (!paket) return null;

  const degistir = async (deger: boolean) => {
    setHata(!(await ikizKameraAyariYaz(deger)));
  };

  return (
    <Card style={styles.kart}>
      <View style={styles.satir}>
        <Text style={styles.baslik}>{t("ayarlar.ikizKamerasi.baslik")}</Text>
        <Switch
          value={acik === true}
          disabled={acik === null}
          onValueChange={(v) => void degistir(v)}
          accessibilityLabel={t("ayarlar.ikizKamerasi.anahtar")}
          testID="ikiz-kamerasi-anahtar"
        />
      </View>
      <Text style={styles.aciklama}>{t("ayarlar.ikizKamerasi.aciklama")}</Text>
      {hata && (
        <Text style={styles.hata} testID="ikiz-kamerasi-hata">
          {t("ayarlar.ikizKamerasi.hata")}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  kart: { gap: rs(8), marginTop: spacing.md },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  baslik: { flex: 1, color: colors.text, fontSize: rf(15), fontWeight: "700" },
  aciklama: { color: colors.textMuted, fontSize: rf(12) },
  hata: { color: colors.warning, fontSize: rf(12), fontWeight: "700" },
});
