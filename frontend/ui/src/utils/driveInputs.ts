// Author: mertaygn, cglrgrkn
/**
 * Sürüş kutularının ORTAK okuyucuları (BG78, BG87 · Y777 (1)). Kutuya yazılan değer sessizce başka bir değere dönmez: olmaz değer başlatmaz
 * ve nedeni yazar. FREKANS / DUTY SINIRI YOKTUR (sahip kararı, `services/therapyLimits.ts`): değer olduğu gibi gider, kart / sunucu protokol
 * aralığına çektiğinde ekran bunu yalnız SÖYLER.
 */
import i18n from "i18next";
import { etkinBicimYereli } from "@/i18n/dil";
import { STM_BOBIN_SAYISI } from "@/services/bobinGorunurlugu";

/** Boş kutu → `fallback`; sayı olmayan metin ("1.2.3", "50abc") → null. TR ondalık virgülü kabul edilir. */
export function readNumber(raw: string, fallback: number): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "") return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Kutuda yazan ondalık ayırıcı dilinki (tr: virgül); saklanan değer hep noktalıdır. */
export function decimalText(raw: string): string {
  return etkinBicimYereli().startsWith("tr") ? raw.replace(".", ",") : raw;
}

/** Seans süresi: sunucu ve kart TAM dakika taşır. 0, eksi, boş, ondalık ya da sayı olmayan değer → null (seans başlamaz). */
export function sessionMinutes(raw: string): number | null {
  const n = readNumber(raw, 0);
  return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
}

/** Kartın sürebildiği frekans aralığı (sunucu `stm32_protocol_limits`: STM 1–25000 Hz, ESP 1–1000 Hz). 0 Hz ayrıdır: DURDURMA. */
const CARD_MIN_HZ = 1;
const STM_MAX_HZ = 25000;
const ESP_MAX_HZ = 1000;

/** Kart bu frekansı süremez → sunucunun yaptığını söyleyen satır; değer DEĞİŞTİRİLMEZ. Sürülebiliyorsa null. */
export function frequencyRangeNotice(hz: number, coilId: number): string | null {
  const max = coilId > STM_BOBIN_SAYISI ? ESP_MAX_HZ : STM_MAX_HZ;
  if (hz === 0 || (hz >= CARD_MIN_HZ && hz <= max)) return null;
  return i18n.t("kontrol.sinir.cekildi", { label: i18n.t("kontrol.sinir.frekans"), min: CARD_MIN_HZ, max, unit: "Hz" });
}
