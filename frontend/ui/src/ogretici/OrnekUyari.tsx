// Author: mertaygn, cglrgrkn
/**
 * SHP-23 V3 / V5 — «ÖRNEK» kartı (Y709): ACİL DURDUR kilidi ve teyitsiz durdurma tanıtımda SAHTELENMEZ (gerçek durum her zaman gerçek
 * karttan okunur); yapay zekâ sonucu da uydurulmaz. Öğretici ürünün AYNI metinlerini bu kartta, «ÖRNEK» etiketiyle gösterir; kart dokunulamaz
 * ve alarm duyurmaz.
 */
import { StyleSheet, Text, View } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { kritikMetin, useKritikDil } from "@/i18n/kritik";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type OrnekTuru = "mandal" | "teyitsiz" | "agriYok" | "yuzYok";

function ornek(t: TFunction, tur: OrnekTuru): { baslik: string; govde: string; renk: string; cekince?: string } {
  switch (tur) {
    case "mandal":
      return { baslik: t("guvenlik.mandal.baslik"), govde: t("guvenlik.mandal.onceSifirla"), renk: colors.dangerText };
    case "teyitsiz":
      return { baslik: kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), govde: kritikMetin("guvenlik.acilDurdur.teyitsizGovde"), renk: colors.dangerText };
    case "agriYok":
      return {
        baslik: t("ai.fgs.agriYok.baslik", { s: 1 }), govde: t("ai.fgs.agriYok.metin"), renk: colors.good,
        cekince: t("ai.ortak.noktaGorunurluguUyarisi"), // DA-39: ürün puanın altında bunu da yazar
      };
    case "yuzYok":
      return { baslik: t("ai.fgs.yuzYok.baslik"), govde: t("ai.fgs.yuzYok.metin"), renk: colors.warn };
  }
}

export function OrnekUyari({ tur }: { tur: OrnekTuru }) {
  const { t } = useTranslation();
  useKritikDil();
  const s = useDesignStyles(createStyles);
  const o = ornek(t, tur);
  return (
    <View style={[s.card, { borderColor: o.renk }]} pointerEvents="none" testID={`ogretici-ornek-${tur}`}>
      <Text style={s.tag}>{t("ogretici.ornek.etiket")}</Text>
      <Text style={[s.title, { color: o.renk }]}>{o.baslik}</Text>
      <Text style={s.text}>{o.govde}</Text>
      {o.cekince ? <Text style={s.caveat}>{o.cekince}</Text> : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    card: { gap: d.space.xs, padding: d.space.md, borderRadius: radius.control, borderWidth: 1, borderStyle: "dashed", backgroundColor: colors.surface },
    tag: { alignSelf: "flex-start", color: colors.text, fontSize: d.type.body, fontWeight: "700" },
    title: { fontSize: d.type.body, fontWeight: "700" },
    text: { color: colors.text, fontSize: d.type.body },
    caveat: { color: colors.textSecondary, fontSize: d.type.small },
  });
