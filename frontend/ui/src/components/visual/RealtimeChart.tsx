// Author: mertaygn, cglrgrkn
/**
 * Canlı sensör grafiği — tek büyüklük, panelin içinde: yatay ince çizgiler, solda değer, altta anlık saat, her çizginin ucunda adı ve son değeri
 * (tasarım s. 61, 148). Ne çizileceği `chartModel`de; burada yalnız çizim var: bilgisayarda tuval (binlerce nokta), telefonda SVG.
 *
 * ZG-1 (sahip 13-11): zaman penceresi ve bilgisayarda grafikte sürükleyerek aralık seçme. Yalnız veri / ayar / boyut değişince çizilir.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Polyline, Text as SvgText, TSpan } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { canvasBoyutla, type BaglamGibi, type TuvalGibi } from "@/components/visual/chartLayout";
import { chartModel, type ChartInput, type ChartModel } from "@/components/visual/chartModel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

interface Props extends Pick<ChartInput, "history" | "field" | "name" | "width" | "height" | "pencere"> {
  visibleCoils: Set<number>;
  /** ZG-1 (yalnız web): sürükleyerek seçilen aralık (saniye); çağıran pencereyi `sabit` yapar. */
  onAralikSec?: (bas: number, son: number) => void;
  /** BG23: henüz nokta yokken ikinci satır — grafiğin ne zaman dolacağı. */
  emptyHint?: string;
}

/** Telefonda çizgi başına en çok nokta. */
const PHONE_POINTS = 120;
/** Telefonun SVG yazısı uygulamanın yazı tipini kendiliğinden almaz (2.4.5 #2). */
const [CHART_FONT, CHART_FONT_BOLD] = ["Inter_400Regular", "Inter_600SemiBold"];
/** Bundan kısa sürükleme tıklama sayılır. */
const MIN_DRAG = 6;
const LINE = 2;
const DOT = 4;

export function RealtimeChart({ history, visibleCoils, field, name, width, height, pencere, onAralikSec, emptyHint }: Props) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { type: { small: fontSize } } = useDesign();
  const web = Platform.OS === "web";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ from: number; to: number } | null>(null);
  const model = useMemo(
    () => chartModel({ history, coils: visibleCoils, field, name, width, height, fontSize, pencere, maxPoints: web ? undefined : PHONE_POINTS }),
    // `t`: dil değişince sayılar yeni dilin ondalık işaretiyle yazılır.
    [history, visibleCoils, field, name, width, height, fontSize, pencere, web, t],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!model || !canvas || !ctx) return;
    // Tuval cihaz piksel oranıyla kurulur; mantıksal pikselle eğri ve yazı bulanık çıkıyordu.
    canvasBoyutla(canvas as unknown as TuvalGibi, ctx as unknown as BaglamGibi, width, height, window.devicePixelRatio);
    paint(ctx, model, fontSize, width, height, dragRef.current);
  }, [model, fontSize, width, height]);

  useEffect(() => {
    if (!web) return undefined;
    const frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [web, draw]);

  if (!model) {
    return (
      <View style={[s.empty, { height }]}>
        <Text style={s.emptyText}>{t("kabuk.grafik.veriBekleniyor")}</Text>
        {emptyHint ? <Text style={s.emptyText}>{emptyHint}</Text> : null}
      </View>
    );
  }
  if (!web) return <SvgChart model={model} fontSize={fontSize} width={width} height={height} />;

  const xOf = (e: MouseCoordinates) => Math.min(model.pad.left + model.plotW, Math.max(model.pad.left, Number(e.nativeEvent?.offsetX)));
  const dragStart = (e: MouseCoordinates) => {
    const x = xOf(e);
    if (onAralikSec && model.span && Number.isFinite(x)) dragRef.current = { from: x, to: x };
  };
  const dragMove = (e: MouseCoordinates) => {
    const x = xOf(e);
    if (!dragRef.current || !Number.isFinite(x)) return;
    dragRef.current.to = x;
    requestAnimationFrame(draw);
  };
  const dragEnd = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    requestAnimationFrame(draw);
    if (Math.abs(drag.to - drag.from) < MIN_DRAG) return;
    const { bas, son } = model.span!;
    const [from, to] = [drag.from, drag.to].sort((a, b) => a - b).map((x) => bas + ((x - model.pad.left) / model.plotW) * (son - bas));
    onAralikSec!(from, to);
  };
  return (
    <canvas
      ref={canvasRef}
      style={{ display: "block", cursor: onAralikSec ? "crosshair" : "default" }}
      onMouseDown={dragStart}
      onMouseMove={dragMove}
      onMouseUp={dragEnd}
      onMouseLeave={dragEnd}
    />
  );
}

