// Author: mertaygn, cglrgrkn
import i18n from "@/i18n";

/**
 * DS-07 (2.4.4) — raporda ve seans kaydında görünen adlar: seansı yapan kişi ve klinik / kurum adı. Hesaptaki ad kullanılır; cihazda PIN'le
 * seçilmiş hekim varsa onun adı önceliklidir (sunucu da kayıtlı hekimin adını yazar). Hayvan sahibi profilinde ikisi de BOŞTUR: hesabın
 * sahibi hayvanın sahibidir, kayda ve rapora "Veteriner" diye yazılmaz.
 */
export interface ReportProfile {
  first_name?: string; last_name?: string; full_name?: string; clinic_name?: string; institution?: string;
}

const oneLine = (s: string | undefined): string => (s ?? "").trim().replace(/\s+/g, " ");
const isClinical = (mode: string | null | undefined): boolean => mode === "veterinarian" || mode === "researcher";

/** Seans kaydına yazılacak ad ("" = yazılacak ad yok). `active`: cihazda PIN'le seçilmiş hekim. */
export function sessionPerson(mode: string | null | undefined, profile?: ReportProfile | null, active?: { display_name?: string } | null): string {
  if (!isClinical(mode)) return "";
  return oneLine(active?.display_name) || oneLine(profile?.full_name) || oneLine(`${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`);
}

/** Başlat'ın ve AI Pro onayının yanındaki satır: "Veteriner: Ada Demir" ("" = satır yok). */
export function sessionPersonLine(mode: string | null | undefined, name: string): string {
  if (!name) return "";
  return mode === "researcher" ? i18n.t("kontrol.ekran.seansArastirmaci", { ad: name }) : i18n.t("kontrol.ekran.seansVeteriner", { ad: name });
}

/** Rapor başlığına basılacak klinik (veteriner) / kurum (araştırma) adı. */
export function reportClinic(mode: string | null | undefined, profile?: ReportProfile | null): string {
  if (!isClinical(mode)) return "";
  return oneLine(mode === "researcher" ? profile?.institution : profile?.clinic_name);
}

/** Rapor indirme adresine klinik / kurum adını ekler; ad yoksa adres AYNEN kalır (sunucu kayıtlı klinik adına düşer). */
export function withReportClinic(url: string, clinic: string): string {
  return clinic ? `${url}${url.includes("?") ? "&" : "?"}kurum=${encodeURIComponent(clinic)}` : url;
}
