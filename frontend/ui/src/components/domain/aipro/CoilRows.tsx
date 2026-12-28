// Author: mertaygn, cglrgrkn
/** Bobin satırları: durum · duty · faz. Süren seansta canlı durum, biten seansta o seansta sürülen değerler. */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { gorunurBobinler } from "@/services/bobinGorunurlugu";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** `suruldu: false` = kart sürmedi (plan değeri parantezde; alan yoksa eski sunucu) · `planDisi` = operatör AI Pro sürerken durdurdu. */
export type AiProCoil = { id: number; freq: number; duty: number; phase: number; suruldu?: boolean; planDisi?: boolean };

export function CoilRows({ coils, live }: { coils: AiProCoil[]; live: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  return (
    <View testID="ai-pro-bobin-satirlari">
      {gorunurBobinler(coils).map((coil, i) => {
        const idle = coil.planDisi || coil.suruldu === false;
        const status = coil.planDisi
          ? t("ai.pro.tablo.planDisi")
          : coil.suruldu === false
            ? coil.duty > 0
              ? t("ai.pro.tablo.surulmediPlan", { duty: coil.duty })
              : t("ai.pro.tablo.surulmedi")
            : live && coil.duty > 0
              ? t("ai.pro.tablo.calisiyor")
              : "";
        return (
          <View key={coil.id} style={[s.row, i > 0 && s.divided]}>
            <Text style={s.name}>{t("ai.pro.tablo.satir", { id: coil.id })}</Text>
            <Text style={[s.status, live && !idle && s.running, idle && s.idle]}>{status}</Text>
            <Text style={s.value}>{idle ? "—" : t("ai.ortak.yuzde", { deger: coil.duty })}</Text>
            <Text style={s.value}>{idle ? "—" : `${coil.phase}°`}</Text>
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.sm, minHeight: d.control.min - d.space.xs, paddingVertical: d.space.xs },
    divided: { borderTopWidth: 1, borderTopColor: colors.line },
    name: { flexBasis: "24%", color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    status: { flex: 1, color: colors.textSecondary, fontSize: d.type.small },
    running: { color: colors.good },
    idle: { color: colors.warn },
    value: { minWidth: d.space.xxl + d.space.md, color: colors.text, fontSize: d.type.body, fontWeight: "500", textAlign: "right" },
  });
