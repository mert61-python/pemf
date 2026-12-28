// Author: mertaygn, cglrgrkn
/** AI Pro'nun adım çizgisi: Hedef › Hazırlık › Öneri › Seans. Geçilen adım işaretli, bulunulan adım halkalı. */
import { StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type AiProStep = 1 | 2 | 3 | 4;

export function AiProSteps({ current }: { current: AiProStep }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const names = [t("ai.pro.adim.hedef"), t("ai.pro.adim.hazirlik"), t("ai.pro.adim.oneri"), t("ai.pro.adim.seans")];
  return (
    <View
      style={s.bar}
      accessible
      accessibilityLabel={t("ai.pro.adim.etiket", { sira: current, toplam: names.length, ad: names[current - 1] })}
      testID="ai-pro-adimlar"
    >
      {names.map((name, i) => {
        const step = i + 1;
        const done = step < current;
        const active = step === current;
        return (
          <View key={name} style={[s.step, i > 0 && s.stretch]}>
            {i > 0 ? <View style={[s.line, step <= current && s.lineDone]} /> : null}
            <View style={[s.circle, done && s.circleDone, active && s.circleActive]}>
              {done ? <Check color={colors.good} size={s.icon.width} strokeWidth={2.5} /> : <Text style={[s.number, active && s.numberActive]}>{step}</Text>}
            </View>
            <Text style={[s.name, active && s.nameActive]}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", gap: d.space.sm, paddingVertical: d.space.xs },
    // Telefonda ad dairenin altında yazar; dört adım tek satıra sığar, hiçbir ad kesilmez.
    step: { flexDirection: d.phone ? "column" : "row", alignItems: "center", gap: d.phone ? d.space.xs : d.space.sm, flexShrink: 1 },
    stretch: { flexGrow: 1 },
    line: d.phone
      ? { position: "absolute", top: d.space.lg - 3, right: "50%", width: "100%", height: 1, marginRight: d.space.lg, backgroundColor: colors.line }
      : { flexGrow: 1, flexShrink: 1, minWidth: d.space.lg, height: 1, backgroundColor: colors.line },
    lineDone: { backgroundColor: colors.good },
    circle: {
      width: d.space.xl + d.space.xs,
      height: d.space.xl + d.space.xs,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.pill,
      backgroundColor: colors.background,
    },
    circleDone: { borderColor: colors.good, backgroundColor: colors.goodSoft },
    circleActive: { borderWidth: 2, borderColor: colors.accent },
    icon: { width: d.type.small + 3 },
    number: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "600" },
    numberActive: { color: colors.accent, fontWeight: "700" },
    name: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500", textAlign: "center" },
    nameActive: { color: colors.text, fontWeight: "600" },
  });
