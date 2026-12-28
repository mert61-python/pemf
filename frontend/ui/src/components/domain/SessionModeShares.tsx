// Author: mertaygn, cglrgrkn
/**
 * Seans modu dağılımı (tasarım s. 60): mod başına ad · çubuk · yüzde, altında sayılar. Tek mod varken çubuk bir şey söylemez → tek satır
 * "Manuel · 4 seans" (INC-D-37 e3). Uzun mod adları ("AI Pro · Fantom Tümör · Tümör T1") kendi satırını alır, kesilmez.
 */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { modEtiketi } from "@/utils/seansDegerEtiketi";
import type { ModeShare } from "@/utils/sessionReport";

/** Bundan uzun ad, çubuğun soluna sığmaz. */
const SHORT_NAME = 12;

export function SessionModeShares({ modes }: { modes: readonly ModeShare[] }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const named = modes.map((m) => ({ ...m, name: modEtiketi(t, m.mode) }));
  if (named.length === 1) {
    return <Text style={s.single} testID="kpi-tek-mod">{t("ana.kpi.tekModSatiri", { mod: named[0].name, count: named[0].count })}</Text>;
  }
  const stacked = named.some((m) => m.name.length > SHORT_NAME);
  return (
    <>
      <View style={s.list}>
        {named.map((m, i) => {
          const name = <Text style={[s.name, i === 0 && s.first, stacked ? s.grow : s.nameColumn]}>{m.name}</Text>;
          const percent = <Text style={s.percent}>{t("ai.ortak.yuzde", { deger: m.percent })}</Text>;
          const bar = (
            <View style={[s.track, !stacked && s.grow]}>
              <View style={[s.fill, { width: `${m.percent}%` }]} testID={`report-mode-bar-${i}`} />
            </View>
          );
          return (
            <View key={m.mode} style={stacked ? s.stacked : null} accessible accessibilityLabel={`${m.name}: ${t("ai.ortak.yuzde", { deger: m.percent })}`}>
              <View style={s.row}>{name}{stacked ? null : bar}{percent}</View>
              {stacked ? bar : null}
            </View>
          );
        })}
      </View>
      <Text style={s.counts}>{named.map((m) => t("ana.kpi.modSayisi", { mod: m.name, count: m.count })).join(" · ")}</Text>
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    single: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    list: { gap: d.space.md },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    stacked: { gap: d.space.xs },
    name: { color: colors.textSecondary, fontSize: d.type.body },
    first: { color: colors.text, fontWeight: "600" },
    nameColumn: { width: "26%" },
    grow: { flex: 1, minWidth: 0 },
    track: { height: d.space.md, borderRadius: 3, overflow: "hidden", backgroundColor: colors.surfaceSelected },
    fill: { height: "100%", borderRadius: 3, backgroundColor: colors.data },
    percent: { minWidth: d.control.slot, textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    counts: { color: colors.textSecondary, fontSize: d.type.small },
  });
