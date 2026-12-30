// Author: mertaygn, cglrgrkn
/** Hazırlığın hangi adımda olduğu: kamera · kabin konumu · örnek. Biten satır işaretli, sürenin halkası kesik, engellenenin uyarısı var. */
import { StyleSheet, Text, View } from "react-native";
import { Check, CircleDashed, TriangleAlert } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export type CheckState = "done" | "pending" | "blocked";

export interface PreparationCheck {
  key: string;
  label: string;
  state: CheckState;
}

/** Kapının örneğe (plaka, fantom) ait neden kodu mu; öteki nedenler ve kodu bilinmeyen neden kabin konumunundur. */
export const isSubjectAlert = (code: string): boolean => /^(kuyu_araligi_sapti|fantom_.+|kor_bolge_.+)$/.test(code);

/** Kabin kalibrasyonu yok / bozuk / başka kameranın: konum bu hazırlıkta hiç ölçülemez, tek söylenecek neden budur (2.4.5 #42). */
export const isCalibrationBlock = (code?: string): boolean => /^kalibrasyon_/.test(code ?? "");

export function PreparationChecks({ items, testID }: { items: PreparationCheck[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const size = s.icon.width;
  return (
    <View style={s.list} testID={testID} accessibilityLiveRegion="polite">
      {items.map(({ key, label, state }) => (
        <View key={key} style={s.row} testID={testID ? `${testID}-${key}-${state}` : undefined}>
          {state === "done" ? (
            <Check color={colors.good} size={size} strokeWidth={2.5} />
          ) : state === "blocked" ? (
            <TriangleAlert color={colors.warn} size={size} />
          ) : (
            <CircleDashed color={colors.textTertiary} size={size} />
          )}
          <Text style={[s.label, state === "pending" && s.pending, state === "blocked" && s.blocked]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    list: { gap: d.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    icon: { width: d.control.icon },
    label: { flexShrink: 1, color: colors.text, fontSize: d.type.body },
    pending: { color: colors.textSecondary },
    blocked: { color: colors.warn },
  });
