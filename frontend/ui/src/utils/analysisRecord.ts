// Author: mertaygn, cglrgrkn
/** Yapay zekâ geçmişindeki bir kaydın okunuşu: zamanı, adı, ağrı puanı ve hayvan sahibine söylenen sonuç — satır, ayrıntı ve arama aynı yerden. */
import i18n from "i18next";
import type { ReviewStatus } from "@/components/domain/AiReviewControls";
import { aiOzetGosterimi } from "@/utils/aiSummaryView";
import { etkinBicimYereli } from "@/i18n/lang";
import { catSoundAdvice } from "@/utils/catSound";
import { probabilityText } from "@/utils/confBand";
import { hastalikAciklamasi } from "@/utils/diseaseHint";
import { fgsBandi, type FgsBant } from "@/utils/fgsBand";
import { clinicianPainText, faceVerified, ownerPainText, painFreeUnverified } from "@/utils/painWording";
import { saatMetni, tarihMetni, tarihSaatMetni, type TarihGirdisi } from "@/utils/dateFormat";

/** Şifreli `ai_analyses` tablosundan bir kayıt (sunucu `get_ai_log`); `result_detail` modüle göre değişen ham sonuçtur. */
export interface AnalysisRecord {
  id: number;
  created_at: string;
  mode: string;
  module_id: string;
  module_label: string;
  patient_name: string;
  /** Hastanın opak kimliği (2026-09-12 taşıması; eski kayıtlarda boş). D2.71: süzme bununla — ad değil. */
  patient_uuid?: string;
  /** Analizi yapan hekim ("Benim / Tüm Klinik" kapsamı). */
  operator_email: string;
  input_type: string;
  result_summary: string;
  result_detail: unknown;
  confidence: number | null;
  /** Hekim değerlendirmesi: yapay zekâ çıktısı öneridir, karar hekimin. */
  review_status?: ReviewStatus;
  review_note?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  /** Y126: liste ucu önceki değerlendirmelerin yalnız SAYISINI taşır (metinler kayıt ayrıntısında — Y122). */
  review_history_count?: number;
}

/** Sonucu okumak için kaydın yeten alanları: geçmiş kaydı da "son analiz" kaydı da verir. */
export type RecordedResult = { [K in "module_id" | "module_label" | "result_summary"]?: AnalysisRecord[K] | null } & { result_detail?: unknown };

/**
 * Kaydın zamanı her zaman ISO dizgesi olmayabilir: saniye ya da milisaniye epoch da gelir. BG7: saat dilimi eki ("Z", "+03:00") KORUNUR —
 * atılınca UTC saat yerel saatmiş gibi yazılıyordu (onay saati 3 saat geri). Yalnız kesirli saniye düşer.
 */
function moment(value: unknown): TarihGirdisi {
  if (value == null || value === "") return null;
  if (typeof value === "number" || /^\d+$/.test(String(value))) {
    const n = Number(value);
    const date = new Date(n < 1e12 ? n * 1000 : n); // 10 haneli epoch = saniye
    if (!isNaN(date.getTime())) return date;
  }
  return String(value).replace(/^(.{19})\.\d+/, "$1");
}

/** Boş zaman boş yazılır ("—" değil). */
const written = (value: unknown, format: (g: TarihGirdisi) => string): string => {
  const m = moment(value);
  return m == null ? "" : format(m);
};
export const recordDateTime = (value: unknown): string => written(value, tarihSaatMetni);
export const recordDay = (value: unknown): string => written(value, tarihMetni);
export const recordClock = (value: unknown): string => written(value, saatMetni);

export const recordModule = (r: RecordedResult): string => r.module_label || r.module_id || "AI";

