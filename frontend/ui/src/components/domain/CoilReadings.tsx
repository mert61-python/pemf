// Author: mertaygn, cglrgrkn
/**
 * Bobinlerin anlık durumu ve ölçümleri (tasarım s. 60): bobin · durum · sıcaklık · alan. Dar ekranda ve büyük yazıda durum adın altına iner.
 * Ölçülmeyen ya da bayat değer "—" yazılır, 0 uydurulmaz (Y6, D1.67); doğrulanmamış sensörün alanı yazılmaz (TD2). Akım ve güç sütunları
 * yalnız akım ölçümü açıkken çizilir (Y154, A-64).
 */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { List } from "@/components/ui/ListRow";
import { useDesignStyles } from "@/hooks/useDesign";
import { ondalikMetni } from "@/i18n/lang";
import { gorunurBobinler } from "@/services/coilVisibility";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import type { CoilSensorHistory, CoilStatus } from "@/types/domain";
import { ANLIK_GUC_GORUNUR, bobinGucuW } from "@/utils/coilPower";
import { alanGosterilebilir } from "@/utils/fieldRead";
import { measureText } from "@/utils/measureText";

const NONE = "—";
/** Üstü kırmızı yazılır; yalnız görsel uyarıdır. */
const HOT_C = 45;

export function CoilReadings({ coils, history, narrow, showCurrent, stale }: {
  coils: readonly CoilStatus[];
  history: CoilSensorHistory;
  narrow: boolean;
  showCurrent: boolean;
  /** Bağlantı yok: değerler son bilinenlerdir, soluk yazılır. */
  stale: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const faded = stale && s.faded;
  const columns = [
    { key: "temperature", label: t("kontrol.bobin.sicaklik") },
    { key: "field", label: t("kontrol.bobin.alan") },
    ...(showCurrent ? [{ key: "current", label: t("sensor.akim") }] : []),
    ...(ANLIK_GUC_GORUNUR ? [{ key: "power", label: t("ana.kpi.anlikGuc") }] : []),
  ] as { key: "temperature" | "field" | "current" | "power"; label: string }[];

  const read = (c: CoilStatus) => {
    // Geçmişin son noktası daha tazedir ama sensör sustuğundan beri bayattır: ölçüt bobinin GÜNCEL `measuredFields`idir.
    const last = { ...c, ...history[c.id]?.at(-1) };
    const has = { temperature: alanGosterilebilir(c, "objectTemp"), field: !c.alanDogrulanamadi && alanGosterilebilir(c, "magneticMt"), current: !c.akimGuvenilmez && alanGosterilebilir(c, "currentA") };
    return {
      hot: has.temperature && last.objectTemp > HOT_C,
      temperature: has.temperature ? `${ondalikMetni(last.objectTemp, 1)} °C` : NONE,
      field: has.field ? `${ondalikMetni(last.magneticMt, 2)} mT` : NONE,
      current: has.current ? `${ondalikMetni(last.currentA, 3)} A` : NONE,
      power: has.current && last.currentA > 0 ? `${ondalikMetni(bobinGucuW(last.currentA), 2)} W` : NONE,
    };
  };
  const status = (c: CoilStatus) => {
    if (!c.running) return c.connected ? t("sensor.serit.hazir") : t("sensor.serit.bagliDegil");
    return c.frequencyHz > 0 ? `${t("sensor.serit.calisiyor")} · ${measureText(c.frequencyHz)} Hz` : t("sensor.serit.calisiyor");
  };

  return (
    <List testID="report-coils">
      <View style={[s.row, s.head]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="report-coils-head">
        <Text style={[narrow ? s.nameNarrow : s.name, s.headText]}>{t("ai.pro.tablo.bobin")}</Text>
        {narrow ? null : <Text style={[s.status, s.headText]}>{t("seans.detay.durum")}</Text>}
        {columns.map((c) => <Text key={c.key} style={[s.value, narrow ? s.valueNarrow : c.key === "temperature" && s.valueWide, s.headText]}>{c.label}</Text>)}
      </View>
      {gorunurBobinler(coils).map((c) => {
        const r = read(c);
        const name = <Text style={[s.text, s.strong, !c.connected && s.faded, faded]}>{t("kontrol.bobin.baslik", { id: c.id })}</Text>;
        const state = (
          <View style={s.state}>
            <View style={[s.dot, c.running && s.dotRunning, faded && s.dotFaded]} />
            <Text style={[s.text, s.stateText, c.running && s.running, !c.connected && s.faded, faded]}>{status(c)}</Text>
          </View>
        );
        return (
          <View key={c.id} style={[s.row, narrow && s.rowNarrow]} testID={`report-coil-${c.id}`}>
            {narrow ? <View style={s.nameNarrow}>{name}{state}</View> : <><View style={s.name}>{name}</View><View style={s.status}>{state}</View></>}
            {columns.map(({ key, label }) => (
              <Text
                key={key}
                style={[s.text, s.value, narrow ? s.valueNarrow : key === "temperature" && s.valueWide, key === "temperature" && r.hot && s.hot, !c.connected && s.faded, faded]}
                accessibilityLabel={`${label}: ${r[key]}`}
              >
                {r[key]}
              </Text>
            ))}
          </View>
        );
      })}
    </List>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: 36, paddingVertical: d.space.xs, paddingHorizontal: d.layout.pad },
    rowNarrow: { flexWrap: "wrap", paddingVertical: d.space.sm },
    head: { minHeight: d.control.min },
    headText: { color: colors.textTertiary, fontSize: d.type.small, fontWeight: "600" },
    name: { flex: 3, minWidth: 0 },
    nameNarrow: { flex: 1, minWidth: 130, gap: 2 },
    status: { flex: 4, minWidth: 0 },
    state: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    stateText: { flexShrink: 1, color: colors.textSecondary },
    text: { color: colors.text, fontSize: d.type.body },
    strong: { fontWeight: "600" },
    value: { flex: 2, minWidth: 0, textAlign: "right", fontVariant: ["tabular-nums"] },
    valueNarrow: { flex: 0, minWidth: 80 },
    /** «Temperature» geniş bir yazı tipinde de sözcük ortasından bölünmez (`CoilTable` ile aynı en). */
    valueWide: { minWidth: d.type.small * 7.6 },
    dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: colors.textTertiary },
    dotRunning: { backgroundColor: colors.accent, borderColor: colors.accent },
    dotFaded: { opacity: 0.5 },
    running: { color: colors.accent, fontWeight: "600" },
    hot: { color: colors.dangerText, fontWeight: "600" },
    faded: { color: colors.textTertiary, fontWeight: "400" },
  });
