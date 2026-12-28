// Author: mertaygn, cglrgrkn
/**
 * RealtimeChart — Canvas tabanlı yüksek performanslı gerçek zamanlı grafik.
 *
 * Python pyqtgraph'ın çift eksenli (mT + °C) grafik sisteminin React karşılığı.
 * Web'de Canvas 2D API kullanır. Sliding window (2000 veri noktası).
 */
import { useEffect, useRef, useCallback } from "react";
import { colors, rf } from "@/theme/tokens";

import { View, StyleSheet, Platform, Text } from "react-native";
import Svg, { Line, Polyline, Rect, Text as SvgText, G, Circle } from "react-native-svg";
import type { CoilSensorHistory, SensorDataPoint } from "@/types/domain";
import {
  hesaplaPad, cizimAlani, canvasBoyutla, gorunurAralik, zamanIsaretleri,
  type TuvalGibi, type BaglamGibi, type ZamanPenceresi,
} from "@/components/visual/chartLayout";
import { alanGosterilebilir } from "@/utils/olculenAlan";
import { useTranslation } from "react-i18next";

/**
 * D1.90 · B-6.22 + İG-6.90 — nokta bu alanı ÖLÇTÜ mü? Ölçülmeyen alan WS'te 0.0 gelir (bobin 7 alan ölçmez); eskiden
 * eksen min/max'ına ve eğriye girip mT eksenini 0'a çekiyordu (bobin 6: 12,2–12,4 → 0,0–12,3; ölçüldü). Ölçüt TEK
 * KAYNAK `alanGosterilebilir` (`measuredFields` üyeliği); alanı göndermeyen eski backend'de eski davranış.
 */
function noktaOlculdu(p: SensorDataPoint, alan: "magneticMt" | "objectTemp"): boolean {
  return alanGosterilebilir({ measuredFields: p.olculen }, alan);
}

// 8 bobin için yüksek kontrastlı, kategorik (birbirinden barizce ayrık) palet.
// Üst üste binen çizgiler ayırt edilebilsin diye kırmızı/mavi/yeşil/turuncu/mor/turkuaz/pembe/sarı.
const COIL_COLORS = [
  "#EF4444", "#3B82F6", "#22C55E", "#F97316",
  "#A855F7", "#06B6D4", "#EC4899", "#EAB308",
];

interface Props {
  history: CoilSensorHistory;
  visibleCoils: Set<number>;       // coil IDs to display (1-8)
  showMagnetic?: boolean;
  showTemp?: boolean;
  width?: number;
  height?: number;
  /** ZG-1: zaman penceresi (yok = tümü). */
  pencere?: ZamanPenceresi;
  /** ZG-1 (yalnız web): grafikte sürükleyerek seçilen aralık (saniye) — çağıran pencereyi `sabit` yapar. */
  onAralikSec?: (bas: number, son: number) => void;
  /** BG23: henüz nokta yokken ikinci satır — grafiğin ne zaman dolacağı. */
  emptyHint?: string;
}

/** ZG-1: görünür pencereye düşen noktalar (zaman damgası yoksa — eski backend — seri olduğu gibi). */
function pencereyeSuz(pts: SensorDataPoint[], g: { bas: number; son: number } | null): SensorDataPoint[] {
  if (!g) return pts;
  return pts.filter((p) => {
    const t = Number(p.timestamp);
    return !Number.isFinite(t) || (t >= g.bas && t <= g.son);
  });
}

/** ZG-1: ortak zaman aralığı [tMin, tMax] (görünür bobinlerin tüm noktaları). */
function veriAraligi(history: CoilSensorHistory, coils: Iterable<number>): [number, number] {
  let tMin = Infinity, tMax = -Infinity;
  for (const c of coils) {
    for (const p of history[c] ?? []) {
      const t = Number(p.timestamp);
      if (!Number.isFinite(t)) continue;
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }
  }
  return [tMin, tMax];
}

