// Author: mertaygn, cglrgrkn
/**
 * Canlı grafikte NE çizileceği: eksen yazıları, saatler, çizgiler ve çizgi uçlarındaki adlar. Bilgisayar (tuval) ve telefon (SVG) aynı
 * sonucu çizer. Bir grafik TEK büyüklük gösterir (mT ya da °C); bobinin adı ve son değeri çizginin ucunda yazar (tasarım s. 61).
 *
 * Ölçülmeyen nokta (D1.90: WS'te 0.0 gelir) eksene ve çizgiye girmez; araya girerse çizgi kesilir, 0'a düşen sahte çizgi olmaz. Çizginin ucu
 * serinin GERÇEK son zamanındadır: veri akışı duran bobin sağ kenarda "şu anki değer" gibi durmaz.
 */
import type { CoilSensorHistory, SensorDataPoint } from "@/types/domain";
import { cizimAlani, gorunurAralik, hesaplaPad, zamanIsaretleri, type Pad, type ZamanPenceresi } from "@/components/visual/chartLayout";
import { ondalikMetni } from "@/i18n/lang";
import { alanGosterilebilir } from "@/utils/fieldRead";

export type ChartField = "magneticMt" | "objectTemp";

export interface ChartInput {
  history: CoilSensorHistory;
  coils: Iterable<number>;
  field: ChartField;
  /** Çizginin ucundaki ad. */
  name: (id: number) => string;
  width: number;
  height: number;
  fontSize: number;
  pencere?: ZamanPenceresi;
  /** Telefonda çizim maliyeti: çizgi başına en çok bu kadar nokta. */
  maxPoints?: number;
}

export interface ChartPoint { x: number; y: number }
export interface ChartLine { id: number; segments: ChartPoint[][]; end: ChartPoint; name: string; value: string; labelY: number }
export interface ChartModel {
  pad: Pad;
  plotW: number;
  plotH: number;
  ticks: { y: number; text: string }[];
  times: { x: number; text: string }[];
  lines: ChartLine[];
  /** Görünür zaman aralığı (sn); eski sunucu zaman göndermiyorsa null: noktalar sırayla dizilir, saat yazılmaz. */
  span: { bas: number; son: number } | null;
}

/** Değer hiç değişmiyorsa eksen bu kadar açılır; çizgi ortada kalır. */
const FLAT_SPREAD: Record<ChartField, number> = { magneticMt: 0.1, objectTemp: 1 };
/** Çizgi ucundaki son değerin basamağı (yandaki tabloyla aynı). */
const VALUE_DECIMALS: Record<ChartField, number> = { magneticMt: 2, objectTemp: 1 };

/** Okunur eksen sayıları: 1 · 2 · 5'in katları, hepsi aynı basamakla; eksende en az `count` aralık sığar. */
export function axisTicks(min: number, max: number, count: number): { value: number; decimals: number }[] {
  const raw = ((max - min) / count) * (1 + 1e-9);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [5, 2, 1].find((k) => k * magnitude <= raw)! * magnitude;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const out: { value: number; decimals: number }[] = [];
  // `+ 0`: eksi sıfır "-0" diye yazılırdı.
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) out.push({ value: i * step + 0, decimals });
  return out;
}

/** Yazılar en az `gap` arayla: önce aşağı itilir, tabana sığmayan yukarı döner. */
function spread(lines: ChartLine[], gap: number, bottom: number) {
  const sorted = [...lines].sort((a, b) => a.labelY - b.labelY);
  for (let i = 1; i < sorted.length; i++) sorted[i].labelY = Math.max(sorted[i].labelY, sorted[i - 1].labelY + gap);
  sorted.forEach((l, i) => { l.labelY = Math.min(l.labelY, bottom - (sorted.length - 1 - i) * gap); });
}

const time = (p: SensorDataPoint) => Number(p.timestamp);
const isMeasured = (p: SensorDataPoint, field: ChartField) => alanGosterilebilir({ measuredFields: p.olculen }, field) && Number.isFinite(p[field]);