interface ResultDetail {
  fgs_total?: unknown; detected?: boolean; nokta_gorunurlugu_dogrulanmadi?: unknown;
  /** cat_sound: en olası sınıf. */
  top_1_class?: unknown;
  /** disease: olasılığa göre sıralı liste. */
  results?: { disease?: unknown; probability?: unknown }[];
}
const detail = (r: RecordedResult) => r.result_detail as ResultDetail | null | undefined;

/** Ayrıntısı yazılmamış eski kayıtta puan yalnız özettedir: "FGS 1/10 (Ağrı yok)". */
const SCORE_IN_SUMMARY = /^FGS (\d+(?:[.,]\d+)?)\/10/;

/** Kedi yüzü ağrı puanı (0–10); puanı olmayan ya da yüzü bulunamamış kayıtta null. */
export function recordPain(r: RecordedResult): { score: number; band: Exclude<FgsBant, "tespitYok"> } | null {
  const written = SCORE_IN_SUMMARY.exec(r.result_summary ?? "")?.[1];
  const score = detail(r)?.fgs_total ?? (written ? Number(written.replace(",", ".")) : null);
  if (typeof score !== "number") return null;
  const band = fgsBandi({ fgs_total: score, detected: detail(r)?.detected });
  return band === "tespitYok" ? null : { score, band };
}

/** Yanıt "yüz noktalarının görünürlüğü doğrulanmadı" diyor mu (D1.E09)? */
export const faceUnverified = (r: AnalysisRecord): boolean => detail(r)?.nokta_gorunurlugu_dogrulanmadi === true;

/** Ses ve belirti sonucunun günlük adı; tanınmayan sonuçta boş. Hastalık, sonuç kartındaki gibi olasılığıyla yazar: kesin tanı değildir. */
function everydayResult(r: RecordedResult): string {
  if (r.module_id === "cat_sound") return catSoundAdvice(detail(r)?.top_1_class)?.title ?? "";
  if (r.module_id !== "disease") return "";
  const top = detail(r)?.results?.[0];
  const name = hastalikAciklamasi(String(top?.disease ?? ""));
  return name && typeof top?.probability === "number" ? `${name} · ${probabilityText(top.probability)}` : "";
}

/** Hayvan sahibine sonuç günlük dille (tasarım s. 121); karşılığı yoksa kayıttaki özet, o da yoksa boş. */
export function ownerSentence(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain ? ownerPainText(pain.band, faceVerified(r.result_detail)) : everydayResult(r) || aiOzetGosterimi(r.result_summary);
}

/** Hayvan sahibinin satırı ve ayrıntı başlığı: sonuç, yoksa modülün adı. */
export const ownerResult = (r: RecordedResult): string => ownerSentence(r) || recordModule(r);

/** Hekimin sonuç başlığı: ağrı puanında bandın adı, öteki modüllerde kayıttaki özet. */
export function clinicianResult(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain ? clinicianPainText(pain.band, faceVerified(r.result_detail)) : aiOzetGosterimi(r.result_summary);
}

/** Kayıttaki kısa özet ("FGS 2/10 (Hafif)"): satır, arama, "son analiz". Yüz doğrulanmadıysa özetteki "Ağrı yok" yerine görülmediği yazar. */
export function recordSummary(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain && painFreeUnverified({ ...detail(r), fgs_total: pain.score })
    ? i18n.t("ai.sonucOzeti.agriYokDogrulanmadi", { s: pain.score.toLocaleString(etkinBicimYereli()) })
    : aiOzetGosterimi(r.result_summary);
}

/** Kayıtlar günlere bölünür; listenin sırası korunur (sunucu yeniden eskiye verir). */
export function groupByDay(records: AnalysisRecord[]): { day: string; records: AnalysisRecord[] }[] {
  const groups: { day: string; records: AnalysisRecord[] }[] = [];
  for (const record of records) {
    const day = recordDay(record.created_at) || "—";
    const last = groups[groups.length - 1];
    if (last?.day === day) last.records.push(record);
    else groups.push({ day, records: [record] });
  }
  return groups;
}
