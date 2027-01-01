// Author: mertaygn, cglrgrkn
/** Yapay zekâ geçmişindeki bir kaydın okunuşu: zamanı, adı, ağrı puanı ve hayvan sahibine söylenen sonuç — satır, ayrıntı ve arama aynı yerden. */
import i18n from "i18next";
import type { ReviewStatus } from "@/components/domain/AiReviewControls";
import { aiOzetGosterimi } from "@/utils/aiSummaryView";
import { etkinBicimYereli } from "@/i18n/lang";
import { catSoundAdvice } from "@/utils/catSound";
import { probabilityText } from "@/utils/confBand";
import { degerAdi } from "@/utils/aiDetail";
import { hastalikAciklamasi } from "@/utils/diseaseHint";
import { fgsBandi, type FgsBant } from "@/utils/fgsBand";
import { clinicianPainText, faceVerified, ownerPainText, painFreeUnverified } from "@/utils/painWording";
import { kayitBasligi } from "@/utils/resultHeadline";
import { recordUncertain } from "@/utils/resultTrust";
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

/** Hayvan sahibinin okuduğu adlar (Kedim'deki sözler): kayıttaki ad uzman dilinde ("Ağrı Analizi (FGS)"). Rapordaki eşi: `ai_report_items.OWNER_NAMES`. */
const OWNER_NAME = new Map<unknown, () => string>([
  ["landmark", () => i18n.t("ai.hayvanSahibi.agriSkoru")],
  ["cat_sound", () => i18n.t("ai.modul.kediSesi.ad")],
  ["disease", () => i18n.t("ai.hayvanSahibi.belirtiKaydi")],
]);

/** Kaydın modül adı. `owner` verilmeden çağrılamaz: BG42 bir ekranda düzelmiş, aynı adı yazan silme onayı ve ayrıntı atlanmıştı. */
export const recordModule = (r: RecordedResult, owner: boolean): string =>
  (owner && OWNER_NAME.get(r.module_id)?.()) || r.module_label || r.module_id || "AI";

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

/** Belirti kaydının en olası hastalığı: günlük adı, uzman adı, olasılığı; başka kayıtta, tanınmayan adda ya da olasılıksız sonuçta null. */
function topDisease(r: RecordedResult): { everyday: string; expert: string; probability: number } | null {
  const top = r.module_id === "disease" ? detail(r)?.results?.[0] : undefined;
  const everyday = hastalikAciklamasi(String(top?.disease ?? ""));
  return everyday && typeof top?.probability === "number" ? { everyday, expert: degerAdi(top.disease), probability: top.probability } : null;
}

/** Ses ve belirti sonucunun günlük adı; tanınmayan sonuçta boş. Hastalık, sonuç kartındaki gibi olasılığıyla yazar: kesin tanı değildir. */
function everydayResult(r: RecordedResult): string {
  if (r.module_id === "cat_sound") return catSoundAdvice(detail(r)?.top_1_class)?.title ?? "";
  const top = topDisease(r);
  return top ? `${top.everyday} · ${probabilityText(top.probability)}` : "";
}

/** Hayvan sahibine günlük adı yazılan hastalığın uzman adı (veterineriyle konuşurken); başka sonuçta boş. */
export const ownerExpertName = (r: RecordedResult): string => topDisease(r)?.expert ?? "";

/** BG42 · BG47: kayıttaki özet hayvan sahibine yüzdesiz ve kısaltmasız yazar: "Gastroenterit (%100)" → "Gastroenterit". */
const PERCENT = /\s*(?:·\s*)?\(?(?:%\s?\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s?%)\)?/g;
const ownerSummary = (r: RecordedResult): string => {
  const summary = aiOzetGosterimi(r.result_summary);
  // Puan `recordPain`de okunamadıysa yüz bulunamamıştır: "FGS 0/10" yazılmaz.
  return /^FGS\b/.test(summary) ? i18n.t("ai.sonucOzeti.yuzBulunamadi") : summary.replace(PERCENT, "").trim();
};

/** Hayvan sahibine sonuç günlük dille (tasarım s. 121); karşılığı yoksa kayıttaki özet, o da yoksa boş. */
export function ownerSentence(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain ? ownerPainText(pain.band, faceVerified(r.result_detail)) : everydayResult(r) || ownerSummary(r);
}

/** Hayvan sahibinin satırı ve ayrıntı başlığı: sonuç, yoksa modülün adı. */
export const ownerResult = (r: RecordedResult): string => ownerSentence(r) || recordModule(r, true);

/** Organ kaydının özeti veride "10 organ lokalize" durur; ekranda sonuç sayfasının sözüyle yazar. */
const ORGANS_IN_SUMMARY = /^(\d+) organ lokalize$/;
/** YENİ-B8: araştırma sonucu sonuç ekranının başlığıyla; başlığı kurulamayan (eski) kayıtta ve öteki modüllerde kayıttaki özet. */
function expertSummary(r: RecordedResult): string {
  const organs = ORGANS_IN_SUMMARY.exec(r.result_summary ?? "")?.[1];
  const text = kayitBasligi(r.module_id, r.result_detail) || (organs ? i18n.t("ai.organ.bulundu", { count: Number(organs) }) : aiOzetGosterimi(r.result_summary));
  return text && recordUncertain(r.module_id, r.result_detail) ? i18n.t("ai.sonucOzeti.guvenDusuk", { sonuc: text }) : text;
}

/** Uzmanın sonuç başlığı: ağrı puanında bandın adı, öteki modüllerde sonucun özeti. */
export function clinicianResult(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain ? clinicianPainText(pain.band, faceVerified(r.result_detail)) : expertSummary(r);
}

/** Kayıttaki kısa özet ("FGS 2/10 (Hafif)"): satır, arama, "son analiz". Yüz doğrulanmadıysa özetteki "Ağrı yok" yerine görülmediği yazar. */
export function recordSummary(r: RecordedResult): string {
  const pain = recordPain(r);
  return pain && painFreeUnverified({ ...detail(r), fgs_total: pain.score })
    ? i18n.t("ai.sonucOzeti.agriYokDogrulanmadi", { s: pain.score.toLocaleString(etkinBicimYereli()) })
    : expertSummary(r);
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
