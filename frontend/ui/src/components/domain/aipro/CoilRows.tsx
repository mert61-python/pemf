// Author: mertaygn, cglrgrkn
/** Bobin satırları: durum · duty · faz. Süren seansta canlı durum, biten seansta o seansta sürülen değerler. */
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ondalikMetni } from "@/i18n/lang";
import { gorunurBobinler } from "@/services/coilVisibility";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** `suruldu: false` = kart sürmedi (plan değeri parantezde; alan yoksa eski sunucu) · `planDisi` = operatör AI Pro sürerken durdurdu · `run` = süren
 *  seansta kartın bildirdiği durum (`liveCoils`; doğrulanamıyorsa "unknown"), biten seansta yoktur. */
export type AiProCoil = { id: number; freq: number; duty: number; phase: number; suruldu?: boolean; planDisi?: boolean; run?: "running" | "stopped" | "unknown" };

/** 50 → "50", 18.1 → "18,1" (etkin dilin ondalık işareti). */
const enCokBirBasamak = (v: number): string => ondalikMetni(v, Number.isInteger(v) ? 0 : 1);

export function CoilRows({ coils }: { coils: AiProCoil[] }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const large = useWindowDimensions().fontScale > 1.3; // büyük yazıda dört sütun yan yana sığmaz: sayılar alt satıra iner
  return (
    <View testID="ai-pro-bobin-satirlari">
      {gorunurBobinler(coils).map((coil, i) => {
        const refused = coil.run !== "running" && coil.run !== "unknown" && (coil.planDisi || coil.suruldu === false);
        const valueless = refused || coil.run === "stopped" || coil.run === "unknown";
        const status = coil.run === "running"
          ? t("ai.pro.tablo.calisiyor")
          : coil.run === "unknown"
            ? "—"
            : coil.planDisi
              ? t("ai.pro.tablo.planDisi")
              : coil.suruldu === false
                ? coil.duty > 0
                  ? t("ai.pro.tablo.surulmediPlan", { duty: coil.duty })
                  : t("ai.pro.tablo.surulmedi")
                : coil.run === "stopped"
                  ? t("ai.pro.tablo.duruyor")
                  : "";
        return (
          <View key={coil.id} style={[s.row, large && s.rowLarge, i > 0 && s.divided]}>
            <Text style={s.name}>{t("ai.pro.tablo.satir", { id: coil.id })}</Text>
            <Text style={[s.status, large && s.statusLarge, coil.run === "running" && s.running, refused && s.idle]}>{status}</Text>
            <Text style={s.value}>{valueless ? "—" : t("ai.ortak.yuzde", { deger: enCokBirBasamak(coil.duty) })}</Text>
            <Text style={[s.value, s.phase]}>{valueless ? "—" : `${enCokBirBasamak(coil.phase)}°`}</Text>
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.sm, minHeight: d.control.min - d.space.xs, paddingVertical: d.space.xs },
    rowLarge: { flexWrap: "wrap", justifyContent: "flex-end" },
    divided: { borderTopWidth: 1, borderTopColor: colors.line },
    name: { flexBasis: "24%", color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    status: { flex: 1, color: colors.textSecondary, fontSize: d.type.small },
    statusLarge: { flexBasis: "60%" },
    running: { color: colors.accent },
    idle: { color: colors.warn },
    // İki sayı sütunu da kendi içinde sağa yaslı: ondalıklı değer komşusunu itmez.
    value: { minWidth: d.space.xxl + d.space.lg, color: colors.text, fontSize: d.type.body, fontWeight: "500", textAlign: "right", fontVariant: ["tabular-nums"] },
    phase: { minWidth: d.space.xxl + d.space.xl, color: colors.textSecondary },
  });
