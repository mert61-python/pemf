// Author: mertaygn, cglrgrkn
/** Kedim'in üç sorusu, hayvan seçiliyken (tasarım s. 111, telefon s. 153): geniş ekranda soru cümlesi, telefonda simge + tek sözcük. */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Lock, type LucideIcon } from "lucide-react-native";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface QuestionItem<K extends string> {
  key: K;
  label: string;
  /** Telefonda yazan kısa ad; ekran okuyucu yine soruyu okur. */
  shortLabel: string;
  icon: LucideIcon;
  /** Bu hesapta kapalı: gri + kilit simgesi. Soru yine açılır; eski sonuçlar ve kapalı olma nedeni içindedir. */
  locked?: LockedItem | null;
  testID?: string;
}

/** Soru cümlesinin en uzun sözcüğünün simgesiyle sığdığı kart eni; altında (dar bilgisayar penceresi) telefondaki kısa hâl çizilir. */
const CARD_MIN = 180;

/** `label`: üç sorunun ortak adı ("Pamuk nasıl?"), ekran okuyucu için. */
export function QuestionCards<K extends string>({ items, value, onChange, label, testID }: { items: QuestionItem<K>[]; value: K; onChange: (key: K) => void; label: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const { contentWidth } = useResponsive();
  const compact = phone || contentWidth < CARD_MIN * items.length;
  return (
    <View style={compact ? s.bar : s.row} accessibilityRole="tablist" accessibilityLabel={label} testID={testID}>
      {items.map(({ key, label: question, shortLabel, icon, locked, testID: id }) => {
        const selected = key === value;
        const Icon = locked ? Lock : icon;
        return (
          <Pressable
            key={key}
            style={compact ? [s.tab, selected && s.tabSelected] : [s.card, selected && s.cardSelected]}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={locked ? locked.named(question) : question}
            accessibilityHint={locked?.text}
            testID={id}
          >
            <Icon color={locked ? colors.textTertiary : selected ? colors.accent : colors.textSecondary} size={compact ? s.tabIcon.width : s.icon.width} />
            <Text style={[compact ? s.tabText : s.cardText, locked && s.lockedText]}>{compact ? shortLabel : question}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", gap: d.layout.gap },
    card: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.md,
      minHeight: d.control.row,
      paddingVertical: d.space.md,
      paddingHorizontal: d.layout.pad,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    cardSelected: { borderColor: colors.accent, backgroundColor: colors.surfaceSelected },
    icon: { width: d.type.section + 6 },
    cardText: { flex: 1, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    bar: { flexDirection: "row", gap: d.space.xs, padding: d.space.xs, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minHeight: d.control.main, padding: d.space.xs, borderRadius: radius.control },
    tabSelected: { backgroundColor: colors.surfaceSelected },
    tabIcon: { width: d.control.icon + 2 },
    tabText: { color: colors.text, fontSize: d.type.body, fontWeight: "500", textAlign: "center" },
    lockedText: { color: colors.textSecondary },
  });
