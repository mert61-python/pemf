// Author: mertaygn, cglrgrkn
/**
 * SHP-10 (Y550, sahip onaylı) — Seans Geçmişi satırının DURUM RENGİ tek kaynaktan: tamamlandı yeşil · durduruldu sarı · iptal gri ·
 * acil durdurma / hata kırmızı · sürüyor mavi. Ham sunucu durumu (İngilizce kod) → ton; bilinmeyen durum GRİ (iyi / kötü uydurulmaz).
 * ⚠️ Donanımın reddettiği (hiç başlamamış) ve süresi / gücü kesilmiş seans kırmızıdır — "tamamlandı" yeşiliyle karışmaz.
 */
export type SeansDurumTonu = "iyi" | "dikkat" | "gri" | "kotu" | "suruyor";

const TONLAR: Record<string, SeansDurumTonu> = {
  completed: "iyi",
  success: "iyi",
  stopped: "dikkat",
  interrupted: "dikkat",
  aborted_recovered: "dikkat",
  cancelled: "gri",
  canceled: "gri",
  pending: "gri",
  emergency_stopped: "kotu",
  error: "kotu",
  failed: "kotu",
  hardware_rejected: "kotu",
  aborted_due_to_power: "kotu",
  aborted_duration_unknown: "kotu",
  active: "suruyor",
  running: "suruyor",
  in_progress: "suruyor",
};

export function seansDurumTonu(durum: string | null | undefined): SeansDurumTonu {
  return TONLAR[String(durum ?? "").trim().toLowerCase()] ?? "gri";
}
