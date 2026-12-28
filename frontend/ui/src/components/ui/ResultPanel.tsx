// Author: mertaygn, cglrgrkn
/**
 * ResultPanel — yapay zekâ sonucunun kabı (tasarım s. 5, 46, 47, 115): cümle → (varsa uyarı) → puan → ne yapılacağı → açılır ayrıntı → sorumluluk notu.
 * Görüntünün YANINDA durur: `<Page side={<ResultPanel … />}>`.
 *
 *   <ResultPanel title="Sonuç" headline="Hafif bulgu" score={{ value: 2, max: 10, label: "FGS Skoru" }} note="Kulak örtülüyse skor yanıltıcı olabilir."
 *     details={{ label: "Ayrıntı — eylem birimleri ve ölçüler", content: <Ayrinti /> }} disclaimer={t("…")}>
 *     <Text>…ne yapılacağı…</Text>
 *   </ResultPanel>
 *
 * Sorumluluk notu ZORUNLU özelliktir: notsuz sonuç yazılamaz. Beklerken `ResultPanelSkeleton`.
 */
import { ReactNode, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight, Info, TriangleAlert } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface ResultScore {
  value: number;
  max: number;
  label: string;
  /** Sayının yazılışı ("7,4"); verilmezse `value`. */
  text?: string;
}

export interface ResultPanelProps {
  title: string;
  headline: string;
  score?: ResultScore;
  /** Puandan ÖNCE okunması gereken uyarı (puan tek başına yanıltıyorsa). */
  caution?: ReactNode;
  /** Ne yapılacağı. */
  children?: ReactNode;
  /** Sonucu yanıltabilecek durum. */
  note?: string;
  details?: { label: string; content: ReactNode; testID?: string };
  /** Alt şeritteki düğmeler. */
  actions?: ReactNode;
  disclaimer: string;
  testID?: string;
  /** Parçaların kendi kimlikleri. */
  partIDs?: { headline?: string; disclaimer?: string };
}

/** Büyük puan + parçalı cetvel. */
export function ScoreScale({ value, max, label, text = String(value) }: ResultScore) {
  const s = useDesignStyles(createStyles);
  const segments = max <= 12 ? max : 10;
  const filled = (Math.min(Math.max(value, 0), max) / max) * segments;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label}: ${text} / ${max}`} style={s.score}>
      <View style={s.scoreLine}>
        <Text style={s.figure}>{text}</Text>
        <Text style={s.max}>/ {max}</Text>
        <Text style={s.scoreLabel}>{label}</Text>
      </View>
      <View style={s.scale}>
        {Array.from({ length: segments }, (_, i) => (
          <View key={i} style={s.segment}>
            <View style={[s.segmentFill, { width: `${Math.round(Math.min(Math.max(filled - i, 0), 1) * 100)}%` }]} />
          </View>
        ))}
      </View>
      <View style={s.ends}>
        <Text style={s.end}>0</Text>
        <Text style={s.end}>{max}</Text>
      </View>
    </View>
  );
}

function Remark({ icon, text, testID }: { icon: ReactNode; text: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.remark}>
      {tintIcon(icon, colors.textSecondary, s.remarkIcon.width)}
      <Text style={s.remarkText} testID={testID}>{text}</Text>
    </View>
  );
}

export function ResultPanel({ title, headline, score, caution, children, note, details, actions, disclaimer, testID, partIDs }: ResultPanelProps) {
  const s = useDesignStyles(createStyles);
  const [open, setOpen] = useState(false);
  return (
    <Panel
      title={title}
      testID={testID}
      footer={
        <View style={s.footer}>
          {actions}
          <Remark icon={<TriangleAlert />} text={disclaimer} testID={partIDs?.disclaimer} />
        </View>
      }
    >
      <Text style={s.headline} accessibilityRole="header" testID={partIDs?.headline}>{headline}</Text>
      {caution}
      {score ? <ScoreScale {...score} /> : null}
      {children}
      {note ? <Remark icon={<Info />} text={note} /> : null}
      {details ? (
        <View style={s.details}>
          <View style={s.detailsButton}>
            <Button
              variant="link"
              label={details.label}
              icon={open ? <ChevronDown /> : <ChevronRight />}
              expanded={open}
              onPress={() => setOpen(!open)}
              testID={details.testID}
            />
          </View>
          {open ? details.content : null}
        </View>
      ) : null}
    </Panel>
  );
}

/** Sonuç beklenirken gelecek yazıların yeri; hareketsizdir. */
export function ResultPanelSkeleton({ title, label, testID }: { title: string; label: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <Panel title={title}>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={s.score} testID={testID}>
        <View style={[s.bar, s.barWide]} />
        <View style={s.bar} />
        <View style={[s.bar, s.barThin]} />
        <Text style={s.end}>{label}</Text>
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    headline: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    score: { gap: d.space.sm },
    scoreLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: d.space.sm },
    figure: { color: colors.text, fontSize: Math.round(d.type.figure * 1.6), fontWeight: "700", fontVariant: ["tabular-nums"] },
    max: { color: colors.textSecondary, fontSize: d.type.section },
    scoreLabel: { marginLeft: "auto", color: colors.textSecondary, fontSize: d.type.small },
    scale: { flexDirection: "row", gap: d.space.xs },
    segment: { flex: 1, height: d.space.md + 2, borderRadius: 3, overflow: "hidden", backgroundColor: colors.surfaceSelected },
    segmentFill: { height: "100%", backgroundColor: colors.accent },
    ends: { flexDirection: "row", justifyContent: "space-between" },
    end: { color: colors.textSecondary, fontSize: d.type.small },
    remark: { flexDirection: "row", gap: d.space.sm },
    remarkIcon: { width: d.type.small + 3 },
    remarkText: { flex: 1, color: colors.textSecondary, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.5) },
    details: { gap: d.space.md },
    // Bağ düğmesinin yazısı panelin sol kenarıyla hizalanır.
    detailsButton: { flexDirection: "row", marginLeft: -d.space.sm },
    footer: { flex: 1, gap: d.space.md },
    bar: { height: d.space.lg, width: "60%", borderRadius: radius.control, backgroundColor: colors.surfaceSelected },
    barWide: { height: d.space.xxl, width: "35%" },
    barThin: { height: d.space.md, width: "85%" },
  });
