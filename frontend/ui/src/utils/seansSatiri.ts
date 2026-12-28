// Author: mertaygn, cglrgrkn
/**
 * Seans satırının SAF yardımcıları (R243 D:G5b-4b) — Seans Geçmişi listesi (`TreatmentHistoryScreen`) ve hasta sayfası (`HastaSayfasi`,
 * UX-024) AYNI kaynaktan yazar: durum etiketi (`STATUS_ANAHTARLARI` — sunucu sözlüğüyle eşliği `backend/server/tests/test_seans_durum_etiketi.py`),
 * tarih (UX-077 tek biçim), "gerçekleşen / planlanan" süre (SHP-10). Ekran dosyasında kalsalardı hasta sayfası Geçmiş ekranını (ve onun
 * indirme / paylaşım yerel modüllerini) Hastalar ekranına taşırdı.
 */
import i18n from "i18next";
import type { TFunction } from "i18next";
import { bobinAyarOzeti } from "@/utils/bobinAyarAraligi";
import { gecmisBaslatmaTuruOku } from "@/types/domain";
import { hedefEtiketi, modEtiketi, nedenliDurum } from "@/utils/seansDegerEtiketi";
import { tarihSaatMetni } from "@/utils/tarihBicimi";
import { measureText } from "@/utils/measureText";
import { kisaSeansSaniyesi } from "@/utils/seansSuresi";
import { kayitYogunlugu } from "@/utils/yogunlukGosterimi";

// Backend ham seans durumlarını (İngilizce) görüntüleme için Türkçeye çevirir.
// NOT: Yalnızca gösterim amaçlıdır; backend ham değerleri (renk/durum mantığı) değiştirilmez.
export const STATUS_ANAHTARLARI: Record<string, string> = {
  completed: "seans.durum.completed",
  active: "seans.durum.active",
  running: "seans.durum.running",
  in_progress: "seans.durum.in_progress",
  pending: "seans.durum.pending",
  stopped: "seans.durum.stopped",
  interrupted: "seans.durum.interrupted",
  aborted_recovered: "seans.durum.aborted_recovered",
  cancelled: "seans.durum.cancelled",
  canceled: "seans.durum.canceled",
  error: "seans.durum.error",
  failed: "seans.durum.failed",
  success: "seans.durum.success",
  // ⚠️ ÜRETİMDE KULLANILAN AMA HARİTADA OLMAYAN İKİ DURUM (2026-09-12'de bulundu):
  // backend bunları gerçekten yazıyor (acil durdurma / güç kesintisi mutabakatı) ama
  // harita çeviremediği için ekranda ham "Emergency_stopped" görünüyordu.
  emergency_stopped: "seans.durum.emergency_stopped",
  aborted_due_to_power: "seans.durum.aborted_due_to_power",
  // ⚠️ Donanım komutu reddetti → seans HİÇ başlamadı. "Tamamlandı" yazmak,
  // uygulanmamış bir tedaviyi uygulanmış olarak belgelemek olurdu.
  hardware_rejected: "seans.durum.hardware_rejected",
  // Y207 (S-D5.3): kanıtı 3 açılış boyunca okunamayan seans — süre / doz bilinmiyor (uydurulmadı).
  aborted_duration_unknown: "seans.durum.aborted_duration_unknown"
};

export type SeansZamani = { started_epoch?: number | null; session_date?: string; start_time?: string };
/** `started_epoch` varsa ondan (yerel saat), yoksa `session_date` + `start_time` — tek çözüm (tarih / gün / saat aynı girdiden). */
export const zamanGirdisi = (s: SeansZamani): string | number =>
  typeof s.started_epoch === "number" && Number.isFinite(s.started_epoch)
    ? s.started_epoch * 1000
    : `${s.session_date ?? ""} ${s.start_time ?? ""}`.trim();

/** ODD K-8 · Y295: kart tarihi etkin dilin biçiminde — `started_epoch` varsa ondan, yoksa `session_date` + `start_time` (yerel saat).
 *  UX-077 (Y562): TEK biçim `utils/tarihBicimi` (TR "18.11.2026 14:47" · EN "18/11/2026 14:47", virgülsüz); bozuk değer ham. */
