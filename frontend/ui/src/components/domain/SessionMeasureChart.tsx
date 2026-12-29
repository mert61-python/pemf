// Author: mertaygn, cglrgrkn
/**
 * Seans boyunca ölçülen değer (sıcaklık, manyetik alan): bobin başına bir çizgi, adı ve son değeri çizginin ucunda (tasarım s. 38).
 * Genişlik ÖLÇÜLÜR ve çizim 1:1'dir (dar ekranda eksen yazısı küçülmez). Ölçülmeyen an çizilmez, 0 diye uydurulmaz. Eksenler düzgün adımla
 * (Y306, `eksenAdimlari`); yatay eksen günün saatidir.
 */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { useDesignStyles } from "@/hooks/useDesign";
import { etkinBicimYereli, ondalikMetni } from "@/i18n/lang";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { eksenAdimlari } from "@/utils/axisSteps";

/** Svg yazısı uygulamanın yazı tipini kendiliğinden almaz. */
const AXIS_FONT = "Inter_400Regular";

export interface MeasureSeries {
  coil: number;
  points: { ts: number; value: number }[];
}

/** Örnekleri bobine göre ayırır; zamanı, bobini ya da değeri olmayan örnek atlanır. */
export function toSeries<S extends { coil_id?: number; sample_ts?: number }>(samples: S[], pick: (sample: S) => number | null | undefined): MeasureSeries[] {
  const byCoil = new Map<number, MeasureSeries["points"]>();
  for (const sample of samples) {
    const ts = sample.sample_ts;
    const value = pick(sample);
    if (sample.coil_id == null || !Number.isFinite(ts) || !Number.isFinite(value)) continue;
    const coil = Number(sample.coil_id);
    const points = byCoil.get(coil) ?? [];
    points.push({ ts: ts as number, value: value as number });
    byCoil.set(coil, points);
  }
  return [...byCoil].map(([coil, points]) => ({ coil, points })).sort((a, b) => a.coil - b.coil);
}

const HEIGHT = 220;
const NARROW = 420;
/** Sol eksen etiketi ile çizim arası (px). */
const LABEL_GAP = 8;
/** Eksen etiketinin eni, yazı boyunun katı olarak (Inter: rakam ve eksi ~0,64 · ondalık işareti ~0,3). */
const labelEm = (text: string) => [...text].reduce((sum, c) => sum + (/[.,]/.test(c) ? 0.3 : 0.64), 0);

export interface SessionMeasureChartProps {
  series: MeasureSeries[];
  title: string;
  unit: string;
  digits: number;
  nameOf: (coil: number) => string;
  testID: string;
}

