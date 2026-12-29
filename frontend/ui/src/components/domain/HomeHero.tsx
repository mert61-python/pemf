// Author: mertaygn, cglrgrkn
/**
 * Ana Ekran'ın büyük paneli (tasarım s. 9, 78, 141, 163, 165): cihaz hazır mı ve sıradaki iş tek bakışta. Üstte cihazın durumu, solda "Yeni
 * seans" (araştırmada "Yeni deney"), sağda kabin, altta "Ayrıntı". Ayrıntı açıkken ya da cihaz çalışırken aynı içerik tek satıra iner (s. 11).
 *
 * Düğme seansı BAŞLATMAZ, Seans ekranını açar. Cihaz bağlı değilken öne çıkmaz ama basılır (hazırlık cihazsız da yapılır).
 */
import { useWindowDimensions, StyleSheet, Text, View } from "react-native";
import { ChevronRight, ChevronUp, CircleCheck, Play, ScanSearch, TriangleAlert, Unplug } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { CabinDrawing, type CabinContent } from "@/components/ui/CabinDrawing";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { contentEndSpace } from "@/components/ui/stopBarPlacement";
import { columnRule, LARGE_SCALE, type Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import type { CihazTonu } from "@/utils/anaEkran";

export interface HomeSummary {
  tone: CihazTonu;
  title: string;
  detail: string;
}

export interface HomeHeroProps {
  summary: HomeSummary;
  /** Cihaz yok / bağlı değil: kabin boş ve kesik çizgili, düğme öne çıkmaz. */
  offline: boolean;
  research: boolean;
  /** Başlatma düğmesi: yalnız boşta. */
  start?: { hint: string; onPress: () => void; explanation: string };
  detailsOpen: boolean;
  onToggleDetails: () => void;
  connected: number[];
  running: number[];
  content?: CabinContent;
}

/** Kabin ancak bu kadar yer varken yazının yanında durur. */
const BESIDE_MIN = 560;
/** Yanda duran kabinin en geniş hâli ve panelin en kısa hâli. */
const CABIN_MAX = 620;
const PANEL_MIN = 380;

export function HomeHero({ summary, offline, research, start, detailsOpen, onToggleDetails, connected, running, content }: HomeHeroProps) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { height: windowHeight } = useWindowDimensions();
  const { contentWidth, isShort } = useResponsive();
  // Alçak pencerede panel iki sütunun solundadır: kabin yazının yanına sığmaz, altına iner (tasarım s. 169, 880 × 600).
  const columns = columnRule({ contentWidth, height: windowHeight });
  const stacked = d.phone || contentWidth < BESIDE_MIN || columns.low;
  const tone = summary.tone === "iyi" ? null : summary.tone === "uyari" ? s.warn : s.danger;
  const Symbol = summary.tone === "iyi" ? CircleCheck : offline ? Unplug : TriangleAlert;
  const symbolColor = summary.tone === "iyi" ? colors.good : summary.tone === "uyari" ? colors.warn : colors.dangerText;
  const status = (
    <View style={s.status} testID="ana-cihaz-durumu">
      <Symbol color={symbolColor} size={d.control.icon + 3} />
      <View style={s.statusText}>
        {/* INC-A-39 (3): satır sınırı YOK — en uzun özet de kesilmez, sarar. */}
        <Text style={[s.statusTitle, tone]} testID="ana-cihaz-ozeti">{summary.title}</Text>
        {summary.detail ? <Text style={s.statusDetail} testID="ana-cihaz-ozeti-alt">{summary.detail}</Text> : null}
      </View>
    </View>
  );
  const toggle = (
    <Button
      variant="link"
      label={detailsOpen ? t("ana.cihaz.ayrintiGizle") : t("ana.cihaz.ayrintiGoster")}
      accessibilityLabel={t("ana.cihaz.ayrintiEtiketi")}
      icon={detailsOpen ? <ChevronUp /> : <ChevronRight />}
      expanded={detailsOpen}
      onPress={onToggleDetails}
      testID="ana-ayrinti"
    />
  );
  const button = start ? (
    <Button
      block={!detailsOpen || d.phone}
      size="lg"
      variant={offline ? "secondary" : "primary"}
      label={research ? t("ana.yeniDeney.dugme") : t("ana.yeniSeans.dugme")}
      accessibilityLabel={research ? t("ana.yeniDeney.dugme") : t("ana.yeniSeans.dugme")}
      accessibilityHint={start.hint}
      icon={research ? <ScanSearch /> : <Play />}
      onPress={start.onPress}
      testID={research ? "ana-yeni-deney" : "ana-yeni-seans"}
    />
  ) : null;

  if (detailsOpen || !start) {
    return (
      <Panel>
        <View style={s.compact}>
          {status}
          <View style={s.compactActions}>
            {d.phone ? button && <View style={s.mainSlot}>{button}</View> : toggle}
            {d.phone ? toggle : button}
          </View>
        </View>
      </Panel>
    );
  }

  const cabin = (
    <CabinDrawing
      connected={connected}
      running={running}
      content={content}
      maxWidth={d.phone ? (isShort ? 200 : 240) : stacked ? 300 : CABIN_MAX * (d.large ? LARGE_SCALE : 1)}
      accessibilityLabel={t("ana.kabinEtiketi", { bagli: connected.length, calisan: running.length })}
      testID="ana-kabin"
    />
  );
  if (stacked) {
    return (
      <Panel>
        <View style={s.stacked}>
          {status}
          {cabin}
          {button}
          <View style={s.centered}>{toggle}</View>
        </View>
      </Panel>
    );
  }
  // Yanında liste varken panel pencerenin altına kadar uzar (tasarım s. 9, 169) ama eninden uzun olmaz; liste altındaysa içeriği kadar.
  const free = windowHeight - d.layout.topBar - 2 * d.layout.gap - contentEndSpace(false, false) - 2 * d.space.xl;
  const tallest = (Math.min(contentWidth, d.layout.max) - d.layout.side - d.layout.gap) * 0.85;
  const minHeight = columns.wide ? Math.round(Math.max(Math.min(free, tallest), PANEL_MIN)) : PANEL_MIN;
  return (
    <Panel>
      <View style={[s.wide, { minHeight }]}>
        <View style={s.column}>
          {status}
          <View style={s.action}>
            <Text style={s.title} accessibilityRole="header">{research ? t("ana.yeniDeney.baslik") : t("ana.yeniSeans.baslik")}</Text>
            <Text style={s.explanation}>{start.explanation}</Text>
            {button}
          </View>
          {toggle}
        </View>
        <View style={s.cabin}>{cabin}</View>
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    status: { flexDirection: "row", alignItems: "flex-start", gap: d.space.sm, flexShrink: 1 },
    statusText: { flexShrink: 1, gap: 2 },
    statusTitle: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    statusDetail: { color: colors.textSecondary, fontSize: d.type.small },
    warn: { color: colors.warn },
    danger: { color: colors.dangerText },
    compact: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: d.space.md },
    compactActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: d.space.sm, flexGrow: d.phone ? 1 : 0, maxWidth: "100%" },
    // 320 px'te düğmenin adı ezilmez: sığmayınca "Ayrıntıyı gizle" alt satıra iner.
    mainSlot: { flex: 1, minWidth: d.control.main * 2.6 },
    stacked: { gap: d.space.md },
    centered: { alignItems: "center" },
    wide: { flexDirection: "row", gap: d.space.xl, paddingHorizontal: d.space.md, paddingTop: d.space.md },
    // Dar panelde kabin küçülür, asıl düğmenin adı ("AI Pro'yu aç") değil.
    column: { flex: 2, minWidth: d.control.main * 3.5, justifyContent: "space-between", alignItems: "flex-start", gap: d.space.xl },
    action: { alignSelf: "stretch", gap: d.space.md },
    title: { color: colors.text, fontSize: d.type.screen + 4, fontWeight: "700" },
    explanation: { color: colors.textSecondary, fontSize: d.type.body, marginBottom: d.space.xs },
    cabin: { flex: 3.4, minWidth: 0, justifyContent: "center" },
  });
