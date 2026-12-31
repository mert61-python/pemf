// Author: mertaygn, cglrgrkn
/** Analiz seçimi (tasarım s. 41, 95; telefon s. 141, 152): geniş ekranda kart ızgarası, telefonda tek panelde liste satırları. Ad hiçbir ende kesilmez. */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight, Lock, type LucideIcon } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import type { LockedItem } from "@/hooks/useLock";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";

export interface ModuleItem<K extends string> {
  id: K;
  label: string;
  desc: string;
  icon: LucideIcon;
  accessibilityLabel?: string;
  /** Kilitliyse kilide basınca ne olacağı. */
  lock?: { label: string; accessibilityLabel: string; onPress: () => void };
  /** Bu hesapta kapalı: gri + kilit simgesi. `opens` ise eski sonuçlar için yine açılır, değilse basınca nedeni söylenir. */
  locked?: LockedItem | null;
  opens?: boolean;
}

export function ModuleList<K extends string>({ items, columns, hint, onOpen, testID }: { items: ModuleItem<K>[]; columns: 1 | 3 | 4; hint: string; onOpen: (id: K) => void; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { phone, space } = useDesign();
  const { contentWidth } = useResponsive();
  const lockButton = (lock: ModuleItem<K>["lock"]) =>
    lock ? <Button variant="secondary" size="sm" label={lock.label} accessibilityLabel={lock.accessibilityLabel} icon={<Lock />} onPress={lock.onPress} /> : undefined;

  const press = ({ id, locked, opens }: ModuleItem<K>) => (locked && !opens ? locked.explain() : onOpen(id));
  const nameOf = ({ label, accessibilityLabel = label, locked }: ModuleItem<K>) => (locked ? locked.named(accessibilityLabel) : accessibilityLabel);

  if (phone) {
    return (
      <Panel flush testID={testID}>
        <List>
          {items.map((item) => (
            <ListRow
              key={item.id} title={item.label} subtitle={item.desc} icon={<item.icon />} chevron locked={!!item.locked} onPress={() => press(item)}
              accessibilityLabel={nameOf(item)} accessibilityHint={item.locked?.text} trailing={lockButton(item.lock)}
            />
          ))}
        </List>
      </Panel>
    );
  }
  // Sığan sütun sayısı: 1100 px'lik pencerede üç, dar pencerede iki. Kartların eni satırdaki sayıya göre değil sütuna göre belirlenir → son satır genişlemez.
  const perRow = Math.max(1, Math.min(columns, Math.floor((contentWidth + space.lg) / (CARD_MIN + space.lg))));
  return (
    <View style={s.grid} testID={testID}>
      {items.map((item) => (
        <View key={item.id} style={[s.cell, { width: `${100 / perRow}%` }]}>
          <View style={s.card}>
            <Pressable style={s.cardMain} onPress={() => press(item)} accessibilityRole="button" accessibilityLabel={nameOf(item)} accessibilityHint={item.locked?.text ?? hint}>
              <View style={s.slot}><item.icon color={colors.textSecondary} size={s.icon.width} /></View>
              <View style={s.text}>
                <Text style={[s.title, item.locked && s.titleLocked]}>{item.label}</Text>
                <Text style={s.desc}>{item.desc}</Text>
              </View>
              {item.locked ? <Lock color={colors.textTertiary} size={s.icon.width} /> : <ChevronRight color={colors.textTertiary} size={s.icon.width} />}
            </Pressable>
            {lockButton(item.lock)}
          </View>
        </View>
      ))}
    </View>
  );
}

const CARD_MIN = 260;

const createStyles = (d: Design) =>
  StyleSheet.create({
    grid: { flexDirection: "row", flexWrap: "wrap", margin: -d.space.sm },
    cell: { padding: d.space.sm },
    card: {
      flexGrow: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center",
      gap: d.space.sm,
      minHeight: d.control.main * 2,
      padding: d.space.lg,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    cardMain: { ...fillWrapRow(200), minHeight: d.control.min, flexDirection: "row", alignItems: "center", gap: d.space.md },
    slot: { width: d.control.slot, height: d.control.slot, borderRadius: radius.pill, backgroundColor: colors.surfaceSelected, alignItems: "center", justifyContent: "center" },
    icon: { width: d.control.icon + 3 },
    text: { flex: 1, minWidth: 0, gap: d.space.xs },
    title: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    titleLocked: { color: colors.textSecondary },
    desc: { color: colors.textSecondary, fontSize: d.type.body - 1 },
  });