export function SessionMeasureChart({ series, title, unit, digits, nameOf, testID }: SessionMeasureChartProps) {
  const s = useDesignStyles(createStyles);
  const [width, setWidth] = useState(0);
  const narrow = width < NARROW;
  const longName = !narrow && series.some((x) => nameOf(x.coil).length > 10);
  const labelWidth = longName ? s.longLabel.width : s.label.width;
  const all = series.flatMap((x) => x.points);
  const start = all.reduce((m, p) => Math.min(m, p.ts), Infinity);
  const minutes = (ts: number) => (ts - start) / 60;
  const y = eksenAdimlari(all.reduce((m, p) => Math.min(m, p.value), Infinity), all.reduce((m, p) => Math.max(m, p.value), -Infinity), 4, digits);
  // GK6 YENİ-A20: sol boşluk en uzun etikete göre ("30,50" 40 px'e sığmıyor, ilk rakam kesiliyordu).
  const widest = Math.max(...y.degerler.map((value) => labelEm(ondalikMetni(value, y.basamak))));
  const pad = {
    top: 20, right: labelWidth + s.gap.width, bottom: 36,
    left: Math.max(narrow ? 40 : 48, Math.ceil(widest * s.name.fontSize) + LABEL_GAP),
  };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = HEIGHT - pad.top - pad.bottom;
  const x = eksenAdimlari(0, all.reduce((m, p) => Math.max(m, minutes(p.ts)), 0) || 1, Math.min(5, Math.max(1, Math.floor(plotW / 64))));
  const xAt = (minute: number) => pad.left + (minute / x.max) * plotW;
  const yAt = (value: number) => pad.top + plotH - ((value - y.min) / (y.max - y.min)) * plotH;
  const clock = (minute: number) =>
    new Date((start + minute * 60) * 1000).toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit", ...(x.basamak > 0 ? { second: "2-digit" } : null) });

  // Çizgi ucundaki adlar üst üste binmez: yukarıdan aşağı itilir, dibe sığmayan yukarı kayar.
  const line = s.name.lineHeight;
  const ends = series
    .map(({ coil, points }) => {
      const last = points[points.length - 1];
      const name = nameOf(coil);
      return { coil, name, value: ondalikMetni(last.value, digits), x: xAt(minutes(last.ts)), y: yAt(last.value), top: 0, height: name.length > 10 && narrow ? 3 * line : line };
    })
    .sort((a, b) => a.y - b.y);
  ends.reduce((bottom, e) => (e.top = Math.max(e.y - line / 2, bottom)) + e.height, 0);
  ends.reduceRight((limit, e) => (e.top = Math.min(e.top, limit - e.height)), HEIGHT);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${title}: ${ends.map((e) => `${e.name} ${e.value} ${unit}`).join(", ")}`}
      testID={testID}
      onLayout={(event) => {
        const next = Math.round(event.nativeEvent.layout.width);
        setWidth((now) => (Math.abs(next - now) < 1 ? now : next));
      }}
    >
      {width > 0 ? (
        <>
          <Svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}>
            {y.degerler.map((value) => (
              <Line key={`g${value}`} x1={pad.left} x2={pad.left + plotW} y1={yAt(value)} y2={yAt(value)} stroke={colors.line} strokeWidth={1} />
            ))}
            {y.degerler.map((value) => (
              <SvgText key={`y${value}`} x={pad.left - LABEL_GAP} y={yAt(value) + 4} fill={colors.textSecondary} fontFamily={AXIS_FONT} fontSize={s.name.fontSize} textAnchor="end">
                {ondalikMetni(value, y.basamak)}
              </SvgText>
            ))}
            {x.degerler.map((minute) => (
              <SvgText key={`x${minute}`} x={xAt(minute)} y={pad.top + plotH + 24} fill={colors.textSecondary} fontFamily={AXIS_FONT} fontSize={s.name.fontSize} textAnchor="middle">
                {clock(minute)}
              </SvgText>
            ))}
            {series.map(({ coil, points }) =>
              points.length > 1 ? (
                <Polyline key={coil} points={points.map((p) => `${xAt(minutes(p.ts))},${yAt(p.value)}`).join(" ")} fill="none" stroke={colors.data} strokeWidth={1.75} />
              ) : null,
            )}
            {ends.map((e) => <Circle key={e.coil} cx={e.x} cy={e.y} r={3.5} fill={colors.data} />)}
          </Svg>
          {ends.map((e) => (
            <View key={e.coil} style={[s.end, { left: pad.left + plotW + s.gap.width, top: e.top, width: labelWidth }]}>
              <Text style={s.name} maxFontSizeMultiplier={1}>{e.name}</Text>
              <Text style={s.value} maxFontSizeMultiplier={1}>{e.value}</Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    gap: { width: d.space.md },
    label: { width: 7 * d.type.small },
    longLabel: { width: 13 * d.type.small },
    end: { position: "absolute", flexDirection: "row", flexWrap: "wrap", columnGap: d.space.xs },
    name: { color: colors.text, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.3), fontWeight: "600" },
    value: { color: colors.text, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.3), fontVariant: ["tabular-nums"] },
  });
