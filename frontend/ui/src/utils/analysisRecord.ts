// Author: mertaygn, cglrgrkn
/** Yapay zekâ geçmişindeki bir kaydın okunuşu: zamanı, adı, ağrı puanı ve hayvan sahibine söylenen sonuç — satır, ayrıntı ve arama aynı yerden. */
import i18n from "i18next";
import type { ReviewStatus } from "@/components/domain/AiReviewControls";
import { aiOzetGosterimi } from "@/utils/aiOzetGosterimi";
import { fgsBandi, type FgsBant } from "@/utils/fgsBandi";
import { hastalikAciklamasi } from "@/utils/hastalikAciklamasi";
import { saatMetni, tarihMetni, tarihSaatMetni, type TarihGirdisi } from "@/utils/tarihBicimi";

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

export const recordModule = (r: Pick<AnalysisRecord, "module_label" | "module_id">): string => r.module_label || r.module_id || "AI";

interface ResultDetail {
  fgs_total?: unknown; detected?: boolean; nokta_gorunurlugu_dogrulanmadi?: unknown;
  /** cat_sound: en olası sınıf. */
  top_1_class?: unknown;
  /** disease: olasılığa göre sıralı liste. */
  results?: { disease?: unknown }[];
}
const detail = (r: AnalysisRecord) => r.result_detail as ResultDetail | null;

/** Kedi yüzü ağrı puanı (0–10); puanı olmayan ya da yüzü bulunamamış kayıtta null. */
export function recordPain(r: AnalysisRecord): { score: number; band: Exclude<FgsBant, "tespitYok"> } | null {
  const score = detail(r)?.fgs_total;
  if (typeof score !== "number") return null;
  const band = fgsBandi({ fgs_total: score, detected: detail(r)?.detected });
  return band === "tespitYok" ? null : { score, band };
}

/** Yanıt "yüz noktalarının görünürlüğü doğrulanmadı" diyor mu (D1.E09)? */
export const faceUnverified = (r: AnalysisRecord): boolean => detail(r)?.nokta_gorunurlugu_dogrulanmadi === true;

/** Kedi sesinin sınıfı → Kedim'in ses sonucunda yazan başlık. */
const SOUND_MOOD: Readonly<Record<string, () => string>> = {
  Happy: () => i18n.t("ai.ses.oneri.mutlu.baslik"),
  Resting: () => i18n.t("ai.ses.oneri.sakin.baslik"),
  MotherCall: () => i18n.t("ai.ses.oneri.anneCagrisi.baslik"),
  Mating: () => i18n.t("ai.ses.oneri.ciftlesme.baslik"),
  HuntingMind: () => i18n.t("ai.ses.oneri.avOyun.baslik"),
  Warning: () => i18n.t("ai.ses.oneri.uyari.baslik"),
  Defence: () => i18n.t("ai.ses.oneri.savunma.baslik"),
  Angry: () => i18n.t("ai.ses.oneri.kizgin.baslik"),
  Fighting: () => i18n.t("ai.ses.oneri.kavga.baslik"),
  Paining: () => i18n.t("ai.ses.oneri.agri.baslik"),
};

/** Ses ve belirti sonucunun günlük adı; tanınmayan sonuçta boş. */
function everydayResult(r: AnalysisRecord): string {
  if (r.module_id === "cat_sound") return SOUND_MOOD[String(detail(r)?.top_1_class)]?.() ?? "";
  if (r.module_id === "disease") return hastalikAciklamasi(String(detail(r)?.results?.[0]?.disease ?? ""));
  return "";
}

/** Hayvan sahibinin satırında sonuç günlük dille yazar (tasarım s. 121); karşılığı yoksa kayıttaki özet, o da yoksa modülün adı. */
export function ownerResult(r: AnalysisRecord): string {
  const pain = recordPain(r);
  if (!pain) return everydayResult(r) || aiOzetGosterimi(r.result_summary) || recordModule(r);
  return pain.band === "agriYok" ? i18n.t("ai.hayvanSahibi.ozet.agriYok") : pain.band === "hafif" ? i18n.t("ai.hayvanSahibi.ozet.hafif") : i18n.t("ai.hayvanSahibi.ozet.agri");
}

/** Hekimin sonuç başlığı: ağrı puanında bandın adı, öteki modüllerde kayıttaki özet. */
export function clinicianResult(r: AnalysisRecord): string {
  const pain = recordPain(r);
  if (!pain) return aiOzetGosterimi(r.result_summary);
  const s = pain.score;
  switch (pain.band) {
    case "agriYok": return i18n.t("ai.fgs.agriYok.baslik", { s });
    case "hafif": return i18n.t("ai.fgs.hafif.baslik", { s });
    case "orta": return i18n.t("ai.fgs.orta.baslik", { s });
    case "siddetli": return i18n.t("ai.fgs.siddetli.baslik", { s });
  }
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
