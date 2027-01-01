// Author: mertaygn, cglrgrkn
/**
 * StepBar — adım çizgisi (tasarım s. 85–92): geçilen adım işaretli, bulunulan adım halkalı.
 *
 *   <StepBar names={["Hedef", "Hazırlık", "Öneri", "Seans"]} current={2} label="Adım 2 / 4: Hazırlık" testID="ai-pro-adimlar" />
 *
 * Ekran okuyucu tek cümle okur (`label`). Telefonda ad dairenin altındadır; dörtten çok adımda adlar sığmaz, yalnız daireler çizilir.
 * Büyütülmüş yazıda ad ve numara en çok 1,3 kat büyür: ad bölünmez, numara dairesinden taşmaz (tamamını ekran okuyucu okur).
 */
import { StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface StepBarProps {
  names: readonly string[];
  /** Bulunulan adım, 1'den. */
  current: number;
  /** Geçilmiş ama bitmemiş adımlar (1'den): tik almaz, numarası yazar. */
  unfinished?: readonly number[];
  label: string;
  /** Adımların kimliği bundan türer: `<testID>-2-now` (done / now / next / skipped). */
  testID: string;
}

const MAX_ZOOM = 1.3;

type StepState = "done" | "now" | "next" | "skipped";

export function StepBar({ names, current, unfinished = [], label, testID }: StepBarProps) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const showNames = !phone || names.length <= 4;
  return (
    <View style={s.bar} accessible accessibilityLabel={label} testID={testID}>
      {names.map((name, i) => {
        const step = i + 1;
        const done = step < current && !unfinished.includes(step);
        const active = step === current;
        const state: StepState = done ? "done" : active ? "now" : step < current ? "skipped" : "next";
        return (
          <View key={name} style={[s.step, (i > 0 || phone) && s.stretch]} testID={`${testID}-${step}-${state}`}>
            {i > 0 ? <View style={[s.line, step <= current && s.lineDone]} /> : null}
            <View style={[s.circle, done && s.circleDone, active && s.circleActive]}>
              {done ? <Check color={colors.good} size={s.icon.width} strokeWidth={2.5} /> : <Text maxFontSizeMultiplier={MAX_ZOOM} style={[s.number, active && s.numberActive]}>{step}</Text>}
            </View>
            {showNames ? <Text maxFontSizeMultiplier={MAX_ZOOM} style={[s.name, active && s.nameActive]}>{name}</Text> : null}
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
    // Telefonda adımlar eş genişliktedir: çizgi iki dairenin tam arasında kalır, daireye ve ekranın kenarına girmez.
    stretch: d.phone ? { flexGrow: 1, flexBasis: 0, minWidth: 0 } : { flexGrow: 1 },
    line: d.phone
      ? { position: "absolute", top: d.space.lg - 2, left: "-50%", right: "50%", height: 1, marginLeft: d.space.lg - d.space.sm, marginRight: d.space.lg, backgroundColor: colors.line }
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