type MouseCoordinates = { nativeEvent?: { offsetX?: number } };

function paint(ctx: CanvasRenderingContext2D, m: ChartModel, fontSize: number, width: number, height: number, drag: { from: number; to: number } | null) {
  const font = (weight: number) => `${weight} ${fontSize}px Inter, sans-serif`;
  const middle = fontSize * 0.35; // yazının ortası çizgiye gelsin
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.font = font(400);
  ctx.fillStyle = colors.textSecondary;
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 1;
  ctx.textAlign = "right";
  for (const { y, text } of m.ticks) {
    ctx.beginPath();
    ctx.moveTo(m.pad.left, y);
    ctx.lineTo(m.pad.left + m.plotW, y);
    ctx.stroke();
    ctx.fillText(text, m.pad.left - 8, y + middle);
  }
  ctx.textAlign = "center";
  for (const { x, text } of m.times) ctx.fillText(text, x, height - fontSize * 0.5);

  ctx.textAlign = "left";
  for (const { segments, end, name, value, labelY } of m.lines) {
    ctx.strokeStyle = colors.data;
    ctx.lineWidth = LINE;
    for (const points of segments) {
      ctx.beginPath();
      points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
    ctx.fillStyle = colors.data;
    ctx.beginPath();
    ctx.arc(end.x, end.y, DOT, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = font(600);
    ctx.fillStyle = colors.text;
    ctx.fillText(name, end.x + 10, labelY + middle);
    const nameWidth = ctx.measureText(name).width;
    ctx.font = font(400);
    ctx.fillStyle = colors.textSecondary;
    ctx.fillText(value, end.x + 15 + nameWidth, labelY + middle);
  }
  if (drag) {
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = colors.accent;
    ctx.fillRect(Math.min(drag.from, drag.to), m.pad.top, Math.abs(drag.to - drag.from), m.plotH);
    ctx.globalAlpha = 1;
  }
}

function SvgChart({ model: m, fontSize, width, height }: { model: ChartModel; fontSize: number; width: number; height: number }) {
  const middle = fontSize * 0.35;
  return (
    <Svg width={width} height={height}>
      {m.ticks.map(({ y, text }) => (
        <G key={text}>
          <Line x1={m.pad.left} y1={y} x2={m.pad.left + m.plotW} y2={y} stroke={colors.line} strokeWidth={1} />
          <SvgText x={m.pad.left - 8} y={y + middle} fill={colors.textSecondary} fontFamily={CHART_FONT} fontSize={fontSize} textAnchor="end">{text}</SvgText>
        </G>
      ))}
      {m.times.map(({ x, text }) => (
        <SvgText key={text} x={x} y={height - fontSize * 0.5} fill={colors.textSecondary} fontFamily={CHART_FONT} fontSize={fontSize} textAnchor="middle">{text}</SvgText>
      ))}
      {m.lines.map(({ id, segments, end, name, value, labelY }) => (
        <G key={id}>
          {segments.map((points, i) => (
            <Polyline key={i} points={points.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={colors.data} strokeWidth={LINE} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          <Circle cx={end.x} cy={end.y} r={DOT} fill={colors.data} />
          <SvgText x={end.x + 10} y={labelY + middle} fill={colors.text} fontFamily={CHART_FONT_BOLD} fontSize={fontSize}>
            {name}
            <TSpan dx={5} fill={colors.textSecondary} fontFamily={CHART_FONT}>{value}</TSpan>
          </SvgText>
        </G>
      ))}
    </Svg>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    empty: { width: "100%", alignItems: "center", justifyContent: "center", gap: d.space.xs, paddingHorizontal: d.space.lg },
    emptyText: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
  });
