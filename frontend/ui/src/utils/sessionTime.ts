// Author: mertaygn, cglrgrkn
/**
 * İstem 110 R1 (tezgâh 09-12): 1 dakikadan KISA biten seansın süresi (saniye). Kayıt `duration_minutes`'i aşağı yuvarlanmış tamsayı
 * dakika yazar (< 60 sn → 0) → geçmiş kartı "0 dk", detay "—" diyordu. Süre 0 / boşken başlangıç ve bitiş saatinden (HH:MM[:SS];
 * gece yarısını aşan seans +24 sa) saniye hesaplanır. ≥ 1 dk, bitişsiz (aktif), saati okunamayan ya da tutarsız (≥ 60 sn) kayıtta
 * null → çağıran ESKİ gösterimi kullanır.
 * BG60 · Y776: AI Pro seansında bobinlerin SÜRDÜĞÜ süre (`surus_sn`) yazılıysa saniye ondan gelir — duraklamalı 5 dakikalık seansın 30 saniyesi
 * sürüldüyse "30 sn" yazar (saat farkı 5 dk olduğundan "0 dk" görünüyordu).
 * GK6 YENİ-C2: başlangıç / bitiş damgası varsa süre ondan gelir (PDF ile aynı) — bilgisayar uyuduysa eski kayıtların bitiş saati uyanma saatidir.
 */
export interface SeansSureAlanlari {
  duration_minutes?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  /** AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
  /** Başlangıç / bitiş damgasının farkı (sn); damgasız eski kayıtta null. */
  damga_sn?: number | null;
}

function saatSaniyesi(v?: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v ?? "").trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

export function kisaSeansSaniyesi(s: SeansSureAlanlari): number | null {
  if (typeof s.duration_minutes === "number" && s.duration_minutes >= 1) return null;
  const sn = s.surus_sn ?? s.damga_sn;
  if (typeof sn === "number") return sn >= 0 && sn < 60 ? Math.floor(sn) : null;
  const bas = saatSaniyesi(s.start_time);
  const bit = saatSaniyesi(s.end_time);
  if (bas === null || bit === null) return null;
  const fark = bit >= bas ? bit - bas : bit + 86_400 - bas;
  return fark < 60 ? fark : null;
}

/** Bobin çalışmasının / konum diliminin tam saniyesi: 1 dakikanın altında aşağı keser (seansın süresi de öyle; GK6 YENİ-C14), uzun sürede yuvarlar (599,98 → 600). */
export const runSeconds = (seconds: number): number => (seconds < 60 ? Math.floor(seconds) : Math.round(seconds));
