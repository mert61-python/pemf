// Author: mertaygn, cglrgrkn
/**
 * SHP-23 V3 — «ÖRNEK» uyarı kartı (Y709): ACİL DURDUR kilidi ve teyitsiz durdurma tanıtımda SAHTELENMEZ (gerçek durum her zaman gerçek
 * karttan okunur). Öğretici aynı güvenlik metinlerini bu kartta, «ÖRNEK» etiketiyle gösterir; kart dokunulamaz ve alarm duyurmaz.
 */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { kritikMetin, useKritikDil } from "@/i18n/kritik";
import { colors, radius, spacing, typography } from "@/theme/tokens";

export function OrnekUyari({ tur }: { tur: "mandal" | "teyitsiz" }) {
  const { t } = useTranslation();
  useKritikDil();
  const mandal = tur === "mandal";
  return (
    <View style={styles.kart} pointerEvents="none" testID={`ogretici-ornek-${tur}`}>
      <Text style={styles.etiket}>{t("ogretici.ornek.etiket")}</Text>
      <Text style={styles.baslik}>{mandal ? t("guvenlik.mandal.baslik") : kritikMetin("guvenlik.acilDurdur.teyitsizBaslik")}</Text>
      <Text style={styles.govde}>{mandal ? t("guvenlik.mandal.onceSifirla") : kritikMetin("guvenlik.acilDurdur.teyitsizGovde")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  kart: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: colors.danger },
  etiket: { alignSelf: "flex-start", color: colors.textSubtle, fontSize: typography.small, fontWeight: "800" },
  baslik: { color: colors.danger, fontSize: typography.body, fontWeight: "800" },
  govde: { color: colors.text, fontSize: typography.body, lineHeight: 22 },
});
