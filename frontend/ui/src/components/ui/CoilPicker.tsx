// Author: mertaygn, cglrgrkn
/**
 * CoilPicker — bobin seçme kutuları (tasarım s. 5). Seçili: sarı kenar + sarı zemin; bağlı değil: kesik kenar, yine de seçilebilir.
 * Hangi bobinin çizileceğini `gorunurBobinler` söyler (tek kaynak): çalışan bobin bağlantısı kopsa da ekrandan silinmez.
 * Kutular arasında 8 birim boşluk vardır ve basma alanı kutudan TAŞMAZ: aralığa basınca komşu bobin seçilmez.
 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import { gorunurBobinler, type GorunurlukGirdisi } from "@/services/bobinGorunurlugu";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface CoilPickerProps {
  /** Canlı bobin listesi, süzülmeden. */
  coils: readonly GorunurlukGirdisi[];
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  /** Ekran okuyucu adı: "Bobin 3, seçili, bağlı". */
  labelFor: (id: number) => string;
  testID?: string;
}

export function CoilPicker({ coils, selected, onToggle, labelFor, testID }: CoilPickerProps) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.boxes} testID={testID}>
      {gorunurBobinler(coils).map(({ id, connected }) => (
        <Pressable
          key={id}
          style={[s.box, !connected && s.boxMissing, selected.has(id) && s.boxSelected]}
          onPress={() => onToggle(id)}
          accessibilityRole="button"
          accessibilityState={{ selected: selected.has(id) }}
          accessibilityLabel={labelFor(id)}
          testID={testID ? `${testID}-${id}` : undefined}
        >
          <Text style={[s.number, !connected && !selected.has(id) && s.numberMissing]}>{id}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    boxes: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    box: {
      width: d.control.main,
      minHeight: d.control.min + d.space.xs,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
    },
    boxMissing: { borderStyle: "dashed" },
    boxSelected: { borderWidth: 2, borderColor: colors.accent, backgroundColor: colors.accentSoft },
    number: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    numberMissing: { color: colors.textTertiary },
  });