export function seansTarihi(s: SeansZamani): string {
  const g = zamanGirdisi(s);
  return g === "" ? "" : tarihSaatMetni(g);
}

/** Durum etiketi (ham sunucu kodu → etkin dilin metni; nedenli). Hasta sayfası (UX-024) da kullanır — tek kaynak. */
export function statusEtiketi(status?: string, neden?: string | null, kapanis?: string | null): string {
  if (!status) return i18n.t("ai.deger.unknown");
  const key = status.toLowerCase();
  const anahtar = STATUS_ANAHTARLARI[key];
  // YS2 a (B1): AI Pro durdurma nedeni → "Durduruldu (plaka kaydı)" (PDF / CSV ile aynı kaynak ve etiket).
  if (typeof anahtar === "string") return nedenliDurum(i18n.t, i18n.t(anahtar as never) as string, neden, kapanis);
  // Bilinmeyen durumu en azından okunaklı göster (ilk harf büyük).
  return status.charAt(0).toUpperCase() + status.slice(1);
}

/** SHP-10: süre "gerçekleşen / planlanan" ("4 sn / 20 dk", "3 / 30 dk"); plan yoksa ya da gerçekleşen planı tutuyorsa tek değer ("30 dk").
 *  Gerçekleşen bilinmiyorsa (sürüyor / Y207 süre bilinmiyor) süre YAZILMAZ — plan gerçekleşmiş gibi gösterilmez. */
export function seansSureMetni(
  t: TFunction,
  s: { duration_minutes?: number | null; treatment_duration?: string | number | null; start_time?: string; end_time?: string; surus_sn?: number | null },
): string | null {
  const kisaSn = kisaSeansSaniyesi(s);
  const planHam = Number(String(s.treatment_duration ?? "").replace(",", "."));
  const plan = Number.isFinite(planHam) && planHam > 0 ? Math.round(planHam) : null;
  if (kisaSn !== null) return plan ? t("seans.gecmis.sureSnPlan", { s: kisaSn, plan }) : t("seans.detay.sureSn", { s: kisaSn });
  if (typeof s.duration_minutes !== "number" || !Number.isFinite(s.duration_minutes)) return null;
  const sure = s.duration_minutes;
  return plan && sure < plan ? t("seans.gecmis.sureDkPlan", { sure, plan }) : t("seans.gecmis.sureDk", { sure });
}

/** KT1c (Y411 AYNEN): bobin ayarlı seansın değer aralığı ipucu (detay ve PDF ile aynı aralık); toplu türde gelen aralık gösterilmez. */
export function bobinAraligiMetni(t: TFunction, session: any): string | null {
  const aralik = gecmisBaslatmaTuruOku(session.baslatma_turu) === "bobin" ? session.bobin_ayar_araligi : null;
  return aralik ? bobinAyarOzeti(t, aralik) : null;
}

/** SHP-10 değer özeti — BOŞ ALAN YAZILMAZ (Hedef "-", Yoğunluk "—" yok), frekans TEK yerde (bobin ayarlıysa aralık ipucunun içinde). */
export function seansDegerOzeti(t: TFunction, session: any): string {
  const parcalar: string[] = [];
  const mod = modEtiketi(t, session.treatment_mode || "");
  if (mod) parcalar.push(mod);
  const hedef = hedefEtiketi(t, session.target_condition || "");
  if (hedef) parcalar.push(hedef);
  // DT-K2 (istem 100 · Y395): bobin ayarlı seansta üst satırın frekansı hiçbir bobine gitmedi → frekans yalnız aralık ipucunda (rozetin
  // yanında); öteki seanslarda kaydın tek frekansı burada.
  if (!bobinAraligiMetni(t, session) && Number(session.frequency_hz) > 0) parcalar.push(`${measureText(Number(session.frequency_hz))} Hz`);
  // D1.89 · B-6.27 · UX-026: reçete CİHAZA GÖNDERİLMEZ → "(kayıt)"; reçetesiz seansta satır YOK.
  if (kayitYogunlugu(session.intensity_mt) !== "—") parcalar.push(t("seans.gecmis.ozetSiddet", { deger: kayitYogunlugu(session.intensity_mt) }));
  return parcalar.join(" · ");
}
