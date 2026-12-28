// Author: mertaygn, cglrgrkn
/**
 * SHP-23 V3 / V5 — «ÖRNEK» kartı (Y709): ACİL DURDUR kilidi ve teyitsiz durdurma tanıtımda SAHTELENMEZ (gerçek durum her zaman gerçek
 * karttan okunur); yapay zekâ sonucu da uydurulmaz. Öğretici ürünün AYNI metinlerini bu kartta, «ÖRNEK» etiketiyle gösterir; kart dokunulamaz
 * ve alarm duyurmaz.
 */
import { StyleSheet, Text, View } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { kritikMetin, useKritikDil } from "@/i18n/critical";
import { colors, radius, spacing, typography } from "@/theme/tokens";

export type OrnekTuru = "mandal" | "teyitsiz" | "agriYok" | "yuzYok";

function ornek(t: TFunction, tur: OrnekTuru): { baslik: string; govde: string; renk: string; cekince?: string } {
  switch (tur) {
    case "mandal":
      return { baslik: t("guvenlik.mandal.baslik"), govde: t("guvenlik.mandal.onceSifirla"), renk: colors.danger };
    case "teyitsiz":
      return { baslik: kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), govde: kritikMetin("guvenlik.acilDurdur.teyitsizGovde"), renk: colors.danger };
    case "agriYok":
      return {
        baslik: t("ai.fgs.agriYok.baslik", { s: 1 }), govde: t("ai.fgs.agriYok.metin"), renk: colors.success,
        cekince: t("ai.ortak.noktaGorunurluguUyarisi"), // DA-39: ürün puanın altında bunu da yazar
      };
    case "yuzYok":
      return { baslik: t("ai.fgs.yuzYok.baslik"), govde: t("ai.fgs.yuzYok.metin"), renk: colors.warning };
  }
}

export function ExampleAlert({ tur }: { tur: OrnekTuru }) {
  const { t } = useTranslation();
  useKritikDil();
  const o = ornek(t, tur);
  return (
    <View style={[styles.kart, { borderColor: o.renk }]} pointerEvents="none" testID={`ogretici-ornek-${tur}`}>
      <Text style={styles.etiket}>{t("ogretici.ornek.etiket")}</Text>
      <Text style={[styles.baslik, { color: o.renk }]}>{o.baslik}</Text>
      <Text style={styles.govde}>{o.govde}</Text>
      {o.cekince ? <Text style={styles.cekince}>{o.cekince}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  kart: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed" },
  etiket: { alignSelf: "flex-start", color: colors.text, fontSize: typography.body, fontWeight: "800" },
  baslik: { fontSize: typography.body, fontWeight: "800" },
  govde: { color: colors.text, fontSize: typography.body, lineHeight: 22 },
  cekince: { color: colors.textMuted, fontSize: typography.small },
});
