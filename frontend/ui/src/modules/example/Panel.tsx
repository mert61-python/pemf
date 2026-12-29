// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) B3 / B4 — ÖRNEK MODÜL PANELİ (şablon): yalnız modül araç takımını (`useModul`) ve ortak arayüz parçalarını kullanır.
 * Sahte kartı sürer: frekans / duty / süre → Uygula · Başlat · Durdur. Sınırlar sunucuda (`modul.json`) ve kartta zorlanır.
 * ACİL DURDUR panelde DEĞİL — Kontrol sekmesindeki büyük düğme her zaman görünür ve modüllere de gider.
 */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import { useModul } from "@/modules/tool";
import { modulHataMetni } from "@/services/modules";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

const ALANLAR: { ad: "frekans_hz" | "duty_yuzde" | "sure_dk"; varsayilan: string }[] = [
  { ad: "frekans_hz", varsayilan: "100" },
  { ad: "duty_yuzde", varsayilan: "25" },
  { ad: "sure_dk", varsayilan: "10" },
];

export default function OrnekPanel() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const m = useModul();
  const [deger, setDeger] = useState<Record<string, string>>(Object.fromEntries(ALANLAR.map((a) => [a.ad, a.varsayilan])));
  const etiket = (ad: string) =>
    ad === "frekans_hz" ? t("kontrol.modul.ornek.frekans") : ad === "duty_yuzde" ? t("kontrol.modul.ornek.duty") : t("kontrol.modul.ornek.sure");
  const bobin = m.durum?.bobin === true;
  return (
    <View style={s.kutu} testID="modul-ornek-panel">
      <Text style={s.baslik}>{t("kontrol.modul.ornek.baslik")}</Text>
      <View style={s.satir}>
        {ALANLAR.map((a) => (
          <View key={a.ad} style={s.alan}>
            <TextField
              label={etiket(a.ad)}
              value={deger[a.ad]}
              onChangeText={(v) => setDeger((d) => ({ ...d, [a.ad]: v }))}
              keyboardType="numeric"
              testID={`modul-ornek-${a.ad}`}
            />
          </View>
        ))}
      </View>
      <View style={s.satir}>
        <Button
          variant="secondary"
          label={t("kontrol.modul.ornek.uygula")}
          disabled={m.mesgul}
          onPress={() => void m.uygula(Object.fromEntries(ALANLAR.map((a) => [a.ad, Number(deger[a.ad])])))}
          testID="modul-ornek-uygula"
        />
        <Button label={t("kontrol.panel.baslat")} disabled={m.mesgul} onPress={() => void m.baslat()} testID="modul-ornek-baslat" />
        {/* `urgent`: istek sürerken de basılır, art arda basış yutulmaz. */}
        <Button variant="dangerOutline" urgent label={t("kontrol.panel.durdur")} onPress={() => void m.durdur()} testID="modul-ornek-durdur" />
      </View>
      <Text style={s.durum} testID="modul-ornek-durum">
        {m.durum === null ? t("kontrol.modul.ornek.durumYok") : bobin ? t("kontrol.modul.ornek.bobinAcik") : t("kontrol.modul.ornek.bobinKapali")}
      </Text>
      {m.hata && (
        <Text style={s.hata} testID="modul-ornek-hata">
          {modulHataMetni(t, m.hata)}
        </Text>
      )}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kutu: { gap: d.space.md },
    baslik: { color: colors.text, fontSize: d.type.section, fontWeight: "600" },
    satir: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    alan: { flexGrow: 1, minWidth: d.control.main * 3 },
    durum: { color: colors.text, fontSize: d.type.body },
    hata: { color: colors.warn, fontSize: d.type.body, fontWeight: "600" },
  });