/** Görünür aralık ve o aralıkta çizgisi olan bobinler (en az iki ölçülmüş nokta). */
function drawnRows({ history, coils, field, pencere }: Pick<ChartInput, "history" | "coils" | "field" | "pencere">) {
  const all = [...coils].map((id) => ({ id, points: history[id] ?? [] }));

  let first = Infinity, last = -Infinity;
  for (const { points } of all) {
    for (const p of points) {
      if (!Number.isFinite(time(p))) continue;
      first = Math.min(first, time(p));
      last = Math.max(last, time(p));
    }
  }
  const span = gorunurAralik(first, last, pencere);
  const rows = all
    .map(({ id, points }) => ({ id, points: span ? points.filter((p) => !Number.isFinite(time(p)) || (time(p) >= span.bas && time(p) <= span.son)) : points }))
    .filter(({ points }) => points.filter((p) => isMeasured(p, field)).length > 1);
  return { span, rows };
}

/** Grafik o anki ölçümü mü çiziyor: çizgisi olan bir bobinin son noktası ölçülmüş. Geçmişten seçilen aralık canlı değildir. */
export function drawsLive(input: Parameters<typeof drawnRows>[0]): boolean {
  return input.pencere?.tip !== "sabit" && drawnRows(input).rows.some(({ points }) => isMeasured(points[points.length - 1], input.field));
}

/** Çizilecek en az iki ölçülmüş nokta yoksa null: "veri bekleniyor". */
export function chartModel({ history, coils, field, name, width, height, fontSize, pencere, maxPoints = Infinity }: ChartInput): ChartModel | null {
  const measured = (p: SensorDataPoint) => isMeasured(p, field);
  const { span, rows } = drawnRows({ history, coils, field, pencere });
  if (rows.length === 0) return null;

  let min = Infinity, max = -Infinity;
  for (const { points } of rows) {
    for (const p of points.filter(measured)) {
      min = Math.min(min, p[field]);
      max = Math.max(max, p[field]);
    }
  }
  const margin = min === max ? FLAT_SPREAD[field] : (max - min) * 0.08;
  min -= margin;
  max += margin;

  const labels = rows.map(({ id, points }) => ({ name: name(id), value: ondalikMetni([...points].reverse().find(measured)![field], VALUE_DECIMALS[field]) }));
  const pad = hesaplaPad(width, fontSize, Math.max(...labels.map((l) => l.name.length + 1 + l.value.length)));
  const { genislik: plotW, yukseklik: plotH } = cizimAlani(width, height, pad);
  const yOf = (v: number) => pad.top + plotH * (1 - (v - min) / (max - min));
  const xOfTime = (t: number, s: { bas: number; son: number }) => pad.left + ((t - s.bas) / (s.son - s.bas)) * plotW;

  const lines = rows.map(({ id, points }, k): ChartLine => {
    const step = Math.ceil(points.length / maxPoints) || 1;
    const segments: ChartPoint[][] = [];
    let end: ChartPoint = { x: pad.left, y: pad.top };
    let drawing = false;
    points.forEach((p, i) => {
      if (!measured(p)) { drawing = false; return; }
      const x = span && Number.isFinite(time(p)) ? xOfTime(time(p), span) : pad.left + (i / (points.length - 1)) * plotW;
      end = { x, y: yOf(p[field]) };
      if ((points.length - 1 - i) % step !== 0) return; // sondan seyreltilir: son ölçüm her zaman çizgide
      if (!drawing) segments.push([]);
      drawing = true;
      segments[segments.length - 1].push(end);
    });
    return { id, segments, end, ...labels[k], labelY: end.y };
  });
  spread(lines, fontSize * 1.3, pad.top + plotH);

  return {
    pad, plotW, plotH, lines, span,
    ticks: axisTicks(min, max, Math.max(2, Math.round(plotH / 110))).map(({ value, decimals }) => ({ y: yOf(value), text: ondalikMetni(value, decimals) })),
    times: span ? zamanIsaretleri(span.bas, span.son, plotW, fontSize * 7).map(({ t, metin }) => ({ x: xOfTime(t, span), text: metin })) : [],
  };
}
