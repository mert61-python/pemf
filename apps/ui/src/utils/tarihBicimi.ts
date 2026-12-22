// Author: mertaygn, cglrgrkn
import { etkinBicimYereli } from "@/i18n/dil";

/**
 * UX-077 (Y562, LİSTE-243-TAMAM) — uygulamadaki TEK tarih / saat biçimi.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (istem 134): aynı uygulamada dört biçim — "21.12.2026" (Geçmiş) · "2026-12-21 23:22" (AI Geçmişi) · "21/12/2026"
 * (PDF) · "12-15" (Raporlar); Seans Detayı kaydı ham "2026-12-21" yazıyordu (SHP-14 i).
 * BİÇİM: TR "21.12.2026 23:22" · EN (en-GB) "21/12/2026 23:22" — iki dilde AYNI kalıp (gün önce, 24 saat, virgülsüz). Yerel ETKİN
 * DİLDEN (Y295 `etkinBicimYereli`; sabit "tr-TR" yazılmaz).
 * KURALLAR: yalnız gün ("2026-12-21") YEREL gün olarak çözülür (UTC gece yarısı +3'te "03:00" saati UYDURULMAZ, gün kaymaz) ve saatsiz
 * yazılır · çözülemeyen değer HAM döner (kayıt gizlenmez) · boş → "—" · sayı = epoch MİLİSANİYE.
 * Çağıranlar (D:G5-M): Seans Detayı özeti, Seans Geçmişi kartı (`seansTarihi`). Öteki ekranlar (AI Geçmişi, Raporlar, Hasta, Ayarlar,
 * kalibrasyon kartları) sahip şeritlerinin aşamasında bu yardımcıya geçer; sunucu (PDF) kolu D:G5-S.
 */
export type TarihGirdisi = string | number | Date | null | undefined;

const YALNIZ_GUN = /^(\d{4})-(\d{2})-(\d{2})$/;
const GUN_SAAT = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

/** `bos` geçersiz Date'i / sonsuz sayıyı zaten ayıklar → burada Date ve sayı geçerlidir. */
function coz(g: string | number | Date): { d: Date; saatli: boolean } | null {
  if (typeof g !== "string") return { d: new Date(g), saatli: true };
  const s = g.trim();
  const m = YALNIZ_GUN.exec(s);
  if (m) {
    const [y, a, gn] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = new Date(y, a - 1, gn);
    // "2026-13-45" gibi taşan değer Date'te başka güne yuvarlanır → geçersiz say (ham kalsın).
    return d.getFullYear() === y && d.getMonth() === a - 1 && d.getDate() === gn ? { d, saatli: false } : null;
  }
  if (!GUN_SAAT.test(s)) return null;
  const d = new Date(s.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : { d, saatli: true };
}

const gun = (d: Date) => d.toLocaleDateString(etkinBicimYereli(), { day: "2-digit", month: "2-digit", year: "numeric" });
const saat = (d: Date) => d.toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit", hour12: false });
const bos = (g: TarihGirdisi): g is null | undefined | "" =>
  g === null || g === undefined || (typeof g === "string" && g.trim() === "") || (typeof g === "number" && !Number.isFinite(g)) ||
  (g instanceof Date && Number.isNaN(g.getTime()));

/** "21.12.2026 23:22" (EN "21/12/2026 23:22"); yalnız gün verilmişse "21.12.2026"; boş "—"; çözülemeyen değer ham. */
export function tarihSaatMetni(g: TarihGirdisi): string {
  if (bos(g)) return "—";
  const c = coz(g);
  if (!c) return String(g);
  return c.saatli ? `${gun(c.d)} ${saat(c.d)}` : gun(c.d);
}

/** Yalnız gün: "21.12.2026" (EN "21/12/2026"); boş "—"; çözülemeyen değer ham. */
export function tarihMetni(g: TarihGirdisi): string {
  if (bos(g)) return "—";
  const c = coz(g);
  return c ? gun(c.d) : String(g);
}