export function RealtimeChart({
  history,
  visibleCoils,
  showMagnetic = true,
  showTemp = true,
  width = 800,
  height = 300,
  pencere,
  onAralikSec,
  emptyHint,
}: Props) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  // ZG-1: son çizimin zaman eşlemesi (sürükleme → saniye) + süren sürükleme (piksel).
  const eslemeRef = useRef<{ bas: number; son: number; sol: number; gen: number } | null>(null);
  const surukRef = useRef<{ x0: number; x1: number } | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineJoin = "round";  // premium: yumuşak çizgi köşeleri/uçları
    ctx.lineCap = "round";

    // [S7 adım 2] Tuval CİHAZ PİKSEL ORANINA göre kurulur: mantıksal pikselle kurulduğunda
    // DPR 2-3 ekranlarda eğri ve etiketler BULANIK çıkıyordu (tıbbi eğri okunurluğu).
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    canvasBoyutla(canvas as unknown as TuvalGibi, ctx as unknown as BaglamGibi, width, height, dpr);
    const W = width;
    const H = height;
    // Eksen boşlukları GENİŞLİKTEN türetilir: sabit 60+60 boşluk 320 px'te çizim alanını
    // 200 px'e düşürüyor, sıcaklık ekseni kapalıyken sağda 60 px boş duruyordu.
    const PAD = hesaplaPad(width, showTemp);
    const { genislik: plotW, yukseklik: plotH } = cizimAlani(W, H, PAD);

    // Background
    ctx.fillStyle = "#0a0f1e";
    ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = PAD.top + (plotH / 5) * i;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + plotW, y);
      ctx.stroke();
    }
    for (let i = 0; i <= 8; i++) {
      const x = PAD.left + (plotW / 8) * i;
      ctx.beginPath();
      ctx.moveTo(x, PAD.top);
      ctx.lineTo(x, PAD.top + plotH);
      ctx.stroke();
    }

    // ZG-1: görünür zaman penceresi — eksen aralıkları ve eğriler YALNIZ penceredeki noktalardan.
    const [vtMin, vtMax] = veriAraligi(history, visibleCoils);
    const g = gorunurAralik(vtMin, vtMax, pencere);
    const gorunur: Record<number, SensorDataPoint[]> = {};
    for (const c of visibleCoils) gorunur[c] = pencereyeSuz(history[c] ?? [], g);

    // Collect ranges
    let magMin = Infinity, magMax = -Infinity;
    let tempMin = Infinity, tempMax = -Infinity;
    let maxPoints = 0;

    for (const coilId of visibleCoils) {
      const pts = gorunur[coilId] ?? [];
      if (pts.length > maxPoints) maxPoints = pts.length;
      for (const p of pts) {
        if (showMagnetic && noktaOlculdu(p, "magneticMt")) {
          if (p.magneticMt < magMin) magMin = p.magneticMt;
          if (p.magneticMt > magMax) magMax = p.magneticMt;
        }
        if (showTemp && noktaOlculdu(p, "objectTemp")) {
          if (p.objectTemp < tempMin) tempMin = p.objectTemp;
          if (p.objectTemp > tempMax) tempMax = p.objectTemp;
        }
      }
    }

    if (maxPoints < 2) {
      // No data — draw placeholder
      ctx.fillStyle = colors.textMuted; // BG23: önceki koyu gri zemine göre ancak 2,6 : 1 okunuyordu
      ctx.font = "14px Inter, sans-serif";
      ctx.textAlign = "center";
      const maxText = W - 16; // dar telefonda (260 px tuval) İngilizce satır kenardan taşıyordu
      ctx.fillText(t("kabuk.grafik.veriBekleniyor"), W / 2, emptyHint ? H / 2 - 10 : H / 2, maxText);
      if (emptyHint) ctx.fillText(emptyHint, W / 2, H / 2 + 12, maxText);
      return;
    }

    // Normalize ranges with padding.
    // CRASH-GUARD: seri KAPALIYSA (showMagnetic/showTemp false) min/max hiç güncellenmez ve
    // Infinity/-Infinity kalır → magRange = -Infinity, eksen etiketleri "NaN" basılırdı.
    // Seri kapalıyken de eksen etiketleri çiziliyor, bu yüzden burada güvenli aralığa çek.
    if (!Number.isFinite(magMin) || !Number.isFinite(magMax)) { magMin = 0; magMax = 1; }
    if (!Number.isFinite(tempMin) || !Number.isFinite(tempMax)) { tempMin = 0; tempMax = 1; }
    if (magMin === magMax) { magMin -= 0.1; magMax += 0.1; }
    if (tempMin === tempMax) { tempMin -= 1; tempMax += 1; }
    const magRange = (magMax - magMin) || 1;
    const tempRange = (tempMax - tempMin) || 1;

    // ZAMAN EKSENİ: eğriler eskiden SERİ-BAŞINA indeksle (`i / (pts.length - 1)`) normalize
    // ediliyordu. Yani 20 noktalı (kopmuş, donmuş) bir bobinin eğrisi de, 2000 noktalı canlı bir
    // bobininki de grafiğin TAM GENİŞLİĞİNE yayılıyor ve son noktası sağ uçta "canlı" parlak
    // noktayla işaretleniyordu → veri akışı durmuş bir bobin, akan bobinle aynı anda ölçülmüş gibi
    // görünüyordu (tıbbi grafikte yanıltıcı). Artık ORTAK zaman penceresi kullanılır: veri gelmeyi
    // bırakan seri sağ uca ULAŞMAZ, eğrisi geldiği yerde biter.
    // ZG-1: pencere (tümü / son N sn / sabit) — veri aralığı yoksa indekse düşülür.
    const tMin = g ? g.bas : Infinity, tMax = g ? g.son : -Infinity;
    const timeAxisOk = g !== null;
    const tRange = timeAxisOk ? tMax - tMin : 1;
    /** Nokta → x koordinatı. Zaman damgaları kullanılamıyorsa (eski backend) indekse düşer. */
    const xOf = (p: { timestamp?: number }, i: number, len: number) =>
      timeAxisOk && Number.isFinite(Number(p.timestamp))
        ? PAD.left + ((Number(p.timestamp) - tMin) / tRange) * plotW
        : PAD.left + (len > 1 ? i / (len - 1) : 1) * plotW;

    // Draw curves for each visible coil
    for (const coilId of visibleCoils) {
      const pts = gorunur[coilId] ?? [];
      if (pts.length < 2) continue;
      const color = COIL_COLORS[(coilId - 1) % 8];

      // Magnetic field — solid line (left axis), per-coil color
      if (showMagnetic) {
        ctx.strokeStyle = color;  // her bobine özgü renk
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        // D1.90: ölçülmeyen nokta çizilmez; kalem kalkar, sonraki ölçülen noktada yeniden iner (0'a düşen sahte çizgi yok).
        let kalem = false;
        for (let i = 0; i < pts.length; i++) {
          if (!noktaOlculdu(pts[i], "magneticMt")) { kalem = false; continue; }
          const x = xOf(pts[i], i, pts.length);
          const y = PAD.top + plotH - ((pts[i].magneticMt - magMin) / magRange) * plotH;
          if (!kalem) { ctx.moveTo(x, y); kalem = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        // Son-değer ucu: artık SABİT sağ uçta değil, serinin GERÇEK son zamanında. Böylece veri
        // akışı durmuş bobinin ucu geride kalır ve "canlı" gibi görünmez.
        const last = pts[pts.length - 1];
        if (noktaOlculdu(last, "magneticMt")) {
          const lx = xOf(last, pts.length - 1, pts.length);
          const ly = PAD.top + plotH - ((last.magneticMt - magMin) / magRange) * plotH;
          ctx.fillStyle = color + "40";
          ctx.beginPath(); ctx.arc(lx, ly, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = color;
          ctx.beginPath(); ctx.arc(lx, ly, 3, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Temperature — dashed line (right axis)
      if (showTemp) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        let kalemT = false;
        for (let i = 0; i < pts.length; i++) {
          if (!noktaOlculdu(pts[i], "objectTemp")) { kalemT = false; continue; }
          const x = xOf(pts[i], i, pts.length);
          const y = PAD.top + plotH - ((pts[i].objectTemp - tempMin) / tempRange) * plotH;
          if (!kalemT) { ctx.moveTo(x, y); kalemT = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Left axis labels (mT)
    ctx.fillStyle = "#22c55e";
    ctx.font = "11px Inter, sans-serif";
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const val = magMin + (magRange / 4) * i;
      const y = PAD.top + plotH - (plotH / 4) * i;
      ctx.fillText(val.toFixed(1), PAD.left - 6, y + 4);
    }
    ctx.fillText("mT", PAD.left - 6, PAD.top - 4);

    // Right axis labels (°C)
    if (showTemp) {
      ctx.fillStyle = "#fb923c";
      ctx.textAlign = "left";
      for (let i = 0; i <= 4; i++) {
        const val = tempMin + (tempRange / 4) * i;
        const y = PAD.top + plotH - (plotH / 4) * i;
        ctx.fillText(val.toFixed(1), PAD.left + plotW + 6, y + 4);
      }
      ctx.fillText("°C", PAD.left + plotW + 6, PAD.top - 4);
    }

    // Border
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD.left, PAD.top, plotW, plotH);

    // ZG-1: ZAMAN EKSENİ — altta anlık saat (15:27:13) etiketleri + kısa işaret çizgileri.
    if (timeAxisOk) {
      eslemeRef.current = { bas: tMin, son: tMax, sol: PAD.left, gen: plotW };
      ctx.fillStyle = "#94a3b8";
      ctx.strokeStyle = "#475569";
      ctx.font = "11px Inter, sans-serif";
      ctx.textAlign = "center";
      for (const is of zamanIsaretleri(tMin, tMax, plotW)) {
        const x = PAD.left + ((is.t - tMin) / tRange) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, PAD.top + plotH);
        ctx.lineTo(x, PAD.top + plotH + 4);
        ctx.stroke();
        ctx.fillText(is.metin, x, PAD.top + plotH + 16);
      }
    } else {
      eslemeRef.current = null;
    }
    // ZG-1: süren sürükleme seçimi (yarı saydam bant).
    const sr = surukRef.current;
    if (sr) {
      ctx.fillStyle = "rgba(59,130,246,0.18)";
      ctx.fillRect(Math.min(sr.x0, sr.x1), PAD.top, Math.abs(sr.x1 - sr.x0), plotH);
    }

    // width/height artık draw() içinde kullanılıyor (tuval DPR kurulumu + PAD hesabı).
  }, [history, visibleCoils, showMagnetic, showTemp, width, height, t, pencere, emptyHint]);

  // ZG-1 (web): sürükleyerek aralık seç → `onAralikSec(bas, son)`; 6 px'ten kısa sürükleme tıklama sayılır (yok sayılır).
  const sinirla = (x: number) => {
    const e = eslemeRef.current;
    return e ? Math.min(e.sol + e.gen, Math.max(e.sol, x)) : x;
  };
  const fareBas = (ev: any) => {
    if (!onAralikSec || !eslemeRef.current) return;
    const x = sinirla(Number(ev?.nativeEvent?.offsetX));
    if (!Number.isFinite(x)) return;
    surukRef.current = { x0: x, x1: x };
  };
  const fareHareket = (ev: any) => {
    if (!surukRef.current) return;
    const x = sinirla(Number(ev?.nativeEvent?.offsetX));
    if (!Number.isFinite(x)) return;
    surukRef.current = { ...surukRef.current, x1: x };
    rafRef.current = requestAnimationFrame(draw);
  };
  const fareBirak = () => {
    const sr = surukRef.current;
    const e = eslemeRef.current;
    surukRef.current = null;
    if (sr && e && onAralikSec && Math.abs(sr.x1 - sr.x0) >= 6) {
      const zaman = (x: number) => e.bas + ((x - e.sol) / e.gen) * (e.son - e.bas);
      onAralikSec(zaman(Math.min(sr.x0, sr.x1)), zaman(Math.max(sr.x0, sr.x1)));
    }
    rafRef.current = requestAnimationFrame(draw);
  };

  // Sürekli 60fps yerine yalnızca veri/ayar/boyut değişince çiz (CPU/batarya tasarrufu).
  useEffect(() => {
    if (Platform.OS !== "web") return;
    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [draw, width, height]);

  if (Platform.OS !== "web") {
    // React Native (APK/iOS) — react-native-svg ile çapraz-platform grafik (boş View değil).
    return (
      <NativeRealtimeChart
        history={history}
        visibleCoils={visibleCoils}
        showMagnetic={showMagnetic}
        showTemp={showTemp}
        width={width}
        height={height}
        pencere={pencere}
        emptyHint={emptyHint}
      />
    );
  }

  return (
    <View style={styles.wrap}>
      {/* @ts-ignore — canvas is web-only */}
      {/* Boyut/DPR ölçeklemesi draw() içinde canvasBoyutla ile kurulur (CSS px = mantıksal px). */}
      <canvas
        ref={canvasRef as any}
        style={{ display: "block", borderRadius: 8, cursor: onAralikSec ? "crosshair" : "default" }}
        onMouseDown={fareBas}
        onMouseMove={fareHareket}
        onMouseUp={fareBirak}
        onMouseLeave={fareBirak}
      />
    </View>
  );
}

/** React Native (APK/iOS) için react-native-svg tabanlı grafik — son ~120 nokta downsample. */
function NativeRealtimeChart({
  history, visibleCoils, showMagnetic, showTemp, width, height, pencere, emptyHint,
}: Props & Required<Pick<Props, "showMagnetic" | "showTemp" | "width" | "height">>) {
  const { t } = useTranslation();
  const PAD = hesaplaPad(width, showTemp);
  const { genislik: plotW, yukseklik: plotH } = cizimAlani(width, height, PAD);

  const downsample = (pts: SensorDataPoint[]): SensorDataPoint[] => {
    if (pts.length <= 120) return pts;
    const step = Math.ceil(pts.length / 120);
    const out: SensorDataPoint[] = [];
    for (let i = 0; i < pts.length; i += step) out.push(pts[i]);
    return out;
  };

  const series: { id: number; pts: SensorDataPoint[] }[] = [];
  let magMin = Infinity, magMax = -Infinity, tempMin = Infinity, tempMax = -Infinity, maxPoints = 0;
  // ZG-1: görünür pencere (web ile aynı tanım).
  const [vtMin, vtMax] = veriAraligi(history, visibleCoils);
  const g = gorunurAralik(vtMin, vtMax, pencere);
  for (const coilId of visibleCoils) {
    const pts = downsample(pencereyeSuz(history[coilId] ?? [], g));
    series.push({ id: coilId, pts });
    if (pts.length > maxPoints) maxPoints = pts.length;
    for (const p of pts) {
      // D1.90 · İG-6.90: native yol da AYNI ölçüt (web canvas ile ikiz; ölçülmeyen alan eksene girmez).
      if (showMagnetic && noktaOlculdu(p, "magneticMt")) { if (p.magneticMt < magMin) magMin = p.magneticMt; if (p.magneticMt > magMax) magMax = p.magneticMt; }
      if (showTemp && noktaOlculdu(p, "objectTemp")) { if (p.objectTemp < tempMin) tempMin = p.objectTemp; if (p.objectTemp > tempMax) tempMax = p.objectTemp; }
    }
  }

  if (maxPoints < 2) {
    return (
      <View style={[styles.fallback, { width, height }]}>
        <Text style={styles.fallbackText}>{t("kabuk.grafik.veriBekleniyor")}</Text>
        {emptyHint ? <Text style={styles.fallbackText}>{emptyHint}</Text> : null}
      </View>
    );
  }

  // Kapalı seride min/max Infinity kalır → eksen etiketleri "NaN" basardı (web canvas ile aynı hata).
  if (!Number.isFinite(magMin) || !Number.isFinite(magMax)) { magMin = 0; magMax = 1; }
  if (!Number.isFinite(tempMin) || !Number.isFinite(tempMax)) { tempMin = 0; tempMax = 1; }
  if (magMin === magMax) { magMin -= 0.1; magMax += 0.1; }
  if (tempMin === tempMax) { tempMin -= 1; tempMax += 1; }
  const magRange = magMax - magMin || 1;
  const tempRange = tempMax - tempMin || 1;

  // ORTAK zaman penceresi (web canvas ile aynı gerekçe): veri akışı durmuş bobinin eğrisi
  // grafiğin tamamına yayılıp sağ uçta "canlı" görünmesin.
  const tMin = g ? g.bas : Infinity, tMax = g ? g.son : -Infinity;
  const timeAxisOk = g !== null;
  const tRange = timeAxisOk ? tMax - tMin : 1;
  const xAt = (i: number, n: number, p?: SensorDataPoint) =>
    timeAxisOk && p && Number.isFinite(Number(p.timestamp))
      ? PAD.left + ((Number(p.timestamp) - tMin) / tRange) * plotW
      : PAD.left + (n > 1 ? i / (n - 1) : 0) * plotW;
  const yMag = (v: number) => PAD.top + plotH - ((v - magMin) / magRange) * plotH;
  const yTemp = (v: number) => PAD.top + plotH - ((v - tempMin) / tempRange) * plotH;

  return (
    <View style={styles.wrap}>
      <Svg width={width} height={height}>
        <Rect x={0} y={0} width={width} height={height} fill="#0a0f1e" />
        {Array.from({ length: 6 }, (_, i) => {
          const y = PAD.top + (plotH / 5) * i;
          return <Line key={`h${i}`} x1={PAD.left} y1={y} x2={PAD.left + plotW} y2={y} stroke="#1e293b" strokeWidth={1} />;
        })}
        {Array.from({ length: 9 }, (_, i) => {
          const x = PAD.left + (plotW / 8) * i;
          return <Line key={`v${i}`} x1={x} y1={PAD.top} x2={x} y2={PAD.top + plotH} stroke="#1e293b" strokeWidth={1} />;
        })}
        {series.map(({ id, pts }) => {
          if (pts.length < 2) return null;
          const color = COIL_COLORS[(id - 1) % 8];
          const n = pts.length;
          // D1.90: ölçülmeyen nokta çizgiye girmez (0'a düşen sahte çizgi yok); son-değer ucu yalnız ölçülmüşse.
          const magStr = pts.flatMap((p, i) => (noktaOlculdu(p, "magneticMt") ? [`${xAt(i, n, p)},${yMag(p.magneticMt)}`] : [])).join(" ");
          const tempStr = pts.flatMap((p, i) => (noktaOlculdu(p, "objectTemp") ? [`${xAt(i, n, p)},${yTemp(p.objectTemp)}`] : [])).join(" ");
          const lastMag = pts[pts.length - 1];
          const sonOlculdu = noktaOlculdu(lastMag, "magneticMt");
          return (
            <G key={id}>
              {showMagnetic && magStr ? <Polyline points={magStr} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {showTemp && tempStr ? <Polyline points={tempStr} fill="none" stroke={color} strokeWidth={1} strokeDasharray="4,4" strokeLinecap="round" strokeLinejoin="round" /> : null}
              {showMagnetic && sonOlculdu ? <Circle cx={xAt(n - 1, n, lastMag)} cy={yMag(lastMag.magneticMt)} r={5.5} fill={color} opacity={0.25} /> : null}
              {showMagnetic && sonOlculdu ? <Circle cx={xAt(n - 1, n, lastMag)} cy={yMag(lastMag.magneticMt)} r={3} fill={color} /> : null}
            </G>
          );
        })}
        {Array.from({ length: 5 }, (_, i) => {
          const val = magMin + (magRange / 4) * i;
          const y = PAD.top + plotH - (plotH / 4) * i;
          return <SvgText key={`ml${i}`} x={PAD.left - 6} y={y + 4} fill="#22c55e" fontSize={rf(11)} textAnchor="end">{val.toFixed(1)}</SvgText>;
        })}
        {showTemp ? Array.from({ length: 5 }, (_, i) => {
          const val = tempMin + (tempRange / 4) * i;
          const y = PAD.top + plotH - (plotH / 4) * i;
          return <SvgText key={`tl${i}`} x={PAD.left + plotW + 6} y={y + 4} fill="#fb923c" fontSize={rf(11)} textAnchor="start">{val.toFixed(1)}</SvgText>;
        }) : null}
        <Rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="none" stroke="#334155" strokeWidth={1} />
        {/* ZG-1: zaman ekseni — anlık saat etiketleri */}
        {timeAxisOk
          ? zamanIsaretleri(tMin, tMax, plotW).map((is) => {
            const x = PAD.left + ((is.t - tMin) / tRange) * plotW;
            return (
              <G key={`z${is.t}`}>
                <Line x1={x} y1={PAD.top + plotH} x2={x} y2={PAD.top + plotH + 4} stroke="#475569" strokeWidth={1} />
                <SvgText x={x} y={PAD.top + plotH + 16} fill="#94a3b8" fontSize={rf(11)} textAnchor="middle">{is.metin}</SvgText>
              </G>
            );
          })
          : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 8, overflow: "hidden" },
  fallback: {
    backgroundColor: "#0a0f1e",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  fallbackText: { color: colors.textMuted, fontSize: rf(14), textAlign: "center" },
});
