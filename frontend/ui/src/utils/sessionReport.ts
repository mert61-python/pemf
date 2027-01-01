// Author: mertaygn, cglrgrkn
/** Raporlar ekranının sayıları: sunucu yanıtı → ekranın çizdiği özet. Eksik ya da bozuk alan ekranı çökertmez, uydurma sayı da üretmez. */
import { ayAdi, gunAyMetni, tarihMetni } from "@/utils/dateFormat";

export interface DayCount {
  date: unknown;
  count: number;
}

export interface ModeShare {
  mode: string;
  count: number;
  percent: number;
}

export interface SessionReport {
  total: number;
  completed: number;
  /** Durdurulan ve iptal edilen; bilinmiyorsa null. */
  stopped: number | null;
  averageMinutes: number;
  /** En eski gün başta. */
  days: DayCount[];
  /** Çok seanslıdan aza. */
  modes: ModeShare[];
}

const amount = (v: unknown): number => Math.max(0, Number(v) || 0);

/** Şu an süren seans: toplamda vardır, ne tamamlandı ne durduruldu. Durdurulanlar bilinmiyorsa 0 (iddia edilmez). */
export const runningSessions = (r: SessionReport): number => (r.stopped === null ? 0 : Math.max(0, r.total - r.completed - r.stopped));

export function modeShares(distribution: unknown): ModeShare[] {
  if (!distribution || typeof distribution !== "object") return [];
  const entries = Object.entries(distribution).map(([mode, n]) => ({ mode, count: amount(n) }));
  const total = entries.reduce((sum, e) => sum + e.count, 0);
  return entries.sort((a, b) => b.count - a.count).map((e) => ({ ...e, percent: total > 0 ? Math.round((e.count / total) * 100) : 0 }));
}

/** `/kpi/summary` yanıtı; tanınmıyorsa null. Sunucu günleri yeniden eskiye gönderir. */
export function readSummary(data: any): SessionReport | null {
  if (typeof data?.totalSessions !== "number") return null;
  const days: any[] = Array.isArray(data.last7Days) ? data.last7Days : [];
  return {
    total: data.totalSessions,
    completed: amount(data.completedSessions),
    stopped: amount(data.stoppedSessions),
    averageMinutes: amount(data.avgDurationMin),
    days: days.map((d) => ({ date: d?.date, count: amount(d?.count) })).reverse(),
    modes: modeShares(data.modeDistribution),
  };
}

/** Yedek kaynak `/history/statistics`: günleri, modları ve durdurulanları bilmez. */
export function readStatistics(data: any): SessionReport | null {
  if (!data) return null;
  return {
    total: amount(data.total_sessions),
    completed: amount(data.completed_sessions),
    stopped: null,
    averageMinutes: amount(data.avg_duration_minutes ?? data.average_duration),
    days: [],
    modes: [],
  };
}

export interface DayLabel {
  /** "21.12" */
  text: string;
  /** Dar grafikte yalnız gün: "21" */
  short: string;
  /** Ekran okuyucuya: "21.12.2026" */
  spoken: string;
  /** "Aralık"; tarih çözülemediyse null. */
  month: string | null;
}

/** Günün adı. Tarih "YYYY-MM-DD", saniye ya da milisaniye gelebilir; çözülemeyen değer olduğu gibi kısaltılır, uydurulmaz. */
export function dayLabel(date: unknown): DayLabel {
  const raw = typeof date === "string" ? date : "";
  const known = typeof date === "number" ? (date < 1e12 ? date * 1000 : date) : raw.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const text = gunAyMetni(known);
  if (text !== null) return { text, short: text.split(/\D/)[0], spoken: tarihMetni(known), month: ayAdi(known) };
  const rest = (raw.length >= 5 ? raw.slice(5) : raw) || "—";
  return { text: rest, short: rest, spoken: rest, month: null };
}

/** Grafikteki günlerin ayı: "Aralık"; hafta iki aya yayılırsa "Kasım – Aralık". */
export function monthSpan(labels: readonly DayLabel[]): string {
  return [...new Set(labels.map((l) => l.month).filter(Boolean))].join(" – ");
}

/** Çubuğun boyu: taban her zaman SIFIR (10 ile 11 seans neredeyse eşit görünür, abartılmaz); en çok seanslı gün bütün boyu alır. */
export function barHeight(count: number, max: number, full: number): number {
  return count > 0 ? Math.max(2, Math.round((full * count) / max)) : 0;
}
